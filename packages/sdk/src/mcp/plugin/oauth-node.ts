import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import {
  armBoundedTimeout,
  createPrologueError,
  isPrologueError,
  redactPublicText,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  assertResolvedAddressesArePublic,
  checkNetworkTarget,
  isLoopbackHost,
  isNamedHost,
  type ModelNetworkPort,
} from "../../host/core/index.js";
import { assertLoopbackRedirect, type McpAuthPort } from "../core/index.js";
import { postOAuthFormViaHost } from "./http.js";

/**
 * OAuth 登录在 Node 这一侧的真实现。
 *
 * **明文从头到尾不进域代码。** 换令牌那一记 HTTP 在这里发、回来的
 * 令牌在这里直接递进凭证入口——`mcp/core/auth` 拿到的只有一个引用。
 * 让这一层回一个字符串会好写得多，也正是「只进不出」要挡的那件事。
 *
 * 这一层住在 `plugin/`：它 import `node:http` 和 `node:crypto`，
 * 而域代码不该把 Node 内建模块带进 WebView 那份包里。
 */

/** 这一层要 Host 的哪两件事。**只要凭证那两个方法。** */
export interface McpOAuthCredentialPort {
  writeCredential(input: {
    readonly label: string;
    readonly secret: { plaintext: Uint8Array };
  }): Promise<{ readonly ref: ExactRef<"credential">; readonly version: number }>;
  replaceCredential(input: {
    readonly ref: ExactRef<"credential">;
    readonly secret: { plaintext: Uint8Array };
    readonly expectedVersion?: number;
  }): Promise<{ readonly ref: ExactRef<"credential">; readonly version: number }>;
  deleteCredential(input: {
    readonly ref: ExactRef<"credential">;
  }): Promise<{ readonly ref: ExactRef<"credential">; readonly destroyed: true }>;
}

/** 随机串。**32 字节**——短了上面那两条防护会悄悄失效。 */
export function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Base64Url(text: string): string {
  return createHash("sha256").update(text).digest("base64url");
}

/** 回调页面。**不回显任何参数**——回显等于把授权码写进浏览器历史。 */
const DONE_PAGE = "<!doctype html><title>Done</title><p>You can close this window.";

/**
 * 起一个只活这一次的回环回调，**先起好再交出真实地址**。
 *
 * **只绑回环地址。** 绑 `0.0.0.0` 的话，同一个网段上的任何人都能往这
 * 个端口投一个授权码——而我们会拿它去换令牌。端口写 `0`（或不写）就由系统挑，
 * 交回去的 `redirectUri` 带的是真在听的那一个。
 */
