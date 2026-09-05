import { createNodeHost } from "../src/node.js";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-live-redirect-probe-0123456789";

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
    const host = createNodeHost();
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
    const host = createNodeHost();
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
      const host = createNodeHost();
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
      const host = createNodeHost();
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
      const host = createNodeHost();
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
    const host = createNodeHost({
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
    const host = createNodeHost({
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
    const host = createNodeHost({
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
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(error.safeMessage).toMatch(/resolved/i);
  });

  it("解析出空清单也是拒——「没有地址」不等于「随便连」", async () => {
    const host = createNodeHost({ resolveHost: async () => [] });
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
