import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePatchProposalSnapshotV1 } from "../../../src/agent/core/domain/patch-proposal-snapshot.js";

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
  fixtureId: "FX-ITEM-13-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/patch-proposal-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/patch-proposal-snapshot.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "legal-revoked",
  "missing-snapshot-version",
  "extra-patch",
  "extra-text",
  "prepare-seven-keys",
  "grip-four-keys",
  "match-four-keys",
  "fingerprints-unequal",
  "schema-version-string",
  "kind-not-patch-proposal",
  "revision-not-one",
  "id-not-proposal-prefix",
  "text-length-string-zero",
  "text-length-over-max",
]);
const BASE_DIGEST = `sha256:${"aa".repeat(32)}` as const;
const TEXT_DIGEST = `sha256:${"bb".repeat(32)}` as const;
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "rootRef",
  "operationRef",
  "baseFingerprint",
  "textHash",
  "textLength",
  "status",
]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:abc1",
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

function legalHeld(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "patch-proposal-v1" as const,
    ref: PROPOSAL_REF,
    rootRef: ROOT_REF,
    operationRef: OPERATION_REF,
    baseFingerprint: BASE_DIGEST,
    textHash: TEXT_DIGEST,
    textLength: 0,
    status: "held" as const,
    ...overrides,
  });
}

function omitKey(input: Record<string, unknown>, key: string) {
  const next: Record<string, unknown> = {};
  for (const name of Object.keys(input)) {
    if (name !== key) next[name] = input[name];
  }
  return Object.freeze(next);
}

