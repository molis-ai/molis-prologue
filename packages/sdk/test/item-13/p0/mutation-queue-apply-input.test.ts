import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFileMutationQueueApplyInputV1 } from "../../../src/agent/core/domain/mutation-queue-apply-input.js";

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
  fixtureId: "FX-ITEM-13-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mutation-queue-apply-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/mutation-queue-apply-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-idempotency-key",
  "extra-status",
  "look-nine-keys",
  "peak-four-keys",
  "mark-four-keys",
  "dock-six-keys",
  "fingerprints-unequal",
  "schema-version-string",
  "root-revision-zero",
  "idempotency-key-space",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "pathIdentityFingerprint",
  "operationRef",
  "expectedTargetFingerprint",
  "idempotencyKey",
]);
const INVALID = Object.freeze({ status: "error", code: "QUEUE_INPUT_INVALID" });
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "op-1",
  revision: 1,
});
const PATH_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const TARGET_DIGEST = `sha256:${"bb".repeat(32)}` as const;
const OTHER_PATH_DIGEST = `sha256:${"cc".repeat(32)}` as const;
const OTHER_TARGET_DIGEST = `sha256:${"dd".repeat(32)}` as const;
const QUEUE_ITEM_REF = Object.freeze({
  kind: "file-mutation-queue-item" as const,
  id: "qitem:abc1",
  revision: 1,
});
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:abc1",
  revision: 1,
});

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: ROOT_REF,
    pathIdentityFingerprint: PATH_DIGEST,
    operationRef: OPERATION_REF,
    expectedTargetFingerprint: TARGET_DIGEST,
    idempotencyKey: "apply-1",
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateFileMutationQueueApplyInputV1>,
  input: unknown,
  expected: {
    pathIdentityFingerprint: string;
    expectedTargetFingerprint: string;
    idempotencyKey?: string;
    rootRef?: typeof ROOT_REF;
    operationRef?: typeof OPERATION_REF;
  } = {
    pathIdentityFingerprint: PATH_DIGEST,
    expectedTargetFingerprint: TARGET_DIGEST,
  },
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(Object.isFrozen(result.value.operationRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.rootRef).toEqual(expected.rootRef ?? ROOT_REF);
  expect(result.value.operationRef).toEqual(expected.operationRef ?? OPERATION_REF);
  expect(result.value.pathIdentityFingerprint).toBe(expected.pathIdentityFingerprint);
  expect(result.value.expectedTargetFingerprint).toBe(expected.expectedTargetFingerprint);
  expect(result.value.idempotencyKey).toBe(expected.idempotencyKey ?? "apply-1");
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "ref")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queuePosition")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "durable")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateFileMutationQueueApplyInputV1>,
  expected: Expected,
  input: unknown,
  okExpected?: {
    pathIdentityFingerprint: string;
    expectedTargetFingerprint: string;
    idempotencyKey?: string;
  },
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkInput(result, input, okExpected);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-005-ENQ validateFileMutationQueueApplyInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateFileMutationQueueApplyInputV1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateFileMutationQueueSnapshotV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("QUEUE_ENQ_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "enq-legal-min") {
      expect(PATH_DIGEST).not.toBe(TARGET_DIGEST);
      const input = legalMin();
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-missing-idempotency-key") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        pathIdentityFingerprint: PATH_DIGEST,
        operationRef: OPERATION_REF,
        expectedTargetFingerprint: TARGET_DIGEST,
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-extra-status") {
      const input = legalMin({ status: "queued" });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-look-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: QUEUE_ITEM_REF,
        rootRef: ROOT_REF,
        pathIdentityFingerprint: PATH_DIGEST,
        operationRef: OPERATION_REF,
        expectedTargetFingerprint: TARGET_DIGEST,
        queuePosition: 1,
        status: "queued" as const,
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-peak-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: QUEUE_ITEM_REF,
        status: "queued",
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-mark-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: QUEUE_ITEM_REF,
        proposalRef: PROPOSAL_REF,
        idempotencyKey: "match-1",
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-dock-six") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "queue-proposal-match-v1",
        queueRef: QUEUE_ITEM_REF,
        proposalRef: PROPOSAL_REF,
        baseFingerprint: PATH_DIGEST,
        status: "matched",
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-fingerprints-unequal") {
      expect(OTHER_PATH_DIGEST).not.toBe(OTHER_TARGET_DIGEST);
      expect(OTHER_PATH_DIGEST).not.toBe(PATH_DIGEST);
      const input = legalMin({
        pathIdentityFingerprint: OTHER_PATH_DIGEST,
        expectedTargetFingerprint: OTHER_TARGET_DIGEST,
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input, {
        pathIdentityFingerprint: OTHER_PATH_DIGEST,
        expectedTargetFingerprint: OTHER_TARGET_DIGEST,
      });
      return;
    }
    if (row.operation === "enq-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-root-revision-zero") {
      const input = legalMin({
        rootRef: Object.freeze({
          kind: "authorized-root",
          id: "root-1",
          revision: 0,
        }),
      });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "enq-idempotency-space") {
      const input = legalMin({ idempotencyKey: "apply 1" });
      expectCase(validateFileMutationQueueApplyInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateFileMutationQueueApplyInputV1(legalMin({ queueVersion: "file-mutation-queue-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueApplyInputV1(legalMin({ ref: QUEUE_ITEM_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ status: "queued" }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ queuePosition: 1 }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ proposalRef: PROPOSAL_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ durable: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ lease: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ bytes: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ queueRef: QUEUE_ITEM_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ snapshotVersion: "queue-proposal-match-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueApplyInputV1(legalMin({ claim: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1([])).toEqual(INVALID);
    expect(validateFileMutationQueueApplyInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    const equalFingerprints = validateFileMutationQueueApplyInputV1(
      legalMin({ expectedTargetFingerprint: PATH_DIGEST }),
    );
    expect(equalFingerprints.status).toBe("ok");
    if (equalFingerprints.status === "ok") {
      expect(equalFingerprints.value.pathIdentityFingerprint).toBe(PATH_DIGEST);
      expect(equalFingerprints.value.expectedTargetFingerprint).toBe(PATH_DIGEST);
    }
    const ranged = validateFileMutationQueueApplyInputV1(
      legalMin({
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 2 }),
        operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 3 }),
      }),
    );
    expect(ranged.status).toBe("ok");
    if (ranged.status === "ok") {
      expect(ranged.value.rootRef.revision).toBe(2);
      expect(ranged.value.operationRef.revision).toBe(3);
    }
    const first = validateFileMutationQueueApplyInputV1(legalMin());
    const second = validateFileMutationQueueApplyInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
