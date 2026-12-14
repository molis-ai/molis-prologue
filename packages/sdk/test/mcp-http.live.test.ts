import { httpHandshake } from "../src/experimental.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createMcpRegistry,
  createRuntime,
  openMcpHttp,
  type McpHttpPort,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { startMcpHttpServer } from "./fixtures/mcp-http-server.mjs";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];
const servers: { close: () => void }[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()?.shutdown().catch(() => undefined);
  }
  while (servers.length > 0) {
    await new Promise<void>((resolve) => {
      servers.pop()?.close();
      resolve();
    });
  }
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

async function ready(allow: { mcp?: boolean } = { mcp: true }): Promise<{
  readonly runtime: Runtime;
  readonly port: McpHttpPort;
  readonly host: ReturnType<typeof createNodeHost>;
}> {
  const store = mkdtempSync(join(tmpdir(), "mcph-"));
  dirs.push(store);
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { ...allow, loopback: true },
  });
  runtimes.push(runtime);
  const held: McpHttpPort = {
    prepareModelNetwork: (request) => host.prepareModelNetwork(request),
    executeModelNetwork: (request) => host.executeModelNetwork(request),
    cancelModelNetwork: (handle) => host.cancelModelNetwork(handle),
    inspectModelNetwork: (handle) => host.inspectModelNetwork(handle),
  };
  return { runtime, port: held, host };
}

