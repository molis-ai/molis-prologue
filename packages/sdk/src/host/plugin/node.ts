import { createHash } from "node:crypto";
import { createOutboundTransport, type NodeNetworkOptions } from "./node-outbound.js";
import { lookup as dnsLookup } from "node:dns/promises";
import {
  createPrologueError,
  errorFromUnknown,
  mintRef,
  takeSecretBytes,
  zeroize,
  type AppIdentity,
  type ClockReading,
  type PrologueError,
} from "../../kernel/core/index.js";
import type {
  CredentialSnapshot,
  HostHandshakeReceipt,
  DispatchPermit,
  DispatchReceipt,
  ModelNetworkExecuteOutcome,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkInspectStatus,
  ModelNetworkMethod,
  ModelNetworkResponseInfo,
  PrologueHost,
} from "../core/index.js";
import {
  MAX_RESPONSE_CONTENT_TYPE_CHARS,
  MAX_RESPONSE_SESSION_ID_CHARS,
} from "../core/index.js";
import {
  checkNetworkTarget,
  assertResolvedAddressesArePublic,
  checkRedirectTarget,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  CHANNELS_NEEDING_CREDENTIAL,
  isChannelAllowed,
  isLoopbackHost,
  MAX_REDIRECTS,
  type CheckedTarget,
  type HostSandboxPosture,
  type NetworkAllowance,
} from "../core/index.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { NodeMutation } from "./node-mutation.js";
import { NodeStorage } from "./node-storage.js";
import { NodeIntake, spliceAttachments } from "./node-intake.js";
import { NodeWorkspace, watchRoot } from "./node-workspace.js";
import { openNodeLog } from "./node-log.js";
import { createNodeLeases } from "./node-lease.js";

/**
 * 真实读数：墙钟给人看，单调钟给「过了多久」用。
 * `performance.now()` 从进程启动起算且不受校时影响，正是单调钟要的语义。
 */
function readNodeClock(): ClockReading {
  return { wallTimeMs: Date.now(), monotonicMs: performance.now() };
}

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

interface CallRecord {
  endpoint: string;
  /** 签发许可时的来源。重定向换了来源就不能把认证头带过去。 */
  credentialOrigin: string;
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
  body: Uint8Array;
  /** 派出那一刻要替进体里的附件。**内容不在这里，只有 stageId。** */
  attachments: readonly { readonly placeholder: string; readonly stageId: string }[];
  timeoutMs: number;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  authScheme: string;
  extraHeaders: Record<string, string>;
  method: ModelNetworkMethod;
  imageDownload: boolean;
  maxResponseBytes?: number;
  channel: string;
  status: ModelNetworkInspectStatus;
  abort: AbortController;
  /** 见 `ModelNetworkInspect`。**默认是不许重发的那一边。** */
  dispatched: boolean;
  retryable: boolean;
  retryAfterMs: number | undefined;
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
const PROVIDER_SAYS_RETRY: ReadonlySet<number> = new Set([408, 429, 502, 503, 504]);

/**
 * The connection itself failed — reset, closed, or never finished connecting — with nothing back from the provider.
 * Only these count as "unanswered": an error without such a cause (or a certificate failure, or a response that
 * started) is not a dropped connection, and is never sent again for it. A provider slow to answer (headers timeout)
 * is not here either: it has the request and is working on it.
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
]);

/**
 * `Retry-After` 可以是秒数，也可以是 HTTP 日期。两种都读，读不动就
 * 当没给——**读错一个数比没有更糟**，会让引擎等一个凭空来的时长。
 */
function parseRetryAfter(header: string | null, nowMs: number): number | undefined {
  if (header === null) {
    return undefined;
  }
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds)) {
    return seconds > 0 ? Math.round(seconds * 1000) : 0;
  }
  const at = Date.parse(header);
  if (Number.isNaN(at)) {
    return undefined;
  }
  return Math.max(0, at - nowMs);
}

