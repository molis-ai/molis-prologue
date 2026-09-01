import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFileMutationQueueMatchInputV1 } from "../../../src/agent/core/domain/mutation-queue-match-input.js";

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
  fixtureId: "FX-ITEM-13-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mutation-queue-match-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/mutation-queue-match-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-idempotency-key",
  "extra-status",
  "peak-four-keys",
  "look-nine-keys",
  "match-six-key-output",
  "grip-four-keys",
  "kind-not-queue-item",
  "proposal-id-not-prefix",
  "schema-version-string",
  "queue-revision-not-one",
  "id-not-qitem-prefix",
  "idempotency-key-space",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "queueRef", "proposalRef", "idempotencyKey"]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const QUEUE_REF = Object.freeze({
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
    queueRef: QUEUE_REF,
    proposalRef: PROPOSAL_REF,
    idempotencyKey: "match-1",
    ...overrides,
  });
}

function expectOkMatch(
  result: ReturnType<typeof validateFileMutationQueueMatchInputV1>,
  input: unknown,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.queueRef)).toBe(true);
  expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.queueRef).toEqual(QUEUE_REF);
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.idempotencyKey).toBe("match-1");
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "ref")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "baseFingerprint")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateFileMutationQueueMatchInputV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkMatch(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-005-MARK validateFileMutationQueueMatchInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateFileMutationQueueMatchInputV1");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateFileMutationQueueHeadFactV1");
    expect(SOURCE).not.toContain("validateFileMutationQueueSnapshotV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_head_held_proposal");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("QUEUE_MARK_INVALID");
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
    if (row.operation === "mark-legal-min") {
      const input = legalMin();
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-missing-idempotency-key") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: QUEUE_REF,
        proposalRef: PROPOSAL_REF,
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-extra-status") {
      const input = legalMin({ status: "matched" });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-peak-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        status: "queued",
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-look-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: QUEUE_REF,
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
        pathIdentityFingerprint: `sha256:${"aa".repeat(32)}`,
        operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
        expectedTargetFingerprint: `sha256:${"bb".repeat(32)}`,
        queuePosition: 1,
        status: "queued" as const,
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-match-six") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "queue-proposal-match-v1",
        queueRef: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        proposalRef: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        baseFingerprint: `sha256:${"aa".repeat(32)}`,
        status: "matched",
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-grip-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        status: "held",
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-wrong-kind") {
      const input = legalMin({
        queueRef: Object.freeze({ kind: "operation", id: "qitem:abc1", revision: 1 }),
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-proposal-id-not-prefix") {
      const input = legalMin({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-queue-revision-not-one") {
      const input = legalMin({
        queueRef: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "qitem:abc1",
          revision: 2,
        }),
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-id-not-qitem") {
      const input = legalMin({
        queueRef: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "mark-idempotency-space") {
      const input = legalMin({ idempotencyKey: "match 1" });
      expectCase(validateFileMutationQueueMatchInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateFileMutationQueueMatchInputV1(legalMin({ queueVersion: "file-mutation-queue-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueMatchInputV1(legalMin({ ref: QUEUE_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ baseFingerprint: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ snapshotVersion: "queue-proposal-match-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueMatchInputV1(legalMin({ pathIdentityFingerprint: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ expectedTargetFingerprint: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ queuePosition: 1 }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ rootRef: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ operationRef: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ claim: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ durable: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ lease: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1([])).toEqual(INVALID);
    expect(validateFileMutationQueueMatchInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    const first = validateFileMutationQueueMatchInputV1(legalMin());
    const second = validateFileMutationQueueMatchInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
