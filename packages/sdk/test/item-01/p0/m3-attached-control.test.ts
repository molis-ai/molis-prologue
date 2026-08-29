import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-control.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-038"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;
const CANDIDATE = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.a", revision: 1 });
const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const BUDGET = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const CEILING = Object.freeze({
  skillRefs: [SKILL_A],
  toolRefs: [TOOL_A],
  mcpServerRefs: [],
  contextSourceRefs: [],
  mode: "build",
});
const CONTINUATION = Object.freeze({ kind: "user-input" });
const AGENT_KEYS = Object.freeze(["activate", "continue", "control", "prepare", "settle", "start"]);

type PrepareResult =
  | { status: "prepared"; bootstrap: Record<string, unknown> }
  | { status: "rejected"; error: { code?: string } };
type Envelope = { status: string; handle?: Record<string, unknown>; code?: string };
type ControlResult =
  | { status: "ok"; receipt: { previousState: unknown; state: unknown; runRevision: unknown } }
  | { status: "error"; code: string };
type AgentFacade = {
  activate: (input: unknown) => Promise<Envelope>;
  continue: (input: unknown) => Promise<Envelope>;
  control: (input: unknown) => Promise<ControlResult>;
  prepare: (input: unknown) => Promise<PrepareResult>;
  settle: (input: unknown) => Promise<Envelope>;
  start: (input: unknown) => Promise<Envelope>;
};

function createHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: DIGEST,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: HOST_CAPS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10000, monotonicMs: 5000, clockFingerprint: "clock-test" }),
    }),
  }));
}

function toolCallHandle() {
  return Object.freeze({
    schemaVersion: 1,
    kind: "m3-tool-call",
    callRef: Object.freeze({ kind: "tool-call" as const, id: "tcall.1", revision: 1 }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    toolRef: Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 }),
    state: "prepared",
    commandKind: "execute-program",
    handleDigest: TOOL_DIGEST,
  });
}

async function readyLocalAgent(sessionId: string, sessionKey: string) {
  const host = createHost();
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host,
    startup: Object.freeze({ deadlineMs: 5000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  const created = await (runtime.session as {
    createSession: (input: unknown) => Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
  }).createSession(Object.freeze({
    sessionId,
    persistence: "ephemeral",
    idempotencyKey: sessionKey,
  }));
  return { runtime, sessionRef: created.ref, agent: runtime.agent as AgentFacade };
}

async function activateAttached(agent: AgentFacade, sessionRef: unknown, key: string) {
  const prepared = await agent.prepare(Object.freeze({
    schemaVersion: 1,
    startInput: Object.freeze({
      schemaVersion: 1,
      sessionRef,
      idempotencyKey: key,
      prompt: Object.freeze({ kind: "text", text: "ok" }),
    }),
  }));
  expect(prepared.status).toBe("prepared");
  if (prepared.status !== "prepared") throw new Error("prepare");
  const started = await agent.start(Object.freeze({
    schemaVersion: 1,
    bootstrap: prepared.bootstrap,
    toolCallHandle: toolCallHandle(),
    candidateRef: CANDIDATE,
  }));
  expect(started.status).toBe("ok");
  if (started.status !== "ok" || !started.handle) throw new Error("start");
  const activated = await agent.activate(Object.freeze({
    schemaVersion: 1,
    handle: started.handle,
    idempotencyKey: `${key}-activate`,
  }));
  expect(activated.status).toBe("ok");
  if (activated.status !== "ok" || !activated.handle) throw new Error("activate");
  return activated.handle;
}

describe("WO-ITEM-01-032 public attached control", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-038");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "running-stop",
      "settled-stop",
      "pause-resume",
      "prepared-turn-invalid",
      "retry-invalid",
      "failed-settled-stop",
      "stop-replay",
      "agent-own-keys",
      "source-scan",
    ]);
    expect(M3_SOURCE).not.toContain("controlAgentRunV1");
    expect(M3_SOURCE).not.toContain("settleAgentTurnV1");
    expect(M3_SOURCE).not.toContain("continueAgentRunV1");
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M3_SOURCE).not.toContain("continue-pending");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).toContain("createM3AttachedAgentControlSourceV1");
    expect(M3_SOURCE).toContain("createM3PolicySourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentControlSourceV1");
    expect(M2_SOURCE).not.toContain("controlAgentRunV1");
  });

  it("prepare then attach then activate then stop", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-1", "session-m3-ctl-1");
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    const running = await activateAttached(agent, sessionRef, "ctl-key-1");
    const stopped = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-1",
      kind: "stop",
    }));
    expect(stopped.status).toBe("ok");
    if (stopped.status !== "ok") return;
    expect(stopped.receipt.previousState).toBe("running");
    expect(stopped.receipt.state).toBe("cancelled");
    expect(typeof stopped.receipt.runRevision).toBe("number");
  });

  it("settled completed stop cancels the run", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-2", "session-m3-ctl-2");
    const running = await activateAttached(agent, sessionRef, "ctl-set-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-ctl-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const stopped = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "stop-settled-1",
      kind: "stop",
    }));
    expect(stopped.status).toBe("ok");
    if (stopped.status !== "ok") return;
    expect(stopped.receipt.previousState).toBe("running");
    expect(stopped.receipt.state).toBe("cancelled");
  });

  it("settled completed pause then resume", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-3", "session-m3-ctl-3");
    const running = await activateAttached(agent, sessionRef, "ctl-pr-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-pr-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const paused = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "pause-1",
      kind: "pause",
    }));
    expect(paused.status).toBe("ok");
    if (paused.status !== "ok") return;
    expect(paused.receipt.state).toBe("paused");
    const resumed = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "resume-1",
      kind: "resume",
    }));
    expect(resumed.status).toBe("ok");
    if (resumed.status !== "ok") return;
    expect(resumed.receipt.previousState).toBe("paused");
    expect(resumed.receipt.state).toBe("running");
  });

  it("prepared turn handle control is AGENT_INPUT_INVALID", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-4", "session-m3-ctl-4");
    const running = await activateAttached(agent, sessionRef, "ctl-prep-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-prep-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const continued = await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-ctl-1",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok") return;
    expect(await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: continued.handle,
      idempotencyKey: "stop-prepared",
      kind: "stop",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });

  it("retry kind is AGENT_INPUT_INVALID", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-5", "session-m3-ctl-5");
    const running = await activateAttached(agent, sessionRef, "ctl-retry-1");
    expect(await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "retry-1",
      kind: "retry",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });

  it("failed settled stop is no_change ok", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-6", "session-m3-ctl-6");
    const running = await activateAttached(agent, sessionRef, "ctl-fail-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-fail-1",
      outcome: "failed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const stopped = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "stop-failed",
      kind: "stop",
    }));
    expect(stopped.status).toBe("ok");
    if (stopped.status !== "ok") return;
    expect(stopped.receipt.previousState).toBe("failed");
    expect(stopped.receipt.state).toBe("failed");
  });

  it("same stop key replay keeps state and runRevision", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-ctl-7", "session-m3-ctl-7");
    const running = await activateAttached(agent, sessionRef, "ctl-replay-1");
    const first = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-replay",
      kind: "stop",
    }));
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.receipt.previousState).toBe("running");
    expect(first.receipt.state).toBe("cancelled");
    const replay = await agent.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-replay",
      kind: "stop",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.receipt.state).toBe(first.receipt.state);
    expect(replay.receipt.runRevision).toBe(first.receipt.runRevision);
    expect(replay.receipt.previousState).toBe("cancelled");
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
