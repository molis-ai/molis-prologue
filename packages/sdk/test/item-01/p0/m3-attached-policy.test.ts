import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { getCurrentHardDenyCorpus } from "../../../src/policy/core/domain/hard-deny.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-policy.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-047"; cases: readonly { id: string }[] };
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
const POLICY_DIGEST_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

type EffectHandle = {
  schemaVersion: unknown;
  kind: unknown;
  effectRef: { kind: string; id: string; revision: number };
  state: unknown;
  inputHash: string;
  storeRevision: number;
  handleDigest: string;
};
type PolicyHandle = {
  schemaVersion: unknown;
  kind: unknown;
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  decision: string;
  reasonCode: string;
  hard: boolean;
  targetFingerprint: string;
  handleDigest: string;
};
type PrepareResult =
  | { status: "ok"; handle: EffectHandle }
  | { status: "error"; code: string };
type EvaluateResult =
  | { status: "ok"; handle: PolicyHandle }
  | { status: "error"; code: string };
type AuthorizeResult =
  | { status: "ok"; handle: EffectHandle }
  | { status: "error"; code: string };
type EffectFacade = {
  authorize: (input: unknown) => Promise<AuthorizeResult>;
  inspect: (input: unknown) => Promise<unknown>;
  prepare: (input: unknown) => Promise<PrepareResult>;
};
type PolicyFacade = {
  evaluate: (input: unknown) => Promise<EvaluateResult>;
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

function expectedPolicyDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  preparedHandleDigest: string;
  storeRevision: number;
  decision: string;
  reasonCode: string;
  hard: boolean;
  targetFingerprint: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-policy-decision",
      effectRef: {
        kind: input.effectRef.kind,
        id: input.effectRef.id,
        revision: input.effectRef.revision,
      },
      inputHash: input.inputHash,
      preparedHandleDigest: input.preparedHandleDigest,
      storeRevision: input.storeRevision,
      decision: input.decision,
      reasonCode: input.reasonCode,
      hard: input.hard,
      targetFingerprint: input.targetFingerprint,
      evaluatorVersion: "policy-v1",
      hardDenyContentDigest: getCurrentHardDenyCorpus().contentDigest,
    },
    limits: POLICY_DIGEST_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-policy-decision-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function expectedAuthorizeDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  storeRevision: number;
  policyReceiptRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-effect",
      effectRef: {
        kind: input.effectRef.kind,
        id: input.effectRef.id,
        revision: input.effectRef.revision,
      },
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      authorizationSource: "policy",
      policyReceiptRef: {
        kind: input.policyReceiptRef.kind,
        id: input.policyReceiptRef.id,
        revision: input.policyReceiptRef.revision,
      },
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-authorized-effect-v1\0");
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
  return {
    runtime,
    effect: runtime.effect as EffectFacade,
    policy: runtime.policy as PolicyFacade,
    checkpoint: runtime.checkpoint as Record<string, unknown>,
    root: runtime.root as Record<string, unknown>,
    tool: runtime.tool as Record<string, unknown>,
    skill: runtime.skill as Record<string, unknown>,
    agent: runtime.agent as Record<string, unknown>,
  };
}

async function prepareLegal(effect: EffectFacade): Promise<EffectHandle> {
  const prepared = await effect.prepare(LEGAL_PREPARE);
  expect(prepared.status).toBe("ok");
  if (prepared.status !== "ok") throw new Error("prepare");
  return prepared.handle;
}

