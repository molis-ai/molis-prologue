/**
 * 模型出网：准备 → 一次性许可 → 派出 → 取消 / 回看。
 *
 * 拥有：放行声明（默认全拒）、已准备的调用、一次性许可、重定向逐跳核验、流式正文的计时与交付。
 * 不拥有：钥匙（`NodeCredentials`）、附件内容（`NodeIntake`）、代理与证书（`node-outbound.ts`）。
 *
 * 许可签发的那一刻就抓住钥匙的值：之后的替换或删除影响不到这一次，飞行中的请求不会中途换钥匙。
 */

import { awaitDispatchGuard } from "./node-dispatch-guard.js";
import type { OutboundTransport } from "./node-outbound.js";
import {
  createPrologueError,
  errorFromUnknown,
  type ClockReading,
  type PrologueError,
} from "../../kernel/core/index.js";
import {
  assertResolvedAddressesArePublic,
  CHANNELS_NEEDING_CREDENTIAL,
  channelAllowance,
  bareEndpoint,
  checkedScheme,
  checkNetworkTarget,
  checkRedirectTarget,
  isNamedHost,
  DENY_ALL,
  isChannelAllowed,
  isLoopbackHost,
  MAX_REDIRECTS,
  MAX_RESPONSE_CONTENT_TYPE_CHARS,
  MAX_RESPONSE_SESSION_ID_CHARS,
  type CheckedTarget,
  type ModelDispatchAttempt,
  type ModelNetworkExecuteOutcome,
  type ModelNetworkHandle,
  checkedAnswerFields,
  readModelAnswer,
  type ModelNetworkInspect,
  type ModelNetworkInspectStatus,
  type ModelNetworkMethod,
  type ModelNetworkPort,
  type ModelNetworkPrepareInput,
  type ModelNetworkResponseInfo,
  type NetworkAddressPolicy,
  type NetworkAllowance,
} from "../core/index.js";
import { isMcpCredentialLabel, type NodeCredentials } from "./node-credentials.js";
import { spliceAttachments, type NodeIntake } from "./node-intake.js";
import { NodeNetworkCalls, spentPermit, type CallRecord } from "./node-network-calls.js";
import { providerRejection, responseTimer } from "./node-network-response.js";

/** 一次性许可的存活时间。prepare 到 execute 是同一个用户动作。 */
const USE_TOKEN_TTL_MS = 60_000;

/** 出网前签发的一次性许可。消费一次就删，不能存成可重放的密钥。 */
interface UseToken {
  readonly credentialId: string;
  /**
   * 签发这张许可**那一刻**那把钥匙的值。
   *
   * 不能到派出时再回表里查：钥匙可能在这期间被轮换过，那样飞行中的
   * 请求会中途换钥匙。需求写的是「轮换中飞行中的请求**不得串用新旧
   * 两把**」「飞行中的请求继续用当时那张许可」。
   */
  readonly secret: string;
  readonly expiresAtMs: number;
}

/**
 * 出网派出时 App 能插手的两件事：派出前的撤权复核，和连接没答复时要不要重发。
 * 它们也是 `createNodeHost` 选项的一部分——放在这里，因为只有出网这一段读它们。
 */
export interface NetworkDispatchOptions {
  /**
   * Trusted App revocation check before every network dispatch (including MCP and redirect hops).
   * May return a synchronous, read-only denial fence for that send. It runs after all preparation awaits,
   * and again after a proxy CONNECT wait; it cannot replace Host/Runtime authorization or cancellation.
   */
  readonly beforeNetworkDispatch?: () => void | (() => void) | Promise<void | (() => void)>;
  /**
   * Node-only immediate authorization check. Throw or reject to deny. Run sends carry facts.
   * Other model traffic (e.g. probes) has no Run attempt. Respond within the connection timeout
   * (defaults to timeoutMs). Collect human approval beforehand. A timeout before the first send
   * is an undispatched MODEL_NETWORK_FAILED and may lead to a retry or fallback.
   */
  readonly beforeModelDispatch?: (attempt?: ModelDispatchAttempt) => void | Promise<void>;
  /**
   * A model call whose connection was reset, closed, timed out or damaged **before the response headers** may be sent again.
   *
   * **Off by default.** The provider may have received the request before the connection died, so a second send can
   * be billed twice. An App whose person prefers the round to go on over a manual "continue" turns this on.
   *
   * A drop **after** the headers but before the first body byte is retried by default, without this option — the
   * provider has the request, and the same double-billing risk applies. Both kinds share the retry policy's small cap
   * for unanswered drops (`RetryPolicy.maxUnansweredAttempts`, default 2 attempts in all); past it the failure is a
   * `MODEL_NETWORK_FAILED` with `retryable: true` for a manual retry. A call that delivered any body bytes is never
   * sent again (its answer would be spliced from two).
   */
  readonly retryUnansweredModelCalls?: boolean;
}