async function fixture(options: Parameters<typeof startMcpHttpServer>[0] = {}) {
  const started = await startMcpHttpServer(options);
  servers.push(started.server);
  return started;
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("真的连上一个 HTTP MCP 服务", () => {
  it("HTTP 目录响应无效时不交接，关闭已分配的会话", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ session: true, resourcesOnly: true });
    const registry = createMcpRegistry();
    const { ref } = registry.add({ id: "list", label: "Catalog", protocolMajor: 1, transport: "http" });
    let opened = false;
    await expect(registry.connect(ref, httpHandshake({ port: net, spec: { endpoint: "http://127.0.0.1:" + port + "/mcp" },
      clientName: "test", onOpen: () => { opened = true; } }))).rejects.toMatchObject({ code: "MCP_PROTOCOL_UNSUPPORTED" });
    expect(seen.methods).toContain("resources/list");
    expect(opened).toBe(false);
    expect(seen.issuedSessions).toHaveLength(1);
    expect(seen.deleteSession).toBe(seen.issuedSessions[0]);
    expect(() => registry.snapshotOf(ref)).toThrow();
  });

  it("只有资料的 HTTP 服务不请求工具目录，仍可读取资料", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ resourcesOnly: true });
    const session = await openMcpHttp({ port: net, spec: { endpoint: `http://127.0.0.1:${port}/mcp` }, clientName: "prologue-test" });
    try {
      expect(session.tools).toEqual([]);
      expect(session.capabilities.tools).toBe(false);
      const result = await session.request((id) => ({ jsonrpc: "2.0", id, method: "resources/read", params: { uri: "fixture://policy" } }));
      expect(JSON.stringify(result)).toContain("资料专用服务");
      expect(seen.methods).toEqual(["initialize", "notifications/initialized", "resources/read"]);
    } finally { await session.close(); }
  }, 30_000);

  it("握手、initialized、Accept、版本头和工具快照穿过真出网闸", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    expect(session.serverName).toBe("http-fixture");
    expect(session.tools.map((one) => one.name)).toContain("lookup");
    expect(seen.methods).toEqual(["initialize", "notifications/initialized", "tools/list"]);
    expect(
      seen.accept.every(
        (one) => typeof one === "string" && one.includes("application/json") && one.includes("text/event-stream"),
      ),
    ).toBe(true);
    expect(seen.versions[0]).toBeUndefined();
    expect(seen.versions.slice(1).every((one) => one === "2025-11-25")).toBe(true);
  }, 30_000);

  it("无换行 JSON 也能读成一帧", async () => {
    const { port: net } = await ready();
    const { port } = await fixture({ jsonNewline: false });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    const result = await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "lookup", arguments: { q: "x" } },
    }));
    expect(JSON.stringify(result)).toContain("found it");
  }, 30_000);

  it("跨块 SSE 和 UTF-8 中文读成同一段文字", async () => {
    const { port: net } = await ready();
    const { port } = await fixture();
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    const result = await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "utf8", arguments: {} },
    }));
    expect(JSON.stringify(result)).toContain("你好世界");
  }, 30_000);

  it("通知和服务端请求都不当成答复", async () => {
    const { port: net } = await ready();
    const { port } = await fixture({ notifyFirst: true });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    const result = await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "lookup", arguments: { q: "x" } },
    }));
    expect(JSON.stringify(result)).toContain("found it");
  }, 30_000);

  it("没给钥匙就一个认证头也不加", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    expect(seen.auth.length).toBeGreaterThan(0);
    expect(seen.auth.every((one) => one === undefined)).toBe(true);
  }, 30_000);

  it("没放行 mcp 通道就出不去", async () => {
    const { port: net } = await ready({ mcp: false });
    const { port } = await fixture();
    const failed = await failure(() =>
      openMcpHttp({
        port: net,
        spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
        clientName: "prologue-test",
      }),
    );
    expect(failed.code).toBe("NETWORK_CHANNEL_DENIED");
  }, 30_000);

  it("对方拒了是失败；它那句话脱敏后跟在我们自己的话后面", async () => {
    const { port: net } = await ready();
    const { port } = await fixture();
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
    expect(failed.safeMessage).toMatch(/^That MCP server refused tools\/call \(code -32001\): .*it exploded/);
  }, 30_000);

  it("一次往返没带回这一笔的答复，已派出就是未知", async () => {
    const { port: net } = await ready();
    const { port } = await fixture();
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
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.code).not.toBe("MCP_CALL_FAILED");
  }, 30_000);

  it("已派出之后断流是未知，不是确定失败", async () => {
    const { port: net } = await ready();
    const { port } = await fixture();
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
        params: { name: "drop", arguments: {} },
      })),
    );
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
  }, 30_000);

  it("Host inspect 抛错不能证明没上线", async () => {
    const { port: net } = await ready();
    const throwing: McpHttpPort = {
      ...net,
      async inspectModelNetwork() {
        throw new Error("查询不可用");
      },
    };
    const { port } = await fixture();
    const session = await openMcpHttp({
      port: throwing,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    const failed = await failure(() =>
      session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "drop", arguments: {} },
      })),
    );
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
  }, 30_000);

  it("有状态会话后续 POST 带 session id，断开时 DELETE", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ session: true });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "lookup", arguments: { q: "x" } },
    }));
    expect(seen.sessions[0]).toBeUndefined();
    const issued = seen.issuedSessions[0];
    expect(issued).toEqual(expect.any(String));
    expect(seen.sessions.slice(1).every((one) => one === issued)).toBe(true);
    await session.close();
    expect(seen.deleteRejected).toBe(false);
    expect(seen.deleted).toBe(true);
    expect(seen.deleteSession).toBe(issued);
    expect(seen.deleteVersion).toBe("2025-11-25");
    expect(seen.httpMethods).toContain("DELETE");
  }, 30_000);

  it("无状态服务不断开时不发 DELETE", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ session: false });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    await session.close();
    expect(seen.deleted).toBe(false);
    expect(seen.httpMethods).not.toContain("DELETE");
  }, 30_000);

  it("DELETE 405 仍完成本地撤销", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ session: true, deleteStatus: 405 });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
    });
    await session.close();
    expect(seen.deleteRejected).toBe(false);
    expect(seen.deleted).toBe(true);
    expect(seen.deleteSession).toBe(seen.issuedSessions[0]);
    const failed = await failure(() =>
      session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "lookup", arguments: { q: "x" } },
      })),
    );
    expect(failed.code).toBe("MCP_NOT_CONNECTED");
  }, 30_000);

  it("会话 404 立刻失效，旧会话零外发，显式新 connect 才能用", async () => {
    const { runtime, port: net } = await ready();
    const { port, seen } = await fixture({ session: true, expireAfter: true });
    let invalidated = 0;
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp` },
      clientName: "prologue-test",
      onInvalidated: () => {
        invalidated += 1;
      },
    });
    const failed = await failure(() =>
      session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "lookup", arguments: { q: "x" } },
      })),
    );
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(invalidated).toBe(1);
    const outbound = seen.methods.length;
    const later = await failure(() =>
      session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "lookup", arguments: { q: "again" } },
      })),
    );
    expect(later.code).toBe("MCP_NOT_CONNECTED");
    expect(seen.methods.length).toBe(outbound);

    const connection = runtime.mcp.add({
      id: "http-404",
      transport: "http",
      label: "http-404",
      protocolMajor: 1,
    });
    const firstSession = seen.issuedSessions[0];
    const again = await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "http", endpoint: `http://127.0.0.1:${port}/mcp` },
    });
    expect(again.tools.map((one) => one.name)).toContain("lookup");
    expect(seen.issuedSessions[1]).toBeDefined();
    expect(seen.issuedSessions[1]).not.toBe(firstSession);
  }, 40_000);

  it("sends a custom credential only through the Host and rechecks it on reconnect", async () => {
    const { host, runtime } = await ready();
    const { port, seen } = await fixture();
    const { ref } = await runtime.credentials.write({ label: "mcp:service",
      secret: { plaintext: new TextEncoder().encode("fixture-value") } });
    const spec = { endpoint: `http://127.0.0.1:${port}/mcp`, credentialRef: ref, credentialHeader: "X-Workspace-Login" };
    const open = (credentialHeader: string) => openMcpHttp({ port: host, spec: { ...spec, credentialHeader }, clientName: "test" });
    for (const field of ["host", "Content-Length", "mcp-session-id", "invalid name", "Proxy-Authorization"]) {
      await expect(open(field)).rejects.toBeDefined();
    }
    expect(seen.login).toEqual([]);
    const connection = await open(spec.credentialHeader);
    await connection.close();
    expect(seen.login.length).toBeGreaterThan(1);
    expect(seen.login.every(Boolean)).toBe(true);
    expect(seen.auth.every(item => item === undefined)).toBe(true);
    await runtime.credentials.destroy(ref);
    const sent = seen.login.length;
    await expect(open(spec.credentialHeader)).rejects.toBeDefined();
    expect(seen.login).toHaveLength(sent);
  });

  it.each(["connect", "stream", "idle"] as const)("honors the %s phase independently of total duration", async phase => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ pulseMs: 70, pauseMs: phase === "idle" ? 850 : 0, slowMs: 900 });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp`,
        requestTimeoutMs: phase === "stream" ? 230 : 4_000,
        connectTimeoutMs: phase === "connect" ? 220 : 2_000, idleTimeoutMs: 245 },
      clientName: "prologue-test",
    });
    try {
      const call = () => session.request(id => ({
        jsonrpc: "2.0", id, method: "tools/call",
        params: { name: phase === "connect" ? "slow" : "pulses", arguments: {} },
      }));
      if (phase === "stream") {
        expect(await call()).toMatchObject({ content: [{ text: "stream finished" }] });
        expect(seen.cancelledIds).toEqual([]);
      } else {
        await expect(call()).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      }
    } finally { await session.close(); }
  });

  it("超时发出 cancelled 通知并走 Host cancel，迟到完成不改未知", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ slowMs: 1200 });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp`, requestTimeoutMs: 250 },
      clientName: "prologue-test",
    });
    const failed = await failure(() =>
      session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "slow", arguments: { text: "n" } },
      })),
    );
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(JSON.stringify(failed)).not.toContain("too-late");
    expect(seen.methods).toContain("notifications/cancelled");
    expect(seen.cancelledIds.length).toBeGreaterThan(0);
    await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "lookup", arguments: { q: "still" } },
    }));
  }, 30_000);

  it("超时结算等这一笔 Host execute 真正离开，不只等 cancel 调用", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ slowMs: 1200 });
    let releaseCleanup!: () => void;
    const cleanupHeld = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    let holdNextExecute = false;
    const heldHandles = new Set<string>();
    let inHostCleanup = false;
    let leftHostCleanup = false;
    const blocked: McpHttpPort = {
      ...net,
      async executeModelNetwork(request) {
        if (holdNextExecute) {
          heldHandles.add(request.handle.id);
          holdNextExecute = false;
        }
        try {
          return await net.executeModelNetwork(request);
        } finally {
          if (heldHandles.has(request.handle.id)) {
            inHostCleanup = true;
            try {
              await cleanupHeld;
            } finally {
              leftHostCleanup = true;
            }
          }
        }
      },
    };
    const session = await openMcpHttp({
      port: blocked,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp`, requestTimeoutMs: 250 },
      clientName: "prologue-test",
    });
    holdNextExecute = true;
    let publicSettled = false;
    const pending = session
      .request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "slow", arguments: { text: "n" } },
      }))
      .then(
        (result) => {
          publicSettled = true;
          return result;
        },
        (error: unknown) => {
          publicSettled = true;
          throw error;
        },
      );
    const waitStart = Date.now();
    while (!inHostCleanup && Date.now() - waitStart < 15_000) {
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    }
    expect(inHostCleanup).toBe(true);
    expect(leftHostCleanup).toBe(false);
    expect(publicSettled).toBe(false);
    releaseCleanup();
    const failed = await failure(() => pending);
    expect(leftHostCleanup).toBe(true);
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(JSON.stringify(failed)).not.toContain("too-late");
    expect(seen.methods).toContain("notifications/cancelled");
  }, 30_000);

  it("SSE 最终答复到达后立即认定，不等待对端保持打开", async () => {
    const { port: net } = await ready();
    const { port } = await fixture({ holdOpenMs: 650 });
    const started = Date.now();
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp`, requestTimeoutMs: 250 },
      clientName: "prologue-test",
    });
    const result = await session.request((id) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "lookup", arguments: { q: "x" } },
    }));
    expect(JSON.stringify(result)).toContain("found it");
    expect(Date.now() - started).toBeLessThan(600);
  }, 30_000);
});