async function listenLoopbackCallback(input: {
  readonly redirectUri: string;
  readonly timeoutMs: number;
}): Promise<{
  readonly redirectUri: string;
  readonly callback: Promise<Readonly<Record<string, string | undefined>>>;
  close(): Promise<void>;
}> {
  const url = assertLoopbackRedirect(input.redirectUri);
  if (url.protocol !== "http:") {
    throw createPrologueError("MCP_AUTH_REDIRECT_DENIED", "The Node callback listener supports HTTP loopback only. No listener was opened.");
  }
  const port = url.port === "" ? 0 : Number(url.port);
  const host = url.hostname === "localhost" ? "127.0.0.1" : url.hostname.replace(/^\[|\]$/g, "");

  let settled = false;
  let disarmTimer: (() => void) | undefined;
  let resolveCallback!: (query: Readonly<Record<string, string | undefined>>) => void;
  let rejectCallback!: (error: unknown) => void;
  const callback = new Promise<Readonly<Record<string, string | undefined>>>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = createServer((request, response) => {
    // The socket binds to an unbracketed IPv6 address. The URL must retain its brackets.
    let here: URL;
    try {
      here = new URL(request.url ?? "/", url);
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (here.origin !== url.origin || here.pathname !== url.pathname) {
      response.writeHead(404).end();
      return;
    }
    const query: Record<string, string | undefined> = {};
    for (const [key, value] of here.searchParams) {
      query[key] = value;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(DONE_PAGE);
    finish(() => resolveCallback(Object.freeze(query)));
  });

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= new Promise<void>((resolve) => {
      server.close(() => resolve());
      // 浏览器那一侧的长连接不留着拖住关端口：答完的那条已经空闲了。
      server.closeIdleConnections();
    });
    return closing;
  };

  /** **只活这一次**：接到一笔就关，不留着等第二笔。 */
  function finish(then: () => void): void {
    if (settled) {
      return;
    }
    settled = true;
    disarmTimer?.();
    void close().then(then);
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  server.on("error", (error) => finish(() => rejectCallback(error)));

  disarmTimer = armBoundedTimeout(input.timeoutMs, () => {
    /*
     * **超时算失败。**
     *
     * 一个一直等着的回调端口是一个一直开着的口子：这台机器上任何
     * 别的程序都可以往它投一个授权码。
     */
    finish(() =>
      rejectCallback(
        createPrologueError(
          "MCP_AUTH_FAILED",
          `No callback arrived within ${input.timeoutMs}ms; the port is closed and nothing was exchanged.`,
        ),
      ),
    );
  });

  const address = server.address();
  if (typeof address === "object" && address !== null) {
    url.port = String(address.port);
  }
  return {
    redirectUri: url.toString(),
    callback,
    close: () => {
      finish(() =>
        rejectCallback(
          createPrologueError("MCP_AUTH_FAILED", "The callback port was closed before a callback arrived; nothing was exchanged."),
        ),
      );
      return close();
    },
  };
}

/** 令牌端点回来那一份。**这个对象一造出来就在这一层里待着。** */
interface TokenReply {
  readonly access_token?: unknown;
  readonly refresh_token?: unknown;
  readonly expires_in?: unknown;
  readonly error?: unknown;
  readonly error_description?: unknown;
}

/** 令牌端点一次请求最多等多久，`createNodeMcpAuthPort` 的 `requestTimeoutMs` 可改。 */
const DEFAULT_TOKEN_REQUEST_TIMEOUT_MS = 30_000;

/** 令牌端点 JSON 响应体上界（`L5` 防 OOM）：真实 OAuth 响应远小于 256 KiB。 */
const MAX_TOKEN_RESPONSE_BYTES = 256 * 1024;

type OAuthHostResolver = (hostname: string) => Promise<readonly string[]>;

const defaultResolveHost: OAuthHostResolver = async (hostname) => {
  const resolved = await lookup(hostname, { all: true, verbatim: true });
  return resolved.map((one) => one.address);
};

function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) || 4 }));
  return (_hostname, options, callback) => {
    if (typeof options === "object" && options !== null && options.all === true) {
      callback(null, entries);
      return;
    }
    const wantedFamily =
      typeof options === "number"
        ? options
        : typeof options === "object" && options !== null
          ? options.family
          : undefined;
    const match =
      (wantedFamily === 4 || wantedFamily === 6
        ? entries.find((one) => one.family === wantedFamily)
        : undefined) ?? entries[0]!;
    callback(null, match.address, match.family);
  };
}

