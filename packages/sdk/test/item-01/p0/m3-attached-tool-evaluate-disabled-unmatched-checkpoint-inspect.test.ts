import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-tool-evaluate-disabled-unmatched-checkpoint-inspect.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-106"; cases: readonly { id: string }[] };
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
type PolicyHandle = { kind: unknown; decision: string; hard: unknown; reasonCode: unknown };
type CheckpointHandle = { kind: unknown; checkpointRef: ExactRef };
type InspectResult =
  | { status: "ok"; value: { record: { state: unknown } } }
  | { status: "error"; code: string };
type RootHandle = {
  kind: unknown;
  commandKind: unknown;
  state: unknown;
  checkpointRef: ExactRef;
};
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
};
type TurnHandle = LoopHandle;
type Envelope<T> = { status: "ok"; handle: T } | { status: "error"; code: string };
type PrepareResult =
  | { status: "prepared"; bootstrap: Record<string, unknown> }
  | { status: "rejected"; error: { code?: string } };
type ControlResult =
  | { status: "ok"; receipt: { previousState: unknown; state: unknown; runRevision: unknown } }
  | { status: "error"; code: string };
type EffectFacade = {
  authorize: (input: unknown) => Promise<Envelope<EffectHandle>>;
  inspect: (input: unknown) => Promise<InspectResult>;
  prepare: (input: unknown) => Promise<Envelope<EffectHandle>>;
};
type PolicyFacade = { evaluate: (input: unknown) => Promise<Envelope<PolicyHandle>> };
type CheckpointFacade = {
  inspect: (input: unknown) => Promise<InspectResult>;
  prepare: (input: unknown) => Promise<Envelope<CheckpointHandle>>;
};
type RootFacade = { prepare: (input: unknown) => Promise<Envelope<RootHandle>> };
type ToolFacade = { prepare: (input: unknown) => Promise<Envelope<ToolHandle>> };
type AgentFacade = {
  activate: (input: unknown) => Promise<Envelope<TurnHandle>>;
  control: (input: unknown) => Promise<ControlResult>;
  prepare: (input: unknown) => Promise<PrepareResult>;
  settle: (input: unknown) => Promise<Envelope<TurnHandle>>;
  start: (input: unknown) => Promise<Envelope<LoopHandle>>;
};

function matrixInput(caseId: string): Record<string, unknown> {
  const row = POLICY_MATRIX.cases.find((entry) => entry.caseId === caseId);
  if (!row || row.category !== "decision") throw new Error(caseId);
  return row.input;
}

function evaluateInput(preparedHandle: EffectHandle): Record<string, unknown> {
  const input = matrixInput("EVAL-DISABLED-UNMATCHED");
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
    sessionId: "session.m3-checkpoint-eval-disabled-unmatched",
    persistence: "ephemeral",
    idempotencyKey: "session-m3-checkpoint-eval-disabled-unmatched-1",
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

async function publicEvaluateDisabledUnmatchedCheckpointInspect(
  effect: EffectFacade,
  policy: PolicyFacade,
  checkpoint: CheckpointFacade,
): Promise<void> {
  const prepared = await effect.prepare(LEGAL_PREPARE);
  expect(prepared.status).toBe("ok");
  if (prepared.status !== "ok") throw new Error("prepare");
  const capturing = await checkpoint.prepare(Object.freeze({
    schemaVersion: 1,
    create: CREATE,
    checkpointId: "cp.m3.ckpt-eval-disabled-unmatched",
  }));
  expect(capturing.status).toBe("ok");
  if (capturing.status !== "ok") throw new Error("checkpoint");
  const evaluated = await policy.evaluate(evaluateInput(prepared.handle));
  expect(evaluated.status).toBe("ok");
  if (evaluated.status !== "ok") throw new Error("evaluate");
  expect(evaluated.handle.decision).toBe("deny");
  expect(evaluated.handle.hard).toBe(false);
  expect(evaluated.handle.reasonCode).toBe("POLICY_DEFAULT_DENY");
  const inspected = await checkpoint.inspect(Object.freeze({
    schemaVersion: 1,
    checkpointRef: capturing.handle.checkpointRef,
  }));
  expect(inspected.status).toBe("ok");
  if (inspected.status !== "ok") throw new Error("inspect");
  expect(inspected.value.record.state).toBe("capturing");
}

describe("WO-ITEM-01-100 public checkpoint.inspect leftover-pin after policy.evaluate disabled-unmatched", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-106");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-min",
      "source-scan",
    ]);
    expect(M3_SOURCE.split("createM3PreparedEffectSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE.split("createM3PolicySourceV1").length - 1).toBe(2);
    expect(M3_SOURCE.split("createM3CheckpointSourceV1").length - 1).toBe(2);
    expect(M3_SOURCE).not.toContain("persistPreparedEffectV1");
    expect(M3_SOURCE).not.toContain("evaluatePolicyV1");
    expect(M3_SOURCE).not.toContain("execute(");
    expect(M3_SOURCE).not.toContain("spawn");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M2_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M2_SOURCE).not.toContain("createM3PolicySourceV1");
    expect(M2_SOURCE).not.toContain("createM3CheckpointSourceV1");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
  });

  it("own-keys checkpoint evaluate-disabled-unmatched inspect and prior facades stay prior set", async () => {
    const { tool, agent, policy, effect, checkpoint, root, skill } = await readyLocalAgent();
    expect(Object.keys(tool).sort()).toEqual([...TOOL_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(policy).sort()).toEqual([...POLICY_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
    expect(Object.keys(skill).sort()).toEqual([...SKILL_KEYS]);
  });

  it("legal-min public checkpoint.inspect leftover-pin after policy.evaluate disabled-unmatched", async () => {
    const { effect, policy, checkpoint } = await readyLocalAgent();
    await publicEvaluateDisabledUnmatchedCheckpointInspect(effect, policy, checkpoint);
  });
});
