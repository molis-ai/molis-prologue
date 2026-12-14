import { createPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";

/**
 * HTTP MCP 要登录时，走**本机回调**拿令牌。
 *
 * 不拥有：模型凭证、钥匙串实现、连接握手本身。
 *
 * 两条硬边界：
 * - **令牌只进 Host 的凭证入口。** JavaScript 侧永远拿不到明文——换
 *   令牌那一步在 Host 那侧做完，回来的只有一个引用。
 * - **不和模型钥匙混用。** 同一个槽会让一次泄露同时丢两样，而这两样
 *   的爆炸半径完全不同：一个是账单，一个是那家服务上的全部数据。
 */

/** 一条连接的登录状态。 */
export type McpAuthState = "none" | "authorizing" | "ready" | "expired";

/** 回调只能落在这里。**不接受任意重定向地址。** */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "::1", "localhost"]);

/**
 * 重定向地址合规吗。
 *
 * **只走本机回环。** 一个指向公网的重定向地址意味着授权码会先经过
 * 别人的服务器——那台服务器于是拿得到一份能换令牌的东西。
 */
export function assertLoopbackRedirect(uri: string): URL {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    throw createPrologueError("MCP_AUTH_REDIRECT_DENIED", "That redirect URI is not a usable URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    /*
     * 自定义 scheme（`myapp://`）**不收**。
     *
     * 它在本机上是「谁先注册谁接走」，另一个程序注册同一个 scheme 就
     * 能把授权码接过去，而用户看不出发生过这件事。
     */
    throw createPrologueError(
      "MCP_AUTH_REDIRECT_DENIED",
      `"${url.protocol}" is not accepted; the callback must come back to a loopback address on this machine.`,
    );
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw createPrologueError(
      "MCP_AUTH_REDIRECT_DENIED",
      `"${url.hostname}" is not a loopback address; an authorization code must never travel through someone else's server.`,
    );
  }
  return url;
}

/** 一次授权流程冻住的那几样。**跑起来之后不换。** */
export interface AuthorizationAttempt {
  readonly connectionId: string;
  readonly authorizeUrl: string;
  /** 回调回来要一字不差地带回这个。 */
  readonly state: string;
  /** PKCE 校验串。**只在换令牌那一步递出去一次。** */
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

export interface AuthorizationRequest {
  readonly connectionId: string;
  readonly authorizationEndpoint: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scopes: readonly string[];
  /** `state` 和 PKCE 用的随机串。**装配根给**——这一册不自己摸随机数。 */
  readonly randomToken: () => string;
  /** PKCE 的 `S256` 摘要。**装配根给**——SDK 里不实现密码学。 */
  readonly sha256Base64Url: (text: string) => string;
}

/**
 * 造一次授权跳转。
 *
 * `state` 和 PKCE 都是必需的，没有关掉它们的开关：`state` 挡的是「别人
 * 把自己的授权码塞进你这次流程」，PKCE 挡的是「授权码在回来的路上被
 * 截走之后还能换成令牌」。
 */
export function startAuthorization(input: AuthorizationRequest): AuthorizationAttempt {
  const redirect = assertLoopbackRedirect(input.redirectUri);
  const state = input.randomToken();
  const codeVerifier = input.randomToken();
  if (state.length < 16 || codeVerifier.length < 32) {
    /*
     * **短的随机串不算随机串。**
     *
     * 这一条挡的是装配根接了一个玩具实现进来——那时上面两条防护会
     * 悄悄失效，而一切看起来照常工作。
     */
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      "The random source produced a token too short to be unguessable.",
    );
  }
  let url: URL;
  try {
    url = new URL(input.authorizationEndpoint);
  } catch {
    throw createPrologueError("MCP_AUTH_FAILED", "That authorization endpoint is not a usable URL.");
  }
  const allowedEndpoint = url.protocol === "https:" || url.protocol === "http:";
  if (!allowedEndpoint) {
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      `Authorization endpoint protocol "${url.protocol}" is not allowed; use https or http.`,
    );
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      "Credentials cannot be embedded in an authorization endpoint URL.",
    );
  }
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", redirect.toString());
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", input.sha256Base64Url(codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  if (input.scopes.length > 0) {
    url.searchParams.set("scope", input.scopes.join(" "));
  }
  return {
    connectionId: input.connectionId,
    authorizeUrl: url.toString(),
    state,
    codeVerifier,
    redirectUri: redirect.toString(),
  };
}