describe("HTTP 放宽：版本协商、只读不进对账、流里问人", () => {
  it("报最新一版；对方回 2025-06-18 就按它说，之后的请求带它", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture({ protocolVersion: "2025-06-18" });
    const session = await openMcpHttp({ port: net, spec: { endpoint: `http://127.0.0.1:${port}/mcp` }, clientName: "prologue-test" });
    try {
      expect(seen.initializeParams[0]?.protocolVersion).toBe("2025-11-25");
      expect(seen.versions.slice(1).every((one) => one === "2025-06-18")).toBe(true);
    } finally {
      await session.close();
    }
  }, 30_000);

  it("对方回 2024-11-05（旧 HTTP+SSE 传输）握手照实失败", async () => {
    const { port: net } = await ready();
    const { port } = await fixture({ protocolVersion: "2024-11-05" });
    const failed = await failure(() =>
      openMcpHttp({ port: net, spec: { endpoint: `http://127.0.0.1:${port}/mcp` }, clientName: "prologue-test" }),
    );
    expect(failed.code).toBe("MCP_PROTOCOL_UNSUPPORTED");
  }, 30_000);

  it("读资源超时是普通失败，不进对账；连接照样能用", async () => {
    const { port: net } = await ready();
    const { port } = await fixture({ slowMs: 1200 });
    const session = await openMcpHttp({
      port: net,
      spec: { endpoint: `http://127.0.0.1:${port}/mcp`, requestTimeoutMs: 250 },
      clientName: "prologue-test",
    });
    try {
      const failed = await failure(() =>
        session.request((id) => ({ jsonrpc: "2.0", id, method: "resources/read", params: { uri: "x://slow" } })),
      );
      expect(failed.code).toBe("MCP_CALL_FAILED");
      expect(failed.safeMessage).toContain("250ms");
      const result = await session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "lookup", arguments: { q: "still" } },
      }));
      expect(JSON.stringify(result)).toContain("found it");
    } finally {
      await session.close();
    }
  }, 30_000);

  it("SSE 流里的征求交给 onElicit，答复带着对方那个字符串 id POST 回去", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    const asked: string[] = [];
    const session = await openMcpHttp({
      port: net,
      spec: {
        endpoint: `http://127.0.0.1:${port}/mcp`,
        onElicit: async (request) => {
          asked.push(request.why);
          return { action: "accept", content: { env: "production" } };
        },
      },
      clientName: "prologue-test",
    });
    try {
      expect(seen.initializeParams[0]?.capabilities).toEqual({ elicitation: {} });
      const result = await session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "ask", arguments: {} },
      }));
      expect(asked).toEqual(["Which environment?"]);
      expect(JSON.stringify(result)).toContain('answered:{\\"action\\":\\"accept\\",\\"content\\":{\\"env\\":\\"production\\"}}');
      expect(typeof seen.elicitReplies[0]?.id).toBe("string");
    } finally {
      await session.close();
    }
  }, 30_000);

  it("没接 onElicit：不声明征求，对方真问过来回一句拒绝，不让它一直等", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    const session = await openMcpHttp({ port: net, spec: { endpoint: `http://127.0.0.1:${port}/mcp` }, clientName: "prologue-test" });
    try {
      expect(seen.initializeParams[0]?.capabilities).toEqual({});
      const result = await session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "ask", arguments: {} },
      }));
      expect(JSON.stringify(result)).toContain('answered:{\\"action\\":\\"decline\\"}');
    } finally {
      await session.close();
    }
  }, 30_000);
});