/** 出网这一段要的外部件。全部由 `createNodeHost` 在建 Host 时交进来。 */
interface NodeNetworkDeps {
  readonly outbound: OutboundTransport;
  /** 主机名怎么解析成地址。 */
  readonly resolveHost: (hostname: string) => Promise<readonly string[]>;
  readonly credentials: NodeCredentials;
  /** 派出那一刻把附件替进体里。 */
  readonly intake: NodeIntake;
  readonly clock: () => ClockReading;
  /** App 点名、允许落在局域网段的主机（已小写、去方括号）。见 `NodeNetworkOptions.allowedPrivateHosts`。 */
  readonly privateHosts?: readonly string[];
}

function readNetworkMethod(value: string | undefined): ModelNetworkMethod {
  if (value === "GET") return "GET";
  if (value === undefined || value === "POST") {
    return "POST";
  }
  if (value === "DELETE") {
    return "DELETE";
  }
  throw createPrologueError(
    "MODEL_NETWORK_FAILED",
    "That HTTP method is not allowed on this network channel.",
  );
}

function boundedHeader(value: string | null, limit: number, label: string): string | undefined {
  if (value === null) {
    return undefined;
  }
  if (value.length > limit) {
    throw createPrologueError(
      "MODEL_NETWORK_FAILED",
      `The HTTP ${label} was too large to accept.`,
    );
  }
  return value;
}

function readResponseInfo(response: Response, includeSession: boolean): ModelNetworkResponseInfo {
  const contentType = boundedHeader(
    response.headers.get("content-type"),
    MAX_RESPONSE_CONTENT_TYPE_CHARS,
    "content type",
  );
  const mcpSessionId = includeSession
    ? boundedHeader(
        response.headers.get("mcp-session-id"),
        MAX_RESPONSE_SESSION_ID_CHARS,
        "session id",
      )
    : undefined;
  return {
    status: response.status,
    ...(contentType === undefined ? {} : { contentType }),
    ...(mcpSessionId === undefined ? {} : { mcpSessionId }),
  };
}

/**
 * 这些 `cause.code` 才敢说「字节从没上线」：名字没解出来、连接被拒、
 * 地址不合法。别的一律当作已经派出——`ECONNRESET` 可能发生在服务端
 * 已经收下并开始跑之后。
 */
const NEVER_LEFT: ReadonlySet<string> = new Set([
  "ENOTFOUND",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ERR_INVALID_URL",
]);

/** 对方明说可以再来一次的状态码。**不猜幂等**，只认这几个。 */
const PROVIDER_SAYS_RETRY: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504, 529]);

/**
 * 连接断时一个回答字节都没收到：记成可重发、`unanswered`（重试策略按小上限算），交回带 `retryable` 的错误——
 * 自动重试用完之后 App 凭它给人一个手动重试。对方可能已收下并计费，每次重发都有双重计费风险。
 */
function unansweredDrop(record: CallRecord, message: string): PrologueError {
  record.retryable = true;
  record.unanswered = true;
  if (record.status !== "cancelled") record.status = "failed";
  return createPrologueError("MODEL_NETWORK_FAILED", message, { retryable: true });
}

/**
 * The connection itself failed — reset, closed, or never finished connecting — with nothing back from the provider.
 * Only these count as "unanswered": an error without such a cause (or a certificate failure, or a response that
 * started) is not a dropped connection, and is never sent again for it. A provider slow to answer (headers timeout)
 * is not here either: it has the request and is working on it.
 *
 * An encrypted record damaged on the way ends the connection just the same, and says nothing about the request itself.
 * Damaged on the way back, this side fails to open it (the cipher decides which of two names it gets); damaged on the way there, the provider says so.
 */
const DROPPED_CONNECTION: ReadonlySet<string> = new Set([
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENETDOWN",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED",
  "UND_ERR_CONNECT_TIMEOUT",
  "ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC",
  "ERR_SSL_CIPHER_OPERATION_FAILED",
  "ERR_SSL_SSL/TLS_ALERT_BAD_RECORD_MAC",
]);

/**
 * `Retry-After` 可以是秒数，也可以是 HTTP 日期。两种都读，读不动就
 * 当没给——**读错一个数比没有更糟**，会让引擎等一个凭空来的时长。
 */
function parseRetryAfter(text: string | null, nowMs: number): number | undefined {
  if (!text) return undefined;
  // 两个 Host 都接受供应方给的小数秒。空串、进制前缀和指数不是等待秒数。
  if (/^[0-9.]+$/.test(text)) {
    const ms = Math.round(Number(text) * 1000);
    return Number.isSafeInteger(ms) ? ms : undefined;
  }
  // 和原生 Host 一样只读 IMF-fixdate，不能把任意能被 Date.parse 猜到的字符串当作等待指令。
  if (text.length !== 29) return undefined;
  // JS 会给低年份补世纪，也不能直接表示闰秒。验回原文，拒绝被滚到下个月的日期。
  const leap = text.endsWith("23:59:60 GMT");
  const shown = leap ? text.replace("23:59:60 GMT", "23:59:59 GMT") : text;
  const date = new Date(shown);
  const year = Number(shown.slice(12, 16));
  if (year === 0) return undefined;
  if (year < 100) date.setUTCFullYear(year);
  if (date.toUTCString() !== shown) return undefined;
  return Math.max(0, date.getTime() + (leap ? 1000 : 0) - nowMs);
}