/**
 * 回调回来了。**先核 `state`，再看授权码。**
 *
 * 顺序是刻意的：一个 `state` 对不上的回调根本不该被解析——那多半是
 * 别人把自己的授权码塞了进来，而拿它换到的令牌属于**那个人**的账号，
 * 之后这台机器上的一切操作都会记在他名下。
 */
export function readCallback(
  attempt: AuthorizationAttempt,
  query: Readonly<Record<string, string | undefined>>,
): { readonly code: string } {
  if (query["state"] !== attempt.state) {
    throw createPrologueError(
      "MCP_AUTH_STATE_MISMATCH",
      "That callback did not carry this attempt's state; nothing was exchanged.",
    );
  }
  const error = query["error"];
  if (error !== undefined) {
    // 对方明说不给。**这是一次失败，不是一次空令牌。** 外部文案先脱敏再有界截断。
    const safeError = redactPublicText(error).slice(0, 120);
    const rawDesc = query["error_description"];
    const safeDesc = rawDesc === undefined ? undefined : redactPublicText(rawDesc).slice(0, 300);
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      `The authorization server refused: ${safeError}${safeDesc === undefined ? "" : ` — ${safeDesc}`}`,
    );
  }
  const code = query["code"];
  if (code === undefined || code.length === 0) {
    throw createPrologueError("MCP_AUTH_FAILED", "That callback carried no authorization code.");
  }
  return { code };
}

/**
 * 换令牌和刷新令牌**都在 Host 那侧做**。
 *
 * 这是这一册最要紧的一处形状：这两个方法回来的是**引用**，不是令牌。
 * 让它们回一个字符串，明文就进了 JavaScript——而那正是「只进不出」
 * 这条边界要挡的事。
 */
export interface McpAuthPort {
  /**
   * 起一个**只监听回环、只活这一次**的回调，起好了再交出真实的回调地址。
   *
   * `redirectUri` 的端口写 `0`（或不写）时由系统挑一个空闲端口——所以授权地址必须等
   * 端口起好之后再拼：先拼的话，跳转链接里的端口和真在听的那个对不上，回调投不进来。
   * `callback` 是那一次回调带的查询参数；超时算失败——一个一直等着的回调端口是一个
   * 一直开着的口子。`close` 幂等，收掉端口（`callback` 未落地时随之失败）。
   */
  listenLoopbackCallback(input: {
    readonly redirectUri: string;
    readonly timeoutMs: number;
  }): Promise<{
    readonly redirectUri: string;
    readonly callback: Promise<Readonly<Record<string, string | undefined>>>;
    close(): Promise<void>;
  }>;
  /** `state` 和 PKCE 用的随机串。**这一册不自己摸随机数**，由口子的实现给。 */
  randomToken(): string;
  /** PKCE 的 `S256` 摘要。**SDK 域代码里不实现密码学**，由口子的实现给。 */
  sha256Base64Url(text: string): string;
  /** 拿授权码换令牌，**直接写进凭证入口**。回来只有引用和状态。 */
  exchangeToken(input: {
    /** Reauthorization replaces the previously bound pair atomically. */
    readonly previousRef?: ExactRef<"credential">;
    readonly tokenEndpoint: string;
    readonly clientId: string;
    readonly code: string;
    readonly codeVerifier: string;
    readonly redirectUri: string;
    /** 存成哪一把。**按连接分**，不和模型钥匙同名。 */
    readonly label: string;
  }): Promise<{ readonly ref: ExactRef<"credential">; readonly expiresAtMs: number | undefined }>;
  /** 刷新。**按引用换掉同一把**，不是再写一把新的。 */
  refreshToken(input: {
    readonly connectionId?: string;
    readonly tokenEndpoint: string;
    readonly clientId: string;
    readonly ref: ExactRef<"credential">;
  }): Promise<{ readonly ref: ExactRef<"credential">; readonly expiresAtMs: number | undefined }>;
  /** 登出：按引用销毁并要 Host **证明材料已毁**。 */
  destroy(ref: ExactRef<"credential">): Promise<{ readonly destroyed: true }>;
}

