import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMcpRegistry, createRuntime, openMcpStdio, type McpProcessPort, type PrologueError, type Runtime, type StdioServerSpec } from "../src/index.js";
import { callOverStdio, stdioHandshake } from "../src/experimental.js";
import { mcpRefused } from "../src/mcp/core/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-server.mjs");

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "mcp-proj-"));
  copyFileSync(SERVER, join(project, "server.mjs"));
  store = mkdtempSync(join(tmpdir(), "mcp-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/**
 * 真 Node Host、真子进程、真管道。
 *
 * 注入一个握手函数只能证明状态机；**「连得上」只有起一个真进程才
 * 证明得了**，而那正是这一册缺的那一条。
 */
async function ready(): Promise<{
  readonly runtime: Runtime;
  readonly port: McpProcessPort;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
  const now = await runtime.readClock();
  const port: McpProcessPort = {
    openInteractive: (request) =>
      mutator.openInteractive(
        mutator.prepareCommand({
          executable: request.executable,
          argv: [...request.argv],
          cwd: request.cwd,
          envAllowlist: [...request.envAllowlist],
          timeoutMs: request.timeoutMs,
        }),
        now,
      ),
    writeInteractive: (input) => mutator.writeInteractive(input, now),
    readInteractive: (input) => mutator.readInteractive(input.sessionId, input.cursor, undefined, input.waitMs),
    closeInteractive: (sessionId) => mutator.closeInteractive(sessionId),
  };
  return { runtime, port, rootRef: grant.ref };
}

const open = async (
  port: McpProcessPort,
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"],
  env: Record<string, string> = {},
  assertResponseCurrent?: StdioServerSpec["assertResponseCurrent"],
) =>
  openMcpStdio({
    port,
    spec: {
      rootRef,
      executable: "node",
      argv: ["server.mjs"],
      ...(Object.keys(env).length === 0 ? {} : { envAllowlist: Object.keys(env) }),
      requestTimeoutMs: 8_000,
      ...(assertResponseCurrent === undefined ? {} : { assertResponseCurrent }),
    },
    clientName: "prologue-test",
    now: async () => Date.now(),
  });

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

it("stdio 接收方抛错时关闭已启动的交互进程", async () => {
  const { runtime, port, rootRef } = await ready();
  const registry = createMcpRegistry();
  const { ref } = registry.add({ id: "local", label: "Local", protocolMajor: 1, transport: "stdio" });
  let closed = 0;
  try {
    await expect(registry.connect(ref, stdioHandshake({
      port: { ...port, async closeInteractive(id) { await port.closeInteractive(id); closed++; } },
      spec: { rootRef, executable: "node", argv: ["server.mjs"] },
      now: async () => Date.now(), clientName: "test",
      onOpen() { throw new Error("declined by receiver"); },
    }))).rejects.toThrow("declined by receiver");
    expect(closed).toBe(1);
    expect(() => registry.snapshotOf(ref)).toThrow();
  } finally { await runtime.shutdown(); }
});

it("已取消的发现不抢在途发现序号", async () => {
  const registry = createMcpRegistry();
  const { ref } = registry.add({ id: "docs", label: "Docs", protocolMajor: 1, transport: "in-process" });
  const first = registry.connect(ref, async () => {
    await expect(registry.connect(ref, async () => { throw new Error("unexpected"); }, AbortSignal.abort()))
      .rejects.toMatchObject({ code: "CANCELLED" });
    return { protocolMajor: 1, tools: [], prompts: [], resources: ["data:active"] };
  });
  await first;
  expect(registry.snapshotOf(ref).resources).toEqual(["data:active"]);
});

describe("真的连上一个 stdio MCP 服务", () => {
  it("**起进程、握手、拉回工具快照**", async () => {
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      expect(session.serverName).toBe("fixture");
      /*
       * **压根没声明形状的那一件不进来**——不给一个「参数随便」的兜底。
       * 声明了 schema 的都进来，哪怕用了本地验不了的关键字：schema 原样透传。
       */
      const names = session.tools.map((one) => one.name);
      expect(names).not.toContain("broken");
      expect(names).toEqual(["echo", "deploy", "exotic"]);
      expect(session.tools[2]?.inputShape).toEqual({ type: "object", $dynamicRef: "#meta", allOf: [{ type: "object" }] });
      // 对方声明的**那一份形状**真的带回来了，不是占位符。
      expect(JSON.stringify(session.tools[0]?.inputShape)).toContain("text");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**通知帧跳过，不当成回答**", async () => {
    // 这个 fixture 在 initialize 之前先发一条没有 id 的通知。把它认领成
    // 回答的话，握手会读到一份根本不是握手结果的东西。
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      expect(session.serverName).toBe("fixture");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**`tools/call` 走同一条管子发出去**", async () => {
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      const text = await callOverStdio(session, "echo", { text: "你好" });
      expect(text).toContain("echo: 你好");
      // 非文字块**收不下要说出来**，不当没看见。
      expect(text).toContain("non-text block");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**两笔同时发，各拿各的答复**", async () => {
    /*
     * 每一条请求自己发 id。共用一个 id 的话，先回来的那一条会被后一条
     * 认领走——而它们问的根本不是同一件事。
     */
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      const [one, two] = await Promise.all([
        callOverStdio(session, "echo", { text: "第一笔" }),
        callOverStdio(session, "echo", { text: "第二笔" }),
      ]);
      expect(one).toContain("第一笔");
      expect(two).toContain("第二笔");
      // 两笔没串——串了的话两边会是同一句。
      expect(one).not.toBe(two);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("discards only the revoked reply when two requests share the live pipe", async () => {
    const { runtime, port, rootRef } = await ready();
    const sent = Promise.withResolvers<void>(), receive = Promise.withResolvers<void>();
    const written = new Map<string, number>();
    let checkingTools = false, authorized = true;
    const guardedPort: McpProcessPort = { ...port,
      async writeInteractive(input) {
        const frame = JSON.parse(input.text) as { id: number; params?: { arguments?: { text?: string } } };
        await port.writeInteractive(input);
        const text = frame.params?.arguments?.text;
        if (text === "revoked" || text === "retained") written.set(text, frame.id);
        if (written.size === 2) sent.resolve();
      },
      async readInteractive(input) {
        if (checkingTools) await receive.promise;
        return port.readInteractive(input);
      },
    };
    const checked: Array<{ sessionId: string; requestId: number }> = [];
    const session = await open(guardedPort, rootRef, {}, request => {
      if (request.method !== "tools/call") return;
      checked.push(request);
      if (!authorized && request.requestId === written.get("revoked")) throw new Error("authority withdrawn");
    });
    try {
      checkingTools = true;
      const rejected = failure(() => callOverStdio(session, "echo", { text: "revoked" }));
      const retained = callOverStdio(session, "echo", { text: "retained" });
      await sent.promise;
      authorized = false;
      receive.resolve();
      expect((await rejected).code).toBe("EFFECT_RECONCILE_REQUIRED");
      expect(await retained).toContain("echo: retained");
      expect(checked).toHaveLength(2);
      expect(new Set(checked.map(request => request.requestId))).toEqual(new Set(written.values()));
      expect(new Set(checked.map(request => request.sessionId)).size).toBe(1);
    } finally {
      receive.resolve();
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**服务端反过来问我们的那一条,不当成答复**", async () => {
    /*
     * MCP 服务端也会发请求（要我们调模型、列根目录），而那些**带 id**。
     * 只按「有没有 id」判的话，它会被当成我们这一笔的答复认领走，于是
     * 我们拿着一份空结果往下走，而真正的答复到了之后没人要。
     *
     * 这个 fixture 在每次 initialize 时故意发一条撞号的服务端请求。
     */
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      // 握手真的读到了握手结果，不是那条服务端请求的空 result。
      expect(session.serverName).toBe("fixture");
      expect(session.tools).not.toHaveLength(0);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**对方拒了是失败**：它那句话脱敏后跟在我们自己的话后面", async () => {
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      const failed = await failure(() => callOverStdio(session, "boom", {}));
      expect(failed.code).toBe("MCP_CALL_FAILED");
      // 对方那句 "it exploded" 是**数据**：跟在我们的话后面，不冒充我们的消息。
      expect(failed.safeMessage).toMatch(/^That MCP server refused tools\/call \(code -32000\): it exploded/);
      // 带路径、密钥、堆栈的那种照样脱掉。
      const noisy = mcpRefused("tools/call", -1, "failed in /Users/someone/app with sk-abcdefghijkl\n    at run (x.js:1)");
      expect(noisy.safeMessage).not.toContain("/Users/");
      expect(noisy.safeMessage).not.toContain("sk-abcdefghijkl");
      expect(noisy.safeMessage).not.toContain("at run");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**跑成了但结果是失败**，和传输失败分开", async () => {
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    try {
      const failed = await failure(() => callOverStdio(session, "sad", {}));
      expect(failed.code).toBe("MCP_CALL_FAILED");
      expect(failed.safeMessage).toContain("could not do it");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 30_000);

  it("**关掉之后再发就是没连着**", async () => {
    const { runtime, port, rootRef } = await ready();
    const session = await open(port, rootRef);
    await session.close();
    try {
      expect((await failure(() => callOverStdio(session, "echo", { text: "x" }))).code).toBe(
        "MCP_NOT_CONNECTED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});