function resolveWithSignal(
  resolveHost: OAuthHostResolver,
  hostname: string,
  signal: AbortSignal,
): Promise<readonly string[]> {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    resolveHost(hostname).then(
      (addresses) => {
        signal.removeEventListener("abort", onAbort);
        resolve(addresses);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export interface PostOAuthFormOptions {
  /** 可选 Host 网络口：经 `channel: "mcp"`、`authScheme: "none"` 发送，继承企业代理、CA 与 `allowedPrivateHosts`。 */
  readonly host?: ModelNetworkPort;
  /** 允许访问的企业/局域网私网主机名（或 `host:port`），与 Host 的 `allowedPrivateHosts` 同口径；云元数据 IP 永不放行。 */
  readonly allowedPrivateHosts?: readonly string[];
  /** 是否允许回环地址（默认未指定时允许字面回环地址；显式 `false` 时拒绝未在 `allowedPrivateHosts` 点名的回环）。 */
  readonly loopback?: boolean;
}

async function assertTokenEndpointSafe(
  endpoint: string,
  signal: AbortSignal,
  resolveHost: OAuthHostResolver,
  options: PostOAuthFormOptions = {},
): Promise<{
  readonly url: URL;
  readonly bareHost: string;
  readonly resolvedAddresses: readonly string[] | undefined;
}> {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
  }
  const privateHosts = options.allowedPrivateHosts ?? [];
  const urlIsLoopback = isLoopbackHost(parsed.hostname);
  // 与 Host 同口径：硬拦云元数据（169.254.169.254 等）、未授权私网、危险 scheme、嵌入式凭据；
  // 尊重显式 `allowedPrivateHosts` 与 `loopback: false`，且绝不向非回环名放通回环 DNS 解析。
  const effectiveLoopback = options.loopback === undefined ? urlIsLoopback : options.loopback;
  const checked = checkNetworkTarget(endpoint, { loopback: effectiveLoopback }, privateHosts);
  const url = new URL(checked.url);
  const bareHost =
    url.hostname.startsWith("[") && url.hostname.endsWith("]")
      ? url.hostname.slice(1, -1)
      : url.hostname;
  if (isIP(bareHost) !== 0) {
    return { url, bareHost, resolvedAddresses: undefined };
  }
  let addresses: readonly string[];
  try {
    addresses = await resolveWithSignal(resolveHost, bareHost, signal);
  } catch {
    if (signal.aborted) {
      throw new Error("aborted");
    }
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      "The token endpoint could not be reached; nothing was stored.",
    );
  }
  const effectivePort = url.port !== "" ? url.port : url.protocol === "https:" ? "443" : "80";
  assertResolvedAddressesArePublic(
    url.hostname,
    addresses,
    { loopback: effectiveLoopback && urlIsLoopback },
    url.protocol === "http:",
    privateHosts,
    effectivePort,
  );
  return { url, bareHost, resolvedAddresses: addresses };
}

function readBoundedIncoming(
  res: IncomingMessage,
  maxBytes: number,
  signal: AbortSignal,
  settle: (outcome: { readonly ok: true; readonly status: number; readonly bodyText: string } | { readonly ok: false; readonly error: unknown }) => void,
): void {
  const status = res.statusCode ?? 0;
  /*
   * **不跟重定向。** 307 / 308 会把同一份表单（授权码、校验串、刷新令牌、client secret）
   * 原样重发到另一个地址；令牌端点要换地方得由 App 改配置，不由对方一个跳转说了算。
   */
  if (status >= 300 && status < 400) {
    settle({
      ok: false,
      error: createPrologueError(
        "MCP_AUTH_FAILED",
        "The token endpoint redirected; redirects are not followed and nothing was stored.",
      ),
    });
    res.resume();
    res.destroy();
    return;
  }
  const declaredRaw = res.headers["content-length"];
  const declared = Array.isArray(declaredRaw) ? declaredRaw[0] : declaredRaw;
  if (declared !== undefined) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      settle({
        ok: false,
        error: createPrologueError(
          "MCP_AUTH_FAILED",
          `The token endpoint response exceeded ${maxBytes} bytes; nothing was stored.`,
        ),
      });
      res.resume();
      res.destroy();
      return;
    }
  }
  const chunks: Buffer[] = [];
  let total = 0;
  let finished = false;
  const finish = (outcome: { readonly ok: true; readonly status: number; readonly bodyText: string } | { readonly ok: false; readonly error: unknown }): void => {
    if (finished) return;
    finished = true;
    signal.removeEventListener("abort", onAbort);
    settle(outcome);
  };
  const onAbort = (): void => {
    finish({ ok: false, error: new Error("aborted") });
    res.destroy();
  };
  if (signal.aborted) {
    onAbort();
    return;
  }
  signal.addEventListener("abort", onAbort, { once: true });
  res.on("data", (chunk: Buffer | string) => {
    if (finished) return;
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += buf.byteLength;
    if (total > maxBytes) {
      finish({
        ok: false,
        error: createPrologueError(
          "MCP_AUTH_FAILED",
          `The token endpoint response exceeded ${maxBytes} bytes; nothing was stored.`,
        ),
      });
      res.destroy();
      return;
    }
    chunks.push(buf);
  });
  res.once("end", () => {
    finish({ ok: true, status, bodyText: Buffer.concat(chunks, total).toString("utf8") });
  });
  res.once("error", (error) => finish({ ok: false, error }));
  res.once("aborted", () => finish({ ok: false, error: new Error("response aborted") }));
}

