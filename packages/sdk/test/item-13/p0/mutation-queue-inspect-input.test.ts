import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFileMutationQueueInspectInputV1 } from "../../../src/agent/core/domain/mutation-queue-inspect-input.js";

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
  fixtureId: "FX-ITEM-13-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mutation-queue-inspect-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/mutation-queue-inspect-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-ref",
  "extra-idempotency-key",
  "furl-three-keys",
  "peak-four-keys",
  "look-nine-keys",
  "enq-six-keys",
  "id-not-qitem-prefix",
  "schema-version-string",
  "revision-not-one",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "ref"]);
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
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:abc1",
  revision: 1,
});
const PATH_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const TARGET_DIGEST = `sha256:${"bb".repeat(32)}` as const;

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: QUEUE_ITEM_REF,
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateFileMutationQueueInspectInputV1>,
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
  expect(result.value.ref).toEqual(QUEUE_ITEM_REF);
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queuePosition")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "pathIdentityFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "durable")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateFileMutationQueueInspectInputV1>,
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

describe("WO-ITEM-13-005-SEEK validateFileMutationQueueInspectInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateFileMutationQueueInspectInputV1");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateFileMutationQueueRevokeInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("QUEUE_SEEK_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("ID_PATTERN");
    expect(SOURCE).not.toContain("ExactRef");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "seek-legal-min") {
      const input = legalMin();
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-missing-ref") {
      const input = Object.freeze({
        schemaVersion: 1,
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-extra-idempotency-key") {
      const input = legalMin({ idempotencyKey: "revoke-1" });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-furl-three") {
      const input = Object.freeze({
        schemaVersion: 1,
        ref: QUEUE_ITEM_REF,
        idempotencyKey: "revoke-1",
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-peak-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: QUEUE_ITEM_REF,
        status: "queued",
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-look-nine") {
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
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-enq-six") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        pathIdentityFingerprint: PATH_DIGEST,
        operationRef: OPERATION_REF,
        expectedTargetFingerprint: TARGET_DIGEST,
        idempotencyKey: "apply-1",
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-id-not-qitem") {
      const input = legalMin({
        ref: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "seek-revision-not-one") {
      const input = legalMin({
        ref: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "qitem:abc1",
          revision: 2,
        }),
      });
      expectCase(validateFileMutationQueueInspectInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateFileMutationQueueInspectInputV1(legalMin({ queueVersion: "file-mutation-queue-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueInspectInputV1(legalMin({ status: "queued" }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ queuePosition: 1 }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ proposalRef: PROPOSAL_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ queueRef: QUEUE_ITEM_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ pathIdentityFingerprint: PATH_DIGEST }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueInspectInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ durable: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ lease: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ bytes: "x" }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ rootRef: ROOT_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ operationRef: OPERATION_REF }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ expectedTargetFingerprint: TARGET_DIGEST }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueInspectInputV1(legalMin({ snapshotVersion: "queue-proposal-match-v1" }))).toEqual(
      INVALID,
    );
    expect(validateFileMutationQueueInspectInputV1(legalMin({ claim: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1([])).toEqual(INVALID);
    expect(validateFileMutationQueueInspectInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    const first = validateFileMutationQueueInspectInputV1(legalMin());
    const second = validateFileMutationQueueInspectInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
