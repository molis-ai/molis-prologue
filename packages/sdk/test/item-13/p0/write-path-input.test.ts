import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateWritePathInputV1 } from "../../../src/agent/core/domain/write-path-input.js";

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
  fixtureId: "FX-ITEM-13-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/write-path-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/write-path-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "legal-absent-leaf",
  "missing-kind",
  "extra-checkpoint-id",
  "walk-five-keys",
  "gate-ten-keys",
  "lace-four-keys",
  "kind-directory",
  "relative-segments-dot",
  "schema-version-string",
  "root-revision-zero",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "relativeSegments",
  "targetFingerprint",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "kind",
  "idempotencyKey",
]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});
const LEASE_REF = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease-1",
  revision: 1,
});
const TARGET_FINGERPRINT = `sha256:${"aa".repeat(32)}`;
const CAPABILITY_DIGEST = `sha256:${"bb".repeat(32)}`;

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: ROOT_REF,
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: TARGET_FINGERPRINT,
    leaseRef: LEASE_REF,
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
    kind: "file" as const,
    idempotencyKey: "path-1",
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateWritePathInputV1>,
  input: unknown,
  kind: "file" | "absent-leaf" = "file",
  rootRef: Readonly<{ kind: "authorized-root"; id: string; revision: number }> = ROOT_REF,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(Object.isFrozen(result.value.leaseRef)).toBe(true);
  expect(Object.isFrozen(result.value.relativeSegments)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.rootRef).toEqual(rootRef);
  expect(result.value.relativeSegments).toEqual(["a"]);
  expect(result.value.targetFingerprint).toBe(TARGET_FINGERPRINT);
  expect(result.value.leaseRef).toEqual(LEASE_REF);
  expect(result.value.mode).toBe("write");
  expect(result.value.expectedCapabilityDigest).toBe(CAPABILITY_DIGEST);
  expect(result.value.targetFingerprint).not.toBe(result.value.expectedCapabilityDigest);
  expect(result.value.kind).toBe(kind);
  expect(result.value.idempotencyKey).toBe("path-1");
  expect(Object.prototype.hasOwnProperty.call(result.value, "checkpointId")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "pathRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
  if (
    typeof input === "object" &&
    input !== null &&
    "relativeSegments" in input &&
    Array.isArray(input.relativeSegments)
  ) {
    expect(result.value.relativeSegments).not.toBe(input.relativeSegments);
  }
}

function expectCase(
  result: ReturnType<typeof validateWritePathInputV1>,
  expected: Expected,
  input: unknown,
  kind: "file" | "absent-leaf" = "file",
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkInput(result, input, kind);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-TREAD validateWritePathInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(TARGET_FINGERPRINT).not.toBe(CAPABILITY_DIGEST);
    expect(SOURCE).toContain("validateWritePathInputV1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("sandbox-lease");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("absent-leaf");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateWritePathFactV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_write_path_with_lease");
    expect(SOURCE).not.toContain("assert_active");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_TREAD_INVALID");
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
    if (row.operation === "tread-legal-min") {
      const input = legalMin();
      expectCase(validateWritePathInputV1(input), row.expected, input, "file");
      return;
    }
    if (row.operation === "tread-legal-absent-leaf") {
      const input = legalMin({ kind: "absent-leaf" });
      expectCase(validateWritePathInputV1(input), row.expected, input, "absent-leaf");
      return;
    }
    if (row.operation === "tread-missing-kind") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        idempotencyKey: "path-1",
      });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-extra-checkpoint-id") {
      const input = legalMin({ checkpointId: "cp.extra" });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: ROOT_REF,
        kind: "file",
        status: "asserted",
      });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-gate-ten") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: Object.freeze({ kind: "opaque-path", id: "path.hello", revision: 1 }),
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "path-1",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(true);
      expect(Object.keys(input)).toHaveLength(10);
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-lace-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "proposal:abc1",
          revision: 1,
        }),
        snapshotRef: Object.freeze({
          kind: "checkpoint-snapshot",
          id: "snapshot:abc1",
          revision: 1,
        }),
        idempotencyKey: "stage-1",
      });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-kind-directory") {
      const input = legalMin({ kind: "directory" });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-relative-segments-dot") {
      const input = legalMin({ relativeSegments: Object.freeze(["."]) });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tread-root-revision-zero") {
      const input = legalMin({
        rootRef: Object.freeze({ kind: "authorized-root", id: "root-1", revision: 0 }),
      });
      expectCase(validateWritePathInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateWritePathInputV1(legalMin({ checkpointId: "x" }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ pathRef: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ proposalRef: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ status: "asserted" }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ snapshotVersion: "write-path-v1" }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ snapshotRef: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ ref: true }))).toEqual(INVALID);
    expect(validateWritePathInputV1([])).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateWritePathInputV1(legalMin({ relativeSegments: Object.freeze([]) }))).toEqual(
      INVALID,
    );
    expect(validateWritePathInputV1(legalMin({ relativeSegments: Object.freeze([".."]) }))).toEqual(
      INVALID,
    );
    expect(
      validateWritePathInputV1(
        legalMin({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root\0-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    const slashRoot = Object.freeze({ kind: "authorized-root" as const, id: "root/1", revision: 1 });
    const slashInput = legalMin({ rootRef: slashRoot });
    expectOkInput(validateWritePathInputV1(slashInput), slashInput, "file", slashRoot);
    const first = validateWritePathInputV1(legalMin());
    const second = validateWritePathInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