/** 一条连接持有的那一份。**引用绑这条连接**，换连接要重新授权。 */
export interface McpAuthHolding {
  readonly connectionId: string;
  readonly ref: ExactRef<"credential">;
  readonly state: McpAuthState;
  readonly expiresAtMs: number | undefined;
}

export interface McpAuthStore {
  /**
   * 走完一次授权：先起回环回调，拿真实回调地址拼好授权地址交给 `open`（App 拿去开
   * 浏览器），等回调、核 `state`、换令牌。**回调超时、state 不匹配都算失败，连接不建立**；
   * 不论成败回调端口都收掉。
   */
  authorize(input: {
    /** Supply the saved reference when signing in again after a restart. */
    readonly previousRef?: ExactRef<"credential">;
    /** 回调地址可以写 `:0`，由系统挑端口。随机串与摘要由口子给，这里不收。 */
    readonly request: Omit<AuthorizationRequest, "randomToken" | "sha256Base64Url">;
    readonly tokenEndpoint: string;
    /** 回调端口起好之后，拿授权地址去开浏览器。 */
    readonly open: (authorizeUrl: string) => void | Promise<void>;
    readonly callbackTimeoutMs?: number;
  }): Promise<McpAuthHolding>;
  get(connectionId: string): McpAuthHolding | undefined;
  /**
   * 刷新。**同一把钥匙的刷新串行**——并发进来的几笔共用同一次飞行，
   * 而不是各刷各的。
   */
  refresh(input: {
    /** Existing Host reference when reopening a connection. */
    readonly ref?: ExactRef<"credential">;
    readonly connectionId: string;
    readonly tokenEndpoint: string;
    readonly clientId: string;
  }): Promise<McpAuthHolding>;
  /**
   * 登出。**回执是 Host 说的**：每一次都请 Host 按引用删，JS 侧删掉自己那张表不算数。
   *
   * 引用取这个进程里记着的那一份；进程重启后这张表是空的，App 把当初那份 `McpAuthHolding.ref`
   * 递进来。Host 那边删一份已经没有的材料照样回已毁，所以按同一个引用再登出一次是幂等的。
   * 两头都给不出引用时失败——**不替 Host 开一张它没开过的回执**。
   */
  logout(connectionId: string, ref?: ExactRef<"credential">): Promise<{ readonly destroyed: true }>;
}

/** 回调最多等多久。**一个一直等着的回调端口是一个一直开着的口子。** */
export const DEFAULT_CALLBACK_TIMEOUT_MS = 120_000;

