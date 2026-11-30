import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { bound } from "./support/bound.js";
import { sameSubagentTree, type SubagentHandle } from "../src/orchestration/core/index.js";
import { childEnvelope } from "../src/composition/core/subagent-dispatch-parts.js";
import { freezeStart } from "../src/agent/core/index.js";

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

describe("挂载：孩子照父亲这一跑冻住的那份，不是「登记的全部」（113-7 A-04）", () => {
  it("父亲点 `\"all\"` 挂开跑那一刻登记的全部；之后才登记的资料源，孩子不点名也拿不到", { timeout: 30_000 }, async () => {
    const { runtime, root, start } = await setup([dispatch({ instruction: "look", idempotencyKey: "kid" }), says("child done"), says("parent done")]);
    try {
      const early = runtime.sources.register({ id: "early", kind: "web-page", label: "Early" });
      runtime.sources.build({ ref: early.ref, chunks: [{ id: "e1", text: "early notes", origin: "early#1" }] });
      const session = await runtime.sessions.create({ pack, executors: { lookup: async () => "found" } });
      const { collaboration } = await bound(runtime, session);
      // 派孩子之前（工具门口）再登记一个：父亲开跑时还没有它。
      runtime.hooks.register({ id: "late-source", event: "tool-before", forSession: session.ref.id, handler: async (event) => {
        if (event.toolName === "dispatch-subagent" && !runtime.sources.list().some((one) => one.id === "late")) {
          const late = runtime.sources.register({ id: "late", kind: "web-page", label: "Late" });
          runtime.sources.build({ ref: late.ref, chunks: [{ id: "l1", text: "late notes", origin: "late#1" }] });
        }
        return { kind: "allow" };
      } });
      const childMounts: unknown[] = [];
      const { run, control } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
        agent: { idempotencyKey: "parent", mode: "build", toolNames: ["read", "dispatch-subagent"], mount: { sources: "all", artifacts: "all" } },
        subagents: { onStarted: ({ control: child }) => { childMounts.push(child.frozen.mount); } } });
      expect(control.frozen.mount).toEqual({ sources: ["early"], artifacts: [] });
      expect((await terminal(run)).type).toBe("completed");
      expect((await settledChild(runtime)).state).toBe("completed");
      expect(runtime.sources.list().map((one) => one.id).sort()).toEqual(["early", "late"]);
      expect(childMounts).toEqual([{ sources: ["early"], artifacts: [] }]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("会话树（信的作用域）", () => {
  const ref = <K extends string>(kind: K, id: string) => ({ kind, id, revision: 1 });
  const child = (session: string, parent: string) =>
    ({ session: ref("session", session), parentSession: ref("session", parent) }) as unknown as SubagentHandle;

  it("同一个顶层会话底下的上级、下级与兄弟同树；另一棵树、互相派出成环也不越界", () => {
    const handles = [child("c1", "root"), child("c2", "root"), child("g1", "c1"), child("o1", "other")];
    expect(sameSubagentTree("root", "g1", handles)).toBe(true);
    expect(sameSubagentTree("g1", "c2", handles)).toBe(true);
    expect(sameSubagentTree("c1", "c1", handles)).toBe(true);
    expect(sameSubagentTree("g1", "o1", handles)).toBe(false);
    expect(sameSubagentTree("root", "other", handles)).toBe(false);
    expect(sameSubagentTree("loose", "root", handles)).toBe(false);
    const cyclic = [child("a", "b"), child("b", "a")];
    expect(sameSubagentTree("a", "x", cyclic)).toBe(false);
  });
});

describe("续跑不比派出读得多（C-11）", () => {
  it("父亲不读记忆、孩子的角色读：派出时孩子不读；续跑不给 memory 仍不读，点名要读被拒", { timeout: 30_000 }, async () => {
    const MEM_APP = { appId: "prologue.subagent-inherit-memory", appVersion: "0.1.0" };
    const fixture = memoryFixture(MEM_APP.appId, [{ scope: "app", owner: MEM_APP.appId }], ["write", "read"]);
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await createRuntime({
      app: MEM_APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [
        dispatch({ instruction: "pnpm corepack installs", idempotencyKey: "kid", tools: [], character: "reader" }),
        says("child done"), says("parent done"), says("continued"),
      ].map((one) => ({ frames: [...one.frames] })) } }, probe),
      preset: "local-agent", network: { model: true },
      config: fixture.config, memoryAuthority: fixture.memoryAuthority,
    });
    try {
      await runtime.memory.write({ scope: "app", owner: MEM_APP.appId, text: "SECRET-RECALL pnpm corepack installs", origin: "user instruction" });
      runtime.characters.create({ id: "reader", name: "reader", role: "recalls", memoryPolicy: { recall: true, write: true } });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const { session, collaboration } = await bound(runtime);
      const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
        start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
        agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"],
          memory: { recall: false, consumer: "test-agent", currentScene: "coding" } } });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(runtime);
      expect(child.state).toBe("completed");
      expect(child.envelope?.memory).toMatchObject({ recall: false, write: false });
      const recalledBefore = (probe.bodies ?? []).filter((body) => body.includes("SECRET-RECALL")).length;
      expect(recalledBefore).toBe(0);

      // Explicitly asking to read is wider than the dispatch: refused before anything starts.
      await expect(runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
        agent: { idempotencyKey: "cont-read", mode: "build", memory: { recall: true, consumer: "test-agent", currentScene: "coding" } } }))
        .rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      // Without memory the continuation keeps the dispatched recipe: still no recall, although the character reads.
      const events: ModelEvent[] = [];
      const cont = await runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
        agent: { idempotencyKey: "cont-plain", mode: "build" } });
      cont.run.subscribe((event) => events.push(event));
      expect((await terminal(cont.run)).type).toBe("completed");
      expect((probe.bodies ?? []).filter((body) => body.includes("SECRET-RECALL"))).toHaveLength(0);
      expect(events.some((event) => event.type === "memory-recalled" && event.injected.length > 0)).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("只看不动的分叉、派发者自留的规划", () => {
  const STATEFUL = ["command-stop", "board-plan", "board-revise", "board-report", "board-wait", "session-create", "session-fork",
    "steer-subagent", "dispatch-subagent", "hand-off", "leave-plan"];
  const OBSERVING = ["read", "search", "list", "board-read", "command-output", "session-list", "surface-observe"];

  it("分叉拿不到标了 read 却会改状态的工具；普通孩子拿不到 board-plan / board-revise（不点名、点名都一样）", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost({}), preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
    try {
      const parentTools = [...OBSERVING, ...STATEFUL, "write"];
      const parent = freezeStart({
        start: { idempotencyKey: "p", mode: "build", toolNames: parentTools },
        posture: { sandbox: "workspace-write", network: true }, assembled: { workspace: true },
        networkCeiling: { model: true, web: false, mcp: false, hook: false }, defaultMaxTurns: 8, diagnosticCommands: [],
        availableToolNames: parentTools,
      });
      const toolEffects = new Map(runtime.systemTools.map((t) => [t.name, t.registration.effectKind] as [string, string]));
      const base = { parentTools, systemTools: runtime.systemTools, toolEffects, frozen: parent, roleTools: [] };
      const fork = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "f", instruction: "look", cacheSafeFork: true } });
      expect(fork.effective.tools).toEqual([...OBSERVING].sort());
      const named = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "f2", instruction: "look", tools: ["command-stop", "read"], cacheSafeFork: true } });
      expect(named.effective.tools).toEqual(["read"]);
      const plain = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "c", instruction: "work" } });
      expect(plain.effective.tools).not.toContain("board-plan");
      expect(plain.effective.tools).not.toContain("board-revise");
      expect(plain.effective.tools).toEqual(expect.arrayContaining(["board-report", "command-stop", "dispatch-subagent", "write"]));
      const planner = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "c2", instruction: "plan", tools: ["board-plan", "board-revise", "read"] } });
      expect([...planner.effective.tools].sort()).toEqual(["board-read", "board-report", "read"]);
    } finally {
      await runtime.shutdown();
    }
  });
});
