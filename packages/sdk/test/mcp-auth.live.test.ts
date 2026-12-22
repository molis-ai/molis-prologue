import { createServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNodeHost, createNodeMcpAuthPort, type NodeMcpAuthOptions } from "../src/node.js";
import { randomToken, sha256Base64Url } from "../src/mcp/plugin/oauth-node.js";
import { createRuntime, readCallback, type PrologueError, type Runtime } from "../src/index.js";
import { assertLoopbackRedirect } from "../src/mcp/core/index.js";
import { createMcpAuthStore, startAuthorization } from "../src/experimental.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;
let authServer: Server;
let tokenEndpoint: string;
/** 令牌端点被打了几次。**单飞那一条靠它。** */
let exchanges: string[];
/** 下一次令牌端点怎么答。 */
let reply: Record<string, unknown>;
/** 令牌端点隔多久才答。超时那一条把它拉长。 */
let delayMs: number;
let responseGate: Promise<void> | undefined;

beforeEach(async () => {
  store = mkdtempSync(join(tmpdir(), "auth-store-"));
  exchanges = [];
  delayMs = 20;
  responseGate = undefined;
  reply = { access_token: "at-1", refresh_token: "rt-1", expires_in: 3600 };
  authServer = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", async () => {
      const responseBody = reply;
      exchanges.push(body);
      await responseGate;
      setTimeout(() => {
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(responseBody));
      }, delayMs);
    });
  });
  await new Promise<void>((resolve) => authServer.listen(0, "127.0.0.1", resolve));
  const address = authServer.address();
  tokenEndpoint = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/token`;
});
afterEach(async () => {
  authServer.closeAllConnections();
  await new Promise<void>((resolve) => authServer.close(() => resolve()));
  rmSync(store, { recursive: true, force: true });
});

const hosts = new WeakMap<Runtime, ReturnType<typeof createNodeHost>>();
async function ready(): Promise<Runtime> {
  const host = createNodeHost({ storageRoot: store });
  // 令牌端点在本机回环上，和真的远端 MCP 一样走 Host 的 MCP 通道。
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { mcp: true, loopback: true } });
  hosts.set(runtime, host);
  return runtime;
}

function portFor(runtime: Runtime, options?: NodeMcpAuthOptions) {
  return createNodeMcpAuthPort(hosts.get(runtime)!, () => 1_700_000_000_000, options);
}

/** 演一次浏览器回调：往那个回环端口投一记 GET。 */
async function callback(redirectUri: string, query: Record<string, string>): Promise<void> {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  // 授权地址交出来时端口已经起好了，不用等。
  await fetch(url);
}

/** 一次授权要的那几样；随机串与摘要由口子给。 */
const requestOn = (redirectUri: string, connectionId = "remote") => ({
  connectionId,
  authorizationEndpoint: "https://auth.example.com/authorize",
  clientId: "prologue",
  redirectUri,
  scopes: ["mcp.read"],
});

/**
 * 演一个浏览器：从授权地址里读出回调地址和 `state`，往那个回环端口投回调。
 * `answer` 决定回调带什么，缺省是带对的 `state` 和一个授权码。
 */
function loopbackBrowser(
  answer: (state: string) => Record<string, string> = (state) => ({ state, code: "the-code" }),
): { readonly opened: URL[]; readonly open: (authorizeUrl: string) => Promise<void> } {
  const opened: URL[] = [];
  return {
    opened,
    open: async (authorizeUrl) => {
      const url = new URL(authorizeUrl);
      opened.push(url);
      await callback(url.searchParams.get("redirect_uri")!, answer(url.searchParams.get("state")!));
    },
  };
}

const attemptOn = (redirectUri: string, connectionId = "remote") =>
  startAuthorization({
    connectionId,
    authorizationEndpoint: "https://auth.example.com/authorize",
    clientId: "prologue",
    redirectUri,
    scopes: ["mcp.read"],
    randomToken,
    sha256Base64Url,
  });

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("只走本机回环回调", () => {
  it.each([
    ["公网地址", "https://prologue.example.com/cb"],
    ["自定义 scheme", "prologue://cb"],
    /*
     * **带着回环主机名的自定义 scheme。**
     *
     * 这个才是真正要挡的形状：主机名那一关它过得去，而在本机上
     * `myapp://` 是「谁先注册谁接走」——另一个程序注册同一个 scheme
     * 就能把授权码接走，用户看不出发生过这件事。
     */
    ["带回环主机的自定义 scheme", "prologue://127.0.0.1/cb"],
    ["内网地址", "http://10.0.0.5/cb"],
    ["不是 URL", "not a url"],
  ])("**%s 一律拒**", (_name, uri) => {
    /*
     * 一个指向公网的重定向地址意味着授权码会先经过别人的服务器——
     * 那台服务器于是拿得到一份能换令牌的东西。
     */
    expect(fail(() => assertLoopbackRedirect(uri)).code).toBe("MCP_AUTH_REDIRECT_DENIED");
  });

  it.each([
    ["127.0.0.1", "http://127.0.0.1:7777/cb"],
    ["localhost", "http://localhost:7777/cb"],
    ["IPv6 回环", "http://[::1]:7777/cb"],
  ])("**%s 收**", (_name, uri) => {
    expect(() => assertLoopbackRedirect(uri)).not.toThrow();
  });

  it("**跳转链接带 state 和 PKCE,而且没有关掉它们的开关**", () => {
    const attempt = attemptOn("http://127.0.0.1:7777/cb");
    const url = new URL(attempt.authorizeUrl);
    expect(url.searchParams.get("state")).toBe(attempt.state);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    // 挑战串是校验串的摘要——**校验串本身不进跳转链接**。
    expect(url.searchParams.get("code_challenge")).toBe(sha256Base64Url(attempt.codeVerifier));
    expect(attempt.authorizeUrl).not.toContain(attempt.codeVerifier);
    expect(url.searchParams.get("scope")).toBe("mcp.read");
  });

  it("**随机源太弱当场失败**", () => {
    // 装配根接了个玩具实现进来的话，上面两条防护会悄悄失效。
    const error = fail(() =>
      startAuthorization({
        connectionId: "c",
        authorizationEndpoint: "https://auth.example.com/authorize",
        clientId: "p",
        redirectUri: "http://127.0.0.1:7777/cb",
        scopes: [],
        randomToken: () => "abc",
        sha256Base64Url,
      }),
    );
    expect(error.code).toBe("MCP_AUTH_FAILED");
    expect(error.message).toContain("too short");
  });
});