describe("HTTP 问人那段不算进调用期限", () => {
  it("人答得比请求期限慢，那一笔照样等到答复后完成，不进对账", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    const session = await openMcpHttp({
      port: net,
      spec: {
        endpoint: `http://127.0.0.1:${port}/mcp`,
        requestTimeoutMs: 250,
        onElicit: async () => {
          await new Promise((resolve) => setTimeout(resolve, 700));
          return { action: "accept", content: { env: "staging" } };
        },
      },
      clientName: "prologue-test",
    });
    try {
      const result = await session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "ask", arguments: {} },
      }));
      expect(JSON.stringify(result)).toContain('\\"env\\":\\"staging\\"');
      expect(seen.elicitReplies).toHaveLength(1);
    } finally {
      await session.close();
    }
  }, 30_000);

  it("调用被取消：onElicit 拿到的信号响了，迟到的答复不再送出去", async () => {
    const { port: net } = await ready();
    const { port, seen } = await fixture();
    let heard: AbortSignal | undefined;
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const asked = new Promise<void>((resolve) => {
      void (async () => {
        while (heard === undefined) await new Promise((wait) => setTimeout(wait, 5));
        resolve();
      })();
    });
    const session = await openMcpHttp({
      port: net,
      spec: {
        endpoint: `http://127.0.0.1:${port}/mcp`,
        onElicit: async (_request, call) => {
          heard = call.signal;
          await answered;
          return { action: "accept", content: { env: "production" } };
        },
      },
      clientName: "prologue-test",
    });
    try {
      const stop = new AbortController();
      const going = failure(() =>
        session.request(
          (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "ask", arguments: {} } }),
          { signal: stop.signal },
        ),
      );
      await asked;
      expect(heard?.aborted).toBe(false);
      stop.abort();
      expect((await going).code).toBe("EFFECT_RECONCILE_REQUIRED");
      expect(heard?.aborted).toBe(true);
      answer();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(seen.elicitReplies).toEqual([]);
    } finally {
      await session.close();
    }
  }, 30_000);
});