/**
 * 把目标解析一遍，逐个地址核。
 *
 * DNS 名称按 Host 解析；派出时使用通过地址检查的同一组地址。
 */
async function assertTargetResolves(
  rawUrl: string,
  allowance: NetworkAllowance,
  resolveHost: (hostname: string) => Promise<readonly string[]>,
  privateHosts: readonly string[],
  addressPolicy?: NetworkAddressPolicy,
): Promise<readonly string[] | undefined> {
  const url = new URL(rawUrl);
  const bare = url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
  // 字面 IP 没有 DNS；带单次地址策略时也在实际派出前复核它。
  if (/^[\d.]+$/.test(bare) || bare.includes(":")) {
    if (addressPolicy !== undefined) checkNetworkTarget(rawUrl, allowance, privateHosts, addressPolicy);
    return undefined;
  }
  let addresses: readonly string[];
  try {
    addresses = await resolveHost(bare);
  } catch {
    // 解析失败不是地址闸的拒绝：DNS 一时不通时可以再试、可以换备选（`NETWORK_RESOLVE_FAILED`）。
    throw createPrologueError(
      "NETWORK_RESOLVE_FAILED",
      "That host could not be resolved; nothing was sent.",
    );
  }
  assertResolvedAddressesArePublic(
    bare,
    addresses,
    allowance,
    url.protocol === "http:",
    privateHosts,
    url.port !== "" ? url.port : url.protocol === "https:" ? "443" : "80",
    addressPolicy,
  );
  return addresses;
}

function parseEndpointUrl(rawUrl: string): URL {
  try {
    return new URL(rawUrl);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
  }
}

const FORBIDDEN_EXTRA_HEADERS = new Set([
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "x-subscription-token",
  "cookie",
  "proxy-authorization",
  "host",
  "transfer-encoding",
  "content-length",
]);

/**
 * App 的撤权复核拒绝了这一次派出（授权被收回、Character 被停用）。
 *
 * **不是网络失败**：一个字节都没出本机，重发或换备选得到的还是同一个答复。
 * 报成 `MODEL_NETWORK_FAILED` 会让人去查网络。App 给的原因保留在消息里。
 */
function dispatchDenied(error: unknown): PrologueError {
  const mapped = errorFromUnknown(error);
  if (mapped.code === "CANCELLED" || mapped.code === "EFFECT_NOT_AUTHORIZED") return mapped;
  return createPrologueError("EFFECT_NOT_AUTHORIZED", `The App refused this network dispatch before sending: ${mapped.safeMessage}`);
}

/** All asynchronous App guards finish before the same-send synchronous authorization fence. */
async function authorizeDispatch(options: NetworkDispatchOptions, channel: string,
  beforeDispatch: Parameters<ModelNetworkPort["executeModelNetwork"]>[0]["beforeDispatch"], signal: AbortSignal,
  attempt: ModelDispatchAttempt | undefined) {
  let appFence: void | (() => void);
  try {
    appFence = options.beforeNetworkDispatch === undefined ? undefined : await awaitDispatchGuard(() => options.beforeNetworkDispatch!(), signal);
    if (channel === "model" && options.beforeModelDispatch) await awaitDispatchGuard(() => options.beforeModelDispatch!(attempt), signal);
  } catch (error) {
    // Cancellation/deadline retain their meaning; only an App refusal maps to authorization denied.
    if (signal.aborted) throw error;
    throw dispatchDenied(error);
  }
  signal.throwIfAborted();
  if (appFence !== undefined && typeof appFence !== "function") throw createPrologueError("HOST_RESPONSE_INVALID", "The App dispatch check returned an invalid fence.");
  let assertCurrent: (() => void) | undefined;
  const refresh = async () => {
    if (!beforeDispatch) return;
    assertCurrent = await awaitDispatchGuard(beforeDispatch, signal);
    if (typeof assertCurrent !== "function") throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch authorization did not return a fence.");
  };
  if (beforeDispatch) await refresh();
  const check = () => {
    signal.throwIfAborted();
    const checked: unknown = assertCurrent?.();
    if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
      void Promise.resolve(checked).catch(() => undefined);
      throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
    }
    let appChecked: unknown;
    try { appChecked = appFence?.(); }
    catch (error) {
      if (signal.aborted) throw error;
      throw dispatchDenied(error);
    }
    if (appChecked !== null && (typeof appChecked === "object" || typeof appChecked === "function") && "then" in appChecked && typeof appChecked.then === "function") {
      void Promise.resolve(appChecked).catch(() => undefined);
      throw createPrologueError("HOST_RESPONSE_INVALID", "The App dispatch fence must complete synchronously.");
    }
    signal.throwIfAborted();
  };
  return { check, refresh };
}

/**
 * 改图下载的下一跳：来源可以换（没有钥匙和头可泄），但和第一跳同一条规矩——**https**，明文只许回到
 * 准备时核过的那一个回环来源（`allowanceFor`）；App 点名的局域网主机照常放行，也只走 https。
 */