function expectInvalid(
  result: ReturnType<typeof validatePatchProposalSnapshotV1>,
  expected: Expected,
): void {
  expect(expected).toEqual(INVALID);
  expect(result).toEqual(INVALID);
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

function expectOkSnapshot(
  result: ReturnType<typeof validatePatchProposalSnapshotV1>,
  input: unknown,
  expected: Expected,
  snapshot: {
    status: "held" | "revoked";
    baseFingerprint: string;
    textHash: string;
    textLength: number;
  },
): void {
  expect(expected.status).toBe("ok");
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
  expect(result.value.snapshotVersion).toBe("patch-proposal-v1");
  expect(result.value.ref).toEqual(PROPOSAL_REF);
  expect(result.value.rootRef).toEqual(ROOT_REF);
  expect(result.value.operationRef).toEqual(OPERATION_REF);
  expect(result.value.baseFingerprint).toBe(snapshot.baseFingerprint);
  expect(result.value.textHash).toBe(snapshot.textHash);
  expect(result.value.textLength).toBe(snapshot.textLength);
  expect(result.value.status).toBe(snapshot.status);
  expect(Object.prototype.hasOwnProperty.call(result.value, "text")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "patch")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "targetRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
}

describe("WO-ITEM-13-004-NOTE validatePatchProposalSnapshotV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validatePatchProposalSnapshotV1");
    expect(SOURCE).toContain("patch-proposal-v1");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).toContain("1048576");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("compilePreparePatchIntentV1");
    expect(SOURCE).not.toContain("validatePatchProposalHeldFactV1");
    expect(SOURCE).not.toContain("assert_held");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_NOTE_INVALID");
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
    if (row.operation === "note-legal-min") {
      const input = legalHeld();
      const result = validatePatchProposalSnapshotV1(input);
      expectOkSnapshot(result, input, row.expected, {
        status: "held",
        baseFingerprint: BASE_DIGEST,
        textHash: TEXT_DIGEST,
        textLength: 0,
      });
      expect(BASE_DIGEST).not.toBe(TEXT_DIGEST);
      return;
    }
    if (row.operation === "note-legal-revoked") {
      const input = legalHeld({ status: "revoked" });
      const result = validatePatchProposalSnapshotV1(input);
      expectOkSnapshot(result, input, row.expected, {
        status: "revoked",
        baseFingerprint: BASE_DIGEST,
        textHash: TEXT_DIGEST,
        textLength: 0,
      });
      return;
    }
    if (row.operation === "note-missing-snapshot-version") {
      const result = validatePatchProposalSnapshotV1(omitKey(legalHeld(), "snapshotVersion"));
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-extra-patch") {
      const result = validatePatchProposalSnapshotV1(
        legalHeld({
          patch: Object.freeze({ schemaVersion: 1, grammar: "replace-text-v1", text: "" }),
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-extra-text") {
      const result = validatePatchProposalSnapshotV1(legalHeld({ text: "" }));
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-prepare-seven") {
      const result = validatePatchProposalSnapshotV1(
        Object.freeze({
          schemaVersion: 1,
          rootRef: ROOT_REF,
          targetRef: Object.freeze({ kind: "file" }),
          baseFingerprint: BASE_DIGEST,
          patch: Object.freeze({ schemaVersion: 1, grammar: "replace-text-v1", text: "" }),
          operationRef: OPERATION_REF,
          idempotencyKey: "k1",
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-grip-four") {
      const result = validatePatchProposalSnapshotV1(
        Object.freeze({
          schemaVersion: 1,
          snapshotVersion: "patch-proposal-v1",
          ref: PROPOSAL_REF,
          status: "held",
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-match-four") {
      const result = validatePatchProposalSnapshotV1(
        Object.freeze({
          schemaVersion: 1,
          queueRef: Object.freeze({
            kind: "file-mutation-queue-item",
            id: "qitem:abc1",
            revision: 1,
          }),
          proposalRef: PROPOSAL_REF,
          idempotencyKey: "match-1",
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-fingerprints-unequal") {
      const input = legalHeld();
      const result = validatePatchProposalSnapshotV1(input);
      expectOkSnapshot(result, input, row.expected, {
        status: "held",
        baseFingerprint: BASE_DIGEST,
        textHash: TEXT_DIGEST,
        textLength: 0,
      });
      expect(BASE_DIGEST).not.toBe(TEXT_DIGEST);
      expect(result.status === "ok" && result.value.baseFingerprint).not.toBe(
        result.status === "ok" ? result.value.textHash : "",
      );
      return;
    }
    if (row.operation === "note-schema-string") {
      const result = validatePatchProposalSnapshotV1(legalHeld({ schemaVersion: "1" }));
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-wrong-kind") {
      const result = validatePatchProposalSnapshotV1(
        legalHeld({
          ref: Object.freeze({ kind: "operation", id: "proposal:abc1", revision: 1 }),
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-revision-not-one") {
      const result = validatePatchProposalSnapshotV1(
        legalHeld({
          ref: Object.freeze({
            kind: "patch-proposal",
            id: "proposal:abc1",
            revision: 2,
          }),
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-id-not-proposal") {
      const result = validatePatchProposalSnapshotV1(
        legalHeld({
          ref: Object.freeze({
            kind: "patch-proposal",
            id: "abc1",
            revision: 1,
          }),
        }),
      );
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-text-length-string") {
      const result = validatePatchProposalSnapshotV1(legalHeld({ textLength: "0" }));
      expectInvalid(result, row.expected);
      return;
    }
    if (row.operation === "note-text-length-over-max") {
      const result = validatePatchProposalSnapshotV1(legalHeld({ textLength: 1048577 }));
      expectInvalid(result, row.expected);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validatePatchProposalSnapshotV1(legalHeld({ targetRef: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ idempotencyKey: "k1" }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ path: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ lease: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ execute: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ touch: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ queue: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ grant: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ bytes: "x" }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ checkpoint: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ sessionRef: true }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1([])).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validatePatchProposalSnapshotV1(legalHeld({ textLength: -0 }))).toEqual(INVALID);
    const maxText = validatePatchProposalSnapshotV1(legalHeld({ textLength: 1048576 }));
    expect(maxText.status).toBe("ok");
    if (maxText.status === "ok") {
      expect(maxText.value.textLength).toBe(1048576);
      expect(maxText.value.status).toBe("held");
    }
    const first = validatePatchProposalSnapshotV1(legalHeld());
    const second = validatePatchProposalSnapshotV1(legalHeld());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