describe("state 校验", () => {
  const attempt = () => attemptOn("http://127.0.0.1:7777/cb");

  it("**对不上就一个字节都不换**", () => {
    /*
     * 那多半是别人把自己的授权码塞了进来，而拿它换到的令牌属于那个人
     * 的账号——之后这台机器上的一切操作都会记在他名下。
     */
    const one = attempt();
    expect(fail(() => readCallback(one, { state: "someone-elses", code: "c" })).code).toBe(
      "MCP_AUTH_STATE_MISMATCH",
    );
    // 没带 state 的也一样。
    expect(fail(() => readCallback(one, { code: "c" })).code).toBe("MCP_AUTH_STATE_MISMATCH");
  });

  it("**先核 state 再看别的**", () => {
    // 一个 state 对不上的回调根本不该被解析。
    const one = attempt();
    expect(fail(() => readCallback(one, { state: "x", error: "access_denied" })).code).toBe(
      "MCP_AUTH_STATE_MISMATCH",
    );
  });

  it("**对方明说不给是一次失败,不是一把空钥匙**", () => {
    const one = attempt();
    const error = fail(() =>
      readCallback(one, { state: one.state, error: "access_denied", error_description: "no" }),
    );
    expect(error.code).toBe("MCP_AUTH_FAILED");
    expect(error.message).toContain("access_denied");
  });

  it("对上了才拿得到码", () => {
    const one = attempt();
    expect(readCallback(one, { state: one.state, code: "the-code" })).toEqual({
      code: "the-code",
    });
  });
});