function imageRedirectTarget(
  location: string,
  previous: CheckedTarget,
  allowanceFor: (origin: string) => NetworkAllowance,
  privateHosts: readonly string[],
  addressPolicy?: NetworkAddressPolicy,
): CheckedTarget {
  let next: URL;
  try {
    next = new URL(location, previous.url);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The redirect target was not a usable URL.");
  }
  const allowance = allowanceFor(next.origin);
  if (next.protocol !== "https:" && allowance.loopback !== true) {
    throw createPrologueError("NETWORK_TARGET_DENIED", "An image download hop must use https unless it returns to the original loopback model origin.");
  }
  return checkNetworkTarget(next.toString(), allowance, privateHosts, addressPolicy);
}

/** Host-only request headers: the caller's content type and this permit's authentication value. */
function requestHeaders(
  extraHeaders: Readonly<Record<string, string>>,
  authScheme: ModelNetworkPrepareInput["authScheme"],
  secret: string,
  omitDefaultContentType: boolean,
): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (!FORBIDDEN_EXTRA_HEADERS.has(name.toLowerCase())) headers.set(name, value);
  }
  /*
   * **JSON 是默认，不是强制。**
   *
   * 原来这一句无条件盖上去，于是一个 adapter 在 `extraHeaders` 里
   * 明写的类型会被**静默丢掉**——它以为自己声明了 multipart，发出
   * 去的仍然标着 JSON，而对方按标着的那个解。声明了等于什么也不做，
   * 是这套 SDK 一直在挡的那种。
   *
   * 无体 GET 不附带默认 `application/json`，其余在未显式声明时默认补上。
   */
  if (!headers.has("content-type") && !omitDefaultContentType) {
    headers.set("content-type", "application/json");
  }
  if (typeof authScheme !== "string") {
    try { headers.set(authScheme.mcpHeader, secret); }
    catch { throw createPrologueError("MODEL_NETWORK_FAILED", "Invalid MCP credential value."); }
  } else if (authScheme === "x-api-key") {
    headers.set("x-api-key", secret);
  } else if (authScheme === "x-goog-api-key" || authScheme === "x-subscription-token") {
    headers.set(authScheme, secret);
  } else if (authScheme === "bearer") {
    headers.set("authorization", `Bearer ${secret}`);
  }
  // `none`：**一个认证头都不加。**
  return headers;
}

/** 准备新调用前顺手清扫已过期且从未执行的孤儿调用与明文许可，释放请求体与密钥副本。 */
function sweepExpiredPermits(
  useTokens: Map<string, UseToken>,
  calls: NodeNetworkCalls,
  nowMs: number,
): void {
  calls.sweepExpired((useTokenId) => {
    const token = useTokens.get(useTokenId);
    return token !== undefined && token.expiresAtMs <= nowMs;
  });
  for (const [id, token] of useTokens) {
    if (token.expiresAtMs <= nowMs) useTokens.delete(id);
  }
}

export class NodeNetwork {
  private readonly useTokens = new Map<string, UseToken>();
  private readonly calls = new NodeNetworkCalls((useTokenId) => { this.useTokens.delete(useTokenId); });
  private nextToken = 1;
  // 默认全拒。App 不声明就一次也出不去。
  private allowance: NetworkAllowance = DENY_ALL;
  private nextCall = 1;

  private readonly privateHosts: readonly string[];

  constructor(
    private readonly deps: NodeNetworkDeps,
    private readonly options: NetworkDispatchOptions,
  ) {
    this.privateHosts = deps.privateHosts ?? [];
  }

  async allow(next: NetworkAllowance): Promise<void> {
    // JS 只能收紧：声明了通道，地址闸照样过。
    this.allowance = { ...next };
  }