it("uses the application's idle timeout for DELETE even with a questionnaire configured", async () => {
  const { port: net } = await ready();
  const { port, seen } = await fixture({ session: true, endDelay: 1700 });
  const session = await openMcpHttp({ port: net,
    spec: { endpoint: `http://127.0.0.1:${port}/mcp`, idleTimeoutMs: 180, onElicit: async () => ({ action: "decline" }) },
    clientName: "app" });
  const start = performance.now();
  await session.close();
  expect(seen.deleteSession).toBeDefined();
  expect(performance.now() - start).toBeLessThan(1200);
});

it("cancels an answer while its request guard is still preparing", async () => {
  const { port: net } = await ready();
  const { port, seen } = await fixture();
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const session = await openMcpHttp({ port: net, clientName: "app", spec: {
    endpoint: `http://127.0.0.1:${port}/mcp`, onElicit: async () => ({ action: "decline" }),
    guard: { async authorizeRequest(request) {
      if (request.method === "elicitation/create") { entered.resolve(); await release.promise; }
    } },
  } });
  const stop = new AbortController();
  try {
    const going = failure(() => session.request(id => ({ jsonrpc: "2.0", id, method: "tools/call",
      params: { name: "ask", arguments: {} } }), { signal: stop.signal }));
    await entered.promise;
    stop.abort();
    expect((await going).code).toBe("EFFECT_RECONCILE_REQUIRED");
    release.resolve();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(seen.elicitReplies).toEqual([]);
  } finally { release.resolve(); await session.close(); }
});

it("applies the idle budget to a cancellation notice even when questions are enabled", async () => {
  const { port: net } = await ready();
  const { port, seen } = await fixture({ slowMs: 1800, endDelay: 1700 });
  const session = await openMcpHttp({ port: net, spec: { endpoint: "http://127.0.0.1:" + port + "/mcp",
    connectTimeoutMs: 200, idleTimeoutMs: 180, onElicit: async () => ({ action: "decline" }) }, clientName: "app" });
  try {
    const start = performance.now();
    await expect(session.request(id => ({ jsonrpc: "2.0", id, method: "tools/call",
      params: { name: "slow", arguments: {} } }))).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect(seen.cancelledIds).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(1200);
  } finally { await session.close(); }
});
