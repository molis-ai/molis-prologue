import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-runtime.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-034"; cases: readonly { id: string }[] };
const POLICY_MATRIX = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/policy-matrix.v1.json", import.meta.url), "utf8"),
) as { cases: readonly { caseId: string; category: string; input: Record<string, unknown> }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;
const RECEIPT_FP = `sha256:${"cd".repeat(32)}` as const;
const BOOTSTRAP_DIGEST = `sha256:${"11".repeat(32)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;

const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);

function createHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: DIGEST,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: HOST_CAPS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
    }),
  }));
}

function expectedDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  toolCallRef: { kind: string; id: string; revision: number };
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-loop",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      toolCallRef: input.toolCallRef,
      bootstrapDigest: BOOTSTRAP_DIGEST,
      toolCallHandleDigest: TOOL_DIGEST,
      idempotencyKey: "loop-1",
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-agent-loop-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

async function readyLocalAgent() {
  const host = createHost();
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host,
    startup: Object.freeze({ deadlineMs: 5_000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  const created = await (runtime.session as {
    createSession: (input: unknown) => Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
  }).createSession(Object.freeze({
    sessionId: "session.m3",
    persistence: "ephemeral",
    idempotencyKey: "session-m3-1",
  }));
  const sessionRef = created.ref;
  const bootstrap = Object.freeze({
    schemaVersion: 1,
    kind: "m3-start-bootstrap",
    receipt: Object.freeze({
      ref: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.example", revision: 1 }),
      sessionRef,
      state: "committed",
      executor: Object.freeze({ kind: "default" }),
      skillRefs: Object.freeze([]),
      toolRefs: Object.freeze([]),
      mcpServerRefs: Object.freeze([]),
      contextMountRefs: Object.freeze([]),
      mode: "build",
      inputFingerprint: INPUT_FP,
      receiptFingerprint: RECEIPT_FP,
      schemaVersion: 1,
    }),
    sessionRef,
    idempotencyKey: "loop-1",
    compositionRef: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.example", revision: 1 }),
    receiptFingerprint: RECEIPT_FP,
    bootstrapDigest: BOOTSTRAP_DIGEST,
  });
  const toolCallHandle = Object.freeze({
    schemaVersion: 1,
    kind: "m3-tool-call",
    callRef: Object.freeze({ kind: "tool-call" as const, id: "tcall.1", revision: 1 }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    toolRef: Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 }),
    state: "prepared",
    commandKind: "execute-program",
    handleDigest: TOOL_DIGEST,
  });
  return { runtime, bootstrap, toolCallHandle, sessionRef };
}

describe("WO-ITEM-01-027 M3 thin composition", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-034");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-start",
      "start-replay",
      "start-extra-key",
      "policy-deny",
      "policy-ask",
      "agent-own-keys",
      "finite-ai-workflow-unbound",
      "factory-extra-key",
    ]);
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M3_SOURCE).toContain("createM3StartSourceV1");
    expect(M3_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("createM3AuthorizedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M3_SOURCE).not.toContain("createM3CheckpointSourceV1");
    expect(M3_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M2_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M2_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M2_SOURCE).not.toContain("createM3StartSourceV1");
    expect(M2_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedEffectSourceV1");
    expect(M2_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M2_SOURCE).not.toContain("createM3CheckpointSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M2_SOURCE).toContain("createM3RuntimeAttachmentV1");
    expect(M2_SOURCE).toContain("m3.agent.source");
    expect(M3_SOURCE).toContain("createM3AgentLoopSourceV1");
    expect(M3_SOURCE).toContain("createM3ToolBrokerSourceV1");
    expect(M3_SOURCE).toContain("createM3PolicySourceV1");
  });

  it("legal-start and independent digest", async () => {
    const { runtime, bootstrap, toolCallHandle, sessionRef } = await readyLocalAgent();
    expect(runtime.state).toBe("ready");
    expect(runtime.projectModule(Object.freeze({ schemaVersion: 1, module: "agent" }))).toMatchObject({
      status: "ready",
      facadeBound: true,
    });
    const agent = runtime.agent as { start: (input: unknown) => Promise<{ status: string; handle?: Record<string, unknown> }> };
    expect(Object.keys(agent).sort()).toEqual(["activate", "continue", "control", "prepare", "settle", "start"]);
    const result = await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap,
      toolCallHandle,
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || !result.handle) return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
      "toolCallRef",
    ]);
    expect(result.handle.kind).toBe("m3-agent-loop");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.sessionRef).toEqual(sessionRef);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      runRef: result.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef,
      operationRef: result.handle.operationRef as { kind: string; id: string; revision: number },
      toolCallRef: toolCallHandle.callRef,
    }));
  });

  it("start-replay extra commit is stable", async () => {
    const { runtime, bootstrap, toolCallHandle } = await readyLocalAgent();
    const agent = runtime.agent as { start: (input: unknown) => Promise<{ status: string; handle?: { handleDigest: string; runRef: unknown } }> };
    const input = Object.freeze({ schemaVersion: 1, bootstrap, toolCallHandle });
    const first = await agent.start(input);
    const second = await agent.start(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok" || !first.handle || !second.handle) return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(second.handle.runRef).toEqual(first.handle.runRef);
  });

  it("start extra-key persist 0", async () => {
    const { runtime, bootstrap, toolCallHandle } = await readyLocalAgent();
    const agent = runtime.agent as { start: (input: unknown) => Promise<{ status: string; code?: string }> };
    expect(await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap,
      toolCallHandle,
      zzz: true,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });

  it("policy deny and ask stay ok handles", async () => {
    const { runtime } = await readyLocalAgent();
    const policy = runtime.policy as {
      evaluate: (input: unknown) => Promise<{ status: string; handle?: { kind: string; decision: string } }>;
    };
    expect(Object.keys(policy).sort()).toEqual(["evaluate"]);
    const preparedHandle = Object.freeze({
      schemaVersion: 1,
      kind: "m3-prepared-effect",
      effectRef: Object.freeze({ kind: "effect" as const, id: "eff.1", revision: 1 }),
      state: "prepared",
      inputHash: `sha256:${"ab".repeat(32)}`,
      storeRevision: 1,
      handleDigest: `sha256:${"cd".repeat(32)}`,
    });
    const matrixInput = (caseId: string): Record<string, unknown> => {
      const row = POLICY_MATRIX.cases.find((entry) => entry.caseId === caseId);
      if (!row || row.category !== "decision") throw new Error(caseId);
      return row.input;
    };
    const evaluateInput = (caseId: string) => {
      const input = matrixInput(caseId);
      return Object.freeze({
        schemaVersion: 1,
        preparedHandle,
        approvalPolicy: input.approvalPolicy,
        capability: input.capability,
        target: input.target,
        rules: input.rules,
      });
    };
    const deny = await policy.evaluate(evaluateInput("EVAL-HARD-DENY-WINS"));
    expect(deny.status).toBe("ok");
    if (deny.status === "ok" && deny.handle) {
      expect(deny.handle.kind).toBe("m3-policy-decision");
      expect(deny.handle.decision).toBe("deny");
    }
    const ask = await policy.evaluate(evaluateInput("EVAL-ASK-WINS"));
    expect(ask.status).toBe("ok");
    if (ask.status === "ok" && ask.handle) {
      expect(ask.handle.kind).toBe("m3-policy-decision");
      expect(ask.handle.decision).toBe("ask");
    }
  });

  it("finite_ai_workflow does not bind agent", async () => {
    const runtime = await createRuntime(Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      host: createHost(),
      startup: Object.freeze({ deadlineMs: 5_000 }),
    }));
    expect(runtime.projectModule(Object.freeze({ schemaVersion: 1, module: "session" }))).toMatchObject({
      status: "ready",
      facadeBound: true,
    });
    const agentProjection = runtime.projectModule(Object.freeze({ schemaVersion: 1, module: "agent" }));
    expect(agentProjection.status === "ready" && "facadeBound" in agentProjection && agentProjection.facadeBound === true).toBe(false);
    expect(() => runtime.agent).toThrow();
  });

  it("factory-extra-key", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