  async prepare(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle> {
    const authScheme = checkedScheme(input);
    if (input.answerFields !== undefined && input.channel !== "model") {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Only a model call's answer is read by name.");
    }
    const answerFields = input.answerFields && checkedAnswerFields(input.answerFields);
    sweepExpiredPermits(this.useTokens, this.calls, this.deps.clock().monotonicMs);
    if (!isChannelAllowed(this.allowance, input.channel)) {
      throw createPrologueError(
        "NETWORK_CHANNEL_DENIED",
        `Egress on the "${input.channel}" channel was never allowed for this Runtime.`,
      );
    }
    const method = readNetworkMethod(input.method);
    if (method === "DELETE" && input.channel !== "mcp") {
      throw createPrologueError(
        "MODEL_NETWORK_FAILED",
        "That HTTP method is not allowed on this network channel.",
      );
    }
    const download = input.imageDownloadOf === undefined ? undefined : this.calls.parent(input.imageDownloadOf.id);
    if (input.maxResponseBytes !== undefined && (!Number.isSafeInteger(input.maxResponseBytes) || input.maxResponseBytes < 1)) throw createPrologueError("MODEL_REQUEST_INVALID", "A response bound must be a positive byte count.");
    if (input.imageDownloadOf !== undefined && (input.channel !== "model" || method !== "GET" || !download || download.channel !== "model" || download.status !== "completed" || download.imageDownload || input.authScheme !== "none" || input.credentialRef !== undefined || input.body.byteLength !== 0 || Object.keys(input.extraHeaders ?? {}).length || input.attachments?.length || input.maxResponseBytes === undefined)) throw createPrologueError("MODEL_REQUEST_INVALID", "Image downloads require a completed model call and no credentials or request content.");
    // 网页与 MCP 读一页就是 GET（`HP-21`）；模型通道的 GET 只留给改图下载。
    if (method === "GET" && !download && input.channel === "model") throw createPrologueError("MODEL_REQUEST_INVALID", "GET on the model channel is reserved for image downloads.");
    const wanted = parseEndpointUrl(input.endpoint);
    const localNoAuth = this.allowance.loopback === true && isLoopbackHost(wanted.hostname) && input.credentialRef === undefined;
    if (download && (wanted.username || wanted.password || wanted.protocol !== "https:" && !(localNoAuth && wanted.origin === download.origin) || isLoopbackHost(wanted.hostname) && wanted.origin !== download.origin)) throw createPrologueError("NETWORK_TARGET_DENIED", "An image download needs public HTTPS or its original loopback model origin.");
    // 自建在局域网里的模型服务（App 点了名的主机）和本机回环一样，可以不带钥匙。
    const lanNoAuth = input.credentialRef === undefined && isNamedHost(input.endpoint, this.privateHosts);
    if (input.channel === "model" && input.authScheme === "none" && !download && !localNoAuth && !lanNoAuth) {
      throw createPrologueError(
        "MODEL_NETWORK_FAILED",
        `Egress on the "${input.channel}" channel needs a credential.`,
      );
    }
    // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。
    const targetAllowance = download ? { ...this.allowance, loopback: localNoAuth && wanted.origin === download.origin } : channelAllowance(this.allowance, input.channel);
    const addressPolicy = input.addressPolicy === undefined ? undefined : { ...input.addressPolicy };
    const target = checkNetworkTarget(input.endpoint, targetAllowance, this.privateHosts, addressPolicy);
    /*
     * 名字过了闸还不够——**把它真的解析一遍，逐个地址核**。
     *
     * `evil.example.com` 是个公网名字，A 记录却可以指向
     * `169.254.169.254`。只看名字的话这一枪就打进元数据服务了。
     */
    await assertTargetResolves(target.url, targetAllowance, this.deps.resolveHost, this.privateHosts, addressPolicy);
    /*
     * **有几条通道必须带钥匙**，名单在 `CHANNELS_NEEDING_CREDENTIAL`。
     *
     * 写成名单而不是「除了 web 都要」：后者在加第三条通道时会**默认
     * 把它算进必须带钥匙那一类**，而新通道该不该带钥匙是要当场想清楚
     * 的事，不该由一个否定式替它决定。
     */
    let secret = "";
    if (input.credentialRef === undefined) {
      if (CHANNELS_NEEDING_CREDENTIAL.includes(input.channel) && !(input.authScheme === "none" && (download || localNoAuth || lanNoAuth))) {
        throw createPrologueError(
          "MODEL_NETWORK_FAILED",
          `Egress on the "${input.channel}" channel needs a credential.`,
        );
      }
    } else {
      const held = await this.deps.credentials.get(input.credentialRef.id);
      if (held === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      // HS-20：MCP 凭据与模型凭据分槽，严禁跨通道互用。
      secret = held.secret;
      const mcpCred = isMcpCredentialLabel(held.label);
      if (input.channel === "mcp" && !mcpCred) {
        throw createPrologueError(
          "MODEL_NETWORK_FAILED",
          "A model credential cannot be used on the \"mcp\" channel.",
        );
      }
      if (input.channel !== "mcp" && mcpCred) {
        throw createPrologueError(
          "MODEL_NETWORK_FAILED",
          `An MCP credential cannot be used on the "${input.channel}" channel.`,
        );
      }
    }
    // 出网前签发一次性许可；prepared call 只握许可 id。
    const useTokenId = `use-${this.nextToken++}`;
    // 没钥匙的那一次也签一张许可——**派出栅栏对两种出网一视同仁**。
    this.useTokens.set(useTokenId, {
      credentialId: input.credentialRef?.id ?? "",
      // 值在这一刻抓住，之后的替换或删除都影响不到这一次。
      // 没钥匙的那一次是空串——下面派出时它走 `none`，一个头也不加。
      secret,
      expiresAtMs: this.deps.clock().monotonicMs + USE_TOKEN_TTL_MS,
    });
    const id = `call-${this.nextCall++}`;
    this.calls.add(id, {
      endpoint: target.url,
      credentialOrigin: target.origin,
      useTokenId,
      body: input.body,
      attachments: [...(input.attachments ?? [])],
      timeoutMs: input.timeoutMs,
      connectTimeoutMs: input.connectTimeoutMs ?? input.timeoutMs,
      idleTimeoutMs: input.idleTimeoutMs ?? input.timeoutMs,
      authScheme,
      extraHeaders: { ...(input.extraHeaders ?? {}) },
      method,
      ...(addressPolicy === undefined ? {} : { addressPolicy }),
      imageDownload: download !== undefined,
      ...(input.maxResponseBytes === undefined ? {} : { maxResponseBytes: input.maxResponseBytes }),
      ...(answerFields && { answerFields }),
      channel: input.channel,
      status: "prepared",
      abort: new AbortController(),
      /*
       * 还没发就先记成「没派出」——准备阶段挂掉的（许可作废、地址
       * 被拒）确实一个字节都没上线，重发是安全的。
       */
      dispatched: false,
      retryable: false,
      retryAfterMs: undefined,
      unanswered: false,
      executing: false,
    });
    return { id };
  }

  async execute(
    input: Parameters<ModelNetworkPort["executeModelNetwork"]>[0],
  ): Promise<ModelNetworkExecuteOutcome> {
    const record = this.calls.start(input.handle.id);
    if (record === "cancelled") {
      return "cancelled";
    }
    /*
     * **连接和空闲分开计时。** 连接表管发出到拿到最终响应头（含各跳重定向），**拿到头就撤**；
     * 之后只有空闲表，每收到一块就重置——停了才算挂了，收得慢不算。连接表要是一直挂着，
     * 它就成了整条流的总时长，会在流还在正常吐字的时候把它掐掉。
     */
    const connectDeadline = new AbortController();
    const connectTimer = responseTimer(record.connectTimeoutMs, () => connectDeadline.abort(
      createPrologueError("MODEL_NETWORK_FAILED", `No response arrived within ${record.connectTimeoutMs}ms.`)));
    let headersIn = false;
    const idle = responseTimer(record.idleTimeoutMs, () => {
      record.idleTimedOut = true;
      record.abort.abort(
        createPrologueError(
          "MODEL_NETWORK_FAILED",
          headersIn ? `The model stream went quiet for more than ${record.idleTimeoutMs}ms.`
            : `Nothing was answered for ${record.idleTimeoutMs}ms after the request went out.`,
          { reason: "idle-timeout" },
        ),
      );
    });
    let notifiedDispatched = false;
    const notifyDispatched = (): void => {
      if (notifiedDispatched || input.onDispatched === undefined) return;
      notifiedDispatched = true;
      input.onDispatched();
    };
    // 不论怎么出去（完成、失败、取消、抛错），到头就放掉大字段。
    try {
      // status 由 cancelModelNetwork 跨闭包改写，读写都走这两个入口，
      // 免得 TypeScript 把它收窄成赋值那一刻的字面量。
      const setStatus = (next: ModelNetworkInspectStatus): void => {
        if (record.status === "cancelled") {
          return;
        }
        record.status = next;
      };
      const isCancelled = (): boolean => record.status === "cancelled";
      let deliveredResponse = false;
      const emitFrame = (chunk: string): void => {
        if (isCancelled() || chunk.length === 0) {
          return;
        }
        input.onFrame(chunk);
      };
      /**
       * 正文按字节交。**传了 `onBytes` 就不再解码，也不再调 `onFrame`。**
       *
       * 音频和图片的字节 UTF-8 解不出来，会变成替换字符——而一份解码过
       * 的音频不是一份坏掉的音频，它是一份别的东西。
       */
      const emitBytes = (chunk: Uint8Array): void => {
        if (isCancelled() || chunk.byteLength === 0 || input.onBytes === undefined) {
          return;
        }
        input.onBytes(chunk);
      };
      const emitResponse = (info: ModelNetworkResponseInfo): void => {
        if (isCancelled() || deliveredResponse || input.onResponse === undefined) {
          return;
        }
        deliveredResponse = true;
        input.onResponse(info);
      };

      const secret = this.takePermit(record.useTokenId);
      /*
       * `none` 是**这一次没有钥匙**（公开网页那一类），不是「钥匙丢了」。
       * 两者混起来的话，一次正常的网页抓取会报「凭证不可用」。
       */
      if (record.authScheme !== "none" && secret.length < 1) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Credential is not available.");
      }
      if (isCancelled()) {
        return "cancelled";
      }
      setStatus("running");
      // 附件在这一刻才替进体里。和密钥同一条路子：**内容从头到尾
      // 没进过域代码**，也不在任何回执或事件里。
      const body = await spliceAttachments(record.body, record.attachments, this.deps.intake);
      if (isCancelled()) {
        return "cancelled";
      }
      const headers = requestHeaders(
        record.extraHeaders,
        record.authScheme,
        secret,
        record.method === "GET" && body.byteLength === 0,
      );

      // 手动跟重定向。自动跟随会把认证头一路带过去——一个 302 就能
      // 把密钥送到别的主机，或把请求引到元数据地址。所以每一跳都
      // 重新过地址闸并核来源，第一跳干净不代表后面还干净。

      connectTimer.arm();
      const signal = AbortSignal.any([record.abort.signal, connectDeadline.signal]);
      // 每一跳的地址闸口径。改图下载只许回到准备时核过的那一个回环来源（原模型来源，见 `prepare`），
      // **按来源判，不按名字**：同一台机器上别的端口、解析到 127.0.0.1 的别的名字都不是它。
      const imageLoopback = record.imageDownload && this.allowance.loopback === true && isLoopbackHost(new URL(record.credentialOrigin).hostname);
      const allowanceFor = (origin: string): NetworkAllowance =>
        record.imageDownload ? { ...this.allowance, loopback: imageLoopback && origin === record.credentialOrigin } : channelAllowance(this.allowance, record.channel);
      let target: CheckedTarget = { url: record.endpoint, origin: record.credentialOrigin };
      let response: Response | undefined;
      for (let hop = 0; ; hop += 1) {
        if (isCancelled()) {
          return "cancelled";
        }
        let dispatchedBeforeSend = record.dispatched;
        let authority: Awaited<ReturnType<typeof authorizeDispatch>>;
        let resolvedAddresses: readonly string[] | undefined;
        try {
          resolvedAddresses = await assertTargetResolves(target.url, allowanceFor(target.origin), this.deps.resolveHost, this.privateHosts, record.addressPolicy);
          // On a redirect the App must authorize the actual destination of this hop.
          const attempt = input.modelAttempt;
          authority = await authorizeDispatch(this.options, record.channel, input.beforeDispatch, signal,
            !attempt || hop === 0 ? attempt : Object.freeze({ ...attempt,
              target: Object.freeze({ ...attempt.target, endpoint: bareEndpoint(target.url) }) }));
          authority.check();
        } catch (error) {
          if (isCancelled()) return "cancelled";
          setStatus("failed");
          throw error;
        }
        response = await this.deps.outbound
          .send(target.url, {
            method: record.method,
            authenticated: record.authScheme !== "none",
            headers,
            ...(record.method === "GET" ? {} : { body }),
            ...(resolvedAddresses === undefined ? {} : { resolvedAddresses }),
            signal,
            afterConnect: authority.refresh,
            beforeSend: () => {
              dispatchedBeforeSend = record.dispatched;
              authority.check();
              record.dispatched = true;
            },
            onRequestSent: () => {
              // 从请求发完起算：派出前的核准、连接和上传都不是对方在沉默。
              if (record.channel === "model" && !headersIn) idle.arm();
              if (record.method === "POST" && record.dispatched) notifyDispatched();
            },
          })
          .catch((error: unknown) => {
          if (isCancelled()) {
            return undefined;
          }
          if (record.idleTimedOut === true) {
            setStatus("failed");
            throw record.abort.signal.reason;
          }
          if (connectDeadline.signal.aborted) {
            // 对方收没收下说不清：照已派出算，不重发。
            setStatus("failed");
            throw connectDeadline.signal.reason;
          }
          const cause = (error as { cause?: { code?: unknown } }).cause;
          const code = typeof cause?.code === "string" ? cause.code : "";
          // Say which way it failed: "fetch failed" alone does not tell a refused connection from a dropped one.
          if (code && error instanceof Error && !error.message.includes(code)) error.message = `${error.message} (${code})`;
          if (NEVER_LEFT.has(code)) {
            // Only this attempt is known not to have left; never erase an earlier hop or CONNECT.
            record.dispatched = dispatchedBeforeSend;
            record.retryable = !dispatchedBeforeSend;
          } else if (this.options.retryUnansweredModelCalls === true && record.channel === "model" && DROPPED_CONNECTION.has(code)) {
            // No response came back at all: sent again if the App chose so. It may have reached the provider, so it
            // stays "dispatched" (usage recorded as unknown); the retry policy's small unanswered cap bounds it.
            throw unansweredDrop(record, errorFromUnknown(error).safeMessage);
          }
          setStatus("failed");
          throw errorFromUnknown(error);
        });
        if (isCancelled() || response === undefined) {
          await response?.body?.cancel().catch(() => undefined);
          return "cancelled";
        }
        // This hop was answered: the next one's approval and connection are not the provider being silent.
        idle.clear();
        if (response.status < 300 || response.status >= 400) {
          break;
        }
        // OAuth 表单 POST（`application/x-www-form-urlencoded`）不跟随任何重定向（含同源 307/308），
        // 直接把 3xx 交给调用方的 `onResponse` 拒掉，防止重放授权码或刷新令牌。
        if (
          record.channel === "mcp" &&
          record.method === "POST" &&
          (headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")
        ) {
          break;
        }
        const location = response.headers.get("location");
        // 丢弃 3xx 中间响应体，避免在重定向循环或失败分支泄漏底层连接与流。
        await response.body?.cancel().catch(() => undefined);
        if (isCancelled()) {
          return "cancelled";
        }
        if (hop >= MAX_REDIRECTS) {
          setStatus("failed");
          throw createPrologueError(
            "NETWORK_TARGET_DENIED",
            "The request kept redirecting past the hop limit.",
          );
        }
        if (location === null) {
          setStatus("failed");
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            "The provider returned a redirect without a target.",
          );
        }
        // 换来源就在这里失败，认证头不会送到新来源去；下一跳开头的 assertTargetResolves 会复核并钉死解析 IP。
        // 改图下载一个头都不带，可以换到图床，但每一跳照样过地址闸（一个 302 不能把它引到元数据地址）。
        target = record.imageDownload
          ? imageRedirectTarget(location, target, allowanceFor, this.privateHosts, record.addressPolicy)
          : checkRedirectTarget(location, target, record.credentialOrigin, channelAllowance(this.allowance, record.channel), this.privateHosts, record.addressPolicy);
      }
      // 最终响应头到手：连接表到此为止，后面归空闲表。
      connectTimer.clear();
      headersIn = true;
      const answered = response, fields = record.answerFields;
      const readAnswer = (body?: string): void => {
        if (fields) record.answer = readModelAnswer(fields, answered.status, name => answered.headers.get(name), secret, body);
      };
      readAnswer();
      const declaredLength = Number(response.headers.get("content-length"));
      if (record.maxResponseBytes !== undefined && declaredLength > record.maxResponseBytes) {
        await response.body?.cancel().catch(() => undefined);
        setStatus("failed");
        throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
      }
      if (!response.ok) {
        // 只认对方自己说的。400 这类是请求本身不对，重发一百次也一样。
        const retryable = PROVIDER_SAYS_RETRY.has(response.status);
        const retryAfterMs = retryable
          ? parseRetryAfter(response.headers.get("retry-after"), this.deps.clock().wallTimeMs)
          : undefined;
        if (input.onResponse !== undefined) {
          record.retryable = retryable;
          record.retryAfterMs = retryAfterMs;
          emitResponse(readResponseInfo(response, record.channel === "mcp"));
        } else {
          const rejection = await providerRejection(response, record.idleTimeoutMs, fields && { fields, read: readAnswer });
          if (isCancelled()) {
            return "cancelled";
          }
          // 429 但对方明确是配额/余额耗尽（insufficient_quota）：不是瞬态限流，不再盲目重试。
          if (rejection.providerReason !== "quota-exceeded") {
            record.retryable = retryable;
            record.retryAfterMs = retryAfterMs;
          }
          setStatus("failed");
          throw rejection;
        }
      } else if (input.onResponse !== undefined) {
        emitResponse(readResponseInfo(response, record.channel === "mcp"));
      }
      if (response.body === null) {
        if (isCancelled()) {
          return "cancelled";
        }
        setStatus("completed");
        return "completed";
      }
      const decoder = new TextDecoder();
      let receivedBytes = 0;
      try {
        idle.arm();
        for await (const chunk of response.body) {
          receivedBytes += chunk.byteLength;
          if (record.maxResponseBytes !== undefined && receivedBytes > record.maxResponseBytes) throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
          if (isCancelled()) {
            return "cancelled";
          }
          idle.arm();
          if (input.onBytes === undefined) {
            emitFrame(decoder.decode(chunk, { stream: true }));
          } else {
            emitBytes(chunk);
          }
        }
      } catch (error) {
        if (isCancelled()) {
          return "cancelled";
        }
        // 收了头、一个字节都没到就断（不是空闲表或取消掐的）：默认可重发，次数归「没回答」那一档的小上限。
        // **收到过字节的绝不重发**——新的回答会接在残段后面，拼成一个看着完整、其实是两段的回答。
        // 只有对方答的是 2xx 才算「回答还没开始」；拒绝的正文断了不是没回答。
        if (receivedBytes === 0 && record.channel === "model" && response.ok && !record.abort.signal.aborted) {
          throw unansweredDrop(record, "The connection dropped before the answer started; the same request can be sent again.");
        }
        setStatus("failed");
        if (record.idleTimedOut === true) {
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            `The model stream went quiet for more than ${record.idleTimeoutMs}ms.`,
            { reason: "idle-timeout" },
          );
        }
        throw errorFromUnknown(error);
      } finally {
        idle.clear();
      }
      /*
       * 解码器手里可能还压着半个字符，收尾时交出来。
       *
       * **按字节那条路走到这儿是空的**：那条路一次都没喂过解码器，所以
       * `decode()` 回空串，`emitFrame` 当场返回。不为它加一道判断——
       * 一道永远不改变结果的判断和没有它是同一件事。
       */
      emitFrame(decoder.decode());
      if (isCancelled()) {
        return "cancelled";
      }
      setStatus("completed");
      return "completed";
    } finally {
      connectTimer.clear();
      idle.clear();
      this.calls.settle(input.handle.id, record);
    }
  }

  /**
   * 消费许可：取走（用过即废），再核过期。重放同一个 handle 时表里已经没有它了，出网次数为零。
   * 交回的是许可里那一份钥匙，不回表里再查——查到的可能已经被轮换过了。
   */
  private takePermit(useTokenId: string): string {
    const token = this.useTokens.get(useTokenId);
    this.useTokens.delete(useTokenId);
    if (token === undefined) {
      throw spentPermit();
    }
    if (this.deps.clock().monotonicMs >= token.expiresAtMs) {
      throw createPrologueError(
        "CREDENTIAL_USE_TOKEN_EXPIRED",
        "This request's one-time credential permit expired before dispatch.",
      );
    }
    return token.secret;
  }

  async cancel(handle: ModelNetworkHandle): Promise<void> {
    const record = this.calls.cancel(handle.id);
    if (record === undefined || record.abort.signal.aborted) {
      return;
    }
    try {
      record.abort.abort();
    } catch {
      // 已经停了。取消本身不得再抛给调用方。
    }
  }

  async inspect(handle: ModelNetworkHandle): Promise<ModelNetworkInspect> {
    return this.calls.inspect(handle.id);
  }
}