function sendPinnedPost(
  target: {
    readonly url: URL;
    readonly bareHost: string;
    readonly resolvedAddresses: readonly string[] | undefined;
  },
  bodyBytes: Uint8Array,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ readonly status: number; readonly bodyText: string }> {
  const secure = target.url.protocol === "https:";
  const port = target.url.port.length > 0 ? Number(target.url.port) : secure ? 443 : 80;
  const path = `${target.url.pathname}${target.url.search}`;
  const customLookup =
    target.resolvedAddresses !== undefined && target.resolvedAddresses.length > 0
      ? pinnedLookup(target.resolvedAddresses)
      : undefined;
  const headers: Record<string, string> = {
    host: target.url.host,
    "content-type": "application/x-www-form-urlencoded",
    accept: "application/json",
    "content-length": String(bodyBytes.byteLength),
    connection: "close",
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (cb: () => void): void => {
      if (settled) return;
      settled = true;
      cb();
    };
    const onResponse = (res: IncomingMessage): void => {
      readBoundedIncoming(res, maxBytes, signal, (outcome) => {
        if (outcome.ok) done(() => resolve({ status: outcome.status, bodyText: outcome.bodyText }));
        else done(() => reject(outcome.error));
      });
    };
    const options = {
      hostname: target.bareHost,
      port,
      method: "POST",
      path,
      headers,
      agent: false,
      signal,
      ...(customLookup === undefined ? {} : { lookup: customLookup }),
    };
    const req = secure ? httpsRequest(options, onResponse) : httpRequest(options, onResponse);
    req.once("error", (error) => done(() => reject(error)));
    req.end(bodyBytes);
  });
}

/** 内部导出给测试桩验证 DNS 钉选与超时覆盖（不从 `node.ts` 公开转出）。 */
export async function postOAuthForm(
  endpoint: string,
  form: Readonly<Record<string, string>>,
  timeoutMs: number,
  resolveHost: OAuthHostResolver = defaultResolveHost,
  options: PostOAuthFormOptions = {},
): Promise<TokenReply> {
  let status: number;
  let bodyText: string;
  if (options.host !== undefined) {
    let parsed: URL;
    try {
      parsed = new URL(endpoint);
    } catch {
      throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
    }
    const named = isNamedHost(endpoint, options.allowedPrivateHosts ?? []);
    const loopbackName = isLoopbackHost(parsed.hostname);
    if (loopbackName && options.loopback === false && !named) {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        "Loopback token endpoints are not allowed by this OAuth configuration.",
      );
    }
    const bodyBytes = new TextEncoder().encode(new URLSearchParams(form).toString());
    const reply = await postOAuthFormViaHost(options.host, {
      endpoint,
      body: bodyBytes,
      timeoutMs,
      maxResponseBytes: MAX_TOKEN_RESPONSE_BYTES,
      addressPolicy: {
        loopback: loopbackName && (options.loopback !== false || named),
        privateNetwork: options.allowedPrivateHosts === undefined || named,
      },
    });
    status = reply.status;
    bodyText = reply.bodyText;
  } else {
    const controller = new AbortController();
    let timedOut = false;
    // 超时守卫覆盖 DNS 解析 + TCP/TLS 连接 + 响应体读取全流程，防止 DNS 挂起绕过 requestTimeoutMs。
    const disarm = armBoundedTimeout(timeoutMs, () => {
      timedOut = true;
      controller.abort();
    });
    try {
      const safeTarget = await assertTokenEndpointSafe(endpoint, controller.signal, resolveHost, options);
      const bodyBytes = Buffer.from(new URLSearchParams(form).toString(), "utf8");
      const reply = await sendPinnedPost(safeTarget, bodyBytes, MAX_TOKEN_RESPONSE_BYTES, controller.signal);
      status = reply.status;
      bodyText = reply.bodyText;
    } catch (error) {
      if (isPrologueError(error)) throw error;
      // 不回显表单：里面有授权码、校验串，可能还有 client secret。
      throw createPrologueError(
        "MCP_AUTH_FAILED",
        timedOut
          ? `The token endpoint did not answer within ${timeoutMs}ms; nothing was stored.`
          : "The token endpoint could not be reached; nothing was stored.",
      );
    } finally {
      disarm();
    }
  }
  let parsed: TokenReply;
  try {
    const raw: unknown = JSON.parse(bodyText);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("not an object");
    }
    parsed = raw as TokenReply;
  } catch {
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      `The token endpoint answered ${status} with something that is not JSON.`,
    );
  }
  if (typeof parsed.error === "string") {
    const safeError = redactPublicText(parsed.error).slice(0, 120);
    const safeDesc =
      typeof parsed.error_description === "string"
        ? redactPublicText(parsed.error_description).slice(0, 300)
        : undefined;
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      `The token endpoint refused: ${safeError}${safeDesc === undefined ? "" : ` — ${safeDesc}`}`,
    );
  }
  if (typeof parsed.access_token !== "string" || parsed.access_token.length === 0) {
    // **没有令牌就是失败**，不是「拿到一把空钥匙」。
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      `The token endpoint answered ${status} without an access token.`,
    );
  }
  return parsed;
}

