import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeHost } from "../src/node.js";
import { createServer, request as httpRequest, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
  type WebSearchAdapter,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-live-redirect-probe-0123456789";
const stores: string[] = [];

afterEach(() => {
  while (stores.length > 0) {
    const dir = stores.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function nodeHost(options: Parameters<typeof createNodeHost>[0] = {}) {
  const storageRoot = mkdtempSync(join(tmpdir(), "hn-"));
  stores.push(storageRoot);
  return createNodeHost({ ...options, storageRoot });
}

function ingress(text: string): { plaintext: Uint8Array } {
  return { plaintext: new TextEncoder().encode(text) };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

/** 起一个真的会 302 的本机服务，并记下每次请求带了什么头。 */
function redirector(location: string): Promise<{
  server: Server;
  port: number;
  seen: { path: string; hadKey: boolean }[];
}> {
  const seen: { path: string; hadKey: boolean }[] = [];
  const server = createServer((request, response) => {
    seen.push({
      path: request.url ?? "",
      hadKey: request.headers["x-api-key"] !== undefined,
    });
    if (request.url === "/start") {
      response.writeHead(302, { location });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("landed");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({ server, port, seen });
    });
  });
}

// 真实 Host 证据：真实 HTTP 服务、真实 302、真实请求头。
describe("真实 Node Host 的出网闸", () => {
  it("未声明放行时出网为零", async () => {
    const host = nodeHost();
    await createRuntime({ app: APP, host, require: ["network"] });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const error = await failure(() =>
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 2000,
        authScheme: "x-api-key",
      }),
    );
    expect(error.code).toBe("NETWORK_CHANNEL_DENIED");
  });

  // 完成门第二句：**放行一个通道不等于放行另一个**。
  it("只放行模型后，网页抓取仍然被拒", async () => {
    const host = nodeHost();
    await createRuntime({ app: APP, host, network: { model: true }, require: ["network"] });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const target = {
      endpoint: "https://example.com/page",
      credentialRef: written.ref,
      body: new TextEncoder().encode("{}"),
      timeoutMs: 2000,
      authScheme: "x-api-key" as const,
    };

    // 网页通道没放行——请求发不出去。
    const denied = await failure(() => host.prepareModelNetwork({ channel: "web", ...target }));
    expect(denied.code).toBe("NETWORK_CHANNEL_DENIED");

    // 同一个地址走已放行的模型通道就能过闸。
    // 说明拒绝来自**通道**，不是地址恰好也不合格。
    await expect(host.prepareModelNetwork({ channel: "model", ...target })).resolves.toBeDefined();
  });

  it("重定向到私网时停在那一跳，且密钥没送到第二跳", async () => {
    // 第一跳是显式放行的回环，第二跳指向云元数据地址——典型的
    // 「用一个能过闸的名字把流量引到内网」。
    const { server, port, seen } = await redirector("http://169.254.169.254/latest/meta-data");
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { model: true, loopback: true },
      });
      const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
      const handle = await host.prepareModelNetwork({
        channel: "model",
        endpoint: `http://127.0.0.1:${port}/start`,
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      });

      const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => {} }));
      // 元数据地址在私网段里，且来源也变了；两条判据哪条先命中都算挡住。
      expect(["NETWORK_TARGET_DENIED", "NETWORK_CREDENTIAL_ORIGIN_MISMATCH"]).toContain(error.code);
      expect(error.safeMessage).not.toContain(KEY);

      // 真的只打了第一跳，而且第二跳根本没发出去。
      expect(seen.length).toBe(1);
      expect(seen[0]?.path).toBe("/start");
    } finally {
      server.close();
    }
  });

  it("同来源的重定向照常跟完，密钥只送给这一个来源", async () => {
    const { server, port, seen } = await redirector("/landed");
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { model: true, loopback: true },
      });
      const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
      const handle = await host.prepareModelNetwork({
        channel: "model",
        endpoint: `http://127.0.0.1:${port}/start`,
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      });

      const outcome = await host.executeModelNetwork({ handle, onFrame: () => {} });
      expect(outcome).toBe("completed");
      expect(seen.map((entry) => entry.path)).toEqual(["/start", "/landed"]);
      // 同来源，所以两跳都带认证是对的。
      expect(seen.every((entry) => entry.hadKey)).toBe(true);
    } finally {
      server.close();
    }
  });

  it("回环默认关：同一个地址不放行 loopback 就打不通", async () => {
    const { server, port } = await redirector("/landed");
    try {
      const host = nodeHost();
      await createRuntime({ app: APP, host, require: ["network"], network: { model: true } });
      const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
      const error = await failure(() =>
        host.prepareModelNetwork({
          channel: "model",
          endpoint: `http://127.0.0.1:${port}/start`,
          credentialRef: written.ref,
          body: new TextEncoder().encode("{}"),
          timeoutMs: 2000,
          authScheme: "x-api-key",
        }),
      );
      expect(error.code).toBe("NETWORK_TARGET_DENIED");
    } finally {
      server.close();
    }
  });

  /*
   * 名字是公网、地址在内网。
   *
   * 只看主机名的闸挡不住这个：一个看起来正常的公网域名，A 记录可以指向
   * `169.254.169.254`。这正是「DNS 不现场乱解析」要挡的形状——放行之前
   * 把它真的解析一遍，**逐个地址核**。
   *
   * 解析器是注入的：真去查一个公网域名的话，这条会随环境时绿时红
   * （企业 DNS、拦截、离线）。换掉接线不换语义。
   */
  it("主机名是公网的，但解析进私网时仍然被拒", async () => {
    const host = nodeHost({
      resolveHost: async () => ["169.254.169.254"],
    });
    await createRuntime({ app: APP, host, require: ["network"], network: { model: true } });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });

    const error = await failure(() =>
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://looks-legit.example.com/v1",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      }),
    );
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    // 理由说的是「解析进了私网」，不是「名字不对」——两者对调用方意思不同。
    expect(error.safeMessage).toMatch(/private or link-local/i);
    expect(error.safeMessage).not.toContain(KEY);
  });

  it("多个地址里只要有一个在私网，整次就拒——不挑一个公网的连", async () => {
    const host = nodeHost({
      // 第一个是公网，第二个在私网。
      resolveHost: async () => ["93.184.216.34", "10.0.0.7"],
    });
    await createRuntime({ app: APP, host, require: ["network"], network: { model: true } });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const error = await failure(() =>
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://mixed.example.com/v1",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      }),
    );
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
  });

  it("解析不出来是明确失败，不是「先发出去再说」", async () => {
    const host = nodeHost({
      resolveHost: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    await createRuntime({ app: APP, host, require: ["network"], network: { model: true } });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const error = await failure(() =>
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://nowhere.example.com/v1",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      }),
    );
    // 解析失败有自己的码（可以再试），不和地址闸按策略的拒绝混在一起（113-7 R4-01）。
    expect(error.code).toBe("NETWORK_RESOLVE_FAILED");
    expect(error.safeMessage).toMatch(/resolved/i);
  });

  it("解析出空清单也是拒——「没有地址」不等于「随便连」", async () => {
    const host = nodeHost({ resolveHost: async () => [] });
    await createRuntime({ app: APP, host, require: ["network"], network: { model: true } });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const error = await failure(() =>
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://empty.example.com/v1",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      }),
    );
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
  });
});

