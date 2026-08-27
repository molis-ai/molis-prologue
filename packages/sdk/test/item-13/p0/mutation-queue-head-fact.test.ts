import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFileMutationQueueHeadFactV1 } from "../../../src/agent/core/domain/mutation-queue-head-fact.js";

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
  fixtureId: "FX-ITEM-13-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mutation-queue-head-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/mutation-queue-head-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-queue-version",
  "status-cancelled",
  "extra-queue-position",
  "extra-started",
  "look-nine-keys",
  "match-four-keys",
  "kind-not-queue-item",
  "schema-version-string",
  "revision-not-one",
  "id-not-qitem-prefix",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "queueVersion", "ref", "status"]);
const INVALID = Object.freeze({ status: "error", code: "QUEUE_INPUT_INVALID" });
const QUEUE_ITEM_REF = Object.freeze({
  kind: "file-mutation-queue-item" as const,
  id: "qitem:abc1",
  revision: 1,
});

function legalQueued(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    queueVersion: "file-mutation-queue-v1" as const,
    ref: QUEUE_ITEM_REF,
    status: "queued" as const,
    ...overrides,
  });
}

function expectOkHead(
  result: ReturnType<typeof validateFileMutationQueueHeadFactV1>,
  input: unknown,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.ref)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.queueVersion).toBe("file-mutation-queue-v1");
  expect(result.value.ref).toEqual(QUEUE_ITEM_REF);
  expect(result.value.status).toBe("queued");
  expect(Object.prototype.hasOwnProperty.call(result.value, "queuePosition")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "pathIdentityFingerprint")).toBe(false);
}

describe("WO-ITEM-13-005-PEAK validateFileMutationQueueHeadFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateFileMutationQueueHeadFactV1");
    expect(SOURCE).toContain("file-mutation-queue-v1");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).not.toContain("validateFileMutationQueueSnapshotV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("assert_head_held_proposal");
    expect(SOURCE).not.toContain("QUEUE_PEAK_INVALID");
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
    if (row.operation === "peak-legal-queued") {
      const input = legalQueued();
      const result = validateFileMutationQueueHeadFactV1(input);
      expectOkHead(result, input);
      return;
    }
    if (row.operation === "peak-missing-queue-version") {
      const result = validateFileMutationQueueHeadFactV1(
        Object.freeze({
          schemaVersion: 1,
          ref: QUEUE_ITEM_REF,
          status: "queued",
        }),
      );
      expect(result).toEqual(INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    if (row.operation === "peak-status-cancelled") {
      const result = validateFileMutationQueueHeadFactV1(legalQueued({ status: "cancelled" }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-extra-queue-position") {
      const result = validateFileMutationQueueHeadFactV1(legalQueued({ queuePosition: 1 }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-extra-started") {
      const result = validateFileMutationQueueHeadFactV1(legalQueued({ started: true }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-look-nine") {
      const result = validateFileMutationQueueHeadFactV1(
        Object.freeze({
          schemaVersion: 1,
          queueVersion: "file-mutation-queue-v1",
          ref: QUEUE_ITEM_REF,
          rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
          pathIdentityFingerprint: `sha256:${"aa".repeat(32)}`,
          operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
          expectedTargetFingerprint: `sha256:${"bb".repeat(32)}`,
          queuePosition: 1,
          status: "queued" as const,
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-match-four") {
      const result = validateFileMutationQueueHeadFactV1(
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
    if (row.operation === "peak-wrong-kind") {
      const result = validateFileMutationQueueHeadFactV1(
        legalQueued({
          ref: Object.freeze({ kind: "operation", id: "qitem:abc1", revision: 1 }),
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-schema-string") {
      const result = validateFileMutationQueueHeadFactV1(legalQueued({ schemaVersion: "1" }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "peak-revision-not-one") {
      const result = validateFileMutationQueueHeadFactV1(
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
    if (row.operation === "peak-id-not-qitem") {
      const result = validateFileMutationQueueHeadFactV1(
        legalQueued({
          ref: Object.freeze({
            kind: "file-mutation-queue-item",
            id: "abc1",
            revision: 1,
          }),
        }),
      );
      expect(result).toEqual(INVALID);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ rootRef: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ pathIdentityFingerprint: "x" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ operationRef: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ expectedTargetFingerprint: "x" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ proposalRef: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ claim: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ durable: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ path: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ lease: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ execute: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ touch: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1([])).toEqual(INVALID);
    expect(validateFileMutationQueueHeadFactV1(legalQueued({ schemaVersion: -0 }))).toEqual(INVALID);
    const first = validateFileMutationQueueHeadFactV1(legalQueued());
    const second = validateFileMutationQueueHeadFactV1(legalQueued());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
