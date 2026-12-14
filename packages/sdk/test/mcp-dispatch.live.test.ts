import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-server.mjs");

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "mcpd-proj-"));
  copyFileSync(SERVER, join(project, "server.mjs"));
  store = mkdtempSync(join(tmpdir(), "mcpd-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/**
 * 一条真连接，从头走到尾。
 *
 * 起真进程、握真手、把工具写进目录、让模型点名，然后**真的经传输发
 * 出去**。中间任何一段用替身，这条链上就有一节没被证明过。
 */
async function connected(): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  readonly adopted: readonly string[];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const connection = runtime.mcp.add({
    id: "fixture",
    transport: "stdio",
    label: "the fixture server",
    protocolMajor: 1,
  });
  await runtime.connectMcp({
    ref: connection.ref,
    transport: { kind: "stdio", rootRef: grant.ref, executable: "node", argv: ["server.mjs"] },
  });
  const adopted = runtime.adoptMcpTools(connection.ref);
  return { runtime, rootRef: grant.ref, adopted };
}

describe("MCP 工具真的派得出去", () => {
  it("**握手拉回来的工具进了目录,名字带连接前缀**", async () => {
    const { runtime, adopted } = await connected();
    try {
      expect(adopted).toEqual(["mcp:fixture/echo", "mcp:fixture/deploy", "mcp:fixture/exotic"]);
      const entry = runtime.tools.get("mcp:fixture/echo");
      expect(entry).toBeDefined();
      // 对方声明的**那一份形状**进了目录，不是「参数随便」的占位。
      expect(JSON.stringify(entry?.parameters)).toContain("text");
      // 对方幂等不幂等我们不知道，所以不声明幂等。
      expect(entry?.idempotent).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**点名之后真的经传输发出去,拿回对方说的话**", async () => {
    const { runtime, rootRef } = await connected();
    try {
      const invoker = runtime.createToolInvoker();
      const text = await invoker.invoke({
        request: { name: "mcp:fixture/echo", args: { text: "穿过去了" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      });
      expect(JSON.stringify(text)).toContain("echo: 穿过去了");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**没有那条连接就明确不可用**，不假装成功", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
      ],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      // 手工登记一件「来自某条连接」的工具，但那条连接根本没连上。
      runtime.tools.register({
        name: "mcp:ghost/thing",
        description: "from a connection that is not there",
        parameters: { type: "object" },
        effectKind: "external_send",
        timeoutMs: 1000,
      });
      const invoker = runtime.createToolInvoker();
      await expect(
        invoker.invoke({
          request: { name: "mcp:ghost/thing", args: {} },
          run: runtime.createSystemToolRunner(grant.ref),
          recheck: () => true,
          now: await runtime.readClock(),
        }),
      ).rejects.toMatchObject({ code: "MCP_NOT_CONNECTED" });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**断开之后快照取不到,工具也就进不了目录**", async () => {
    // 一份过期快照看起来和活的一样，那正是「假装还连着」。
    const { runtime } = await connected();
    try {
      const connection = runtime.mcp.list()[0];
      runtime.mcp.disconnect(connection!.ref);
      expect(() => runtime.adoptMcpTools(connection!.ref)).toThrow();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

});
