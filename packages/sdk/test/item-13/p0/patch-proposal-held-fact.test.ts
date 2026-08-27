import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePatchProposalHeldFactV1 } from "../../../src/agent/core/domain/patch-proposal-held-fact.js";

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
  fixtureId: "FX-ITEM-13-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/patch-proposal-held-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/patch-proposal-held-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "status-revoked",
  "extra-text-hash",
  "extra-root-ref",
  "note-nine-keys",
  "prepare-seven-keys",
  "fact-four-keys",
  "peak-four-keys",
  "match-four-keys",
  "kind-not-patch-proposal",
  "schema-version-string",
  "revision-not-one",
  "id-not-proposal-prefix",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "snapshotVersion", "ref", "status"]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:abc1",
  revision: 1,
});

function legalHeld(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "patch-proposal-v1" as const,
    ref: PROPOSAL_REF,
    status: "held" as const,
    ...overrides,
  });
}

function expectOkHeld(
  result: ReturnType<typeof validatePatchProposalHeldFactV1>,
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
  expect(result.value.snapshotVersion).toBe("patch-proposal-v1");
  expect(result.value.ref).toEqual(PROPOSAL_REF);
  expect(result.value.status).toBe("held");
  expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "operationRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "baseFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "textHash")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "textLength")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "patch")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "targetRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validatePatchProposalHeldFactV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkHeld(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-GRIP validatePatchProposalHeldFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validatePatchProposalHeldFactV1");
    expect(SOURCE).toContain("patch-proposal-v1");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validatePatchProposalSnapshotV1");
    expect(SOURCE).not.toContain("compilePreparePatchIntentV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_held");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_GRIP_INVALID");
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
    if (row.operation === "grip-legal-held") {
      const input = legalHeld();
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-missing-snapshot-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        ref: PROPOSAL_REF,
        status: "held",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-status-revoked") {
      const input = legalHeld({ status: "revoked" });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-extra-text-hash") {
      const input = legalHeld({ textHash: `sha256:${"bb".repeat(32)}` });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-extra-root-ref") {
      const input = legalHeld({
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-note-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
        operationRef: { kind: "operation", id: "op-1", revision: 1 },
        baseFingerprint: `sha256:${"aa".repeat(32)}`,
        textHash: `sha256:${"bb".repeat(32)}`,
        textLength: 0,
        status: "held",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-prepare-seven") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
        targetRef: Object.freeze({ kind: "opaque-path" as const, id: "path-1", revision: 1 }),
        baseFingerprint: `sha256:${"aa".repeat(32)}`,
        patch: Object.freeze({ schemaVersion: 1, grammar: "replace-text-v1", text: "" }),
        operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
        idempotencyKey: "patch-1",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-fact-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "checkpoint-snapshot-v1",
        ref: { kind: "checkpoint-snapshot", id: "snapshot:abc1", revision: 1 },
        status: "ready",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-peak-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueVersion: "file-mutation-queue-v1",
        ref: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        status: "queued",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-match-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        proposalRef: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        idempotencyKey: "match-1",
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-wrong-kind") {
      const input = legalHeld({
        ref: Object.freeze({ kind: "operation", id: "proposal:abc1", revision: 1 }),
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-schema-string") {
      const input = legalHeld({ schemaVersion: "1" });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-revision-not-one") {
      const input = legalHeld({
        ref: Object.freeze({
          kind: "patch-proposal",
          id: "proposal:abc1",
          revision: 2,
        }),
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "grip-id-not-proposal") {
      const input = legalHeld({
        ref: Object.freeze({
          kind: "patch-proposal",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validatePatchProposalHeldFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validatePatchProposalHeldFactV1(legalHeld({ rootRef: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ operationRef: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ baseFingerprint: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ textHash: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ textLength: 0 }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ patch: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ text: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ targetRef: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ idempotencyKey: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ path: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ lease: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ execute: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ touch: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ queue: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ grant: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ bytes: true }))).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1([])).toEqual(INVALID);
    expect(validatePatchProposalHeldFactV1(legalHeld({ schemaVersion: -0 }))).toEqual(INVALID);
    const first = validatePatchProposalHeldFactV1(legalHeld());
    const second = validatePatchProposalHeldFactV1(legalHeld());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
