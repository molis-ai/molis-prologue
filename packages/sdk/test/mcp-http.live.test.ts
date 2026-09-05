import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  openMcpHttp,
  type McpHttpPort,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;
let server: Server;
let port: number;
/** 收到的请求头。**用来验「没钥匙就一个认证头也不加」。** */
let seenAuth: (string | undefined)[] = [];

/**
 * 一个**真的** HTTP MCP 服务端。
 *
 * 起在回环上，走真 socket、真 HTTP。假一个 fetch 只能证明我们怎么拼
 * 请求，证明不了这一路能不能穿过出网闸。
 */
beforeEach(async () => {
  store = mkdtempSync(join(tmpdir(), "mcph-"));
  seenAuth = [];
  server = createServer((request, response) => {
    seenAuth.push(request.headers.authorization);
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      let held: { id?: number; method?: string; params?: { name?: string } } = {};
      try {
        held = JSON.parse(body.trim()) as typeof held;
      } catch {
        // 读不懂就当没有 id，下面会回一条错误。
      }
      const say = (value: unknown): void => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(`${JSON.stringify(value)}\n`);
      };
      if (held.method === "initialize") {
        // 先塞一条**通知**和一条**服务端请求**，两条都不该被当成答复。
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/ready" })}\n`);
        response.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: held.id, method: "sampling/createMessage" })}\n`,
        );
        response.end(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: "2024-11-05",
              serverInfo: { name: "http-fixture", version: "1" },
            },
          })}\n`,
        );
        return;
      }
      if (held.method === "tools/list") {
        say({
          jsonrpc: "2.0",
          id: held.id,
          result: {
            tools: [
              {
                name: "lookup",
                description: "Look something up",
                inputSchema: {
                  type: "object",
                  properties: { q: { type: "string" } },
                  required: ["q"],
                },
              },
            ],
          },
        });
        return;
      }
      if (held.params?.name === "boom") {
        say({ jsonrpc: "2.0", id: held.id, error: { code: -32001, message: "it exploded" } });
        return;
      }
      if (held.params?.name === "silent") {
        // 回来了，但**没有这一笔的答复**。
        say({ jsonrpc: "2.0", id: 9999, result: {} });
        return;
      }
      say({ jsonrpc: "2.0", id: held.id, result: { content: [{ type: "text", text: "found it" }] } });
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  port = (server.address() as { port: number }).port;
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  rmSync(store, { recursive: true, force: true });
});

async function ready(allow: { mcp?: boolean } = { mcp: true }): Promise<{
  readonly runtime: Runtime;
  readonly port: McpHttpPort;
}> {
  /*
   * 同一个 Host 实例给两边：`createRuntime` 那一步会按 `network` 调
   * `allowNetwork`，出网闸的状态就落在这个实例上——换一个实例，闸是
   * 关着的，而那样测出来的「出不去」和真实原因没关系。
   */
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    // **回环要显式打开**，明文 HTTP 也一样。
    network: { ...allow, loopback: true },
  });
  const held: McpHttpPort = {
    prepareModelNetwork: (request) => host.prepareModelNetwork(request as never),
    executeModelNetwork: (request) => host.executeModelNetwork(request as never),
  };
  return { runtime, port: held };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("真的连上一个 HTTP MCP 服务", () => {
  it("**握手、拉工具快照，都穿过真出网闸**", async () => {
    const { runtime, port: net } = await ready();
    try {
      const session = await openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      });
      expect(session.serverName).toBe("http-fixture");
      expect(session.tools.map((one) => one.name)).toEqual(["lookup"]);
      // 对方声明的形状真的带回来了。
      expect(JSON.stringify(session.tools[0]?.inputShape)).toContain("q");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**通知和服务端请求都不当成答复**", async () => {
    // fixture 在握手响应里先塞了这两条。认错的话，握手会读到一份空的。
    const { runtime, port: net } = await ready();
    try {
      const session = await openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      });
      expect(session.serverName).toBe("http-fixture");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**没给钥匙就一个认证头也不加**", async () => {
    // 编一个空 Bearer 出去，对方会把它当成一次失败的认证而不是「没带」。
    const { runtime, port: net } = await ready();
    try {
      await openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      });
      expect(seenAuth.length).toBeGreaterThan(0);
      expect(seenAuth.every((one) => one === undefined)).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**没放行 `mcp` 通道就出不去**", async () => {
    /*
     * 放行了网页不等于放行了 MCP：前者是读一页公开内容，后者是让一个
     * 外部服务往这台机器上挂一批能被模型点名的工具。
     */
    const { runtime, port: net } = await ready({ mcp: false });
    try {
      const failed = await failure(() =>
        openMcpHttp({
          port: net,
          spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
          clientName: "prologue-test",
        }),
      );
      // 「这条通道从来没放行过」是它自己的码，和地址被闸掉分得开。
      expect(failed.code).toBe("NETWORK_CHANNEL_DENIED");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**对方拒了是失败，而且它写不了我们的错误文本**", async () => {
    const { runtime, port: net } = await ready();
    try {
      const session = await openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      });
      const failed = await failure(() =>
        session.request((id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "boom", arguments: {} },
        })),
      );
      expect(failed.code).toBe("MCP_CALL_FAILED");
      expect(failed.safeMessage).not.toContain("it exploded");
      expect(failed.safeMessage).toContain("-32001");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**一次往返没带回这一笔的答复,不给一份空结果**", async () => {
    // 空结果会被当成「对方说没有」，而实际上是我们没读到它说的话。
    const { runtime, port: net } = await ready();
    try {
      const session = await openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      });
      const failed = await failure(() =>
        session.request((id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "silent", arguments: {} },
        })),
      );
      expect(failed.code).toBe("MCP_CALL_FAILED");
      expect(failed.safeMessage).toContain("did not answer");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});
