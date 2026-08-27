import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateStagedPatchFactV1 } from "../../../src/agent/core/domain/staged-patch-fact.js";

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
  fixtureId: "FX-ITEM-13-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/staged-patch-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/staged-patch-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "status-written",
  "extra-text",
  "ink-five-keys",
  "walk-five-keys",
  "grip-four-keys",
  "stage-four-keys",
  "next-logical-size-string-zero",
  "next-logical-size-over-max",
  "schema-version-string",
  "revision-not-one",
]);
const BASE_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const NEXT_DIGEST = `sha256:${"bb".repeat(32)}` as const;
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "proposalRef",
  "snapshotRef",
  "baseFingerprint",
  "nextFingerprint",
  "nextLogicalSize",
  "status",
]);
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

function legalStaged(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "staged-patch-v1" as const,
    proposalRef: PROPOSAL_REF,
    snapshotRef: SNAPSHOT_REF,
    baseFingerprint: BASE_DIGEST,
    nextFingerprint: NEXT_DIGEST,
    nextLogicalSize: 0,
    status: "staged" as const,
    ...overrides,
  });
}

function expectOkFact(
  result: ReturnType<typeof validateStagedPatchFactV1>,
  input: unknown,
  expected: {
    baseFingerprint: string;
    nextFingerprint: string;
    nextLogicalSize: number;
  } = {
    baseFingerprint: BASE_DIGEST,
    nextFingerprint: NEXT_DIGEST,
    nextLogicalSize: 0,
  },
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
  expect(result.value.snapshotVersion).toBe("staged-patch-v1");
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.snapshotRef).toEqual(SNAPSHOT_REF);
  expect(result.value.baseFingerprint).toBe(expected.baseFingerprint);
  expect(result.value.nextFingerprint).toBe(expected.nextFingerprint);
  expect(result.value.nextLogicalSize).toBe(expected.nextLogicalSize);
  expect(result.value.status).toBe("staged");
  expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "text")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "bytes")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "path")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "lease")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "execute")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "writeIdempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateStagedPatchFactV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkFact(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-TIE validateStagedPatchFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateStagedPatchFactV1");
    expect(SOURCE).toContain("staged-patch-v1");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("checkpoint-snapshot");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("1048576");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("snapshot:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("validateHeldTextWriteFactV1");
    expect(SOURCE).not.toContain("validateWritePathFactV1");
    expect(SOURCE).not.toContain("validatePatchProposalHeldFactV1");
    expect(SOURCE).not.toContain("stage_proposal");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_TIE_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "tie-legal-min") {
      const input = legalStaged();
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      expect(BASE_DIGEST).not.toBe(NEXT_DIGEST);
      const result = validateStagedPatchFactV1(input);
      expect(result.status === "ok" && result.value.baseFingerprint).not.toBe(
        result.status === "ok" ? result.value.nextFingerprint : "",
      );
      return;
    }
    if (row.operation === "tie-missing-snapshot-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        baseFingerprint: BASE_DIGEST,
        nextFingerprint: NEXT_DIGEST,
        nextLogicalSize: 0,
        status: "staged",
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-status-written") {
      const input = legalStaged({ status: "written" });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-extra-text") {
      const input = legalStaged({ text: "x" });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-ink-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "held-text-write-v1",
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        status: "written",
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
        kind: "file",
        status: "asserted",
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-grip-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        status: "held",
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-stage-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        idempotencyKey: "stage-1",
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-size-string") {
      const input = legalStaged({ nextLogicalSize: "0" });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-size-over-max") {
      const input = legalStaged({ nextLogicalSize: 1048577 });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-schema-string") {
      const input = legalStaged({ schemaVersion: "1" });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tie-revision-not-one") {
      const input = legalStaged({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "proposal:abc1",
          revision: 2,
        }),
      });
      expectCase(validateStagedPatchFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateStagedPatchFactV1(legalStaged({ kind: "file" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ rootRef: true }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ bytes: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ path: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ lease: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ execute: true }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ writeIdempotencyKey: "x" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ idempotencyKey: "stage-1" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ status: "held" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ status: "asserted" }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1([])).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateStagedPatchFactV1(legalStaged({ nextLogicalSize: -0 }))).toEqual(INVALID);
    expect(
      validateStagedPatchFactV1(
        legalStaged({
          snapshotRef: Object.freeze({
            kind: "checkpoint-snapshot",
            id: "snapshot:abc1",
            revision: 2,
          }),
        }),
      ),
    ).toEqual(INVALID);
    const maxSize = validateStagedPatchFactV1(legalStaged({ nextLogicalSize: 1048576 }));
    expectOkFact(maxSize, legalStaged({ nextLogicalSize: 1048576 }), {
      baseFingerprint: BASE_DIGEST,
      nextFingerprint: NEXT_DIGEST,
      nextLogicalSize: 1048576,
    });
    const equalFingerprints = legalStaged({ nextFingerprint: BASE_DIGEST });
    expectOkFact(validateStagedPatchFactV1(equalFingerprints), equalFingerprints, {
      baseFingerprint: BASE_DIGEST,
      nextFingerprint: BASE_DIGEST,
      nextLogicalSize: 0,
    });
    const first = validateStagedPatchFactV1(legalStaged());
    const second = validateStagedPatchFactV1(legalStaged());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
