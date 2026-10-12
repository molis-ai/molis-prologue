import { expect, it, vi } from "vitest";
import { createRuntime, type ModelEvent, type ExactRef } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const tool = (name: string, input: unknown) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: name, name, input } })}\n`,
  'data: {"type":"message_stop"}\n',
] });
const say = (text: string) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`,
  'data: {"type":"message_stop"}\n',
] });

for (const decision of ["allow", "deny", "cancel"] as const) it(`synchronous child waiting beyond the dispatch deadline: ${decision}`, async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "original\n" }, script: { turns: [
    tool("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }),
    tool("read", { path: "note.txt" }),
    tool("write", { path: "note.txt", text: "approved\n" }), say("child result"), say("parent result"),
  ] } });
  const runtime = await createRuntime({ app: { appId: "prologue.child-wait", appVersion: "1.0.0" }, host,
    preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", match: { what: "tool", name: "dispatch-subagent" } },
      { source: "user", effect: "allow", match: { what: "tool", name: "read" } },
      { source: "user", effect: "ask", match: { what: "tool", name: "write" } },
    ] });
  let waiting!: (ref: ExactRef<"pending">) => void;
  const pending = new Promise<ExactRef<"pending">>(resolve => { waiting = resolve; });
  const events: ModelEvent[] = [];
  try {
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const started = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref,
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "fixture", credentialRef: credential.ref,
        messages: [{ role: "user", text: "delegate" }] }, agent: { mode: "build", idempotencyKey: decision },
      subagents: { onStarted: async ({ run }) => { run.subscribe(event => { if (event.type === "awaiting-approval") waiting(event.pendingRef); }); } },
    });
    const done = new Promise<void>(resolve => started.run.subscribe(event => { events.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
    const ref = await pending;
    await vi.advanceTimersByTimeAsync(65_000);
    expect(events.some(event => event.type === "tool-result" || event.type === "completed")).toBe(false);
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(runtime.subagents.list()[0]!.state).toBe("running");
    const dispatches = (await runtime.effects.readRecovery()).effects.filter(effect =>
      effect.proposal.subject.what === "tool" && effect.proposal.subject.name === "dispatch-subagent");
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]!.state).toBe("completed");
    expect((await runtime.effects.inspectDispatch(dispatches[0]!.ref)).state).toBe("dispatched");
    if (decision === "cancel") await started.run.cancel();
    else await runtime.effects.pendings.answer(ref, { kind: "effect-approval", answer: decision }, await runtime.readClock());
    await done;
    expect(JSON.stringify(events)).not.toContain("TOOL_TIMEOUT");
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(runtime.subagents.list()[0]!.state).toBe(decision === "cancel" ? "cancelled" : "completed");
    if (decision !== "cancel") expect(events.some(event => event.type === "tool-result" && event.text.includes("child result"))).toBe(true);
  } finally { await runtime.shutdown(); vi.useRealTimers(); }
}, 45_000);