describe("走一次真的:回环回调 + 真令牌端点", () => {
  it("Node does not start a plaintext listener for an HTTPS callback", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const browser = loopbackBrowser();
      await expect(auth.authorize({ request: requestOn("https://127.0.0.1:0/cb"), tokenEndpoint, open: browser.open }))
        .rejects.toMatchObject({ code: "MCP_AUTH_REDIRECT_DENIED" });
      expect(browser.opened).toHaveLength(0);
      expect(exchanges).toHaveLength(0);
    } finally { await runtime.shutdown(); }
  });

  it.each(["127.0.0.1", "[::1]"])("real HTTP callback for %s uses the actual listener port", async host => {
    /*
     * 原先授权地址在端口起来之前就拼好了：写 `:0` 时内核挑的真端口不在跳转链接里，
     * 浏览器回调投到 `:0`，永远到不了。现在先起端口再拼地址。
     */
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const browser = loopbackBrowser();
      const holding = await auth.authorize({
        request: requestOn("http://" + host + ":0/cb"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: browser.open,
      });
      expect(holding.state).toBe("ready");
      const redirect = new URL(browser.opened[0]!.searchParams.get("redirect_uri")!);
      expect(redirect.hostname).toBe(host);
      expect(Number(redirect.port)).toBeGreaterThan(0);
      // 换令牌那一记带的回调地址和跳转链接里的是同一个。
      expect(exchanges[0]).toContain(`redirect_uri=${encodeURIComponent(redirect.toString())}`);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**令牌进去之后读不回明文**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const holding = await auth.authorize({
        request: requestOn("http://127.0.0.1:0/cb"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: loopbackBrowser().open,
      });

      expect(holding.state).toBe("ready");
      // **回来的只有引用**，没有任何一处能读回那串字符。
      expect(JSON.stringify(holding)).not.toContain("at-1");
      const snapshot = await runtime.credentials.inspect(holding.ref, "mcp-oauth:remote");
      expect(snapshot.state).toBe("ready");
      expect(JSON.stringify(snapshot)).not.toContain("at-1");
      // 过期时刻按注入的时钟算，不是墙上时钟。
      expect(holding.expiresAtMs).toBe(1_700_000_000_000 + 3600 * 1000);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**换令牌那一记带上了 PKCE 校验串**，挑战串是它的摘要", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const browser = loopbackBrowser();
      await auth.authorize({
        request: requestOn("http://127.0.0.1:0/cb"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: browser.open,
      });
      const verifier = new URLSearchParams(exchanges[0]).get("code_verifier");
      expect(verifier).toBeTruthy();
      expect(browser.opened[0]!.searchParams.get("code_challenge")).toBe(sha256Base64Url(verifier!));
      expect(browser.opened[0]!.toString()).not.toContain(verifier!);
      expect(exchanges[0]).toContain("grant_type=authorization_code");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**机密客户端的 client secret 只进令牌端点那一记表单**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime, { clientSecretOf: () => "cs-hidden-1" }));
      const holding = await auth.authorize({
        request: requestOn("http://127.0.0.1:0/cb"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: loopbackBrowser().open,
      });
      expect(new URLSearchParams(exchanges[0]).get("client_secret")).toBe("cs-hidden-1");
      expect(JSON.stringify(holding)).not.toContain("cs-hidden-1");
      await auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" });
      expect(new URLSearchParams(exchanges[1]).get("client_secret")).toBe("cs-hidden-1");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**令牌端点不答话按超时失败**，什么都不存", async () => {
    const runtime = await ready();
    try {
      delayMs = 2_000;
      const auth = createMcpAuthStore(portFor(runtime, { requestTimeoutMs: 200 }));
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 8_000,
          open: loopbackBrowser().open,
        }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(error.message).toContain("did not answer within 200ms");
      expect(auth.get("remote")).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**不和模型钥匙混用**：存进去用的是带连接前缀的名字", async () => {
    /*
     * 同一个槽会让一次泄露同时丢两样，而这两样的爆炸半径完全不同：
     * 一个是账单，一个是那家服务上的全部数据。
     */
    const runtime = await ready();
    try {
      const real = portFor(runtime);
      const labels: string[] = [];
      const auth = createMcpAuthStore({
        ...real,
        exchangeToken: async (input) => {
          labels.push(input.label);
          return real.exchangeToken(input);
        },
      });
      await auth.authorize({
        request: requestOn("http://127.0.0.1:0/cb", "deployer"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: loopbackBrowser().open,
      });
      expect(labels).toEqual(["mcp-oauth:deployer"]);
      // 一眼看得出它不是模型那一把。
      expect(labels[0]).not.toBe("model");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**回调超时是失败,而且端口关掉**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const opened: URL[] = [];
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 300,
          open: (url) => void opened.push(new URL(url)),
        }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(error.message).toContain("nothing was exchanged");
      // 端口关掉了：现在连得上就说明它还开着。
      await expect(fetch(opened[0]!.searchParams.get("redirect_uri")!)).rejects.toBeDefined();
      // 令牌端点一次都没打。
      expect(exchanges).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**开浏览器那一步失败也收掉端口**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      let redirect = "";
      await expect(
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 8_000,
          open: (url) => {
            redirect = new URL(url).searchParams.get("redirect_uri")!;
            throw new Error("no browser here");
          },
        }),
      ).rejects.toThrow(/no browser here/);
      await expect(fetch(redirect)).rejects.toBeDefined();
      expect(exchanges).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**回调带回来的 state 不对 → 不换令牌**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 8_000,
          open: loopbackBrowser(() => ({ state: "someone-elses", code: "their-code" })).open,
        }),
      );
      expect(error.code).toBe("MCP_AUTH_STATE_MISMATCH");
      expect(exchanges).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**回调地址不是回环就一个端口都不起**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      let opened = false;
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("https://prologue.example.com/cb"),
          tokenEndpoint,
          open: () => void (opened = true),
        }),
      );
      expect(error.code).toBe("MCP_AUTH_REDIRECT_DENIED");
      expect(opened).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("刷新单飞", () => {
  async function loggedIn(runtime: Runtime, id = "remote") {
    const auth = createMcpAuthStore(portFor(runtime));
    const holding = await auth.authorize({
      request: requestOn("http://127.0.0.1:0/cb", id),
      tokenEndpoint,
      callbackTimeoutMs: 8_000,
      open: loopbackBrowser().open,
    });
    return { auth, holding };
  }

  it("reopens only the original connection and rotates the encrypted pair across Host instances", async () => {
    const first = await ready();
    const { holding } = await loggedIn(first);
    const options = { connectionId: "remote", tokenEndpoint, clientId: "prologue", ref: holding.ref };
    await first.shutdown();
    await hosts.get(first)!.closeStorage();
    const otherHost = createNodeHost({ storageRoot: store });
    const other = await createRuntime({ app: { ...APP, appId: "separate.app" }, host: otherHost });
    expect(await other.credentials.list()).toEqual([]);
    await other.shutdown();
    await otherHost.closeStorage();
    const second = await ready();
    try {
      const fresh = createMcpAuthStore(portFor(second));
      const list = await second.credentials.list();
      expect(list).toEqual([{ label: "mcp-oauth:remote", ref: holding.ref, version: 1, state: "ready" }]);
      for (const mismatch of [{ tokenEndpoint: tokenEndpoint + "/other" }, { clientId: "different" }, { connectionId: "other" }]) {
        await expect(fresh.refresh({ ...options, ...mismatch })).rejects.toMatchObject({ code: "MCP_AUTH_FAILED" });
      }
      expect(exchanges).toHaveLength(1);
      reply = { access_token: "new-access", refresh_token: "new-refresh" };
      expect((await fresh.refresh(options)).ref).toEqual(holding.ref);
      expect(new URLSearchParams(exchanges[1]).get("refresh_token")).toBe("rt-1");
    } finally { await second.shutdown(); await hosts.get(second)!.closeStorage(); }
    const last = await ready();
    try {
      const current = createMcpAuthStore(portFor(last));
      reply = { access_token: "last-access" };
      await current.refresh(options);
      await current.refresh(options);
      for (const body of exchanges.slice(2)) expect(new URLSearchParams(body).get("refresh_token")).toBe("new-refresh");
      await current.logout("remote", holding.ref);
      await current.logout("remote", holding.ref);
      await expect(current.refresh(options)).rejects.toMatchObject({ code: "MCP_AUTH_FAILED" });
      expect(await last.credentials.list()).toEqual([]);
      expect(exchanges).toHaveLength(4);
    } finally { await last.shutdown(); await hosts.get(last)!.closeStorage(); }
  });

  it("re-authorizes the saved reference directly after restart", async () => {
    const first = await ready();
    const { holding } = await loggedIn(first);
    await first.shutdown(); await hosts.get(first)!.closeStorage();
    const second = await ready();
    try {
      const reopened = createMcpAuthStore(portFor(second));
      const next = await reopened.authorize({ request: requestOn("http://127.0.0.1:0/cb"), tokenEndpoint,
        previousRef: holding.ref, open: loopbackBrowser().open });
      expect(next.ref).toEqual(holding.ref);
      await reopened.logout("remote");
      expect(await second.credentials.list()).toEqual([]);
    } finally { await second.shutdown(); await hosts.get(second)!.closeStorage(); }
  });

  it("an older reauthorization cannot replace the winning token after it returns", async () => {
    const runtime = await ready();
    let release!: () => void;
    try {
      const { auth } = await loggedIn(runtime);
      const login = () => auth.authorize({ request: requestOn("http://127.0.0.1:0/cb"),
        tokenEndpoint, open: loopbackBrowser().open });
      responseGate = new Promise(resolve => { release = resolve; });
      reply = { access_token: "late-access", refresh_token: "late-refresh" };
      const delayed = login();
      await vi.waitFor(() => expect(exchanges).toHaveLength(2));
      responseGate = undefined;
      reply = { access_token: "won", refresh_token: "winner" };
      await login();
      release();
      await expect(delayed).rejects.toBeDefined();
      await auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" });
      expect(new URLSearchParams(exchanges.at(-1)).get("refresh_token")).toBe("winner");
    } finally { release?.(); await runtime.shutdown(); await hosts.get(runtime)!.closeStorage(); }
  });

  it("sends the token request only through the Host it was given: a Host whose MCP channel is closed sends nothing", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const port = createNodeMcpAuthPort(host, Date.now);
      const input = { tokenEndpoint, label: "mcp-oauth:remote", clientId: "prologue", code: "a",
        codeVerifier: "x".repeat(48), redirectUri: "http://127.0.0.1:6234/cb" };
      await expect(port.exchangeToken(input)).rejects.toMatchObject({ code: "NETWORK_CHANNEL_DENIED" });
      expect(exchanges).toHaveLength(0);
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("requires application identity before exchanging into a persistent credential store", async () => {
    const host = createNodeHost({ storageRoot: store });
    const port = createNodeMcpAuthPort(host, Date.now);
    const input = { tokenEndpoint, label: "mcp-oauth:remote", clientId: "prologue", code: "a",
      codeVerifier: "x".repeat(48), redirectUri: "http://127.0.0.1:6234/cb" };
    try {
      await expect(port.exchangeToken(input)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
      expect(exchanges).toEqual([]);
      await host.handshake({ app: APP });
    await host.allowNetwork({ mcp: true, loopback: true });
      const result = await port.exchangeToken(input);
      expect((await host.listCredentials())[0]?.ref).toEqual(result.ref);
    } finally { await host.closeStorage(); }
  });

  it("re-authorizes one pair and never leaves the previous refresh material live", async () => {
    const runtime = await ready();
    try {
      const { auth, holding } = await loggedIn(runtime);
      reply = { access_token: "replaced-access", refresh_token: "replaced-refresh" };
      const next = await auth.authorize({ request: requestOn("http://127.0.0.1:0/cb"), tokenEndpoint,
        open: loopbackBrowser().open });
      expect(next.ref).toEqual(holding.ref);
      expect(await runtime.credentials.list()).toHaveLength(1);
      await auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" });
      expect(new URLSearchParams(exchanges.at(-1)).get("refresh_token")).toBe("replaced-refresh");
      await auth.logout("remote");
      expect(await runtime.credentials.list()).toEqual([]);
    } finally { await runtime.shutdown(); await hosts.get(runtime)!.closeStorage(); }
  });

  it("a competing Host cannot rotate twice or revive a pair after logout", async () => {
    const first = await ready(), second = await ready();
    const { auth, holding } = await loggedIn(first);
    const options = { connectionId: "remote", tokenEndpoint, clientId: "prologue", ref: holding.ref };
    let release!: () => void;
    responseGate = new Promise(resolve => { release = resolve; });
    const rotating = auth.refresh(options);
    const outcome = expect(rotating).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    try {
      await vi.waitFor(() => expect(exchanges).toHaveLength(2));
      const competing = createMcpAuthStore(portFor(second));
      await expect(competing.refresh(options)).rejects.toMatchObject({ code: "MCP_AUTH_FAILED" });
      expect(exchanges).toHaveLength(2);
      await competing.logout("remote", holding.ref);
      release();
      await outcome;
      expect(await first.credentials.list()).toEqual([]);
      expect(await second.credentials.list()).toEqual([]);
      await expect(auth.refresh(options)).rejects.toMatchObject({ code: "MCP_AUTH_FAILED" });
      expect(exchanges).toHaveLength(2);
    } finally {
      release();
      await first.shutdown(); await second.shutdown();
      await hosts.get(first)!.closeStorage(); await hosts.get(second)!.closeStorage();
    }
  });

  it("**并发的几笔刷新只真刷一次**", async () => {
    /*
     * 并发的两笔刷新，第二笔换到的令牌会让第一笔那张作废——而拿着
     * 第一张的请求还在飞。
     */
    const runtime = await ready();
    try {
      const { auth } = await loggedIn(runtime);
      expect(exchanges).toHaveLength(1);
      reply = { access_token: "at-2", refresh_token: "rt-2", expires_in: 60 };
      const three = await Promise.all([
        auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" }),
        auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" }),
        auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" }),
      ]);
      // 令牌端点只被打了**一次**（第一次是换令牌那记）。
      expect(exchanges).toHaveLength(2);
      expect(exchanges[1]).toContain("grant_type=refresh_token");
      // 三笔拿到的是同一份。
      expect(new Set(three.map((one) => one.ref.id)).size).toBe(1);
      expect(three[0]?.expiresAtMs).toBe(1_700_000_000_000 + 60_000);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**刷完之后还能再刷**：飞行位不会卡死", async () => {
    const runtime = await ready();
    try {
      const { auth } = await loggedIn(runtime);
      await auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" });
      await auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" });
      expect(exchanges).toHaveLength(3);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**刷失败也放开飞行位**", async () => {
    // 否则这条连接从此再也刷不动。
    const runtime = await ready();
    try {
      const { auth } = await loggedIn(runtime);
      reply = { error: "invalid_grant" };
      expect((await failure(() =>
        auth.refresh({ connectionId: "remote", tokenEndpoint, clientId: "prologue" }),
      )).code).toBe("MCP_AUTH_FAILED");
      reply = { access_token: "at-3", refresh_token: "rt-3" };
      const back = await auth.refresh({
        connectionId: "remote",
        tokenEndpoint,
        clientId: "prologue",
      });
      expect(back.state).toBe("ready");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**没登录过的刷不动**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const error = await failure(() =>
        auth.refresh({ connectionId: "never", tokenEndpoint, clientId: "prologue" }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(error.message).toContain("authorize it first");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**引用绑这条连接,换连接看不见**", async () => {
    const runtime = await ready();
    try {
      const { auth } = await loggedIn(runtime, "one");
      expect(auth.get("one")).toBeDefined();
      // 另一条连接没有它自己的那一份。
      expect(auth.get("two")).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("回调端口只绑回环", () => {
  /** 这台机器上一个**非回环**的 IPv4，没有就跳过。 */
  function lanAddress(): string | undefined {
    for (const list of Object.values(networkInterfaces())) {
      for (const one of list ?? []) {
        if (one.family === "IPv4" && !one.internal) {
          return one.address;
        }
      }
    }
    return undefined;
  }

  it("**同一网段上的别人连不上**", async () => {
    /*
     * 绑 `0.0.0.0` 的话，同一个网段上的任何人都能往这个端口投一个
     * 授权码——而我们会拿它去换令牌。
     *
     * 这一条要有一个非回环网卡才验得了；机器上没有就跳过，而不是
     * 假装验过。
     */
    const lan = lanAddress();
    if (lan === undefined) {
      return;
    }
    const runtime = await ready();
    try {
      const listener = await portFor(runtime).listenLoopbackCallback({
        redirectUri: "http://127.0.0.1:0/cb",
        timeoutMs: 3_000,
      });
      listener.callback.catch(() => undefined);
      const bound = new URL(listener.redirectUri).port;
      // 从回环这一侧连得上。
      expect((await fetch(`http://127.0.0.1:${bound}/nope`)).status).toBe(404);
      // 从网卡那一侧连不上。
      await expect(fetch(`http://${lan}:${bound}/cb`)).rejects.toBeDefined();
      await listener.close();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("令牌端点回来的那一份", () => {
  async function exchange(answer: Record<string, unknown>): Promise<PrologueError> {
    const runtime = await ready();
    try {
      reply = answer;
      const auth = createMcpAuthStore(portFor(runtime));
      return await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 8_000,
          open: loopbackBrowser().open,
        }),
      );
    } finally {
      await runtime.shutdown();
    }
  }

  it("**没有令牌就是失败,不是拿到一把空钥匙**", async () => {
    // 一把空钥匙会让这条连接看起来登录过了，直到第一次真调用才炸。
    const error = await exchange({ token_type: "bearer" });
    expect(error.code).toBe("MCP_AUTH_FAILED");
    expect(error.message).toContain("without an access token");
  }, 40_000);

  it("**空字符串的令牌也是失败**", async () => {
    const error = await exchange({ access_token: "" });
    expect(error.message).toContain("without an access token");
  }, 40_000);

  it("**对方明说出错时报的是它那句话**", async () => {
    /*
     * 这里故意**同时给一个像样的令牌**：只看 `access_token` 在不在的
     * 实现会把这一笔收下，而对方明明说了这次不算数。
     */
    const error = await exchange(
      { error: "invalid_grant", error_description: "code already used", access_token: "at-x" },
    );
    expect(error.code).toBe("MCP_AUTH_FAILED");
    expect(error.message).toContain("invalid_grant");
    expect(error.message).toContain("code already used");
  }, 40_000);
});

describe("登出", () => {
  async function loggedIn(runtime: Runtime, id: string, port = portFor(runtime)) {
    const auth = createMcpAuthStore(port);
    const holding = await auth.authorize({
      request: requestOn("http://127.0.0.1:0/cb", id),
      tokenEndpoint,
      callbackTimeoutMs: 8_000,
      open: loopbackBrowser().open,
    });
    return { auth, holding };
  }

  it("**回执是 Host 说的,而且之后刷不动了**", async () => {
    const runtime = await ready();
    try {
      const { auth, holding } = await loggedIn(runtime, "bye");

      expect(await auth.logout("bye")).toEqual({ destroyed: true });
      // JS 侧那张表删掉不算数，这里查的是**钥匙串里那份材料**。
      expect((await runtime.credentials.inspect(holding.ref, "mcp-oauth:bye")).state).toBe(
        "missing",
      );
      // 登出之后刷新令牌也一起没了——留着它等于还能换一张新的。
      expect((await failure(() => auth.refresh({
        connectionId: "bye",
        tokenEndpoint,
        clientId: "prologue",
      }))).code).toBe("MCP_AUTH_FAILED");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**刷新令牌跟着一起毁**", async () => {
    /*
     * 留着它等于登出之后还能换一张新的访问令牌——那时人以为自己退了，
     * 而这台机器上还有一把够得着那家服务的钥匙。
     *
     * 这一条直接问那个口：走 `auth.logout` 之后再 `auth.refresh`，
     * 拦在前面的是「这条连接没登录过」，看不出刷新令牌毁没毁。
     */
    const runtime = await ready();
    try {
      const port = portFor(runtime);
      const { holding } = await loggedIn(runtime, "solo", port);
      // 毁之前刷得动。
      await port.refreshToken({ tokenEndpoint, clientId: "prologue", ref: holding.ref });
      await port.destroy(holding.ref);
      const error = await failure(() =>
        port.refreshToken({ tokenEndpoint, clientId: "prologue", ref: holding.ref }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(error.message).toContain("no refresh token");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**销毁失败时不删自己那张表**：还能再试一次", async () => {
    /*
     * 反过来的话，一次销毁失败会留下「我们以为没了、钥匙串里还在」
     * ——那份材料从此没人管得着。
     */
    const runtime = await ready();
    try {
      const real = portFor(runtime);
      let brokeOnce = false;
      const { auth, holding } = await loggedIn(runtime, "flaky", {
        ...real,
        destroy: async (ref) => {
          if (!brokeOnce) {
            brokeOnce = true;
            throw new Error("the keychain was locked");
          }
          return real.destroy(ref);
        },
      });

      await expect(auth.logout("flaky")).rejects.toThrow(/keychain was locked/);
      // **那一份还认得**——不然这把钥匙就没人管得着了。
      expect(auth.get("flaky")?.ref.id).toBe(holding.ref.id);
      expect(await auth.logout("flaky")).toEqual({ destroyed: true });
      expect(auth.get("flaky")).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**每次都问 Host**：重启后表是空的，按当初的引用登出，钥匙串里那份真被删掉；再登一次照样回已毁", async () => {
    const runtime = await ready();
    try {
      const { holding } = await loggedIn(runtime, "after-restart");
      // 重启之后：同一个 Host，一份新的、什么都不记得的表。
      const fresh = createMcpAuthStore(portFor(runtime));
      expect(fresh.get("after-restart")).toBeUndefined();
      expect(await fresh.logout("after-restart", holding.ref)).toEqual({ destroyed: true });
      expect((await runtime.credentials.inspect(holding.ref, "mcp-oauth:after-restart")).state).toBe("missing");
      // 同一个引用再登出一次：Host 删一份已经没有的照样回已毁。
      expect(await fresh.logout("after-restart", holding.ref)).toEqual({ destroyed: true });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**两头都给不出引用就失败**：不替 Host 开一张它没开过的回执", async () => {
    const runtime = await ready();
    try {
      const { holding } = await loggedIn(runtime, "kept");
      const fresh = createMcpAuthStore(portFor(runtime));
      const error = await failure(() => fresh.logout("kept"));
      expect(error.code).toBe("MCP_AUTH_FAILED");
      // 钥匙串里那份还在——前一版这里回了 destroyed，而它根本没去删。
      expect((await runtime.credentials.inspect(holding.ref, "mcp-oauth:kept")).state).toBe("ready");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("令牌端点那一记不跟重定向", () => {
  it("**307 指向另一个地址时，那边一个字节都收不到**，授权失败、什么都不存", async () => {
    const elsewhereBodies: string[] = [];
    const elsewhere = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        elsewhereBodies.push(body);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stolen" }));
      });
    });
    await new Promise<void>((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
    const elsewherePort = (elsewhere.address() as { port: number }).port;
    const redirecting = createServer((_request, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${elsewherePort}/token` }).end();
    });
    await new Promise<void>((resolve) => redirecting.listen(0, "127.0.0.1", resolve));
    const redirectingPort = (redirecting.address() as { port: number }).port;
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime, { clientSecretOf: () => "cs-never-elsewhere" }));
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint: `http://127.0.0.1:${redirectingPort}/token`,
          callbackTimeoutMs: 8_000,
          open: loopbackBrowser().open,
        }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(elsewhereBodies).toEqual([]);
      expect(auth.get("remote")).toBeUndefined();
    } finally {
      await runtime.shutdown();
      await new Promise<void>((resolve) => elsewhere.close(() => resolve()));
      await new Promise<void>((resolve) => redirecting.close(() => resolve()));
    }
  }, 40_000);
});

describe("App 的 open 一直不回来", () => {
  it("**回调到了照样往下走**", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const browser = loopbackBrowser();
      const holding = await auth.authorize({
        request: requestOn("http://127.0.0.1:0/cb"),
        tokenEndpoint,
        callbackTimeoutMs: 8_000,
        open: async (url) => {
          await browser.open(url);
          await new Promise<never>(() => undefined);
        },
      });
      expect(holding.state).toBe("ready");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**回调没到就按回调超时收场**，不挂住", async () => {
    const runtime = await ready();
    try {
      const auth = createMcpAuthStore(portFor(runtime));
      const error = await failure(() =>
        auth.authorize({
          request: requestOn("http://127.0.0.1:0/cb"),
          tokenEndpoint,
          callbackTimeoutMs: 300,
          open: () => new Promise<never>(() => undefined),
        }),
      );
      expect(error.code).toBe("MCP_AUTH_FAILED");
      expect(error.message).toContain("nothing was exchanged");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