const postForm = (
  endpoint: string,
  form: Readonly<Record<string, string>>,
  timeoutMs: number,
  options: PostOAuthFormOptions,
): Promise<TokenReply> => postOAuthForm(endpoint, form, timeoutMs, defaultResolveHost, options);

/**
 * 令牌写进凭证入口，**明文当场清零**。
 *
 * 那串字节在这个函数里活了两行：编码进来、递给 Host、清零。它不返回，
 * 也不落进任何一个能被别处读到的地方。
 *
 * 清零看着像和 Host 那边重复了（`writeCredential` 自己也 `zeroize`
 * 同一个缓冲区），但**它盖的是另一段**：Host 在取字节之前还会校验
 * 标签，那一步抛出来的话，`takeSecretBytes` 根本没跑过，于是那串明文
 * 会留在我们手里这个缓冲区里。这个 `finally` 收的就是那一种。
 */
async function stow(
  credentials: McpOAuthCredentialPort,
  /**
   * 现在几点。**走 Port,不直取系统时钟。**
   *
   * 过期时刻要能被拨快——一个直取墙上时钟的实现，「令牌过期之后会
   * 怎样」只能靠等。
   */
  now: () => number,
  reply: TokenReply,
  where:
    | { readonly kind: "new"; readonly label: string }
    | { readonly kind: "replace"; readonly ref: ExactRef<"credential"> },
): Promise<{ readonly ref: ExactRef<"credential">; readonly expiresAtMs: number | undefined }> {
  const bytes = new TextEncoder().encode(reply.access_token as string);
  try {
    const written =
      where.kind === "new"
        ? await credentials.writeCredential({ label: where.label, secret: { plaintext: bytes } })
        : await credentials.replaceCredential({ ref: where.ref, secret: { plaintext: bytes } });
    const seconds = typeof reply.expires_in === "number" ? reply.expires_in : undefined;
    return {
      ref: written.ref,
      expiresAtMs: seconds === undefined ? undefined : now() + seconds * 1000,
    };
  } finally {
    bytes.fill(0);
  }
}

