import { describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, isTerminalEventType, type ModelEvent, type SubagentHandle, type SubagentReport } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createSubagentRegistry } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

const tool = (id: string, name: string, args: object) => ({ index: 0, id, function: { name, arguments: JSON.stringify(args) } });
const turn = (delta: object) => ({ frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n`, "data: [DONE]\n"] });

describe("uncertain child effects", () => {
  it.each([false, true])("halts before a second child in the same batch (stop already requested: %s)", async (stopFirst) => {
    const dispatch = (id: string) => tool(id, "dispatch-subagent", { instruction: "Execute once", tools: ["run-command"], idempotencyKey: id, maxTurns: 2 });
    const inner = createMemoryHost({ script: { turns: [
      turn({ tool_calls: [dispatch("first"), { ...dispatch("second"), index: 1 }] }),
      turn({ tool_calls: [tool("command", "run-command", { executable: "node", argv: ["check.mjs"] })] }),
      turn({ content: "Unexpected continuation" }),
    ] } });
    let commands = 0;
    let stopObserved = false;
    let requestStop: (() => void) | undefined;
    const runtime = await createRuntime({ app: { appId: "uncertain-child", appVersion: "1.0.0" }, host: {
      ...inner,
      runCommand: async () => {
        commands += 1;
        if (stopFirst) requestStop?.();
        throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
      },
    }, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", match: { what: "command" } },
      { source: "user", effect: "allow", match: { what: "tool" } },
    ] });
    try {
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();
      const start = { protocol: "openai-compatible" as const, endpoint: "https://example.com/v1/chat/completions", model: "fixture", credentialRef: credential.ref, messages: [{ role: "user" as const, text: "Do once" }] };
      const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref, start, agent: { idempotencyKey: "parent", mode: "build" } });
      requestStop = () => { stopObserved = true; started.control.stop("stopped"); };
      const events: ModelEvent[] = [];
      await new Promise<void>(resolve => started.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
      expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
      expect(started.control.state).toBe("reconcile-required");
      expect(started.control.canRetry).toBe(false);
      expect(commands).toBe(1);
      expect(stopObserved).toBe(stopFirst);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.state).toBe("reconcile-required");
      expect(events.filter(event => event.type === "tool-result")).toEqual(expect.arrayContaining([expect.objectContaining({ callId: "second" })]));
      const recovery = await runtime.effects.readRecovery();
      expect(recovery.effects.filter(effect => effect.state === "reconcile-required")).toHaveLength(1);
      // 派子 Agent 是编排壳（只读那一档）：父亲这边不另造一笔 Effect，账上只有孩子那一笔结果未知的命令。
      expect(recovery.effects.some(effect => effect.proposal.subject.what === "tool" && effect.proposal.subject.name === "dispatch-subagent")).toBe(false);
      await expect(runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref, start, agent: { idempotencyKey: "new-key", mode: "build" } })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(commands).toBe(1);
    } finally { await runtime.shutdown(); }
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