describe("Host 网络合同增量：方法、元数据、取消、UTF-8", () => {
  async function loopbackServer(
    handler: (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => void,
  ): Promise<{ server: Server; port: number; hits: number[] }> {
    const hits: number[] = [];
    const server = createServer((request, response) => {
      hits.push(1);
      handler(request, response);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as { port: number }).port;
    return { server, port, hits };
  }
  /**
   * App 点了名的局域网主机 `lan.test`：名字钉到一个局域网地址（只交给代理去连），一台本机正向代理把明文请求
   * 落到本机目标服务上。网页通道上这是唯一能走明文、能到私网的路（113-7 R4-01 M1）。
   */
  async function lanHost(network: Record<string, unknown> = {}) {
    const proxy = createServer((request, response) => {
      const target = new URL(request.url ?? "");
      const upstream = httpRequest({ host: "127.0.0.1", port: Number(target.port), method: request.method, path: `${target.pathname}${target.search}`, headers: request.headers },
        (res) => { response.writeHead(res.statusCode ?? 502, res.headers); res.pipe(response); });
      upstream.on("error", () => { response.writeHead(502); response.end(); });
      request.pipe(upstream);
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", () => resolve()));
    const proxyPort = (proxy.address() as { port: number }).port;
    const host = nodeHost({
      resolveHost: async (hostname: string) => (hostname === "lan.test" ? ["10.9.8.7"] : hostname === "rebind.test" ? ["127.0.0.1"] : [hostname]),
      network: { allowedPrivateHosts: ["lan.test"], proxy: { url: `http://127.0.0.1:${proxyPort}`, noProxy: ["127.0.0.1"] }, ...network },
    });
    return { host, close: () => { proxy.closeAllConnections(); proxy.close(); } };
  }


  it("DELETE 只允许 mcp 通道，model/web 派出前拒绝且零外发", async () => {
    const { server, port, hits } = await loopbackServer((_request, response) => {
      response.writeHead(200);
      response.end("{}");
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { model: true, web: true, mcp: true, loopback: true },
      });
      const deniedModel = await failure(() =>
        host.prepareModelNetwork({
          channel: "model",
          endpoint: `http://127.0.0.1:${port}/`,
          body: new Uint8Array(0),
          timeoutMs: 1000,
          authScheme: "none",
          method: "DELETE",
        }),
      );
      expect(deniedModel.code).toBe("MODEL_NETWORK_FAILED");
      const deniedWeb = await failure(() =>
        host.prepareModelNetwork({
          channel: "web",
          endpoint: `http://127.0.0.1:${port}/`,
          body: new Uint8Array(0),
          timeoutMs: 1000,
          authScheme: "none",
          method: "DELETE",
        }),
      );
      expect(deniedWeb.code).toBe("MODEL_NETWORK_FAILED");
      expect(hits.length).toBe(0);
      const handle = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 1000,
        authScheme: "none",
        method: "DELETE",
      });
      const seen: { status?: number } = {};
      await host.executeModelNetwork({
        handle,
        onFrame: () => undefined,
        onResponse: (info) => {
          seen.status = info.status;
        },
      });
      expect(seen.status).toBe(200);
      expect(hits.length).toBe(1);
    } finally {
      server.close();
    }
  });

  it("onResponse 先于 onFrame，非 2xx 可见；不传回调时仍抛 MODEL_HTTP_ERROR", async () => {
    const { server, port } = await loopbackServer((_request, response) => {
      response.writeHead(404, {
        "content-type": "application/json",
        "mcp-session-id": "sess-live",
      });
      response.end('{"error":"gone"}');
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { mcp: true, loopback: true },
      });
      const handle = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 2000,
        authScheme: "none",
      });
      const order: string[] = [];
      await host.executeModelNetwork({
        handle,
        onResponse: (info) => {
          order.push(`status:${info.status}`);
          expect(info.contentType).toContain("application/json");
          expect(info.mcpSessionId).toBe("sess-live");
        },
        onFrame: (chunk) => {
          order.push(`frame:${chunk}`);
        },
      });
      expect(order[0]).toBe("status:404");
      expect(order.some((one) => one.startsWith("frame:"))).toBe(true);

      const again = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 2000,
        authScheme: "none",
      });
      const error = await failure(() => host.executeModelNetwork({ handle: again, onFrame: () => undefined }));
      expect(error.code).toBe("MODEL_HTTP_ERROR");
    } finally {
      server.close();
    }
  });

  it("UTF-8 中文在字节中间分块仍是同一段文字", async () => {
    const payload = Buffer.from("你好世界", "utf8");
    const { server, port } = await loopbackServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.write(payload.subarray(0, 2));
      setTimeout(() => {
        response.end(payload.subarray(2));
      }, 20);
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { mcp: true, loopback: true },
      });
      const handle = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      let text = "";
      await host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          text += chunk;
        },
      });
      expect(text).toBe("你好世界");
    } finally {
      server.close();
    }
  });

  it("同一 handle 只派出一次；执行前取消零外发", async () => {
    const { server, port, hits } = await loopbackServer((_request, response) => {
      response.writeHead(200);
      response.end("ok");
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { mcp: true, loopback: true },
      });
      const first = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      await host.executeModelNetwork({ handle: first, onFrame: () => undefined });
      const replay = await failure(() =>
        host.executeModelNetwork({ handle: first, onFrame: () => undefined }),
      );
      expect(replay.code).toBe("CREDENTIAL_USE_TOKEN_SPENT");
      expect(hits.length).toBe(1);

      const second = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      await host.cancelModelNetwork(second);
      const cancelled = await host.executeModelNetwork({ handle: second, onFrame: () => undefined });
      expect(cancelled).toBe("cancelled");
      expect(hits.length).toBe(1);
      const inspected = await host.inspectModelNetwork(second);
      expect(inspected.status).toBe("cancelled");
      expect(inspected.dispatched).toBe(false);
    } finally {
      server.close();
    }
  });

  it("执行中取消后迟到流不再回调", async () => {
    const { server, port } = await loopbackServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.write("early");
      setTimeout(() => {
        response.end("late");
      }, 200);
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { mcp: true, loopback: true },
      });
      const handle = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      const frames: string[] = [];
      const running = host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          frames.push(chunk);
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      await host.cancelModelNetwork(handle);
      const outcome = await running;
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(outcome).toBe("cancelled");
      expect(frames.join("")).not.toContain("late");
      const inspected = await host.inspectModelNetwork(handle);
      expect(inspected.status).toBe("cancelled");
    } finally {
      server.close();
    }
  });

  it("未传 onResponse 时不读无关 MCP-Session-Id；web 通道也不交出它", async () => {
    const huge = "x".repeat(4097);
    const { server, port } = await loopbackServer((_request, response) => {
      response.writeHead(200, {
        "content-type": "text/plain",
        "mcp-session-id": huge,
      });
      response.end("ok");
    });
    const lan = await lanHost();
    try {
      const host = lan.host;
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { web: true, mcp: true, loopback: true },
      });
      // 网页通道不吃回环开关：走 App 点了名的局域网主机（113-7 R4-01 M1）。
      const omitted = await host.prepareModelNetwork({
        channel: "web",
        endpoint: `http://lan.test:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      const outcome = await host.executeModelNetwork({ handle: omitted, onFrame: () => undefined });
      expect(outcome).toBe("completed");

      const web = await host.prepareModelNetwork({
        channel: "web",
        endpoint: `http://lan.test:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      let info: { mcpSessionId?: string } | undefined;
      await host.executeModelNetwork({
        handle: web,
        onFrame: () => undefined,
        onResponse: (held) => {
          info = held;
        },
      });
      expect(info?.mcpSessionId).toBeUndefined();
    } finally {
      lan.close();
      server.close();
    }
  });

  it("网页通道不吃回环开关（113-7 R4-01 M1）：http 与 https 到回环、私网、链路本地 / 云元数据、解析到回环的名字都被拒，零请求；App 点了名的局域网主机照通", async () => {
    const { server, port, hits } = await loopbackServer((_request, response) => { response.writeHead(200, { "content-type": "text/plain" }); response.end("reached"); });
    const lan = await lanHost();
    try {
      const host = lan.host;
      // 模型在本机：App 为它开了回环。这个开关不该让网页通道到回环。
      await createRuntime({ app: APP, host, require: ["network"], network: { model: true, web: true, loopback: true } });
      for (const endpoint of [
        `http://127.0.0.1:${port}/`, `https://127.0.0.1:${port}/`, `http://localhost:${port}/`, `https://localhost:${port}/`,
        "http://10.0.0.5/", "https://10.0.0.5/", "https://192.168.1.2/", "http://169.254.169.254/latest/meta-data", "https://169.254.169.254/latest/meta-data",
        `https://rebind.test:${port}/`,
      ]) {
        const refused = await failure(() => host.prepareModelNetwork({ channel: "web", endpoint, body: new Uint8Array(0), timeoutMs: 2000, authScheme: "none" }));
        expect(refused.code, endpoint).toBe("NETWORK_TARGET_DENIED");
      }
      expect(hits).toHaveLength(0);
      // App 点了名的局域网主机：网页通道照通（明文也行）。
      const named = await host.prepareModelNetwork({ channel: "web", method: "GET", endpoint: `http://lan.test:${port}/`, body: new Uint8Array(0), timeoutMs: 2000, authScheme: "none" });
      const frames: string[] = [];
      expect(await host.executeModelNetwork({ handle: named, onFrame: (frame) => frames.push(frame) })).toBe("completed");
      expect(frames.join("")).toContain("reached");
      expect(hits).toHaveLength(1);
    } finally {
      lan.close();
      server.close();
    }
  });

  it("App 连同端口点名的回环主机：网页搜索与 fetch-page 都到得了；同一台主机没点名的端口、重定向到没点名的端口都拒（113-7 R4-01）", async () => {
    const search = await loopbackServer((request, response) => {
      if ((request.url ?? "").startsWith("/hop")) {
        response.writeHead(302, { location: `http://127.0.0.1:${unnamed.port}/` });
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ results: [{ title: "Local", url: "https://example.com/a", snippet: "LOCAL-HIT" }] }));
    });
    const unnamed = await loopbackServer((_request, response) => { response.writeHead(200); response.end("unnamed"); });
    const adapter: WebSearchAdapter = {
      protocol: "local-search", authScheme: "none", maxPerCall: 10, extraHeaders: () => ({}),
      buildBody: ({ request }) => ({ bytes: new TextEncoder().encode(JSON.stringify({ q: request.query })) }),
      readOutcome: (body) => ({
        hits: (JSON.parse(body) as { results: { title: string; url: string; snippet: string }[] }).results
          .map((one) => ({ ...one, publishedAt: undefined, score: undefined })),
        answer: undefined, spend: { amount: undefined, currency: undefined },
      }),
    };
    try {
      // 名单只来自 App 配置：连同端口点名。
      const host = nodeHost({ network: { allowedPrivateHosts: [`127.0.0.1:${search.port}`] } });
      const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, web: true, loopback: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }], webSearchAdapters: [adapter] });
      const found = await runtime.webSearch.search({ protocol: "local-search", endpoint: `http://127.0.0.1:${search.port}/search`, query: "local" });
      expect(found.hits.map((one) => one.snippet)).toEqual(["LOCAL-HIT"]);
      // 同一台主机上没点名的端口：拒，零请求。
      const refused = await failure(() => runtime.webSearch.search({ protocol: "local-search", endpoint: `http://127.0.0.1:${unnamed.port}/search`, query: "local" }));
      expect(refused.code).toBe("NETWORK_TARGET_DENIED");
      expect(unnamed.hits).toHaveLength(0);
      // fetch-page 同一条规则。
      const grant = await runtime.workspace.authorize({ path: mkdtempSync(join(tmpdir(), "hn-root-")) });
      const runner = runtime.createSystemToolRunner(grant.ref);
      const fetchPage = runtime.systemTools.find((one) => one.name === "fetch-page")!.registration;
      const page = await runner({ registration: fetchPage, args: { url: `http://127.0.0.1:${search.port}/page` } });
      expect(typeof page === "string" ? page : page.text).toContain("LOCAL-HIT");
      const unnamedPage = await failure(() => runner({ registration: fetchPage, args: { url: `http://127.0.0.1:${unnamed.port}/page` } }));
      expect(unnamedPage.code).toBe("NETWORK_TARGET_DENIED");
      // 点名的那个端口一跳重定向到没点名的端口：拒，没点名的那台一次请求都没收到。
      const hopped = await failure(() => runner({ registration: fetchPage, args: { url: `http://127.0.0.1:${search.port}/hop` } }));
      expect(hopped.code).toBe("NETWORK_TARGET_DENIED");
      expect(unnamed.hits).toHaveLength(0);
      await runtime.shutdown();
    } finally {
      search.server.close();
      unnamed.server.close();
    }
  });

  it("网页通道上一跳重定向到回环被拒，回环那台一次请求都没收到（113-7 R4-01 M1）", async () => {
    const inner = await loopbackServer((_request, response) => { response.writeHead(200); response.end("secret"); });
    const outer = await loopbackServer((_request, response) => { response.writeHead(302, { location: `http://127.0.0.1:${inner.port}/` }); response.end(); });
    const lan = await lanHost();
    try {
      const host = lan.host;
      await createRuntime({ app: APP, host, require: ["network"], network: { model: true, web: true, loopback: true } });
      const handle = await host.prepareModelNetwork({ channel: "web", method: "GET", endpoint: `http://lan.test:${outer.port}/`, body: new Uint8Array(0), timeoutMs: 2000, authScheme: "none" });
      const frames: string[] = [];
      const ran = await host.executeModelNetwork({ handle, onFrame: (frame) => frames.push(frame) }).then((state) => state, (error: PrologueError) => error.code);
      expect(ran).not.toBe("completed");
      expect(frames.join("")).not.toContain("secret");
      expect(outer.hits).toHaveLength(1);
      expect(inner.hits).toHaveLength(0);
    } finally {
      lan.close();
      inner.server.close();
      outer.server.close();
    }
  });

  it("mcp 通道上空的 session id 仍交给调用方，不当成没有", async () => {
    const { server, port } = await loopbackServer((_request, response) => {
      response.writeHead(200, {
        "content-type": "application/json",
        "mcp-session-id": "",
      });
      response.end("{}");
    });
    try {
      const host = nodeHost();
      await createRuntime({
        app: APP,
        host,
        require: ["network"],
        network: { mcp: true, loopback: true },
      });
      const handle = await host.prepareModelNetwork({
        channel: "mcp",
        endpoint: `http://127.0.0.1:${port}/`,
        body: new Uint8Array(0),
        timeoutMs: 2000,
        authScheme: "none",
      });
      let sessionId: string | undefined;
      await host.executeModelNetwork({
        handle,
        onFrame: () => undefined,
        onResponse: (info) => {
          sessionId = info.mcpSessionId;
        },
      });
      expect(sessionId).toBe("");
    } finally {
      server.close();
    }
  });
});