export interface NodeHostOptions {
  /** Trusted App revocation check after preparation, before every network dispatch (including MCP and redirect hops). Can deny, never bypass Host policy. */
  readonly beforeNetworkDispatch?: () => void | Promise<void>;
  /** Trusted App revocation check after preparation, immediately before model bytes leave. Can deny, never bypass Host policy. */
  readonly beforeModelDispatch?: () => void | Promise<void>;
  /**
   * 落盘根目录。不给就用本机默认位置。**这是 Host 的内部事实**，
   * 只在这里出现一次，不会顺着回执流到 App。
   */
  readonly storageRoot?: string;
  /**
   * 主机名怎么解析成地址。默认走系统 DNS。
   *
   * 做成可换的，是因为「名字是公网、地址在内网」这条判据**不该靠外面的
   * DNS 才验得了**：真去解析一个公网域名，测试就会随环境（企业 DNS、
   * 拦截、离线）时绿时红。换掉它就能确定地验自己这套逻辑——
   * 语义一个字不改（AGENTS.md §3.5.3：两者可替换接线，不可替换语义）。
   */
  readonly resolveHost?: (hostname: string) => Promise<readonly string[]>;
  /**
   * 企业网络：代理与额外信任的 CA。**这是这台机器的事实**，所以在 Host 上，
   * 不在 Runtime 的 `config` 里。不给就直连、只认内置根。
   */
  readonly network?: NodeNetworkOptions;
  /**
   * A model call that failed before any response came back — the connection was reset, closed or timed out — may be
   * sent again, under the Runtime's retry policy.
   *
   * **Off by default.** The provider may have received the request before the connection died, so a second send can
   * be billed twice. An App whose person prefers the round to go on over a manual "continue" turns this on; a call
   * that failed after its response started never is (its answer would be spliced from two).
   */
  readonly retryUnansweredModelCalls?: boolean;
  /**
   * 排队等租约时多久复核一次别的进程放开了没有。默认 50ms。
   *
   * 别的进程放开这件事从这个进程看不见，只能复核；同一进程里放开的
   * 立刻叫醒，不经这个间隔。跑批的 CI 可以拉长，交互式窗口保持默认。
   */
  readonly leaseWaitPollMs?: number;
}

/**
 * 把目标解析一遍，逐个地址核。
 *
 * 回环名字不用解析——它本来就是本机，而且是否放行由地址闸判过了。
 */
async function assertTargetResolves(
  rawUrl: string,
  allowance: NetworkAllowance,
  resolveHost: (hostname: string) => Promise<readonly string[]>,
): Promise<void> {
  const url = new URL(rawUrl);
  const bare = url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
  // 已经是字面 IP 的，地址闸那一步就核过了，再解析一次没有意义。
  if (/^[\d.]+$/.test(bare) || bare.includes(":")) {
    return;
  }
  let addresses: readonly string[];
  try {
    addresses = await resolveHost(bare);
  } catch {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "That host could not be resolved; nothing was sent.",
    );
  }
  assertResolvedAddressesArePublic(
    bare,
    addresses,
    allowance,
  );
}

