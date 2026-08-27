import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHeldWritePathInputV1 } from "../../../src/agent/core/domain/held-write-path-input.js";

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
  fixtureId: "FX-ITEM-13-047";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-13/held-write-path-input.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/held-write-path-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-proposal-ref",
  "extra-checkpoint-id",
  "tread-nine-keys",
  "hatch-ten-keys",
  "cleat-eleven-keys",
  "walk-five-keys",
  "kind-directory",
  "proposal-revision-not-one",
  "proposal-id-not-prefix",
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
  "proposalRef",
]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});
const PATH_REF = Object.freeze({
  kind: "opaque-path" as const,
  id: "path.hello",
  revision: 1,
});
const LEASE_REF = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease-1",
  revision: 1,
});
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:p1",
  revision: 1,
});
const QUEUE_REF = Object.freeze({
  kind: "file-mutation-queue-item" as const,
  id: "qitem:abc1",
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
    proposalRef: PROPOSAL_REF,
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateHeldWritePathInputV1>,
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
  expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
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
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(Object.prototype.hasOwnProperty.call(result.value, "checkpointId")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "pathRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "writeIdempotencyKey")).toBe(false);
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
  result: ReturnType<typeof validateHeldWritePathInputV1>,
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

describe("WO-ITEM-13-004-SPAR validateHeldWritePathInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-047");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(TARGET_FINGERPRINT).not.toBe(CAPABILITY_DIGEST);
    expect(SOURCE).toContain("validateHeldWritePathInputV1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("sandbox-lease");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("absent-leaf");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("assert_held_write_path");
    expect(SOURCE).not.toContain("validateWritePathInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_active");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("PATCH_SPAR_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "spar-legal-min") {
      const input = legalMin();
      expect(Object.keys(input)).toHaveLength(10);
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(false);
      expect(input.kind).toBe("file");
      expect(input.proposalRef.id).toBe("proposal:p1");
      expectCase(validateHeldWritePathInputV1(input), row.expected, input, "file");
      return;
    }
    if (row.operation === "spar-missing-proposal-ref") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        kind: "file" as const,
        idempotencyKey: "path-1",
      });
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(9);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-extra-checkpoint-id") {
      const input = legalMin({ checkpointId: "cp.extra" });
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(true);
      expect(Object.keys(input)).toHaveLength(11);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-tread-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        kind: "file" as const,
        idempotencyKey: "path-1",
      });
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(9);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-hatch-ten") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "gate-1",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(true);
      expect(Object.keys(input)).toHaveLength(10);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-cleat-eleven") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "scan.hello",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        proposalRef: PROPOSAL_REF,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(true);
      expect(Object.keys(input)).toHaveLength(11);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: ROOT_REF,
        kind: "file",
        status: "asserted",
      });
      expect(Object.keys(input)).toHaveLength(5);
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-kind-directory") {
      const input = legalMin({ kind: "directory" });
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-proposal-revision-not-one") {
      const input = legalMin({
        proposalRef: Object.freeze({ kind: "patch-proposal", id: "proposal:p1", revision: 2 }),
      });
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "spar-proposal-id-not-prefix") {
      const input = legalMin({
        proposalRef: Object.freeze({ kind: "patch-proposal", id: "p1", revision: 1 }),
      });
      expectCase(validateHeldWritePathInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateHeldWritePathInputV1(legalMin({ checkpointId: "x" }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ pathRef: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ queueRef: QUEUE_REF }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ writeIdempotencyKey: "write.hello" }))).toEqual(
      INVALID,
    );
    expect(validateHeldWritePathInputV1(legalMin({ status: "asserted" }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ snapshotVersion: "write-path-v1" }))).toEqual(
      INVALID,
    );
    expect(validateHeldWritePathInputV1(legalMin({ snapshotRef: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ ref: true }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1([])).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateHeldWritePathInputV1(legalMin({ relativeSegments: Object.freeze([]) }))).toEqual(
      INVALID,
    );
    expect(validateHeldWritePathInputV1(legalMin({ relativeSegments: Object.freeze(["."]) }))).toEqual(
      INVALID,
    );
    expect(validateHeldWritePathInputV1(legalMin({ relativeSegments: Object.freeze([".."]) }))).toEqual(
      INVALID,
    );
    expect(validateHeldWritePathInputV1(legalMin({ idempotencyKey: "path 1" }))).toEqual(INVALID);
    expect(
      validateHeldWritePathInputV1(
        legalMin({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root\0-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    const slashRoot = Object.freeze({ kind: "authorized-root" as const, id: "root/1", revision: 1 });
    const slashInput = legalMin({ rootRef: slashRoot });
    expectOkInput(validateHeldWritePathInputV1(slashInput), slashInput, "file", slashRoot);
    const absentLeaf = legalMin({ kind: "absent-leaf" });
    expectOkInput(validateHeldWritePathInputV1(absentLeaf), absentLeaf, "absent-leaf");
    const first = validateHeldWritePathInputV1(legalMin());
    const second = validateHeldWritePathInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