// 真实 Host 证据：真实本机 HTTP 服务、真实 TCP 重置，只走 Host 公开口。
describe("拒绝原因归类与首包前断流（D-36 / BLIND-19）", () => {
  async function serve(
    handler: (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => void,
  ): Promise<{ server: Server; port: number }> {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    return { server, port: (server.address() as { port: number }).port };
  }

  async function modelCall(port: number, options: Parameters<typeof createNodeHost>[0] = {}) {
    const host = nodeHost(options);
    const runtime = await createRuntime({ app: APP, host, require: ["network"], network: { model: true, loopback: true } });
    const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: `http://127.0.0.1:${port}/v1`,
      credentialRef: written.ref,
      body: new TextEncoder().encode("{}"),
      timeoutMs: 5_000,
      authScheme: "x-api-key",
    });
    return { host, runtime, handle };
  }

  it("400 溢出：本机读 ≤4 KiB 归成 providerReason，原文不进消息；对方不收尾也不拖住", async () => {
    const providerText = "This model's maximum context length is 8192 tokens. req-PRIVATE-0001";
    const { server, port } = await serve((_request, response) => {
      response.writeHead(400, { "content-type": "application/json" });
      // 归类那句在最前面，后面是远超 4 KiB 的填充，而且**一直不收尾**——读满上限就该停手。
      response.write(JSON.stringify({ error: { message: providerText, code: "context_length_exceeded" } }));
      response.write("x".repeat(64 * 1024));
    });
    try {
      const { host, runtime, handle } = await modelCall(port);
      const started = Date.now();
      const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => undefined }));
      expect(Date.now() - started).toBeLessThan(3_000);
      expect(error.code).toBe("MODEL_HTTP_ERROR");
      expect(error.status).toBe(400);
      expect(error.providerReason).toBe("context-overflow");
      expect(error.safeMessage).not.toContain("PRIVATE");
      expect(error.safeMessage).not.toContain("maximum context length");
      expect(JSON.stringify(error)).not.toContain("PRIVATE");
      expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", retryable: false });
      await runtime.shutdown();
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("422 参数不认、400 认不出的原因：前者归 param-unsupported，后者不猜", async () => {
    let body = "";
    let status = 422;
    const { server, port } = await serve((_request, response) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body);
    });
    try {
      body = JSON.stringify({ error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model.", code: "unsupported_parameter" } });
      const first = await modelCall(port);
      const unsupported = await failure(() => first.host.executeModelNetwork({ handle: first.handle, onFrame: () => undefined }));
      expect(unsupported.providerReason).toBe("param-unsupported");
      await first.runtime.shutdown();
      status = 400;
      body = JSON.stringify({ error: { message: "Something else went wrong." } });
      const second = await modelCall(port);
      const plain = await failure(() => second.host.executeModelNetwork({ handle: second.handle, onFrame: () => undefined }));
      expect(plain.code).toBe("MODEL_HTTP_ERROR");
      expect(plain.providerReason).toBeUndefined();
      await second.runtime.shutdown();
    } finally {
      server.close();
    }
  });

  it("200 收头后一个字节都没到就被重置：默认就报可重试（没回答那一类）；已吐出字节再断：一律不许重发", async () => {
    let sendFirst = false;
    const { server, port } = await serve((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.flushHeaders();
      if (sendFirst) response.write('data: {"choices":[{"delta":{"content":"half"}}]}\n\n');
      setTimeout(() => response.socket?.resetAndDestroy(), 50);
    });
    try {
      // 默认（不用 retryUnansweredModelCalls）：可重试、标为「没回答」，错误本身也带 retryable 供手动重试。
      const empty = await modelCall(port);
      const dropped = await failure(() => empty.host.executeModelNetwork({ handle: empty.handle, onFrame: () => undefined }));
      expect(dropped.code).toBe("MODEL_NETWORK_FAILED");
      expect(dropped.retryable).toBe(true);
      expect(await empty.host.inspectModelNetwork(empty.handle)).toMatchObject({ status: "failed", dispatched: true, retryable: true, unanswered: true });
      await empty.runtime.shutdown();

      sendFirst = true;
      const partial = await modelCall(port, { retryUnansweredModelCalls: true });
      const frames: string[] = [];
      const cut = await failure(() => partial.host.executeModelNetwork({ handle: partial.handle, onFrame: (frame) => frames.push(frame) }));
      expect(frames.join("")).toContain("half");
      expect(cut.retryable).toBeUndefined();
      const inspected = await partial.host.inspectModelNetwork(partial.handle);
      expect(inspected).toMatchObject({ status: "failed", dispatched: true, retryable: false });
      expect(inspected.unanswered).toBeUndefined();
      await partial.runtime.shutdown();
    } finally {
      server.close();
    }
  });
});