export function createMcpAuthStore(port: McpAuthPort): McpAuthStore {
  const held = new Map<string, McpAuthHolding>();
  /** 正在飞的刷新。**同一把钥匙只有一次。** */
  const flying = new Map<string, {
    readonly ref: ExactRef<"credential">;
    readonly tokenEndpoint: string;
    readonly clientId: string;
    readonly result: Promise<McpAuthHolding>;
  }>();

  return {
    async authorize({ request, tokenEndpoint, open, callbackTimeoutMs, previousRef }) {
      // 回调地址先核：不是回环就一个端口都不起。
      assertLoopbackRedirect(request.redirectUri);
      const previous = held.get(request.connectionId);
      if (previousRef && previous && previousRef.id !== previous.ref.id)
        throw createPrologueError("MCP_AUTH_FAILED", "The previous reference does not belong to this connection.");
      const replacing = previous?.ref ?? previousRef;
      const listener = await port.listenLoopbackCallback({
        redirectUri: request.redirectUri,
        timeoutMs: callbackTimeoutMs ?? DEFAULT_CALLBACK_TIMEOUT_MS,
      });
      // 提前失败（`open` 抛了）时，端口收掉那一下的失败不该变成没人接的拒绝。
      listener.callback.catch(() => undefined);
      try {
        const attempt = startAuthorization({
          ...request,
          redirectUri: listener.redirectUri,
          randomToken: () => port.randomToken(),
          sha256Base64Url: (text) => port.sha256Base64Url(text),
        });
        /*
         * `open` 只是「去开浏览器」：不等它回来才开始等回调。它一直不回来时，回调到了照样往下走、
         * 回调超时照样失败；它先抛错就按它的错收场。
         */
        const opened = Promise.resolve().then(() => open(attempt.authorizeUrl));
        opened.catch(() => undefined);
        const query = await Promise.race([opened.then(() => listener.callback), listener.callback]);
        // **先核 state。** 对不上就一个字节都不换。
        const { code } = readCallback(attempt, query);
        if (held.get(attempt.connectionId) !== previous)
          throw createPrologueError("MCP_AUTH_FAILED", "The authorization changed while waiting for the callback.");
        const written = await port.exchangeToken({
          ...(replacing && { previousRef: replacing }),
          tokenEndpoint,
          clientId: request.clientId,
          code,
          codeVerifier: attempt.codeVerifier,
          redirectUri: attempt.redirectUri,
          /*
           * **按连接分一把,而且名字带前缀。**
           *
           * 不和模型钥匙混用：同一个槽会让一次泄露同时丢两样，而这两样
           * 的爆炸半径完全不同。
           */
          label: `mcp-oauth:${attempt.connectionId}`,
        });
        if (held.get(attempt.connectionId) !== previous) {
          if (written.ref.id !== replacing?.id) await port.destroy(written.ref);
          throw createPrologueError("MCP_AUTH_FAILED", "The connection has changed during authorization.");
        }
        const holding: McpAuthHolding = {
          connectionId: attempt.connectionId,
          ref: written.ref,
          state: "ready",
          expiresAtMs: written.expiresAtMs,
        };
        held.set(attempt.connectionId, holding);
        return holding;
      } finally {
        await listener.close();
      }
    },

    get(connectionId) {
      return held.get(connectionId);
    },

    async refresh({ connectionId, tokenEndpoint, clientId, ref }) {
      const current = held.get(connectionId);
      const target = ref ?? current?.ref;
      if (current && current.ref.id !== target?.id) throw createPrologueError("MCP_AUTH_FAILED", "The connection has changed.");
      if (target === undefined) {
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          `Connection "${connectionId}" has no token to refresh; authorize it first.`,
        );
      }
      const inFlight = flying.get(connectionId);
      if (inFlight !== undefined) {
        /*
         * **单飞。**
         *
         * 并发的两笔刷新，第二笔换到的令牌会让第一笔那张作废——而
         * 拿着第一张的请求还在飞。共用同一次飞行，两边拿到的是同一份。
         */
        if (inFlight.ref.id !== target.id || inFlight.tokenEndpoint !== tokenEndpoint || inFlight.clientId !== clientId)
          throw createPrologueError("MCP_AUTH_FAILED", "The connection is refreshing a different authorization.");
        return inFlight.result;
      }
      const go = (async (): Promise<McpAuthHolding> => {
        const written = await port.refreshToken({ tokenEndpoint, clientId, ref: target, connectionId });
        if (held.get(connectionId) !== current || flying.get(connectionId)?.ref !== target) {
          throw createPrologueError("MCP_AUTH_FAILED", "The connection has changed during refresh.");
        }
        const next: McpAuthHolding = {
          connectionId,
          ref: written.ref,
          state: "ready",
          expiresAtMs: written.expiresAtMs,
        };
        held.set(connectionId, next);
        return next;
      })();
      flying.set(connectionId, { ref: target, tokenEndpoint, clientId, result: go });
      try {
        return await go;
      } finally {
        // **失败也要放开**，否则这条连接从此再也刷不动。
        if (flying.get(connectionId)?.result === go) flying.delete(connectionId);
      }
    },

    async logout(connectionId, ref) {
      const target = ref ?? held.get(connectionId)?.ref ?? flying.get(connectionId)?.ref;
      if (target === undefined) {
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          `No credential reference is known for "${connectionId}" here; pass the one you were given at authorization so the Host can destroy it.`,
        );
      }
      /*
       * **先要回执,再删自己这张表。**
       *
       * 反过来的话，一次销毁失败会留下「我们以为没了、钥匙串里还在」
       * ——而那份材料从此没人管得着。
       */
      const proof = await port.destroy(target);
      if (flying.get(connectionId)?.ref.id === target.id) flying.delete(connectionId);
      if (held.get(connectionId)?.ref.id === target.id) held.delete(connectionId);
      return proof;
    },
  };
}
