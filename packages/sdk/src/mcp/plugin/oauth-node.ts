import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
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
} from "../../host/core/index.js";
import type { McpAuthPort } from "../core/index.js";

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
  const url = new URL(input.redirectUri);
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
    const here = new URL(request.url ?? "/", `http://${host}`);
    if (here.pathname !== url.pathname) {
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

async function assertTokenEndpointSafe(endpoint: string): Promise<string> {
  // 与 Host 同口径：拦截云元数据（169.254.169.254 / 100.100.100.200 / fd00:ec2::254）、私网、危险 scheme、嵌入式凭据；
  // 放行公网 HTTPS 与本机回环（本地 OAuth 服务与测试桩）。
  const checked = checkNetworkTarget(endpoint, { loopback: true });
  const url = new URL(checked.url);
  const bare = url.hostname.startsWith("[") && url.hostname.endsWith("]") ? url.hostname.slice(1, -1) : url.hostname;
  const literal = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare) || bare.includes(":");
  if (!literal) {
    let resolved: readonly { readonly address: string }[];
    try {
      resolved = await lookup(bare, { all: true, verbatim: true });
    } catch {
      throw createPrologueError(
        "MCP_AUTH_FAILED",
        "The token endpoint could not be reached; nothing was stored.",
      );
    }
    assertResolvedAddressesArePublic(
      url.hostname,
      resolved.map((one) => one.address),
      { loopback: isLoopbackHost(url.hostname) },
      url.protocol === "http:",
    );
  }
  return checked.url;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw createPrologueError(
        "MCP_AUTH_FAILED",
        `The token endpoint response exceeded ${maxBytes} bytes; nothing was stored.`,
      );
    }
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw createPrologueError(
        "MCP_AUTH_FAILED",
        `The token endpoint response exceeded ${maxBytes} bytes; nothing was stored.`,
      );
    }
    return new TextDecoder().decode(buffer);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          `The token endpoint response exceeded ${maxBytes} bytes; nothing was stored.`,
        );
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function postForm(
  endpoint: string,
  form: Readonly<Record<string, string>>,
  timeoutMs: number,
): Promise<TokenReply> {
  const safeEndpoint = await assertTokenEndpointSafe(endpoint);
  const controller = new AbortController();
  let timedOut = false;
  const disarm = armBoundedTimeout(timeoutMs, () => {
    timedOut = true;
    controller.abort();
  });
  let response: Response;
  let bodyText: string;
  try {
    response = await fetch(safeEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams(form).toString(),
      /*
       * **不跟重定向。** 307 / 308 会把同一份表单（授权码、校验串、刷新令牌、client secret）
       * 原样重发到另一个地址；令牌端点要换地方得由 App 改配置，不由对方一个跳转说了算。
       */
      redirect: "error",
      signal: controller.signal,
    });
    bodyText = await readBoundedText(response, MAX_TOKEN_RESPONSE_BYTES);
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
      `The token endpoint answered ${response.status} with something that is not JSON.`,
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
      `The token endpoint answered ${response.status} without an access token.`,
    );
  }
  return parsed;
}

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
      }), timeoutMs);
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
      }), timeoutMs);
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
