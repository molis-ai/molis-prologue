import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import {
  armBoundedTimeout,
  createPrologueError,
  redactPublicText,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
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

type Tokens = { readonly access: string; readonly refresh?: string };
interface Client { readonly tokenEndpoint: string; readonly clientId: string; }
type Ref = ExactRef<"credential">;

/** Host-private capability. The public Node entry supplies it from the same Host instance. */
interface CredentialPairs {
  prepare(label: string, previous?: Ref): Promise<(pair: Client & Tokens) => Promise<Ref>>;
  rotate(ref: Ref, input: Client & { readonly connectionId?: string },
    request: (token: string, refused: () => void) => Promise<Tokens>): Promise<void>;
  destroy(ref: Ref): Promise<void>;
}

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
    response.writeHead(200, { connection: "close", "content-type": "text/html; charset=utf-8" }).end(DONE_PAGE);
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

/** 这次登录对地址的收窄；Host 自己的通道与地址规则始终另外生效。 */
type TokenEndpointLimits = Pick<NodeMcpAuthOptions, "allowedPrivateHosts" | "loopback">;

/** 内部导出给测试桩验证 DNS 钉选与超时覆盖（不从 `node.ts` 公开转出）。 */
export async function postOAuthForm(
  host: ModelNetworkPort,
  endpoint: string,
  form: Readonly<Record<string, string>>,
  timeoutMs: number,
  limits: TokenEndpointLimits = {},
  refused?: () => void,
): Promise<TokenReply> {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
  }
  const named = isNamedHost(endpoint, limits.allowedPrivateHosts ?? []);
  const loopbackName = isLoopbackHost(url.hostname);
  if (loopbackName && limits.loopback === false && !named) {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "Loopback token endpoints are not allowed by this OAuth configuration.",
    );
  }
  const { status, bodyText } = await postOAuthFormViaHost(host, {
    endpoint,
    body: new TextEncoder().encode(new URLSearchParams(form).toString()),
    timeoutMs,
    maxResponseBytes: MAX_TOKEN_RESPONSE_BYTES,
    addressPolicy: {
      loopback: loopbackName && (limits.loopback !== false || named),
      privateNetwork: limits.allowedPrivateHosts === undefined || named,
    },
  });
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
    refused?.();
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

function tokens(reply: TokenReply): Tokens {
  return {
    access: reply.access_token as string,
    ...(typeof reply.refresh_token === "string" && reply.refresh_token ? { refresh: reply.refresh_token } : {}),
  };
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
  /** 允许的局域网主机名或 `host:port`。省略则沿用 Host 的名单；显式名单只可收窄，云元数据始终拒绝。 */
  readonly allowedPrivateHosts?: readonly string[];
  /** 是否允许回环令牌端点；设为 `false` 时拒绝未在 `allowedPrivateHosts` 显式点名的回环地址。 */
  readonly loopback?: boolean;
}

export function nodeMcpAuth(
  pairs: CredentialPairs, host: ModelNetworkPort, now: () => number, options: NodeMcpAuthOptions = {},
): McpAuthPort {
  const expires = (reply: TokenReply) => typeof reply.expires_in === "number" ? now() + reply.expires_in * 1000 : undefined;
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

    async exchangeToken({ tokenEndpoint, clientId, code, codeVerifier, redirectUri, label, previousRef }) {
      const save = await pairs.prepare(label, previousRef);
      const reply = await postOAuthForm(host, tokenEndpoint, withSecret(tokenEndpoint, clientId, {
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }), timeoutMs, options);
      const ref = await save({ tokenEndpoint, clientId, ...tokens(reply) });
      return { ref, expiresAtMs: expires(reply) };
    },

    async refreshToken({ ref, ...client }) {
      const { tokenEndpoint, clientId } = client;
      let expiresAtMs: number | undefined;
      await pairs.rotate(ref, client, async (token, refused) => {
        const reply = await postOAuthForm(host, tokenEndpoint, withSecret(tokenEndpoint, clientId, {
          grant_type: "refresh_token",
          client_id: clientId,
          refresh_token: token,
        }), timeoutMs, options, refused);
        expiresAtMs = expires(reply);
        return tokens(reply);
      });
      return { ref, expiresAtMs };
    },

    async destroy(ref) {
      await pairs.destroy(ref);
      return { destroyed: true };
    },
  };
}