describe("WO-ITEM-01-041 public policy.evaluate leftover-pin", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-047");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-evaluate",
      "evaluate-replay",
      "evaluate-extra-key",
      "prepared-kind-mismatch",
      "legal-authorize",
      "factory-extra-key",
      "source-scan",
    ]);
    const factoryHits = M3_SOURCE.split("createM3PolicySourceV1").length - 1;
    expect(factoryHits).toBe(2);
    expect(M3_SOURCE).not.toContain("evaluatePolicy");
    expect(M3_SOURCE).not.toContain("getCurrentHardDenyCorpus");
    expect(M3_SOURCE).not.toContain("createPolicyReceiptService");
    expect(M3_SOURCE).not.toContain("compileApplySandboxIntentV1");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M2_SOURCE).not.toContain("createM3PolicySourceV1");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
  });

  it("own-keys evaluate and prior facades stay prior set", async () => {
    const { policy, agent, effect, checkpoint, root, skill, tool } = await readyLocalAgent();
    expect(Object.keys(policy).sort()).toEqual([...POLICY_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
    expect(Object.keys(skill).sort()).toEqual([...SKILL_KEYS]);
    expect(Object.keys(tool).sort()).toEqual([...TOOL_KEYS]);
  });

  it("legal-min public prepare then evaluate leftover-pin 12-013 nine-key handle", async () => {
    const { effect, policy } = await readyLocalAgent();
    const prepared = await prepareLegal(effect);
    const result = await policy.evaluate(evaluateInput(prepared));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle)).toEqual([
      "schemaVersion",
      "kind",
      "effectRef",
      "inputHash",
      "decision",
      "reasonCode",
      "hard",
      "targetFingerprint",
      "handleDigest",
    ]);
    expect(result.handle.kind).toBe("m3-policy-decision");
    expect(result.handle.decision).toBe("allow");
    expect(result.handle.effectRef).toEqual(EFFECT_REF);
    expect(result.handle.inputHash).toBe(prepared.inputHash);
    expect(result.handle.handleDigest).toBe(expectedPolicyDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      preparedHandleDigest: prepared.handleDigest,
      storeRevision: prepared.storeRevision,
      decision: result.handle.decision,
      reasonCode: result.handle.reasonCode,
      hard: result.handle.hard,
      targetFingerprint: result.handle.targetFingerprint,
    }));
  });

  it("same evaluate input replay digest is stable", async () => {
    const { effect, policy } = await readyLocalAgent();
    const prepared = await prepareLegal(effect);
    const input = evaluateInput(prepared);
    const first = await policy.evaluate(input);
    const second = await policy.evaluate(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("evaluate extra-key is POLICY_INPUT_INVALID", async () => {
    const { effect, policy } = await readyLocalAgent();
    const prepared = await prepareLegal(effect);
    const extra = await policy.evaluate(Object.freeze({
      ...evaluateInput(prepared),
      zzz: true,
    }));
    expect(extra).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("prepared kind mismatch is POLICY_INPUT_INVALID", async () => {
    const { effect, policy } = await readyLocalAgent();
    const prepared = await prepareLegal(effect);
    const input = matrixInput("EVAL-ALLOW");
    const mismatch = await policy.evaluate(Object.freeze({
      schemaVersion: 1,
      preparedHandle: Object.freeze({
        ...prepared,
        kind: "m3-authorized-effect",
      }),
      approvalPolicy: input.approvalPolicy,
      capability: input.capability,
      target: input.target,
      rules: input.rules,
    }));
    expect(mismatch).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("public allow handle leftover-pin 01-035 seven-key authorized handle", async () => {
    const { effect, policy } = await readyLocalAgent();
    const prepared = await prepareLegal(effect);
    const evaluated = await policy.evaluate(evaluateInput(prepared));
    expect(evaluated.status).toBe("ok");
    if (evaluated.status !== "ok") return;
    const result = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: evaluated.handle,
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "effectRef",
      "handleDigest",
      "inputHash",
      "kind",
      "schemaVersion",
      "state",
      "storeRevision",
    ]);
    expect(result.handle.kind).toBe("m3-authorized-effect");
    expect(result.handle.state).toBe("authorized");
    expect(result.handle.handleDigest).toBe(expectedAuthorizeDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      storeRevision: result.handle.storeRevision,
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    }));
  });

  it("factory extra-key still throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
