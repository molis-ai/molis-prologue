import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHeldTextWriteFactV1 } from "../../../src/agent/core/domain/held-text-write-fact.js";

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
  fixtureId: "FX-ITEM-13-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/held-text-write-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/held-text-write-fact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "status-asserted",
  "extra-kind",
  "walk-five-keys",
  "grip-four-keys",
  "stage-eight-keys",
  "swap-twelve-keys",
  "kind-not-patch-proposal",
  "snapshot-id-not-prefix",
  "schema-version-string",
  "revision-not-one",
  "id-not-proposal-prefix",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "proposalRef",
  "snapshotRef",
  "status",
]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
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
const NEXT_FINGERPRINT = `sha256:${"bb".repeat(32)}`;

function legalWritten(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "held-text-write-v1" as const,
    proposalRef: PROPOSAL_REF,
    snapshotRef: SNAPSHOT_REF,
    status: "written" as const,
    ...overrides,
  });
}

function expectOkWritten(
  result: ReturnType<typeof validateHeldTextWriteFactV1>,
  input: unknown,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
  expect(Object.isFrozen(result.value.snapshotRef)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.snapshotVersion).toBe("held-text-write-v1");
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.snapshotRef).toEqual(SNAPSHOT_REF);
  expect(result.value.status).toBe("written");
  expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "baseFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "nextFingerprint")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "writeIdempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "text")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "bytes")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "path")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "lease")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "execute")).toBe(false);
}

function expectCase(
  result: ReturnType<typeof validateHeldTextWriteFactV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkWritten(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-004-INK validateHeldTextWriteFactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateHeldTextWriteFactV1");
    expect(SOURCE).toContain("held-text-write-v1");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("checkpoint-snapshot");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("snapshot:");
    expect(SOURCE).toContain("written");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("apply_held_text_atomically");
    expect(SOURCE).not.toContain("validateWritePathFactV1");
    expect(SOURCE).not.toContain("validatePatchProposalHeldFactV1");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_384");
    expect(SOURCE).not.toContain("1_048_576");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_INK_INVALID");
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
    if (row.operation === "ink-legal-written") {
      const input = legalWritten();
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-missing-snapshot-version") {
      const input = Object.freeze({
        schemaVersion: 1,
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        status: "written",
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-status-asserted") {
      const input = legalWritten({ status: "asserted" });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-extra-kind") {
      const input = legalWritten({ kind: "file" });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-walk-five") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "write-path-v1",
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
        kind: "file",
        status: "asserted",
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-grip-four") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "patch-proposal-v1",
        ref: Object.freeze({ kind: "patch-proposal" as const, id: "proposal:abc1", revision: 1 }),
        status: "held",
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-stage-eight") {
      const input = Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "staged-patch-v1",
        proposalRef: PROPOSAL_REF,
        snapshotRef: SNAPSHOT_REF,
        baseFingerprint: BASE_FINGERPRINT,
        nextFingerprint: NEXT_FINGERPRINT,
        nextLogicalSize: 0,
        status: "staged",
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-swap-twelve") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "checkpoint-1",
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root.workspace", revision: 1 }),
        pathRef: Object.freeze({ kind: "opaque-path" as const, id: "path-1", revision: 1 }),
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: BASE_FINGERPRINT,
        idempotencyKey: "scan-1",
        leaseRef: Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 }),
        mode: "workspace_write",
        expectedCapabilityDigest: NEXT_FINGERPRINT,
        proposalRef: PROPOSAL_REF,
        writeIdempotencyKey: "write-1",
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-wrong-kind") {
      const input = legalWritten({
        proposalRef: Object.freeze({ kind: "operation", id: "proposal:abc1", revision: 1 }),
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-snapshot-id-not-prefix") {
      const input = legalWritten({
        snapshotRef: Object.freeze({
          kind: "checkpoint-snapshot",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-schema-string") {
      const input = legalWritten({ schemaVersion: "1" });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-revision-not-one") {
      const input = legalWritten({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "proposal:abc1",
          revision: 2,
        }),
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    if (row.operation === "ink-id-not-proposal") {
      const input = legalWritten({
        proposalRef: Object.freeze({
          kind: "patch-proposal",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateHeldTextWriteFactV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateHeldTextWriteFactV1(legalWritten({ status: "held" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ status: "staged" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ rootRef: true }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ baseFingerprint: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ nextFingerprint: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ text: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ bytes: true }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ path: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ lease: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ execute: true }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ writeIdempotencyKey: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ checkpointId: "x" }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ nextLogicalSize: 0 }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ ref: true }))).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1(legalWritten({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(
      validateHeldTextWriteFactV1(
        legalWritten({
          snapshotRef: Object.freeze({
            kind: "operation",
            id: "snapshot:abc1",
            revision: 1,
          }),
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateHeldTextWriteFactV1(
        legalWritten({
          snapshotRef: Object.freeze({
            kind: "checkpoint-snapshot",
            id: "snapshot:abc1",
            revision: 2,
          }),
        }),
      ),
    ).toEqual(INVALID);
    expect(validateHeldTextWriteFactV1([])).toEqual(INVALID);
    const first = validateHeldTextWriteFactV1(legalWritten());
    const second = validateHeldTextWriteFactV1(legalWritten());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    expect(BASE_FINGERPRINT).not.toBe(NEXT_FINGERPRINT);
  });
});
