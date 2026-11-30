import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

/**
 * 113-7 XC-P01..P04：子代理不点名工具就承接父亲这一跑授权的全部（含场景包工具、出网、执行器覆盖与受信授权），
 * 点名只收窄，永远不比父亲宽（C-11）。
 */
const APP = { appId: "prologue.subagent-inherit", appVersion: "0.1.0" };
const dispatch = (args: Record<string, unknown>) => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const calls = (name: string, args: Record<string, unknown>) => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"t-${name}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const says = (text: string) => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const terminal = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<ModelEvent>((resolve) => {
  run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event); });
});
/** A pack tool that reaches outside: without a grant or a rule it would be asked about. */
const LOOKUP = { executor: "lookup", registration: { name: "lookup", description: "look up", parameters: { type: "object", properties: {} },
  effectKind: "external_send" as const, timeoutMs: 5000 } };
const pack = { id: "inherit-pack", needs: { hostCapabilities: [] }, permissions: { tools: ["lookup"], network: [], paths: [] },
  memory: { scope: "session" as const, write: "deny" as const }, roster: [{ role: "assistant", skills: [], writes: true }],
  planning: { plannedBy: "assistant", planFirst: false }, config: {}, tools: [LOOKUP] };

async function setup(turns: readonly { frames: readonly string[] }[], options: { allowAll?: boolean } = {}) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ network: { model: true, web: true }, script: { turns: turns.map((one) => ({ frames: [...one.frames] })) } }),
    network: { model: true, web: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    ...(options.allowAll === false ? {} : { rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }] }),
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const root = await runtime.workspace.authorize({ path: "/project", posture: "workspace-write" });
  const start = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
    credentialRef: cred.ref, messages: [{ role: "user" as const, text: "parent task" }] };
  return { runtime, root, start };
}

async function settledChild(runtime: Awaited<ReturnType<typeof setup>>["runtime"]) {
  for (let i = 0; i < 400 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) await new Promise((r) => setTimeout(r, 5));
  return runtime.subagents.list()[0]!;
}

describe("子代理默认承接父亲授权的全部", () => {
  it("有根的父亲不点名工具派出：孩子拿到场景包工具、系统工具与本步 board 工具，并能调场景包工具；出网跟父亲走", { timeout: 30_000 }, async () => {
    let lookups = 0;
    const { runtime, root, start } = await setup([
      dispatch({ instruction: "use the pack tool", idempotencyKey: "kid" }),
      calls("lookup", {}), says("child done"), says("parent done"),
    ]);
    try {
      const session = await runtime.sessions.create({ pack, executors: { lookup: async () => { lookups += 1; return "found"; } } });
      const { collaboration } = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
        agent: { idempotencyKey: "parent", mode: "build", network: { model: true, web: true }, toolNames: ["read", "write", "lookup", "dispatch-subagent"] } });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(runtime);
      expect(child.state).toBe("completed");
      // Before 113-7 a rooted parent's child lost the pack tool; now it inherits it.
      expect([...(child.tools ?? [])].sort()).toEqual(["board-read", "board-report", "dispatch-subagent", "lookup", "read", "write"]);
      expect(child.envelope?.network).toEqual({ model: true, web: true });
      expect(lookups).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("点名只收窄、永远不比父亲宽（C-11）：父亲没有的不给，出网可以关不能开", { timeout: 30_000 }, async () => {
    const { runtime, root, start } = await setup([
      dispatch({ instruction: "narrow", idempotencyKey: "kid", tools: ["read", "run-command", "lookup"], network: { web: false } }),
      says("child done"), says("parent done"),
    ]);
    try {
      const session = await runtime.sessions.create({ pack, executors: { lookup: async () => "found" } });
      const { collaboration } = await bound(runtime, session);
      // The parent has no web and no run-command.
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
        agent: { idempotencyKey: "parent", mode: "build", network: { model: true, web: false }, toolNames: ["read", "lookup", "dispatch-subagent"] } });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(runtime);
      expect([...(child.tools ?? [])].sort()).toEqual(["board-read", "board-report", "lookup", "read"]);
      expect(child.tools).not.toContain("run-command");
      expect(child.envelope?.network).toEqual({ model: true, web: false });
    } finally {
      await runtime.shutdown();
    }
  });

  it("孩子承接父亲这一跑的受信授权（grants）：往外送的场景包工具不再每跳重问", { timeout: 30_000 }, async () => {
    let lookups = 0;
    const { runtime, root, start } = await setup([
      dispatch({ instruction: "look it up", idempotencyKey: "kid" }),
      calls("lookup", {}), says("child done"), says("parent done"),
    ], { allowAll: false });
    try {
      const session = await runtime.sessions.create({ pack, executors: { lookup: async () => { lookups += 1; return "found it"; } } });
      const { collaboration } = await bound(runtime, session);
      const events: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
        grants: { toolNames: ["lookup"], paths: [] },
        agent: { idempotencyKey: "parent", mode: "build", toolNames: ["lookup", "dispatch-subagent"] },
        subagents: { onStarted: ({ run: childRun }) => { childRun.subscribe((event) => events.push(event)); } },
      });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(runtime);
      expect(child.state).toBe("completed");
      // The child's lookup was allowed by the inherited grant: no approval was asked, the executor ran once.
      expect(events.some((event) => event.type === "awaiting-approval")).toBe(false);
      expect(lookups).toBe(1);
      const result = events.find((event) => event.type === "tool-result" && event.callId === "t-lookup");
      expect(result?.type === "tool-result" && result.text).toContain("found it");
    } finally {
      await runtime.shutdown();
    }
  });
});
