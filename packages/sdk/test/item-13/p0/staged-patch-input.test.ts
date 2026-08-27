import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateStagedPatchInputV1 } from "../../../src/agent/core/domain/staged-patch-input.js";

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
  fixtureId: "FX-ITEM-13-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/staged-patch-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/staged-patch-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-idempotency-key",
  "extra-status",
  "tie-eight-keys",
  "ink-five-keys",
  "mark-four-keys",
  "walk-five-keys",
  "kind-not-patch-proposal",
  "snapshot-id-not-prefix",
  "schema-version-string",
  "proposal-revision-not-one",
  "proposal-id-not-prefix",
  "idempotency-key-space",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "proposalRef", "snapshotRef", "idempotencyKey"]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:abc1",
  revision: 1,
});
const SNAPSHOT_REF = Object.freeze({
  kind: "checkpoint-snapshot" as const,
  id: "snapshot:abc1",
  revision: 1,
});
const BASE_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const NEXT_DIGEST = `sha256:${"bb".repeat(32)}` as const;

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    proposalRef: PROPOSAL_REF,
    snapshotRef: SNAPSHOT_REF,
    idempotencyKey: "stage-1",
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateStagedPatchInputV1>,
  input: unknown,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
  expect(Object.isFrozen(result.value.snapshotRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.snapshotRef).toEqual(SNAPSHOT_REF);
  expect(result.value.idempotencyKey).toBe("stage-1");
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "baseFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "nextFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueRef")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateStagedPatchInputV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkInput(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-LACE validateStagedPatchInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateStagedPatchInputV1");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("checkpoint-snapshot");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("snapshot:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateStagedPatchFactV1");
    expect(SOURCE).not.toContain("validateHeldTextWriteFactV1");
    expect(SOURCE).not.toContain("validateWritePathFactV1");
    expect(SOURCE).not.toContain("validateFileMutationQueueMatchInputV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("stage_proposal");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_LACE_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "lace-legal-min") {
      const input = legalMin();
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-missing-idempotency-key") {
      const input = Object.freeze({
        schemaVersion: 1,
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-extra-status") {
      const input = legalMin({ status: "staged" });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-tie-eight") {
      expect(BASE_DIGEST).not.toBe(NEXT_DIGEST);
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "staged-patch-v1",
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        baseFingerprint: BASE_DIGEST,
        nextFingerprint: NEXT_DIGEST,
        nextLogicalSize: 0,
        status: "staged" as const,
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-ink-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "held-text-write-v1",
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        status: "written",
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-mark-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        proposalRef: PROPOSAL_REF,
        idempotencyKey: "match-1",
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
        kind: "file",
        status: "asserted",
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-wrong-kind") {
      const input = legalMin({
        proposalRef: Object.freeze({ kind: "operation", id: "proposal:abc1", revision: 1 }),
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-snapshot-id-not-prefix") {
      const input = legalMin({
        snapshotRef: Object.freeze({
          kind: "checkpoint-snapshot",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-proposal-revision-not-one") {
      const input = legalMin({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "proposal:abc1",
          revision: 2,
        }),
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-proposal-id-not-prefix") {
      const input = legalMin({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "lace-idempotency-space") {
      const input = legalMin({ idempotencyKey: "stage 1" });
      expectCase(validateStagedPatchInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateStagedPatchInputV1(legalMin({ status: "staged" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ snapshotVersion: "staged-patch-v1" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ baseFingerprint: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ nextFingerprint: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ nextLogicalSize: 0 }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ queueRef: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ rootRef: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ kind: "file" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ ref: SNAPSHOT_REF }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ lease: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ grant: true }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ writeIdempotencyKey: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchInputV1([])).toEqual(INVALID);
    expect(validateStagedPatchInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(
      validateStagedPatchInputV1(
        legalMin({
          snapshotRef: Object.freeze({
            kind: "checkpoint-snapshot",
            id: "snapshot:abc1",
            revision: 2,
          }),
        }),
      ),
    ).toEqual(INVALID);
    const first = validateStagedPatchInputV1(legalMin());
    const second = validateStagedPatchInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
