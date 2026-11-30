import { describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, isTerminalEventType, type ModelEvent, type SubagentHandle, type SubagentReport } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createSubagentRegistry } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

const tool = (id: string, name: string, args: object) => ({ index: 0, id, function: { name, arguments: JSON.stringify(args) } });
const turn = (delta: object) => ({ frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n`, "data: [DONE]\n"] });

type Frames = ReturnType<typeof turn>;
type ToolResult = Extract<ModelEvent, { type: "tool-result" }>;

/** A parent run over a scripted Host whose every command dispatches without a reliable receipt. */
async function uncertainTree(turns: readonly Frames[]) {
  const inner = createMemoryHost({ script: { turns: [...turns] } });
  let commands = 0;
  const runtime = await createRuntime({ app: { appId: "uncertain-child", appVersion: "1.0.0" }, host: {
    ...inner,
    runCommand: async () => {
      commands += 1;
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
    },
  }, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
    { source: "user", effect: "allow", match: { what: "command" } },
    { source: "user", effect: "allow", match: { what: "tool" } },
  ] });
  const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
  const root = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const start = { protocol: "openai-compatible" as const, endpoint: "https://example.com/v1/chat/completions", model: "fixture", credentialRef: credential.ref, messages: [{ role: "user" as const, text: "Do once" }] };
  const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref, start, agent: { idempotencyKey: "parent", mode: "build" } });
  const events: ModelEvent[] = [];
  await new Promise<void>(resolve => started.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
  const result = (callId: string) => events.find((event): event is ToolResult => event.type === "tool-result" && event.callId === callId);
  return { runtime, session, root, start, started, events, result, commands: () => commands };
}

const dispatch = (id: string, instruction: string, tools: readonly string[]) =>
  turn({ tool_calls: [tool(id, "dispatch-subagent", { instruction, tools, idempotencyKey: id, maxTurns: 3 })] });
const command = turn({ tool_calls: [tool("command", "run-command", { executable: "node", argv: ["check.mjs"] })] });

describe("uncertain child effects", () => {
  it("marks only the uncertain child; the parent keeps running and hears it, but cannot dispatch the same work again under a new key (OM-C15)", async () => {
    const t = await uncertainTree([
      dispatch("first", "Execute once", ["run-command"]),
      command,
      // The model retries the same work under a new key: refused, nothing dispatched, the command does not run again.
      dispatch("retry", "Execute once", ["run-command"]),
      turn({ content: "Parent read the child's report" }),
    ]);
    try {
      // The parent is not dragged into reconciliation by its child.
      expect(t.events.at(-1)).toMatchObject({ type: "completed" });
      expect(t.started.control.state).not.toBe("reconcile-required");
      expect(t.result("first")?.text).toContain("EFFECT_RECONCILE_REQUIRED");
      expect(t.result("retry")).toMatchObject({ outcome: "failed", errorCode: "AGENT_CONTROL_INVALID" });
      expect(t.result("retry")?.text).toContain("outcome is unknown");
      expect(t.commands()).toBe(1);
      // The child alone is marked.
      expect(t.runtime.subagents.list()).toHaveLength(1);
      expect(t.runtime.subagents.list()[0]?.state).toBe("reconcile-required");
      const recovery = await t.runtime.effects.readRecovery();
      expect(recovery.effects.filter(effect => effect.state === "reconcile-required")).toHaveLength(1);
      // 派子 Agent 是编排壳（只读那一档）：父亲这边不另造一笔 Effect，账上只有孩子那一笔结果未知的命令。
      expect(recovery.effects.some(effect => effect.proposal.subject.what === "tool" && effect.proposal.subject.name === "dispatch-subagent")).toBe(false);
      // Unknown effect in the tree: the next run on this session still waits for reconciliation, nothing is replayed.
      await expect(t.runtime.startAgentRun({ ...(await bound(t.runtime, t.session)), rootRef: t.root.ref, start: t.start, agent: { idempotencyKey: "new-key", mode: "build" } })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(t.commands()).toBe(1);
    } finally { await t.runtime.shutdown(); }
  });

  it("a grandchild's unknown write reaches the grandparent: the middle child's report carries it and the subtree cannot be dispatched again (OM-C15)", async () => {
    const t = await uncertainTree([
      dispatch("middle", "Delegate the command", ["dispatch-subagent", "run-command"]),
      dispatch("grand", "Execute once", ["run-command"]),
      command,
      // The middle child ends normally after hearing its child.
      turn({ content: "Middle is done" }),
      dispatch("again", "Delegate the command", ["dispatch-subagent", "run-command"]),
      turn({ content: "Parent is done" }),
    ]);
    try {
      expect(t.events.at(-1)).toMatchObject({ type: "completed" });
      // The middle child completed on its own, but its subtree holds an unknown write: the grandparent hears that.
      // Its own outcome stays "completed"; the subtree's unknown write rides along as a separate flag.
      expect(t.result("middle")?.text).toMatch(/subagent completed: /u);
      expect(t.result("middle")?.text).toContain("reconcile-required: a write in this subagent's tree has an unknown outcome (EFFECT_RECONCILE_REQUIRED)");
      expect(t.result("again")).toMatchObject({ outcome: "failed", errorCode: "AGENT_CONTROL_INVALID" });
      expect(t.commands()).toBe(1);
      const states = new Map(t.runtime.subagents.list().map(one => [one.key.split(".").at(-1), one.state]));
      expect(states.get("middle")).toBe("reconcile-required");
      expect(states.get("grand")).toBe("reconcile-required");
      expect(states.has("again")).toBe(false);
    } finally { await t.runtime.shutdown(); }
  });
});

function restored(id: string, parent: string, state: SubagentHandle["state"], workspace = false): SubagentHandle {
  return { ref: mintRef("subagent", id), key: id, parent, parentSession: mintRef("session", parent), parentRun: mintRef("run", parent), session: mintRef("session", id), run: mintRef("run", id), state, startedAtMs: 1,
    ...(workspace ? { workspace: { id: "isolated", rootRef: mintRef("authorized-root", "root") } } : {}) };
}

describe("restored subtree projection", () => {
  it("keeps the ancestor workspace occupied when a descendant has no reliable terminal even without an open Effect", async () => {
    const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {}, sessionNeedsReconcile: () => false });
    const middle = restored("middle", "root-parent", "completed", true);
    registry.restore({ handle: middle, report: { sessionRef: middle.session, state: "completed", summary: "finished", refs: [], terminal: true } });
    registry.restore({ handle: restored("grand", "middle", "reconcile-required") });
    expect(registry.get(middle.ref)?.state).toBe("reconcile-required");
    let made = false;
    await expect(registry.claim({ key: "other", parent: "other-parent", parentSession: mintRef("session", "other-parent"), parentRun: mintRef("run", "other-parent"), workspace: middle.workspace! }, async () => { made = true; throw new Error("must not dispatch"); })).rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
    expect(made).toBe(false);
  });

  it("releases current uncertainty after reconciliation while preserving the historical error report", async () => {
    let unknown = true;
    const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {}, sessionNeedsReconcile: id => id === "child" && unknown });
    const child = restored("child", "parent", "failed", true);
    const report: SubagentReport = { sessionRef: child.session, state: "failed", summary: "failed", refs: [], terminal: true, error: { code: "EFFECT_RECONCILE_REQUIRED" } };
    registry.restore({ handle: child, report });
    expect(registry.get(child.ref)?.state).toBe("reconcile-required");
    unknown = false;
    registry.refreshCurrentProjection();
    const result = await registry.wait({ mode: "all", timeoutMs: 0 });
    expect(result.settled[0]?.handle.state).toBe("failed");
    expect(result.settled[0]?.report.error?.code).toBe("EFFECT_RECONCILE_REQUIRED");
    const next = await registry.claim({ key: "next", parent: "other", parentSession: mintRef("session", "other"), parentRun: mintRef("run", "other"), workspace: child.workspace! }, async () => ({
      session: mintRef("session", "next"), run: mintRef("run", "next"),
      controls: { settled: Promise.resolve({ ...report, sessionRef: mintRef("session", "next"), state: "completed" as const }), cancel: async () => {}, steer: () => {} },
    }));
    expect(next.session.id).toBe("next");
  });

  it("holds a completed parent's root until its live grandchild settles", async () => {
    const registry = createSubagentRegistry({ newId: () => "next", now: async () => 0, sleep: async () => {} });
    let finish!: (report: SubagentReport) => void;
    const settled = new Promise<SubagentReport>(resolve => { finish = resolve; });
    await registry.claim({ key: "grand", parent: "middle", parentSession: mintRef("session", "middle"), parentRun: mintRef("run", "middle") }, async () => ({
      session: mintRef("session", "grand"), run: mintRef("run", "grand"), controls: { settled, cancel: async () => {}, steer: () => {} },
    }));
    const middle = restored("middle", "root-parent", "completed", true);
    registry.restore({ handle: middle, report: { sessionRef: middle.session, state: "completed", summary: "done", refs: [], terminal: true } });
    const request = { key: "competing", parent: "other", parentSession: mintRef("session", "other"), parentRun: mintRef("run", "other"), workspace: middle.workspace! };
    let attempts = 0;
    const make = async () => { attempts += 1; return { session: mintRef("session", "next-child"), run: mintRef("run", "next-child"), controls: { settled: Promise.resolve({ sessionRef: mintRef("session", "next-child"), state: "completed" as const, summary: "done", refs: [], terminal: true }), cancel: async () => {}, steer: () => {} } }; };
    await expect(registry.claim(request, make)).rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
    expect(attempts).toBe(0);
    expect(registry.get(middle.ref)?.state).toBe("completed");
    finish({ sessionRef: mintRef("session", "grand"), state: "completed", summary: "done", refs: [], terminal: true });
    await registry.wait({ mode: "all", timeoutMs: 100 });
    expect((await registry.claim(request, make)).session.id).toBe("next-child");
    expect(attempts).toBe(1);
  });
});