export function createNodeHost(options: NodeHostOptions = {}): PrologueHost {
  /**
   * 这一次的沙箱档。**默认最严**——不声明就是只读。
   *
   * 每一次读、写、跑命令之前都要再核一遍。只在开始核一次的话，跨过
   * 边界之后的每一步都等于被放行了。
   */
  let posture: HostSandboxPosture = "read-only";

  /** 每一次执行前再核一遍：这一档允不允许这一类动作。 */
  const assertPostureAllows = (action: "read" | "write" | "command"): void => {
    if (action === "read") {
      return;
    }
    /*
     * 判据照 `effect-policy/posture.ts` 那份定义：**只有 `read-only`
     * 拒写和命令**。`workspace-write` 是「授权根内可写」，命令归策略和
     * 能力档管，不由沙箱档再拒一次——那会变成第二套判据。
     */
    if (posture === "read-only") {
      throw createPrologueError(
        "COMMAND_DENIED",
        `The "read-only" sandbox posture does not allow ${action === "write" ? "writing files" : "running commands"}.`,
      );
    }
  };

  /*
   * 出网传输在建 Host 时定下：不合法的代理形态、读不到的 CA 文件都在这里
   * 失败，不留到第一次出网。证书字节只在它的闭包里。
   */
  const outbound = createOutboundTransport(options.network);

  /** 默认走系统 DNS。测试可以换掉它，语义不变。 */
  const resolveHost =
    options.resolveHost ??
    (async (hostname: string): Promise<readonly string[]> =>
      (await dnsLookup(hostname, { all: true })).map((one) => one.address));
  /**
   * 钥匙串里那几把。
   *
   * `version` 是给 CAS 用的：**没有版本就说不出「我要换的是我刚读到的
   * 那一份」**，两个并发的轮换会互相盖掉而且谁都不知道。
   */
  const credentials = new Map<string, { secret: string; label: string; version: number }>();
  /**
   * 发号器。**不能用 `credentials.size + 1`**——删掉一把之后 size 会退回去，
   * 下一把新钥匙的 id 就会撞上一把还活着的钥匙，把它悄悄盖掉。
   */
  let nextCredential = 1;
  const calls = new Map<string, CallRecord>();
  const useTokens = new Map<string, UseToken>();
  let nextToken = 1;
  // 默认全拒。App 不声明就一次也出不去。
  let allowance: NetworkAllowance = DENY_ALL;
  const workspace = new NodeWorkspace();
  const storageRoot =
    options.storageRoot ?? join(homedir(), ".prologue", "store", `${process.platform}-node`);
  const storage = new NodeStorage(storageRoot);
  const intake = new NodeIntake(workspace, storageRoot);
  /**
   * 租约。**持有者写成「这个进程」**——崩溃之后列出来时看得出是谁，
   * 而 pid 在进程没了之后仍然是个能对上号的名字。
   */
  const leases = createNodeLeases({
    directory: join(storageRoot, "leases"),
    holder: `pid-${process.pid}`,
    now: () => Date.now(),
    ...(options.leaseWaitPollMs === undefined ? {} : { pollMs: options.leaseWaitPollMs }),
  });
  const mutation = new NodeMutation(
    (rootId, relativePath) => workspace.resolveForWrite(rootId, relativePath),
    // 检查点索引和别的落盘放一起。**重启之后还在**。
    join(storageRoot, "checkpoints"),
  );
  let nextCall = 1;

  /**
   * 派出栅栏落盘。**这是这一册的全部意义。**
   *
   * 放在内存里的话，崩溃之后 JavaScript 只知道「我准备过」，答不出
   * 字节有没有真的上路——而那正是要答的那个问题。
   */
  let nextDispatch = 1;
  const CLOCK = readNodeClock;
  interface DispatchRow {
    state: "not-dispatched" | "dispatched" | "unknown";
    permitId: string;
    policyReceipt: string;
    expiresAtMs: number;
    receiptId: string | undefined;
    ok: boolean | undefined;
  }
  /**
   * 指纹**不是**合法的存储 id。
   *
   * 它是一串任意内容（工具名 + 参数 JSON），里面有 `@` `:` `{` `"`。
   * 直接拿来当 key 会被存储的段校验拒掉——所以先摘成一串定长十六进制。
   * 摘要要**稳定**：重启之后同一笔指纹得摘出同一个 id，否则栅栏就断了。
   */
  const dispatchId = (fingerprint: string): string =>
    createHash("sha256").update(fingerprint).digest("hex");
  const readDispatch = async (fingerprint: string): Promise<DispatchRow | undefined> => {
    const held = await storage.get({ kind: "dispatch", id: dispatchId(fingerprint) });
    return held === undefined ? undefined : (held.metadata as unknown as DispatchRow);
  };
  const writeDispatch = async (fingerprint: string, row: DispatchRow): Promise<void> => {
    const before = await storage.get({ kind: "dispatch", id: dispatchId(fingerprint) });
    await storage.commit({
      kind: "dispatch",
      id: dispatchId(fingerprint),
      metadata: { ...row },
      expectedVersion: before?.version ?? 0,
    });
  };

  return {
    storage,
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      const hostInstanceId = `host-node-${process.pid}`;
      return {
        ownerSubjectId: process.env.USER ?? "node-user",
        runtimeInstanceId: `runtime-${input.app.appId}-${process.pid}`,
        hostInstanceId,
        manifest: {
          schemaVersion: 1,
          protocol: { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId,
          platform: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
          // 诚实声明：这台 Host 只有进程内的东西。密钥在内存里而不是钥匙串，
          // 所以 secrets 报 present 但它的安全等级由 Host 自己的文档说清；
          // 存储和 OS 隔离确实没有，报 absent，不留给上层猜。
          capabilities: {
            secrets: "present",
            network: "present",
            clock: "present",
            storage: "present",
            sandbox: "absent",
            "workspace.read": "present",
            "workspace.write": "present",
            "workspace.command": "present",
            "resource.intake": "present",
          },
          // 出网走不走代理、信谁签的证书：照实报，字节和口令不在这里。
          enterpriseNetwork: outbound.declaration,
          /*
           * **报 false，即使这个进程其实没有窗口。**
           *
           * 这台执行器最常见的落点是桌面壳托管——窗口一关它就没了。
           * 拿不准就报小：说小了只是不能吹「关窗口还在跑」，说大了是
           * 让人关掉窗口去睡觉，而那件事根本没在跑。真要脱离前台，
           * 装的是无界面那一台（`node-headless.ts`）。
           */
          detached: false,
        },
        clockBaseline: readNodeClock(),
      };
    },
    async readClock(): Promise<ClockReading> {
      return readNodeClock();
    },
    async declareSandbox(input: { posture: HostSandboxPosture }): Promise<void> {
      // 只能收紧。JS 想从 read-only 放宽到别的档，这里照收——真正的
      // 硬边界是**每次执行再核**，不是这一次声明。
      posture = input.posture;
    },
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      // JS 只能收紧：声明了通道，地址闸照样过。
      allowance = { ...next };
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      if (input.label.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Credential label is required.");
      }
      const bytes = takeSecretBytes(input.secret);
      try {
        const key = new TextDecoder().decode(bytes);
        /*
         * 空字节在**写新的**这条路上是错误。
         *
         * 上一版这里当成「清除」：它 mint 一个全新的引用、删一个根本不
         * 存在的 id，然后回一个 `missing`——**原来那把钥匙一点没动**。
         * 测试只断言返回的 state 是 missing，所以一直是绿的。
         * 清除必须说清楚清哪一把，所以它归 `replaceCredential`。
         */
        if (key.length < 1) {
          throw createPrologueError(
            "RUNTIME_OPTIONS_INVALID",
            "An empty secret cannot create a credential; clear an existing one with replaceCredential.",
          );
        }
        const id = `cred-${nextCredential}`;
        nextCredential += 1;
        credentials.set(id, { secret: key, label: input.label, version: 1 });
        return { ref: mintRef("credential", id), label: input.label, state: "ready", version: 1 };
      } finally {
        zeroize(bytes);
      }
    },

    async replaceCredential(input): Promise<CredentialSnapshot> {
      const id = input.ref.id;
      /*
       * 「同一把钥匙的替换必须串行」在这里是**结构上成立**的，不靠队列。
       *
       * 下面这段读—校验—写中间**没有 await**，而 JavaScript 是单线程的，
       * 所以两次并发替换不可能交错。我一开始加了一个按引用排队的 Promise
       * 链，然后做变异测试发现：**把它整个删掉，测试照样全绿**——它一点
       * 作用都没有。按 §6.1「删掉也不影响当前用户结果，就不要加」，删了。
       *
       * 真正需要锁的是 Rust 那侧：那里的钥匙串写入是真的会让出去的，
       * 所以 `credential_replace` 拿的是 `credential_write` 那把互斥锁。
       * **谁在保证这条性质，要说得出来**，不能靠一段看起来像在排队的代码。
       */
      const run = (async () => {
        const held = credentials.get(id);
        if (held === undefined) {
          throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Unknown credential.");
        }
        if (input.expectedVersion !== undefined && input.expectedVersion !== held.version) {
          // CAS 对不上：**一个字节都不换**，让调用方重新读了再来。
          throw createPrologueError(
            "STORAGE_CONFLICT",
            `That credential moved on: expected version ${input.expectedVersion}, found ${held.version}.`,
          );
        }
        const bytes = takeSecretBytes(input.secret);
        try {
          const key = new TextDecoder().decode(bytes);
          const version = held.version + 1;
          if (key.length < 1) {
            // 空字节就是清除这一把。**引用还在，状态变 missing。**
            credentials.delete(id);
            return { ref: input.ref, label: held.label, state: "missing" as const, version };
          }
          credentials.set(id, { secret: key, label: held.label, version });
          return { ref: input.ref, label: held.label, state: "ready" as const, version };
        } finally {
          zeroize(bytes);
        }
      })();
      return run;
    },

    async deleteCredential(input): Promise<{ ref: typeof input.ref; destroyed: true }> {
      // 删掉就是删掉。**已经签发的许可不受影响**——它们握着自己那一份。
      credentials.delete(input.ref.id);
      return { ref: input.ref, destroyed: true as const };
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      return {
        ref: input.ref,
        label: input.label,
        state: credentials.has(input.ref.id) ? "ready" : "missing",
        version: credentials.get(input.ref.id)?.version ?? 0,
      };
    },
    async prepareModelNetwork(input): Promise<ModelNetworkHandle> {
      if (!isChannelAllowed(allowance, input.channel)) {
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
      const download = input.imageDownloadOf === undefined ? undefined : calls.get(input.imageDownloadOf.id);
      if (input.maxResponseBytes !== undefined && (!Number.isSafeInteger(input.maxResponseBytes) || input.maxResponseBytes < 1)) throw createPrologueError("MODEL_REQUEST_INVALID", "A response bound must be a positive byte count.");
      if (input.imageDownloadOf !== undefined && (input.channel !== "model" || method !== "GET" || !download || download.channel !== "model" || download.status !== "completed" || download.imageDownload || input.authScheme !== "none" || input.credentialRef !== undefined || input.body.byteLength !== 0 || Object.keys(input.extraHeaders ?? {}).length || input.attachments?.length || input.maxResponseBytes === undefined)) throw createPrologueError("MODEL_REQUEST_INVALID", "Image downloads require a completed model call and no credentials or request content.");
      if (method === "GET" && !download) throw createPrologueError("MODEL_REQUEST_INVALID", "GET is reserved for model image downloads.");
      const wanted = new URL(input.endpoint);
      const localNoAuth = allowance.loopback === true && isLoopbackHost(wanted.hostname) && input.credentialRef === undefined;
      if (download && (wanted.username || wanted.password || wanted.protocol !== "https:" && !(localNoAuth && wanted.origin === new URL(download.endpoint).origin) || isLoopbackHost(wanted.hostname) && wanted.origin !== new URL(download.endpoint).origin)) throw createPrologueError("NETWORK_TARGET_DENIED", "An image download needs public HTTPS or its original loopback model origin.");
      if (input.channel === "model" && input.authScheme === "none" && !download && !localNoAuth) {
        throw createPrologueError(
          "MODEL_NETWORK_FAILED",
          `Egress on the "${input.channel}" channel needs a credential.`,
        );
      }
      // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。
      const targetAllowance = download ? { ...allowance, loopback: localNoAuth && wanted.origin === new URL(download.endpoint).origin } : allowance;
      const target = checkNetworkTarget(input.endpoint, targetAllowance);
      /*
       * 名字过了闸还不够——**把它真的解析一遍，逐个地址核**。
       *
       * `evil.example.com` 是个公网名字，A 记录却可以指向
       * `169.254.169.254`。只看名字的话这一枪就打进元数据服务了。
       */
      await assertTargetResolves(target.url, targetAllowance, resolveHost);
      /*
       * **有几条通道必须带钥匙**，名单在 `CHANNELS_NEEDING_CREDENTIAL`。
       *
       * 写成名单而不是「除了 web 都要」：后者在加第三条通道时会**默认
       * 把它算进必须带钥匙那一类**，而新通道该不该带钥匙是要当场想清楚
       * 的事，不该由一个否定式替它决定。
       */
      if (input.credentialRef === undefined) {
        if (CHANNELS_NEEDING_CREDENTIAL.includes(input.channel) && !(input.authScheme === "none" && (download || localNoAuth))) {
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            `Egress on the "${input.channel}" channel needs a credential.`,
          );
        }
      } else if (!credentials.has(input.credentialRef.id)) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      // 出网前签发一次性许可；prepared call 只握许可 id。
      const useTokenId = `use-${nextToken}`;
      nextToken += 1;
      // 没钥匙的那一次也签一张许可——**派出栅栏对两种出网一视同仁**。
      useTokens.set(useTokenId, {
        credentialId: input.credentialRef?.id ?? "",
        // 值在这一刻抓住，之后的替换或删除都影响不到这一次。
        // 没钥匙的那一次是空串——下面派出时它走 `none`，一个头也不加。
        secret:
          input.credentialRef === undefined
            ? ""
            : (credentials.get(input.credentialRef.id) as { secret: string }).secret,
        expiresAtMs: readNodeClock().monotonicMs + USE_TOKEN_TTL_MS,
      });
      const id = `call-${nextCall}`;
      nextCall += 1;
      calls.set(id, {
        endpoint: target.url,
        credentialOrigin: target.origin,
        useTokenId,
        body: input.body,
        attachments: [...(input.attachments ?? [])],
        timeoutMs: input.timeoutMs,
        connectTimeoutMs: input.connectTimeoutMs ?? input.timeoutMs,
        idleTimeoutMs: input.idleTimeoutMs ?? input.timeoutMs,
        authScheme: input.authScheme,
        extraHeaders: { ...(input.extraHeaders ?? {}) },
        method,
        imageDownload: download !== undefined,
        ...(input.maxResponseBytes === undefined ? {} : { maxResponseBytes: input.maxResponseBytes }),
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
      });
      return { id };
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const record = calls.get(input.handle.id);
      if (record === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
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

      // 消费许可：取走（用过即废），再核过期。重放同一个 handle
      // 时表里已经没有它了，出网次数为零。
      const token = useTokens.get(record.useTokenId);
      useTokens.delete(record.useTokenId);
      if (token === undefined) {
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_SPENT",
          "This request's one-time credential permit was already used or never issued.",
        );
      }
      if (readNodeClock().monotonicMs > token.expiresAtMs) {
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_EXPIRED",
          "This request's one-time credential permit expired before dispatch.",
        );
      }
      // 用许可里那一份，不回表里再查——查到的可能已经被轮换过了。
      const secret = token.secret;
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
      const headers = new Headers(record.extraHeaders);
      /*
       * **JSON 是默认，不是强制。**
       *
       * 原来这一句无条件盖上去，于是一个 adapter 在 `extraHeaders` 里
       * 明写的类型会被**静默丢掉**——它以为自己声明了 multipart，发出
       * 去的仍然标着 JSON，而对方按标着的那个解。声明了等于什么也不做，
       * 是这套 SDK 一直在挡的那种。
       *
       * 现在只在没人说过的时候填。想发别的类型（改图那条路的
       * multipart）就自己在 `extraHeaders` 里写清楚。
       */
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
      if (record.authScheme === "x-api-key") {
        headers.set("x-api-key", secret);
      } else if (record.authScheme === "x-goog-api-key") {
        headers.set("x-goog-api-key", secret);
      } else if (record.authScheme === "bearer") {
        headers.set("authorization", `Bearer ${secret}`);
      }
      // `none`：**一个认证头都不加。**

      // 手动跟重定向。自动跟随会把认证头一路带过去——一个 302 就能
      // 把密钥送到别的主机，或把请求引到元数据地址。所以每一跳都
      // 重新过地址闸并核来源，第一跳干净不代表后面还干净。
      // 附件在这一刻才替进体里。和密钥同一条路子：**内容从头到尾
      // 没进过域代码**，也不在任何回执或事件里。
      const body = await spliceAttachments(record.body, record.attachments, intake);
      if (isCancelled()) {
        return "cancelled";
      }

      /*
       * **连接和空闲分开计时。**
       *
       * 连上那一段用 `connectTimeoutMs`；拿到响应之后换成「帧与帧之间」
       * 的空闲表，每收到一块就重置。一个总超时会在流还在正常吐字的时候
       * 把它掐掉，而这正是长回答最容易踩的。
       */
      const signal = AbortSignal.any([
        record.abort.signal,
        AbortSignal.timeout(record.connectTimeoutMs),
      ]);
      let target: CheckedTarget = { url: record.endpoint, origin: record.credentialOrigin };
      let response: Response | undefined;
      for (let hop = 0; ; hop += 1) {
        if (isCancelled()) {
          return "cancelled";
        }
        /*
         * **在 `fetch` 之前就翻成「派出了」。**
         *
         * 之后任何一种挂法——连接被拒、读到一半断线、进程被杀——都不该
         * 让引擎以为它没出去过。下面的 `catch` 只在能确定没上线时翻回来。
         */
        if (options.beforeNetworkDispatch || (record.channel === "model" && options.beforeModelDispatch)) {
          try {
            if (options.beforeNetworkDispatch) await awaitDispatchGuard(options.beforeNetworkDispatch(), signal);
            if (record.channel === "model" && options.beforeModelDispatch) await awaitDispatchGuard(options.beforeModelDispatch(), signal);
          } catch (error) {
            // 等到超时或被取消的，保留原来的意思；只有 App 说「不行」才算拒绝。
            if (isCancelled() || signal.aborted) throw error;
            setStatus("failed");
            throw dispatchDenied(error);
          }
        }
        if (isCancelled()) return "cancelled";
        record.dispatched = true;
        response = await outbound
          .send(target.url, {
            method: record.method,
            headers,
            ...(record.method === "GET" ? {} : { body }),
            signal,
          })
          .catch((error: unknown) => {
          if (isCancelled()) {
            return undefined;
          }
          const cause = (error as { cause?: { code?: unknown } }).cause;
          const code = typeof cause?.code === "string" ? cause.code : "";
          // Say which way it failed: "fetch failed" alone does not tell a refused connection from a dropped one.
          if (code && error instanceof Error && !error.message.includes(code)) error.message = `${error.message} (${code})`;
          if (NEVER_LEFT.has(code)) {
            // 名字没解出来、连接被拒——重发是安全的。
            record.dispatched = false;
            record.retryable = true;
          } else if (options.retryUnansweredModelCalls === true && record.channel === "model" && DROPPED_CONNECTION.has(code)) {
            // No response came back at all: sent again if the App chose so. It may have reached the provider, so it
            // stays "dispatched" (its usage is recorded as unknown), and only the retry policy bounds how often.
            record.retryable = true;
          }
          setStatus("failed");
          throw errorFromUnknown(error);
        });
        if (isCancelled() || response === undefined) {
          return "cancelled";
        }
        if (response.status < 300 || response.status >= 400) {
          break;
        }
        if (record.imageDownload) {
          await response.body?.cancel();
          throw createPrologueError("NETWORK_TARGET_DENIED", "Image downloads cannot follow redirects.");
        }
        if (hop >= MAX_REDIRECTS) {
          setStatus("failed");
          throw createPrologueError(
            "NETWORK_TARGET_DENIED",
            "The request kept redirecting past the hop limit.",
          );
        }
        const location = response.headers.get("location");
        if (location === null) {
          setStatus("failed");
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            "The provider returned a redirect without a target.",
          );
        }
        // 换来源就在这里失败，认证头不会送到新来源去。
        target = checkRedirectTarget(location, target, record.credentialOrigin, allowance);
        // 每一跳都重新解析并逐个核——否则第一跳干净、第二跳指进内网。
        await assertTargetResolves(target.url, allowance, resolveHost);
      }
      const declaredLength = Number(response.headers.get("content-length"));
      if (record.maxResponseBytes !== undefined && declaredLength > record.maxResponseBytes) {
        await response.body?.cancel();
        setStatus("failed");
        throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
      }
      if (!response.ok) {
        // 只认对方自己说的。400 这类是请求本身不对，重发一百次也一样。
        record.retryable = PROVIDER_SAYS_RETRY.has(response.status);
        record.retryAfterMs = record.retryable
          ? parseRetryAfter(response.headers.get("retry-after"), readNodeClock().wallTimeMs)
          : undefined;
        if (input.onResponse !== undefined) {
          emitResponse(readResponseInfo(response, record.channel === "mcp"));
        } else {
          setStatus("failed");
          throw createPrologueError(
            "MODEL_HTTP_ERROR",
            `The model provider rejected the request (${response.status}).`, { status: response.status },
          );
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
      /*
       * 空闲表：每收到一块就重置。**停了才算挂了**——收得慢不算。
       */
      let idle: NodeJS.Timeout | undefined;
      const armIdle = (): void => {
        if (idle !== undefined) {
          clearTimeout(idle);
        }
        idle = setTimeout(() => {
          record.abort.abort(
            createPrologueError(
              "MODEL_NETWORK_FAILED",
              `The model stream went quiet for more than ${record.idleTimeoutMs}ms.`,
            ),
          );
        }, record.idleTimeoutMs);
        // 这个定时器不该把进程钉住不退出。
        idle.unref?.();
      };
      try {
        armIdle();
        let receivedBytes = 0;
        for await (const chunk of response.body) {
          receivedBytes += chunk.byteLength;
          if (record.maxResponseBytes !== undefined && receivedBytes > record.maxResponseBytes) throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
          if (isCancelled()) {
            return "cancelled";
          }
          armIdle();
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
        throw errorFromUnknown(error);
      } finally {
        if (idle !== undefined) {
          clearTimeout(idle);
        }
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
    },
    async cancelModelNetwork(handle): Promise<void> {
      const record = calls.get(handle.id);
      if (record === undefined) {
        return;
      }
      record.status = "cancelled";
      if (record.abort.signal.aborted) {
        return;
      }
      try {
        record.abort.abort();
      } catch {
        // 已经停了。取消本身不得再抛给调用方。
      }
    },
    async inspectModelNetwork(handle): Promise<ModelNetworkInspect> {
      const record = calls.get(handle.id);
      if (record === undefined) {
        // 连这次调用都不认得，就更说不出它有没有出去过。按不许重发算。
        return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
      }
      return {
        status: record.status,
        dispatched: record.dispatched,
        retryable: record.retryable,
        retryAfterMs: record.retryAfterMs,
      };
    },

    /*
     * 派出栅栏**落盘**。
     *
     * 放在内存里的话，崩溃之后 JavaScript 只知道「我准备过」，答不出
     * 字节有没有真的上路——而那正是这一册要答的那个问题。
     */
    async openDispatch(input): Promise<DispatchPermit> {
      const held = await readDispatch(input.fingerprint);
      if (held !== undefined) {
        // 栅栏：同一指纹第二次来就拒，不管上一次是成了还是未知。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          `That effect fingerprint already passed the dispatch fence (${held.state}).`,
        );
      }
      const permit: DispatchPermit = {
        id: `dispatch-${nextDispatch++}`,
        fingerprint: input.fingerprint,
        expiresAtMs: CLOCK().monotonicMs + input.ttlMs,
      };
      await writeDispatch(input.fingerprint, {
        state: "unknown",
        permitId: permit.id,
        policyReceipt: input.policyReceipt,
        expiresAtMs: permit.expiresAtMs,
        receiptId: undefined,
        ok: undefined,
      });
      return permit;
    },

    async closeDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.permit.fingerprint);
      if (held === undefined || held.permitId !== input.permit.id || held.state !== "unknown") {
        /*
         * **一次性：用掉就没了。**
         *
         * `state !== "unknown"` 意味着这一笔已经收过口了。不拦的话，
         * 同一张许可能把一笔已经记成成功的改成失败——那不是「最多
         * 一次」，那是让回执可以被改写。
         */
        throw createPrologueError("CREDENTIAL_USE_TOKEN_SPENT", "That dispatch permit is not open.");
      }
      if (CLOCK().monotonicMs > held.expiresAtMs) {
        throw createPrologueError("CREDENTIAL_USE_TOKEN_EXPIRED", "That dispatch permit expired.");
      }
      const receiptId = `receipt-${nextDispatch++}`;
      await writeDispatch(input.permit.fingerprint, {
        ...held,
        state: "dispatched",
        receiptId,
        ok: input.ok,
      });
      return { fingerprint: input.permit.fingerprint, state: "dispatched", receiptId, ok: input.ok };
    },

    async inspectDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.fingerprint);
      if (held === undefined) {
        // 没有这一笔的记录 —— **确定没上路**。
        return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
      }
      return {
        fingerprint: input.fingerprint,
        state: held.state,
        receiptId: held.receiptId,
        ok: held.ok,
      };
    },

    async settleDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.fingerprint);
      if (held === undefined) {
        return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
      }
      if (held.state !== "unknown") {
        // 已经收过口了，不重收。
        return { fingerprint: input.fingerprint, state: held.state, receiptId: held.receiptId, ok: held.ok };
      }
      /*
       * **只有两种证明收得了口。**
       *
       * 回执要真的是这一笔的；「已知没发生」要给出理由。别的都无效，
       * 无效就还是 `unknown`——继续对账，不许自动重做。
       */
      if (input.proof.kind === "host-receipt") {
        if (held.receiptId === undefined || held.receiptId !== input.proof.receiptId) {
          return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
        }
        await writeDispatch(input.fingerprint, { ...held, state: "dispatched" });
        return { fingerprint: input.fingerprint, state: "dispatched", receiptId: held.receiptId, ok: held.ok };
      }
      if (input.proof.why.trim().length < 1) {
        return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
      }
      await writeDispatch(input.fingerprint, { ...held, state: "not-dispatched", ok: false });
      return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: false };
    },
    async authorizeRoot(input) {
      return workspace.authorize(input.path);
    },
    async listDir(input) {
      return workspace.list(input.rootRef, input.path);
    },
    async searchFiles(input) {
      return workspace.search(input.rootRef, input.query, input.path);
    },
    async readFile(input) {
      return workspace.read(input.rootRef, input.path, input.maxBytes);
    },
    async readBytes(input) {
      return workspace.readBytes(input.rootRef, input.path, input.offset, input.length);
    },
    async startBackgroundCommand(request) {
      // **放后台不降低门槛**：档位照样每次核。
      assertPostureAllows("command");
      return mutation.startBackground(request);
    },
    async readBackgroundOutput(input) {
      return mutation.readBackground(input.commandId, input.cursor);
    },
    async waitBackgroundCommand(commandId) {
      return mutation.waitBackground(commandId);
    },
    async acquireLease(input) {
      return leases.acquire(input.resource, input.ttlMs);
    },
    async waitLease(input) {
      return leases.wait(input.resource, input.ttlMs, input.timeoutMs, input.signal);
    },
    async renewLease(input) {
      return leases.renew(input.leaseId, input.ttlMs);
    },
    async releaseLease(leaseId) {
      return leases.release(leaseId);
    },
    async listLeases() {
      return leases.list();
    },
    async openLog(input) {
      return openNodeLog({ directory: join(storageRoot, "logs"), name: input.name });
    },
    async watchWorkspace(input) {
      // 忽略规则在**域那一侧**过：Host 不认识规则，它只报「盘上什么
      // 变了」。Host 替域层挑该不该报，规则就成了两处各一份。
      return watchRoot({
        absolute: workspace.absolutePathOf(input.rootRef),
        onChange: input.onChange,
      });
    },
    async openInteractive(request) {
      // **和命令同一道门**：交互进程最容易变成一个不过门的通用执行器。
      assertPostureAllows("command");
      return mutation.openInteractive(request);
    },
    async writeInteractive(input) {
      // 往 stdin 写**也是一次副作用**，不能因为进程已经开着就免检。
      assertPostureAllows("command");
      return mutation.writeInteractive(input.sessionId, input.text);
    },
    async readInteractive(input) {
      return mutation.readBackground(input.sessionId, input.cursor);
    },
    async closeInteractive(sessionId) {
      return mutation.closeInteractive(sessionId);
    },
    async cancelCommand(commandId) {
      return mutation.cancelCommand(commandId);
    },
    async listCheckpoints(input) {
      return mutation.listCheckpoints(input.rootRef.id, input.sessionId);
    },
    async previewRewind(input) {
      return mutation.previewRewind(input.rootRef.id, input.checkpointId, {
        ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
        ...(input.includeContents === undefined ? {} : { includeContents: input.includeContents }),
        ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
      });
    },
    async changePath(input) {
      // 删和挪都是写。**每一次都再核一遍档位**，和补丁一个待遇。
      assertPostureAllows("write");
      return mutation.changePath(input);
    },
    async applyPatch(proposal) {
      // **每一次都再核一遍**。JS 侧的档位是它自己的账，Host 有自己的。
      assertPostureAllows("write");
      return mutation.applyPatch(proposal);
    },
    async rewindToCheckpoint(input) {
      // 回退也是一次写。
      assertPostureAllows("write");
      return mutation.rewindToCheckpoint(input);
    },
    async runCommand(request) {
      assertPostureAllows("command");
      return mutation.runCommand(request);
    },
    // 字节走 Host 的句柄到句柄搬运，域代码拿不到整份。
    intake,
  };
}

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

async function awaitDispatchGuard(work: void | Promise<void>, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try { await Promise.race([work, new Promise<never>((_resolve, reject) => { abort = () => reject(signal.reason); signal.addEventListener("abort", abort, { once: true }); })]); }
  finally { if (abort) signal.removeEventListener("abort", abort); }
  signal.throwIfAborted();
}
