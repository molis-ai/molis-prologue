import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-settle-continue.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-037"; cases: readonly { id: string }[] };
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
const UTF8 = new TextEncoder();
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
type AgentFacade = {
  activate: (input: unknown) => Promise<Envelope>;
  continue: (input: unknown) => Promise<Envelope>;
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

function independentSettleDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  settledTurnRef: { kind: string; id: string; revision: number };
  outcome: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-turn-settle",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      settledTurnRef: input.settledTurnRef,
      outcome: input.outcome,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-turn-settle-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function independentContinueDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  turnRef: { kind: string; id: string; revision: number };
  turnIdempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-continue",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      turnRef: input.turnRef,
      turnIdempotencyKey: input.turnIdempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-continue-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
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

describe("WO-ITEM-01-031 public attached settle and continue", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-037");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "prepare-settle-continue",
      "running-continue-invalid",
      "failed-settle-continue",
      "settle-continue-replay",
      "agent-own-keys",
      "source-scan",
    ]);
    expect(M3_SOURCE).not.toContain("settleAgentTurnV1");
    expect(M3_SOURCE).not.toContain("continueAgentRunV1");
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M3_SOURCE).not.toContain("continue-pending");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).toContain("createM3AttachedAgentSettleSourceV1");
    expect(M3_SOURCE).toContain("createM3AttachedAgentContinueSourceV1");
    expect(M3_SOURCE).toContain("createM3PolicySourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentSettleSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentContinueSourceV1");
    expect(M2_SOURCE).not.toContain("settleAgentTurnV1");
    expect(M2_SOURCE).not.toContain("continueAgentRunV1");
  });

  it("prepare then attach then activate then settle then continue", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-sc-1", "session-m3-sc-1");
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    const running = await activateAttached(agent, sessionRef, "sc-key-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok" || !settled.handle) return;
    expect(settled.handle.kind).toBe("m3-agent-turn");
    expect(settled.handle.state).toBe("settled");
    expect(settled.handle.outcome).toBe("completed");
    expect(Object.keys(settled.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "outcome",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "settledTurnRef",
      "state",
    ]);
    expect(settled.handle.handleDigest).toBe(independentSettleDigest({
      runRef: settled.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef: settled.handle.sessionRef as { kind: string; id: string; revision: number },
      operationRef: settled.handle.operationRef as { kind: string; id: string; revision: number },
      settledTurnRef: settled.handle.settledTurnRef as { kind: string; id: string; revision: number },
      outcome: "completed",
      idempotencyKey: "settle-1",
    }));
    const continued = await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-1",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok" || !continued.handle) return;
    expect(continued.handle.kind).toBe("m3-agent-turn");
    expect(continued.handle.state).toBe("prepared");
    expect((continued.handle.turnRef as { id: string }).id).toBe("turn-2");
    expect(Object.keys(continued.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
      "turnRef",
    ]);
    expect(continued.handle.handleDigest).toBe(independentContinueDigest({
      runRef: continued.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef: continued.handle.sessionRef as { kind: string; id: string; revision: number },
      operationRef: continued.handle.operationRef as { kind: string; id: string; revision: number },
      turnRef: continued.handle.turnRef as { kind: string; id: string; revision: number },
      turnIdempotencyKey: "continue-1",
    }));
  });

  it("running handle continue is AGENT_INPUT_INVALID", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-sc-2", "session-m3-sc-2");
    const running = await activateAttached(agent, sessionRef, "sc-run-1");
    expect(await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: running,
      turnIdempotencyKey: "continue-running",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });

  it("failed settled continue is CONTINUE_INPUT_INVALID", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-sc-3", "session-m3-sc-3");
    const running = await activateAttached(agent, sessionRef, "sc-fail-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-fail",
      outcome: "failed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    expect(await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-failed",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }))).toEqual({ status: "error", code: "CONTINUE_INPUT_INVALID" });
  });

  it("same settle and continue keys replay digest and refs", async () => {
    const { agent, sessionRef } = await readyLocalAgent("session.m3-sc-4", "session-m3-sc-4");
    const running = await activateAttached(agent, sessionRef, "sc-replay-1");
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-replay",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok" || !settled.handle) return;
    const settleReplay = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-replay",
      outcome: "completed",
    }));
    expect(settleReplay.status).toBe("ok");
    if (settleReplay.status !== "ok" || !settleReplay.handle) return;
    expect(settleReplay.handle.handleDigest).toBe(settled.handle.handleDigest);
    expect(settleReplay.handle.settledTurnRef).toEqual(settled.handle.settledTurnRef);
    const continued = await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-replay",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok" || !continued.handle) return;
    const continueReplay = await agent.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-replay",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continueReplay.status).toBe("ok");
    if (continueReplay.status !== "ok" || !continueReplay.handle) return;
    expect(continueReplay.handle.handleDigest).toBe(continued.handle.handleDigest);
    expect(continueReplay.handle.turnRef).toEqual(continued.handle.turnRef);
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
