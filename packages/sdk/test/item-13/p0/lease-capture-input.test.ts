import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateLeaseCaptureInputV1 } from "../../../src/agent/core/domain/lease-capture-input.js";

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
  fixtureId: "FX-ITEM-13-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/lease-capture-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/lease-capture-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-lease-ref",
  "extra-kind",
  "tread-nine-keys",
  "capture-seven-keys",
  "walk-five-keys",
  "relative-segments-dot",
  "schema-version-string",
  "root-revision-zero",
  "path-kind-not-opaque",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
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
const TARGET_FINGERPRINT = `sha256:${"aa".repeat(32)}`;
const CAPABILITY_DIGEST = `sha256:${"bb".repeat(32)}`;

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    checkpointId: "cp.hello",
    rootRef: ROOT_REF,
    pathRef: PATH_REF,
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: TARGET_FINGERPRINT,
    idempotencyKey: "gate-1",
    leaseRef: LEASE_REF,
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
    ...overrides,
  });
}

function expectOkInput(
  result: ReturnType<typeof validateLeaseCaptureInputV1>,
  input: unknown,
  rootRef: Readonly<{ kind: "authorized-root"; id: string; revision: number }> = ROOT_REF,
  extra?: Readonly<{
    checkpointId?: string;
    idempotencyKey?: string;
    mode?: string;
  }>,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(Object.isFrozen(result.value.pathRef)).toBe(true);
  expect(Object.isFrozen(result.value.leaseRef)).toBe(true);
  expect(Object.isFrozen(result.value.relativeSegments)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.checkpointId).toBe(extra?.checkpointId ?? "cp.hello");
  expect(result.value.rootRef).toEqual(rootRef);
  expect(result.value.pathRef).toEqual(PATH_REF);
  expect(result.value.relativeSegments).toEqual(["a"]);
  expect(result.value.targetFingerprint).toBe(TARGET_FINGERPRINT);
  expect(result.value.idempotencyKey).toBe(extra?.idempotencyKey ?? "gate-1");
  expect(result.value.leaseRef).toEqual(LEASE_REF);
  expect(result.value.mode).toBe(extra?.mode ?? "write");
  expect(result.value.expectedCapabilityDigest).toBe(CAPABILITY_DIGEST);
  expect(result.value.targetFingerprint).not.toBe(result.value.expectedCapabilityDigest);
  expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "proposalRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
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
  result: ReturnType<typeof validateLeaseCaptureInputV1>,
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

describe("WO-ITEM-13-004-HATCH validateLeaseCaptureInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(TARGET_FINGERPRINT).not.toBe(CAPABILITY_DIGEST);
    expect(SOURCE).toContain("validateLeaseCaptureInputV1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("opaque-path");
    expect(SOURCE).toContain("sandbox-lease");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("validateWritePathInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("capture_with_lease");
    expect(SOURCE).not.toContain("assert_active");
    expect(SOURCE).not.toContain("capture_from_path");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_HATCH_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "hatch-legal-min") {
      const input = legalMin();
      expect(Object.keys(input)).toHaveLength(10);
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(false);
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-missing-lease-ref") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "gate-1",
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "leaseRef")).toBe(false);
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-extra-kind") {
      const input = legalMin({ kind: "file" });
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-tread-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        rootRef: ROOT_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        kind: "file" as const,
        idempotencyKey: "gate-1",
      });
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "checkpointId")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "pathRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(9);
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-capture-seven") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "gate-1",
      });
      expect(Object.prototype.hasOwnProperty.call(input, "leaseRef")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "mode")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "expectedCapabilityDigest")).toBe(false);
      expect(Object.keys(input)).toHaveLength(7);
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: ROOT_REF,
        kind: "file",
        status: "asserted",
      });
      expect(Object.keys(input)).toHaveLength(5);
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-relative-segments-dot") {
      const input = legalMin({ relativeSegments: Object.freeze(["."]) });
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-schema-string") {
      const input = legalMin({ schemaVersion: "1" });
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-root-revision-zero") {
      const input = legalMin({
        rootRef: Object.freeze({ kind: "authorized-root", id: "root-1", revision: 0 }),
      });
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "hatch-path-kind-not-opaque") {
      const input = legalMin({
        pathRef: Object.freeze({ kind: "path", id: "path.hello", revision: 1 }),
      });
      expectCase(validateLeaseCaptureInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateLeaseCaptureInputV1(legalMin({ kind: "file" }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ status: "asserted" }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ proposalRef: true }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ snapshotVersion: "write-path-v1" }))).toEqual(
      INVALID,
    );
    expect(validateLeaseCaptureInputV1([])).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateLeaseCaptureInputV1(legalMin({ relativeSegments: Object.freeze([]) }))).toEqual(
      INVALID,
    );
    expect(validateLeaseCaptureInputV1(legalMin({ relativeSegments: Object.freeze([".."]) }))).toEqual(
      INVALID,
    );
    expect(
      validateLeaseCaptureInputV1(
        legalMin({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root\0-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    const slashRoot = Object.freeze({ kind: "authorized-root" as const, id: "root/1", revision: 1 });
    const slashInput = legalMin({ rootRef: slashRoot });
    expectOkInput(validateLeaseCaptureInputV1(slashInput), slashInput, slashRoot);
    const spaceKey = legalMin({ idempotencyKey: "gate 1" });
    expectOkInput(validateLeaseCaptureInputV1(spaceKey), spaceKey, ROOT_REF, {
      idempotencyKey: "gate 1",
    });
    const first = validateLeaseCaptureInputV1(legalMin());
    const second = validateLeaseCaptureInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
