import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-tool-settle.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-051"; cases: readonly { id: string }[] };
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
const INTENT_DIGEST = `sha256:${"ab".repeat(32)}`;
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
const AGENT_KEYS = Object.freeze(["activate", "continue", "control", "prepare", "settle", "start"]);
const CHECKPOINT_KEYS = Object.freeze(["inspect", "prepare"]);
const EFFECT_KEYS = Object.freeze(["authorize", "inspect", "prepare"]);
const ROOT_KEYS = Object.freeze(["prepare"]);
const SKILL_KEYS = Object.freeze(["invoke"]);
const TOOL_KEYS = Object.freeze(["prepare"]);
const POLICY_KEYS = Object.freeze(["evaluate"]);
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });
const TOOL_REF = Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 });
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
const LEGAL_PREPARE = Object.freeze({
  schemaVersion: 1,
  prepare: Object.freeze({
    schemaVersion: 1,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
    capability: Object.freeze({ kind: "tool", operation: "invoke" }),
    implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
    effectClass: "safe_read",
    canonicalInput: Object.freeze({ k: "v" }),
    permissionSnapshotRef: Object.freeze({ kind: "permission-snapshot" as const, id: "snap-1", revision: 1 }),
    idempotencyKey: "prepare-1",
  }),
  effectRef: EFFECT_REF,
  idempotencyKey: "persist-1",
});
const CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root.1", revision: 1 }),
  reason: "before_mutation" as const,
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.m3",
});

type ExactRef = { kind: string; id: string; revision: number };
type EffectHandle = { kind: unknown; effectRef: ExactRef; handleDigest: string };
type PolicyHandle = { kind: unknown; decision: string };
type CheckpointHandle = { kind: unknown };
type RootHandle = { kind: unknown };
type ToolHandle = {
  kind: unknown;
  callRef: ExactRef;
  handleDigest: string;
  state: unknown;
  commandKind: unknown;
};
type LoopHandle = {
  kind: unknown;
  state: unknown;
  toolCallRef: ExactRef;
  sessionRef: ExactRef;
  runRef: ExactRef;
  operationRef: ExactRef;
};
type TurnHandle = LoopHandle & { activeTurnRef?: ExactRef };
type SettleHandle = {
  kind: unknown;
  state: unknown;
  outcome: unknown;
  runRef: ExactRef;
  sessionRef: ExactRef;
  operationRef: ExactRef;
  settledTurnRef: ExactRef;
  handleDigest: string;
};
type ContinueHandle = {
  kind: unknown;
  state: unknown;
  runRef: ExactRef;
  sessionRef: ExactRef;
  operationRef: ExactRef;
  turnRef: ExactRef;
  handleDigest: string;
};
type Envelope<T> = { status: "ok"; handle: T } | { status: "error"; code: string };
type PrepareResult =
  | { status: "prepared"; bootstrap: Record<string, unknown> }
  | { status: "rejected"; error: { code?: string } };
type EffectFacade = {
  authorize: (input: unknown) => Promise<Envelope<EffectHandle>>;
  prepare: (input: unknown) => Promise<Envelope<EffectHandle>>;
};
type PolicyFacade = { evaluate: (input: unknown) => Promise<Envelope<PolicyHandle>> };
type CheckpointFacade = { prepare: (input: unknown) => Promise<Envelope<CheckpointHandle>> };
type RootFacade = { prepare: (input: unknown) => Promise<Envelope<RootHandle>> };
type ToolFacade = { prepare: (input: unknown) => Promise<Envelope<ToolHandle>> };
type AgentFacade = {
  activate: (input: unknown) => Promise<Envelope<TurnHandle>>;
  continue: (input: unknown) => Promise<Envelope<ContinueHandle>>;
  prepare: (input: unknown) => Promise<PrepareResult>;
  settle: (input: unknown) => Promise<Envelope<SettleHandle>>;
  start: (input: unknown) => Promise<Envelope<LoopHandle>>;
};

function matrixInput(caseId: string): Record<string, unknown> {
  const row = POLICY_MATRIX.cases.find((entry) => entry.caseId === caseId);
  if (!row || row.category !== "decision") throw new Error(caseId);
  return row.input;
}

function evaluateInput(preparedHandle: EffectHandle): Record<string, unknown> {
  const input = matrixInput("EVAL-ALLOW");
  return Object.freeze({
    schemaVersion: 1,
    preparedHandle,
    approvalPolicy: input.approvalPolicy,
    capability: input.capability,
    target: input.target,
    rules: input.rules,
  });
}

function commandIntent() {
  return {
    kind: "execute-program",
    spec: {
      executable: { basename: "node" },
      argv: ["--version"],
      cwdRef: {
        schemaVersion: 1,
        ref: PATH_REF,
        rootRef: ROOT_REF,
        grantRevision: 1,
        kind: "directory",
        sizeClass: "empty",
        mtimeMs: null,
        identityFingerprint: INTENT_DIGEST,
        safeRelativeDisplay: "workspace",
      },
      env: {},
      timeoutMs: 1000,
      outputLimitBytes: 1024,
    },
  };
}

function taggedDigest(tag: string, value: Record<string, unknown>): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode(tag);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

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