/** Node OAuth 口可调的那几样。 */
export interface NodeMcpAuthOptions {
  /** 令牌端点一次请求最多等多久。默认 30 秒。 */
  readonly requestTimeoutMs?: number;
  /**
   * 机密客户端的 `client_secret`（按令牌端点与 client id 取，没有就不带）。
   *
   * 它只活在这一层的闭包里、只进令牌端点那一记表单，不进任何返回值、事件或错误。
   */
  readonly clientSecretOf?: (client: { readonly tokenEndpoint: string; readonly clientId: string }) => string | undefined;
  /**
   * 可选 Host 网络口：将 OAuth 令牌请求经 Host 的 `mcp` 通道（`authScheme: "none"`、无重定向）派出，
   * 自动继承企业代理、自签 CA 与 `allowedPrivateHosts` 配置。
   */
  readonly host?: ModelNetworkPort;
  /** 允许的局域网主机名或 `host:port`。传 Host 时，省略则沿用其名单；显式名单只可收窄，云元数据始终拒绝。 */
  readonly allowedPrivateHosts?: readonly string[];
  /** 是否允许回环令牌端点；设为 `false` 时拒绝未在 `allowedPrivateHosts` 显式点名的回环地址。 */
  readonly loopback?: boolean;
}

/**
 * 造一个真的 OAuth 口。
 *
 * `refreshTokens` 是这一层自己记的**刷新令牌**表——它和访问令牌一样
 * 不该出这一层，所以它不进 `McpAuthPort` 的任何一个返回值。
 */
export function createNodeMcpAuthPort(
  credentials: McpOAuthCredentialPort,
  /** 现在几点。**装配根把 Host 时钟接进来**——这一层不摸墙上时钟。 */
  now: () => number,
  options: NodeMcpAuthOptions = {},
): McpAuthPort {
  const refreshTokens = new Map<string, string>();
  const timeoutMs = options.requestTimeoutMs ?? DEFAULT_TOKEN_REQUEST_TIMEOUT_MS;
  const networkOptions: PostOAuthFormOptions = {
    ...(options.host === undefined ? {} : { host: options.host }),
    ...(options.allowedPrivateHosts === undefined ? {} : { allowedPrivateHosts: options.allowedPrivateHosts }),
    ...(options.loopback === undefined ? {} : { loopback: options.loopback }),
  };
  const withSecret = (
    tokenEndpoint: string,
    clientId: string,
    form: Readonly<Record<string, string>>,
  ): Readonly<Record<string, string>> => {
    const secret = options.clientSecretOf?.({ tokenEndpoint, clientId });
    return secret === undefined || secret.length === 0 ? form : { ...form, client_secret: secret };
  };

  return {
    listenLoopbackCallback,
    randomToken,
    sha256Base64Url,

    async exchangeToken({ tokenEndpoint, clientId, code, codeVerifier, redirectUri, label }) {
      const reply = await postForm(tokenEndpoint, withSecret(tokenEndpoint, clientId, {
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }), timeoutMs, networkOptions);
      const written = await stow(credentials, now, reply, { kind: "new", label });
      if (typeof reply.refresh_token === "string") {
        refreshTokens.set(written.ref.id, reply.refresh_token);
      }
      return written;
    },

    async refreshToken({ tokenEndpoint, clientId, ref }) {
      const token = refreshTokens.get(ref.id);
      if (token === undefined) {
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          "That connection has no refresh token; the person has to authorize it again.",
        );
      }
      const reply = await postForm(tokenEndpoint, withSecret(tokenEndpoint, clientId, {
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: token,
      }), timeoutMs, networkOptions);
      // **按引用换掉同一把**，不是再写一把新的。
      const written = await stow(credentials, now, reply, { kind: "replace", ref });
      if (typeof reply.refresh_token === "string") {
        // 轮换过的刷新令牌要顶掉旧的：旧那张多半已经作废了。
        refreshTokens.set(written.ref.id, reply.refresh_token);
      }
      return written;
    },

    async destroy(ref) {
      const proof = await credentials.deleteCredential({ ref });
      // **刷新令牌一起没。** 留着它等于登出之后还能换一张新的访问令牌。
      refreshTokens.delete(ref.id);
      return { destroyed: proof.destroyed };
    },
  };
}
