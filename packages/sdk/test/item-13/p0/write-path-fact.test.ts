import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateWritePathFactV1 } from "../../../src/agent/core/domain/write-path-fact.js";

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
  fixtureId: "FX-ITEM-13-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/write-path-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/write-path-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "legal-absent-leaf",
  "missing-snapshot-version",
  "status-held",
  "extra-lease-ref",
  "path-nine-keys",
  "note-nine-keys",
  "grip-four-keys",
  "match-four-keys",
  "kind-directory",
  "schema-version-string",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "snapshotVersion", "rootRef", "kind", "status"]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});

function legalAsserted(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "write-path-v1" as const,
    rootRef: ROOT_REF,
    kind: "file" as const,
    status: "asserted" as const,
    ...overrides,
  });
}

function expectOkWalk(
  result: ReturnType<typeof validateWritePathFactV1>,
  input: unknown,
  kind: "file" | "absent-leaf",
  rootRef: Readonly<{ kind: "authorized-root"; id: string; revision: number }> = ROOT_REF,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.snapshotVersion).toBe("write-path-v1");
  expect(result.value.rootRef).toEqual(rootRef);
  expect(result.value.kind).toBe(kind);
  expect(result.value.status).toBe("asserted");
  expect(Object.prototype.hasOwnProperty.call(result.value, "relativeSegments")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "leaseRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "mode")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "targetFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "ref")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "textHash")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateWritePathFactV1>,
  expected: Expected,
  input: unknown,
  kind: "file" | "absent-leaf" = "file",
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkWalk(result, input, kind);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-WALK validateWritePathFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateWritePathFactV1");
    expect(SOURCE).toContain("write-path-v1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("asserted");
    expect(SOURCE).toContain("absent-leaf");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validatePatchProposalSnapshotV1");
    expect(SOURCE).not.toContain("validatePatchProposalHeldFactV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_write_path_with_lease");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_WALK_INVALID");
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
    if (row.operation === "walk-legal-file") {
      const input = legalAsserted();
      expectCase(validateWritePathFactV1(input), row.expected, input, "file");
      return;
    }
    if (row.operation === "walk-legal-absent-leaf") {
      const input = legalAsserted({ kind: "absent-leaf" });
      expectCase(validateWritePathFactV1(input), row.expected, input, "absent-leaf");
      return;
    }
    if (row.operation === "walk-missing-snapshot-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        kind: "file",
        status: "asserted",
      });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-status-held") {
      const input = legalAsserted({ status: "held" });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-extra-lease-ref") {
      const input = legalAsserted({
        leaseRef: Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 }),
      });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-path-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
        relativeSegments: ["a"],
        targetFingerprint: `sha256:${"aa".repeat(32)}`,
        leaseRef: { kind: "sandbox-lease", id: "lease-1", revision: 1 },
        mode: "write",
        expectedCapabilityDigest: `sha256:${"bb".repeat(32)}`,
        kind: "file",
        idempotencyKey: "path-1",
      });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-note-nine") {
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
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-grip-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        status: "held",
      });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-match-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        queueRef: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
        proposalRef: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        idempotencyKey: "match-1",
      });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-kind-directory") {
      const input = legalAsserted({ kind: "directory" });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "walk-schema-string") {
      const input = legalAsserted({ schemaVersion: "1" });
      expectCase(validateWritePathFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateWritePathFactV1(legalAsserted({ relativeSegments: ["a"] }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ leaseRef: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ mode: "write" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ targetFingerprint: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ expectedCapabilityDigest: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ idempotencyKey: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ ref: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ textHash: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ patch: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ text: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ path: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ lease: "x" }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ execute: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ touch: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ queue: true }))).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ status: "queued" }))).toEqual(INVALID);
    expect(validateWritePathFactV1([])).toEqual(INVALID);
    expect(validateWritePathFactV1(legalAsserted({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(
      validateWritePathFactV1(
        legalAsserted({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root\0-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateWritePathFactV1(
        legalAsserted({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root-1", revision: 0 }),
        }),
      ),
    ).toEqual(INVALID);
    const slashRoot = Object.freeze({ kind: "authorized-root" as const, id: "root/1", revision: 1 });
    const slashInput = legalAsserted({ rootRef: slashRoot });
    expectOkWalk(validateWritePathFactV1(slashInput), slashInput, "file", slashRoot);
    const first = validateWritePathFactV1(legalAsserted());
    const second = validateWritePathFactV1(legalAsserted());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
