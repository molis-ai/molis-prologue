import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createM3PolicySourceV1,
  type M3PolicyDecisionKindV1,
  type M3PolicyDecisionReasonCodeV1,
} from "../../../src/policy/core/index.js";
import { getCurrentHardDenyCorpus } from "../../../src/policy/core/domain/hard-deny.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/m3-policy-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-12-028"; cases: readonly { id: string }[] };
const MATRIX = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/policy-matrix.v1.json", import.meta.url), "utf8"),
) as {
  cases: readonly { caseId: string; category: string; input: Record<string, unknown> }[];
};
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/application/m3-policy-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN = readFileSync(
  new URL("../../../src/policy/core/domain/m3-policy.ts", import.meta.url),
  "utf8",
);
const _kind: M3PolicyDecisionKindV1 = "allow";
const _reason: M3PolicyDecisionReasonCodeV1 = "POLICY_RULE_ALLOW";
void _kind;
void _reason;

const PREPARED = Object.freeze({
  schemaVersion: 1,
  kind: "m3-prepared-effect",
  effectRef: Object.freeze({ kind: "effect" as const, id: "eff.1", revision: 1 }),
  state: "prepared",
  inputHash: `sha256:${"ab".repeat(32)}`,
  storeRevision: 1,
  handleDigest: `sha256:${"cd".repeat(32)}`,
});

function matrixInput(caseId: string): Record<string, unknown> {
  const row = MATRIX.cases.find((entry) => entry.caseId === caseId);
  if (!row || row.category !== "decision") throw new Error(caseId);
  return row.input;
}

function evaluateInput(caseId: string): Record<string, unknown> {
  const input = matrixInput(caseId);
  return {
    schemaVersion: 1,
    preparedHandle: PREPARED,
    approvalPolicy: input.approvalPolicy,
    capability: input.capability,
    target: input.target,
    rules: input.rules,
  };
}

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  preparedHandleDigest: string;
  storeRevision: number;
  decision: string;
  reasonCode: string;
  hard: boolean;
  targetFingerprint: string;
  hardDenyContentDigest: string;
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
      hardDenyContentDigest: input.hardDenyContentDigest,
    },
    limits: {
      maxDepth: 8,
      maxNodes: 4096,
      maxObjectProperties: 32,
      maxArrayItems: 64,
      maxStringUtf8Bytes: 65536,
      maxCanonicalBytes: 262144,
    },
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-policy-decision-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

describe("WO-ITEM-12-013 M3 Policy evaluate-only source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-028");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "evaluate-allow",
      "evaluate-replay",
      "evaluate-never-ask",
      "evaluate-hard-deny",
      "evaluate-extra-key",
      "prepared-kind-mismatch",
      "factory-extra-key",
    ]);
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("authorize(");
    expect(SOURCE).not.toContain("startAgentRunV1");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("apply(");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("createPolicyReceiptService");
    expect(SOURCE).not.toContain("compileApplySandboxIntentV1");
    expect(DOMAIN).not.toContain("composition/");
    expect(DOMAIN).not.toContain("authorize(");
    expect(DOMAIN).not.toContain("agent/");
    expect(DOMAIN).not.toContain("issue(");
    expect(DOMAIN).not.toContain("apply(");
    expect(DOMAIN).not.toContain("host/");
    expect(DOMAIN).not.toContain("createPolicyReceiptService");
    expect(DOMAIN).not.toContain("compileApplySandboxIntentV1");
  });

  it("evaluate-allow", async () => {
    const source = createM3PolicySourceV1({ schemaVersion: 1 });
    const result = await source.evaluate(evaluateInput("EVAL-ALLOW"));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "handle"]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.handle)).toBe(true);
    expect(result.handle.kind).toBe("m3-policy-decision");
    expect(result.handle.decision).toBe("allow");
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
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      preparedHandleDigest: PREPARED.handleDigest,
      storeRevision: PREPARED.storeRevision,
      decision: result.handle.decision,
      reasonCode: result.handle.reasonCode,
      hard: result.handle.hard,
      targetFingerprint: result.handle.targetFingerprint,
      hardDenyContentDigest: getCurrentHardDenyCorpus().contentDigest,
    }));
  });

  it("evaluate-replay", async () => {
    const source = createM3PolicySourceV1({ schemaVersion: 1 });
    const first = await source.evaluate(evaluateInput("EVAL-ALLOW"));
    const second = await source.evaluate(evaluateInput("EVAL-ALLOW"));
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("evaluate-never-ask and hard-deny stay ok", async () => {
    const source = createM3PolicySourceV1({ schemaVersion: 1 });
    const neverAsk = await source.evaluate(evaluateInput("EVAL-NEVER-ASK-DENY"));
    expect(neverAsk.status).toBe("ok");
    if (neverAsk.status === "ok") {
      expect(neverAsk.handle.decision).toBe("deny");
      expect(neverAsk.handle.reasonCode).toBe("POLICY_APPROVAL_DISABLED");
    }
    const hard = await source.evaluate(evaluateInput("EVAL-HARD-DENY-WINS"));
    expect(hard.status).toBe("ok");
    if (hard.status === "ok") {
      expect(hard.handle.decision).toBe("deny");
      expect(hard.handle.reasonCode).toBe("HARD_DENY_MATCHED");
      expect(hard.handle.hard).toBe(true);
    }
  });

  it("evaluate-extra-key and prepared kind mismatch", async () => {
    const source = createM3PolicySourceV1({ schemaVersion: 1 });
    const extra = await source.evaluate({ ...evaluateInput("EVAL-ALLOW"), zzz: true });
    expect(extra).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
    expect(Object.keys(extra)).toEqual(["status", "code"]);
    expect(Object.isFrozen(extra)).toBe(true);
    const mismatch = await source.evaluate({
      ...evaluateInput("EVAL-ALLOW"),
      preparedHandle: { ...PREPARED, kind: "other", state: "authorized" },
    });
    expect(mismatch).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("factory-extra-key", () => {
    try {
      createM3PolicySourceV1({ schemaVersion: 1, zzz: true });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
