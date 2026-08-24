import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSandboxLeaseActiveFactV1 } from "../../../src/policy/core/domain/sandbox-lease-active-fact.js";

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
  fixtureId: "FX-ITEM-12-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/sandbox-lease-active-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/sandbox-lease-active-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-lease-version",
  "extra-root-ref",
  "inspect-nine-keys",
  "grip-four-keys",
  "status-expired",
  "status-revoked",
  "revision-not-one",
  "id-not-lease-prefix",
  "schema-version-string",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "leaseVersion", "ref", "status"]);
const INVALID = Object.freeze({ status: "error", code: "SANDBOX_INPUT_INVALID" });
const LEASE_REF = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease:abc1",
  revision: 1,
});
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});
const DIGEST = `sha256:${"aa".repeat(32)}` as const;

function legalActive(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    leaseVersion: "sandbox-lease-v1" as const,
    ref: LEASE_REF,
    status: "active" as const,
    ...overrides,
  });
}

function expectOkActive(
  result: ReturnType<typeof validateSandboxLeaseActiveFactV1>,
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
  expect(result.value.leaseVersion).toBe("sandbox-lease-v1");
  expect(result.value.ref).toEqual(LEASE_REF);
  expect(result.value.status).toBe("active");
  expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "mode")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "expectedCapabilityDigest")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "issuedAtMonotonicMs")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "expiresAtMonotonicMs")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateSandboxLeaseActiveFactV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkActive(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-12-005-LIVE validateSandboxLeaseActiveFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateSandboxLeaseActiveFactV1");
    expect(SOURCE).toContain("sandbox-lease-v1");
    expect(SOURCE).toContain("sandbox-lease");
    expect(SOURCE).toContain("SANDBOX_INPUT_INVALID");
    expect(SOURCE).toContain("lease:");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_active");
    expect(SOURCE).not.toContain("SANDBOX_LIVE_INVALID");
    expect(SOURCE).not.toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("ID_PATTERN");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "live-legal-active") {
      const input = legalActive();
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-missing-lease-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        ref: LEASE_REF,
        status: "active",
      });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-extra-root-ref") {
      const input = legalActive({ rootRef: ROOT_REF });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-inspect-nine") {
      const input = Object.freeze({
        schemaVersion: 1,
        leaseVersion: "sandbox-lease-v1",
        ref: LEASE_REF,
        rootRef: ROOT_REF,
        mode: "read_only",
        expectedCapabilityDigest: DIGEST,
        issuedAtMonotonicMs: 1,
        expiresAtMonotonicMs: 2,
        status: "active",
      });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-grip-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: { kind: "patch-proposal", id: "proposal:abc1", revision: 1 },
        status: "held",
      });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-status-expired") {
      const input = legalActive({ status: "expired" });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-status-revoked") {
      const input = legalActive({ status: "revoked" });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-revision-not-one") {
      const input = legalActive({
        ref: Object.freeze({
          kind: "sandbox-lease",
          id: "lease:abc1",
          revision: 2,
        }),
      });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-id-not-lease") {
      const input = legalActive({
        ref: Object.freeze({
          kind: "sandbox-lease",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "live-schema-string") {
      const input = legalActive({ schemaVersion: "1" });
      expectCase(validateSandboxLeaseActiveFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateSandboxLeaseActiveFactV1(legalActive({ mode: "read_only" }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ expectedCapabilityDigest: DIGEST }))).toEqual(
      INVALID,
    );
    expect(validateSandboxLeaseActiveFactV1(legalActive({ issuedAtMonotonicMs: 1 }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ expiresAtMonotonicMs: 2 }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ snapshotVersion: "patch-proposal-v1" }))).toEqual(
      INVALID,
    );
    expect(validateSandboxLeaseActiveFactV1(legalActive({ queueVersion: "file-mutation-queue-v1" }))).toEqual(
      INVALID,
    );
    expect(validateSandboxLeaseActiveFactV1(legalActive({ path: "x" }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ execute: true }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ touch: true }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ started: true }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ status: "held" }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ status: "queued" }))).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ status: "ready" }))).toEqual(INVALID);
    expect(
      validateSandboxLeaseActiveFactV1(
        Object.freeze({
          schemaVersion: 1,
          queueVersion: "file-mutation-queue-v1",
          ref: { kind: "file-mutation-queue-item", id: "qitem:abc1", revision: 1 },
          status: "queued",
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateSandboxLeaseActiveFactV1(
        Object.freeze({
          schemaVersion: 1,
          snapshotVersion: "checkpoint-snapshot-v1",
          ref: { kind: "checkpoint-snapshot", id: "snapshot:abc1", revision: 1 },
          status: "ready",
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateSandboxLeaseActiveFactV1(
        Object.freeze({
          schemaVersion: 1,
          rootRef: ROOT_REF,
          mode: "read_only",
          expectedCapabilityDigest: DIGEST,
          ttlMs: 1,
          idempotencyKey: "apply-1",
        }),
      ),
    ).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1([])).toEqual(INVALID);
    expect(validateSandboxLeaseActiveFactV1(legalActive({ schemaVersion: -0 }))).toEqual(INVALID);
    const first = validateSandboxLeaseActiveFactV1(legalActive());
    const second = validateSandboxLeaseActiveFactV1(legalActive());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
