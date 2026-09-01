import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileCommitPatchIntentV1 } from "../../../src/agent/core/domain/commit-patch-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/commit-patch-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/commit-patch-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-eleven-keys",
  "revision-mismatch",
  "revision-zero",
  "bad-target-fingerprint",
  "proposal-kind",
  "sandbox-lease-kind",
  "missing-checkpoint",
  "path-extra",
  "lease-extra",
  "prepare-extra",
  "authorization-grant-kind",
]);
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PROPOSAL_REF = Object.freeze({ kind: "patch-proposal" as const, id: "proposal-1", revision: 1 });
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const GRANT_REF = Object.freeze({ kind: "authorization-grant" as const, id: "grant-1", revision: 1 });
const POLICY_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const LEASE_REF = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
const FENCE_REF = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });
const CHECKPOINT_REF = Object.freeze({ kind: "checkpoint" as const, id: "checkpoint-1", revision: 1 });
const SECRET_REF = Object.freeze({
  kind: "secret-scan-decision" as const,
  id: "secret-1",
  revision: 1,
});

type CommitInput = {
  schemaVersion: 1;
  proposalRef: unknown;
  expectedProposalRevision: number;
  expectedTargetFingerprint: string;
  effectRef: unknown;
  authorizationGrantRef: unknown;
  policyReceiptRef: unknown;
  sandboxLeaseRef: unknown;
  dispatchFenceRef: unknown;
  checkpointRef: unknown;
  secretScanDecisionRef: unknown;
};

function legalInput(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    proposalRef: PROPOSAL_REF,
    expectedProposalRevision: 1,
    expectedTargetFingerprint: DIGEST,
    effectRef: EFFECT_REF,
    authorizationGrantRef: GRANT_REF,
    policyReceiptRef: POLICY_REF,
    sandboxLeaseRef: LEASE_REF,
    dispatchFenceRef: FENCE_REF,
    checkpointRef: CHECKPOINT_REF,
    secretScanDecisionRef: SECRET_REF,
    ...overrides,
  });
}

function withoutKey(key: keyof CommitInput) {
  const copy: Record<string, unknown> = { ...legalInput() };
  delete copy[key];
  return Object.freeze(copy);
}

describe("WO-ITEM-13-004-B compileCommitPatchIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileCommitPatchIntentV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("file-port");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    let input: unknown = legalInput();
    if (row.operation === "revision-mismatch") {
      input = legalInput({ expectedProposalRevision: 2 });
    } else if (row.operation === "revision-zero") {
      input = legalInput({ expectedProposalRevision: 0 });
    } else if (row.operation === "bad-digest") {
      input = legalInput({ expectedTargetFingerprint: "sha256:zz" });
    } else if (row.operation === "proposal-kind") {
      input = legalInput({
        proposalRef: Object.freeze({ kind: "effect" as const, id: "proposal-1", revision: 1 }),
      });
    } else if (row.operation === "sandbox-kind") {
      input = legalInput({
        sandboxLeaseRef: Object.freeze({
          kind: "dispatch-fence" as const,
          id: "lease-1",
          revision: 1,
        }),
      });
    } else if (row.operation === "missing-checkpoint") {
      input = withoutKey("checkpointRef");
    } else if (row.operation === "path") {
      input = legalInput({ path: "x" });
    } else if (row.operation === "lease") {
      input = legalInput({ lease: "x" });
    } else if (row.operation === "prepare") {
      input = legalInput({ prepare: "x" });
    } else if (row.operation === "grant-kind") {
      input = legalInput({
        authorizationGrantRef: Object.freeze({
          kind: "policy-receipt" as const,
          id: "grant-1",
          revision: 1,
        }),
      });
    }
    const result = compileCommitPatchIntentV1(input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "PATCH_INVALID" });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      const caller = input as CommitInput;
      expect(result.value.schemaVersion).toBe(1);
      expect(result.value.expectedProposalRevision).toBe(1);
      expect(result.value.expectedTargetFingerprint).toBe(DIGEST);
      expect(result.value).not.toBe(input);
      expect(result.value.proposalRef).not.toBe(caller.proposalRef);
      expect(result.value.effectRef).not.toBe(caller.effectRef);
      expect(result.value.authorizationGrantRef).not.toBe(caller.authorizationGrantRef);
      expect(result.value.policyReceiptRef).not.toBe(caller.policyReceiptRef);
      expect(result.value.sandboxLeaseRef).not.toBe(caller.sandboxLeaseRef);
      expect(result.value.dispatchFenceRef).not.toBe(caller.dispatchFenceRef);
      expect(result.value.checkpointRef).not.toBe(caller.checkpointRef);
      expect(result.value.secretScanDecisionRef).not.toBe(caller.secretScanDecisionRef);
      expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
      expect(result.value.effectRef).toEqual(EFFECT_REF);
      expect(result.value.authorizationGrantRef).toEqual(GRANT_REF);
      expect(result.value.policyReceiptRef).toEqual(POLICY_REF);
      expect(result.value.sandboxLeaseRef).toEqual(LEASE_REF);
      expect(result.value.dispatchFenceRef).toEqual(FENCE_REF);
      expect(result.value.checkpointRef).toEqual(CHECKPOINT_REF);
      expect(result.value.secretScanDecisionRef).toEqual(SECRET_REF);
    }
  });

  it("rejects array root and array refs", () => {
    expect(compileCommitPatchIntentV1([])).toEqual({ status: "error", code: "PATCH_INVALID" });
    expect(compileCommitPatchIntentV1(legalInput({ proposalRef: [] }))).toEqual({
      status: "error",
      code: "PATCH_INVALID",
    });
  });
});