async function readyLocalAgent() {
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host: createHost(),
    startup: Object.freeze({ deadlineMs: 5000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  const created = await (runtime.session as {
    createSession: (input: unknown) => Promise<{ ref: ExactRef }>;
  }).createSession(Object.freeze({
    sessionId: "session.m3-tool-settle",
    persistence: "ephemeral",
    idempotencyKey: "session-m3-tool-settle-1",
  }));
  return {
    runtime,
    sessionRef: created.ref,
    effect: runtime.effect as EffectFacade,
    policy: runtime.policy as PolicyFacade,
    checkpoint: runtime.checkpoint as CheckpointFacade,
    root: runtime.root as RootFacade,
    tool: runtime.tool as ToolFacade,
    agent: runtime.agent as AgentFacade,
    skill: runtime.skill as Record<string, unknown>,
  };
}

async function publicToolHandle(
  effect: EffectFacade,
  policy: PolicyFacade,
  checkpoint: CheckpointFacade,
  root: RootFacade,
  tool: ToolFacade,
): Promise<ToolHandle> {
  const prepared = await effect.prepare(LEGAL_PREPARE);
  expect(prepared.status).toBe("ok");
  if (prepared.status !== "ok") throw new Error("prepare");
  const evaluated = await policy.evaluate(evaluateInput(prepared.handle));
  expect(evaluated.status).toBe("ok");
  if (evaluated.status !== "ok") throw new Error("evaluate");
  expect(evaluated.handle.decision).toBe("allow");
  const authorized = await effect.authorize(Object.freeze({
    schemaVersion: 1,
    policyHandle: evaluated.handle,
    policyReceiptRef: RECEIPT_REF,
    idempotencyKey: "auth-settle-1",
  }));
  expect(authorized.status).toBe("ok");
  const capturing = await checkpoint.prepare(Object.freeze({
    schemaVersion: 1,
    create: CREATE,
    checkpointId: "cp.m3.settle",
  }));
  expect(capturing.status).toBe("ok");
  if (authorized.status !== "ok" || capturing.status !== "ok") throw new Error("seed");
  const command = await root.prepare(Object.freeze({
    schemaVersion: 1,
    authorizedHandle: authorized.handle,
    checkpointHandle: capturing.handle,
    commandIntent: Object.freeze(commandIntent()),
    idempotencyKey: "cmd-settle-1",
  }));
  expect(command.status).toBe("ok");
  if (command.status !== "ok") throw new Error("command");
  const result = await tool.prepare(Object.freeze({
    schemaVersion: 1,
    authorizedHandle: authorized.handle,
    commandHandle: command.handle,
    toolRef: TOOL_REF,
    idempotencyKey: "tcall-settle-1",
  }));
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error("tool");
  expect(Object.keys(result.handle).sort()).toEqual([
    "callRef",
    "commandKind",
    "effectRef",
    "handleDigest",
    "kind",
    "schemaVersion",
    "state",
    "toolRef",
  ]);
  expect(result.handle.kind).toBe("m3-tool-call");
  expect(result.handle.state).toBe("prepared");
  expect(result.handle.commandKind).toBe("execute-program");
  return result.handle;
}

describe("WO-ITEM-01-045 public tool.prepare leftover-pin settle/continue", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-051");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-min",
      "source-scan",
    ]);
    expect(M3_SOURCE.split("createM3ToolBrokerSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE.split("createM3AttachedAgentLoopSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE.split("createM3AttachedAgentSettleSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE.split("createM3AttachedAgentContinueSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE).not.toContain("settleAgentTurnV1");
    expect(M3_SOURCE).not.toContain("continueAgentRunV1");
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("execute(");
    expect(M3_SOURCE).not.toContain("spawn");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M2_SOURCE).not.toContain("createM3ToolBrokerSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentSettleSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentContinueSourceV1");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
  });

  it("own-keys settle/continue and prior facades stay prior set", async () => {
    const { tool, agent, policy, effect, checkpoint, root, skill } = await readyLocalAgent();
    expect(Object.keys(tool).sort()).toEqual([...TOOL_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(policy).sort()).toEqual([...POLICY_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
    expect(Object.keys(skill).sort()).toEqual([...SKILL_KEYS]);
  });

  it("legal-min public tool.prepare leftover-pin settle then continue", async () => {
    const { effect, policy, checkpoint, root, tool, agent, sessionRef } = await readyLocalAgent();
    const toolHandle = await publicToolHandle(effect, policy, checkpoint, root, tool);
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "settle-tool-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(prepared.status).toBe("prepared");
    if (prepared.status !== "prepared") return;
    const started = await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: toolHandle,
      candidateRef: CANDIDATE,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.handle.toolCallRef).toEqual(toolHandle.callRef);
    const activated = await agent.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "settle-tool-1-activate",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok") return;
    const settled = await agent.settle(Object.freeze({
      schemaVersion: 1,
      handle: activated.handle,
      idempotencyKey: "settle-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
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
    expect(settled.handle.kind).toBe("m3-agent-turn");
    expect(settled.handle.state).toBe("settled");
    expect(settled.handle.outcome).toBe("completed");
    expect(settled.handle.handleDigest).toBe(taggedDigest("prologue-m3-agent-turn-settle-v1\0", {
      schemaVersion: 1,
      kind: "m3-agent-turn-settle",
      runRef: settled.handle.runRef,
      sessionRef: settled.handle.sessionRef,
      operationRef: settled.handle.operationRef,
      settledTurnRef: settled.handle.settledTurnRef,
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
    if (continued.status !== "ok") return;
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
    expect(continued.handle.kind).toBe("m3-agent-turn");
    expect(continued.handle.state).toBe("prepared");
    expect(continued.handle.handleDigest).toBe(taggedDigest("prologue-m3-agent-continue-v1\0", {
      schemaVersion: 1,
      kind: "m3-agent-continue",
      runRef: continued.handle.runRef,
      sessionRef: continued.handle.sessionRef,
      operationRef: continued.handle.operationRef,
      turnRef: continued.handle.turnRef,
      turnIdempotencyKey: "continue-1",
    }));
  });
});
