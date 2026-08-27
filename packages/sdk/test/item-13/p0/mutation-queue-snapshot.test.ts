import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFileMutationQueueSnapshotV1 } from "../../../src/agent/core/domain/mutation-queue-snapshot.js";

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
  fixtureId: "FX-ITEM-13-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mutation-queue-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/mutation-queue-snapshot.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "legal-cancelled",
  "queued-null-position",
  "cancelled-with-position",
  "extra-started",
  "extra-proposal-ref",
  "match-four-keys",
  "fingerprints-unequal",
  "schema-version-string",
  "kind-not-queue-item",
  "revision-not-one",
  "queued-zero-position",
]);
const PATH_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const TARGET_DIGEST = `sha256:${"bb".repeat(32)}` as const;
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "queueVersion",
  "ref",
  "rootRef",
  "pathIdentityFingerprint",
  "operationRef",
  "expectedTargetFingerprint",
  "queuePosition",
  "status",
]);
const INVALID = Object.freeze({ status: "error", code: "QUEUE_INPUT_INVALID" });
const QUEUE_ITEM_REF = Object.freeze({
  kind: "file-mutation-queue-item" as const,
  id: "qitem:abc1",
  revision: 1,
});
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

function legalQueued(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    queueVersion: "file-mutation-queue-v1" as const,
    ref: QUEUE_ITEM_REF,
    rootRef: ROOT_REF,
    pathIdentityFingerprint: PATH_DIGEST,
    operationRef: OPERATION_REF,
    expectedTargetFingerprint: PATH_DIGEST,
    queuePosition: 1,
    status: "queued" as const,
    ...overrides,
  });
}

function expectOkSnapshot(
  result: ReturnType<typeof validateFileMutationQueueSnapshotV1>,
  input: unknown,
  expected: {
    status: "queued" | "cancelled";
    queuePosition: number | null;
    pathIdentityFingerprint: string;
    expectedTargetFingerprint: string;
  },
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.ref)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(Object.isFrozen(result.value.operationRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.queueVersion).toBe("file-mutation-queue-v1");
  expect(result.value.ref).toEqual(QUEUE_ITEM_REF);
  expect(result.value.rootRef).toEqual(ROOT_REF);
  expect(result.value.operationRef).toEqual(OPERATION_REF);
  expect(result.value.pathIdentityFingerprint).toBe(expected.pathIdentityFingerprint);
  expect(result.value.expectedTargetFingerprint).toBe(expected.expectedTargetFingerprint);
  expect(result.value.status).toBe(expected.status);
  expect(result.value.queuePosition).toBe(expected.queuePosition);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queuePosition")).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
}

describe("WO-ITEM-13-005-LOOK validateFileMutationQueueSnapshotV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateFileMutationQueueSnapshotV1");
    expect(SOURCE).toContain("file-mutation-queue-v1");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).toContain("16384");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("assert_head_held_proposal");
    expect(SOURCE).not.toContain("QUEUE_LOOK_INVALID");
    expect(SOURCE).not.toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "look-legal-queued") {
      const input = legalQueued();
      const result = validateFileMutationQueueSnapshotV1(input);
      expectOkSnapshot(result, input, {
        status: "queued",
        queuePosition: 1,
        pathIdentityFingerprint: PATH_DIGEST,
        expectedTargetFingerprint: PATH_DIGEST,
      });
      return;
    }
    if (row.operation === "look-legal-cancelled") {
      const input = legalQueued({ status: "cancelled", queuePosition: null });
      const result = validateFileMutationQueueSnapshotV1(input);
      expectOkSnapshot(result, input, {
        status: "cancelled",
        queuePosition: null,
        pathIdentityFingerprint: PATH_DIGEST,
        expectedTargetFingerprint: PATH_DIGEST,
      });
      return;
    }
    if (row.operation === "look-queued-null") {
      const result = validateFileMutationQueueSnapshotV1(legalQueued({ queuePosition: null }));
      expect(result).toEqual(INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    if (row.operation === "look-cancelled-position") {
      const result = validateFileMutationQueueSnapshotV1(
        legalQueued({ status: "cancelled", queuePosition: 1 }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-extra-started") {
      const result = validateFileMutationQueueSnapshotV1(legalQueued({ started: true }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-extra-proposal") {
      const result = validateFileMutationQueueSnapshotV1(
        legalQueued({
          proposalRef: Object.freeze({ kind: "patch-proposal", id: "proposal-1", revision: 1 }),
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-match-four") {
      const result = validateFileMutationQueueSnapshotV1(
        Object.freeze({
          schemaVersion: 1,
          queueRef: QUEUE_ITEM_REF,
          proposalRef: Object.freeze({ kind: "patch-proposal", id: "proposal-1", revision: 1 }),
          idempotencyKey: "match-1",
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-fingerprints-unequal") {
      const input = legalQueued({ expectedTargetFingerprint: TARGET_DIGEST });
      const result = validateFileMutationQueueSnapshotV1(input);
      expectOkSnapshot(result, input, {
        status: "queued",
        queuePosition: 1,
        pathIdentityFingerprint: PATH_DIGEST,
        expectedTargetFingerprint: TARGET_DIGEST,
      });
      expect(PATH_DIGEST).not.toBe(TARGET_DIGEST);
      return;
    }
    if (row.operation === "look-schema-string") {
      const result = validateFileMutationQueueSnapshotV1(legalQueued({ schemaVersion: "1" }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-wrong-kind") {
      const result = validateFileMutationQueueSnapshotV1(
        legalQueued({
          ref: Object.freeze({ kind: "operation", id: "qitem:abc1", revision: 1 }),
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-revision-not-one") {
      const result = validateFileMutationQueueSnapshotV1(
        legalQueued({
          ref: Object.freeze({
            kind: "file-mutation-queue-item",
            id: "qitem:abc1",
            revision: 2,
          }),
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "look-queued-zero") {
      const result = validateFileMutationQueueSnapshotV1(legalQueued({ queuePosition: 0 }));
      expect(result).toEqual(INVALID);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras, apply six-key, and repeats the same input", () => {
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ claim: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ durable: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ path: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ lease: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ execute: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ touch: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ text: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ bytes: "x" }))).toEqual(INVALID);
    expect(
      validateFileMutationQueueSnapshotV1(
        Object.freeze({
          schemaVersion: 1,
          rootRef: ROOT_REF,
          pathIdentityFingerprint: PATH_DIGEST,
          operationRef: OPERATION_REF,
          expectedTargetFingerprint: TARGET_DIGEST,
          idempotencyKey: "apply-1",
        }),
      ),
    ).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1([])).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateFileMutationQueueSnapshotV1(legalQueued({ queuePosition: 16385 }))).toEqual(INVALID);
    const maxQueued = validateFileMutationQueueSnapshotV1(legalQueued({ queuePosition: 16384 }));
    expect(maxQueued.status).toBe("ok");
    if (maxQueued.status === "ok") {
      expect(maxQueued.value.queuePosition).toBe(16384);
      expect(maxQueued.value.status).toBe("queued");
    }
    const first = validateFileMutationQueueSnapshotV1(legalQueued());
    const second = validateFileMutationQueueSnapshotV1(legalQueued());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
