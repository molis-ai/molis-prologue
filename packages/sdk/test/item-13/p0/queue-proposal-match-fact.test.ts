import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateQueueProposalMatchFactV1 } from "../../../src/agent/core/domain/queue-proposal-match-fact.js";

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
  fixtureId: "FX-ITEM-13-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/queue-proposal-match-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/queue-proposal-match-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "status-queued",
  "extra-idempotency-key",
  "mark-four-keys",
  "peak-four-keys",
  "look-nine-keys",
  "ink-five-keys",
  "kind-not-queue-item",
  "proposal-id-not-prefix",
  "schema-version-string",
  "revision-not-one",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "queueRef",
  "proposalRef",
  "baseFingerprint",
  "status",
]);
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
const SNAPSHOT_REF = Object.freeze({
  kind: "checkpoint-snapshot" as const,
  id: "snapshot:abc1",
  revision: 1,
});
const BASE_FINGERPRINT = `sha256:${"aa".repeat(32)}`;

function legalMatched(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "queue-proposal-match-v1" as const,
    queueRef: QUEUE_REF,
    proposalRef: PROPOSAL_REF,
    baseFingerprint: BASE_FINGERPRINT,
    status: "matched" as const,
    ...overrides,
  });
}

function expectOkMatched(
  result: ReturnType<typeof validateQueueProposalMatchFactV1>,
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
  expect(result.value.snapshotVersion).toBe("queue-proposal-match-v1");
  expect(result.value.queueRef).toEqual(QUEUE_REF);
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.baseFingerprint).toBe(BASE_FINGERPRINT);
  expect(result.value.status).toBe("matched");
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "ref")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queuePosition")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "durable")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateQueueProposalMatchFactV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkMatched(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-005-DOCK validateQueueProposalMatchFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateQueueProposalMatchFactV1");
    expect(SOURCE).toContain("queue-proposal-match-v1");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("matched");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("assert_head_held_proposal");
    expect(SOURCE).not.toContain("assert_head");
    expect(SOURCE).not.toContain("validateFileMutationQueueMatchInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("QUEUE_DOCK_INVALID");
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
    if (row.operation === "dock-legal-min") {
      const input = legalMatched();
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-missing-snapshot-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: QUEUE_REF,
        proposalRef: PROPOSAL_REF,
        baseFingerprint: BASE_FINGERPRINT,
        status: "matched",
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-status-queued") {
      const input = legalMatched({ status: "queued" });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-extra-idempotency-key") {
      const input = legalMatched({ idempotencyKey: "match-1" });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-mark-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: QUEUE_REF,
        proposalRef: PROPOSAL_REF,
        idempotencyKey: "match-1",
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-peak-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        status: "queued",
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-look-nine") {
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
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-ink-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "held-text-write-v1",
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        status: "written",
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-wrong-kind") {
      const input = legalMatched({
        queueRef: Object.freeze({ kind: "operation", id: "qitem:abc1", revision: 1 }),
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-proposal-id-not-prefix") {
      const input = legalMatched({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-schema-string") {
      const input = legalMatched({ schemaVersion: "1" });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "dock-queue-revision-not-one") {
      const input = legalMatched({
        queueRef: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "qitem:abc1",
          revision: 2,
        }),
      });
      expectCase(validateQueueProposalMatchFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateQueueProposalMatchFactV1(legalMatched({ status: "held" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ status: "written" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ status: "staged" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ queueVersion: "file-mutation-queue-v1" }))).toEqual(
      INVALID,
    );
    expect(validateQueueProposalMatchFactV1(legalMatched({ ref: QUEUE_REF }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ queuePosition: 1 }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ text: "x" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ bytes: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ path: "x" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ lease: "x" }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ execute: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ started: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ durable: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ claim: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ touch: true }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ snapshotRef: SNAPSHOT_REF }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1(legalMatched({ baseFingerprint: "x" }))).toEqual(INVALID);
    expect(
      validateQueueProposalMatchFactV1(
        legalMatched({
          queueRef: Object.freeze({
            kind: "file-mutation-queue-item",
            id: "abc1",
            revision: 1,
          }),
        }),
      ),
    ).toEqual(INVALID);
    expect(validateQueueProposalMatchFactV1([])).toEqual(INVALID);
    const first = validateQueueProposalMatchFactV1(legalMatched());
    const second = validateQueueProposalMatchFactV1(legalMatched());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