describe("改图下载的每一跳：回环按来源判，明文和第一跳同一条", () => {
  /** 本机模型服务：`/v1` 回一行 JSON；`/to-*` 把下载 302 到别处。 */
  async function fixture(where: Record<string, string>) {
    const server = createServer((request, response) => {
      request.resume();
      request.on("end", () => {
        const location = where[request.url ?? ""];
        if (location !== undefined) { response.writeHead(302, { location }); response.end(); return; }
        response.writeHead(200, { "content-type": "application/json" });
        response.end("{\"ok\":true}");
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    const origin = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
    const storageRoot = mkdtempSync(join(tmpdir(), "host-image-hop-"));
    stores.push(storageRoot);
    let dispatches = 0;
    const host = createNodeHost({
      storageRoot,
      // 公网写法的名字，解析进回环 / 点了名的局域网主机。
      resolveHost: async (name) => (name === "loop.example" ? ["127.0.0.1"] : name === "lan.example" ? ["10.0.0.7"] : ["93.184.216.34"]),
      network: { allowedPrivateHosts: ["lan.example"], env: {} },
      beforeNetworkDispatch: () => { dispatches += 1; },
    });
    await host.handshake({ app: APP });
    await host.allowNetwork({ model: true, loopback: true });
    const parent = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/v1`, body: new TextEncoder().encode("{}"), timeoutMs: 10_000, authScheme: "none",
    });
    expect(await host.executeModelNetwork({ handle: parent, onFrame: () => undefined })).toBe("completed");
    const download = async (path: string) => {
      const handle = await host.prepareModelNetwork({
        channel: "model", endpoint: `${origin}${path}`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
        authScheme: "none", imageDownloadOf: parent, maxResponseBytes: 1024,
      });
      return host.executeModelNetwork({ handle, onFrame: () => undefined, onBytes: () => undefined }).then(
        (outcome) => outcome,
        (error: PrologueError) => error.code,
      );
    };
    return { download, dispatches: () => dispatches, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }) };
  }

  it("跳到一个解析进回环的公网名字：在那一跳拒，一个字节都不发过去", async () => {
    const f = await fixture({ "/to-loop": "https://loop.example/x.png" });
    try {
      const before = f.dispatches();
      expect(await f.download("/to-loop")).toBe("NETWORK_TARGET_DENIED");
      // 只派出了第一跳（原模型来源上的 `/to-loop`）；去 `loop.example` 的那一跳没派出。
      expect(f.dispatches() - before).toBe(1);
    } finally { await f.close(); }
  });

  it("跳到点了名的局域网主机：只走 https，和第一跳同一条；明文拒", async () => {
    const f = await fixture({ "/to-lan-plain": "http://lan.example/x.png" });
    try {
      const before = f.dispatches();
      expect(await f.download("/to-lan-plain")).toBe("NETWORK_TARGET_DENIED");
      expect(f.dispatches() - before).toBe(1);
    } finally { await f.close(); }
  });
});
