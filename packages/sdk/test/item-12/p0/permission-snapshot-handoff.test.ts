import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateVerifiedPermissionSnapshotV1 } from "../../../src/policy/core/domain/permission-snapshot-handoff.js";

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
  fixtureId: "FX-ITEM-12-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-handoff.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/permission-snapshot-handoff.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "extra-value",
  "extra-candidate",
  "extra-current",
  "hash-mismatch",
  "digest-not-sha256",
  "hash-root-two-key",
  "revision-not-one",
]);
const DIGEST = `sha256:${"ab".repeat(32)}` as const;
const OTHER_DIGEST = `sha256:${"cd".repeat(32)}` as const;
const NON_SHA = `md5:${"ab".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "SNAPSHOT_INVALID" });

function legalMin() {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    ref: Object.freeze({
      kind: "permission-snapshot" as const,
      id: DIGEST,
      revision: 1,
    }),
    hash: DIGEST,
  });
}

describe("WO-ITEM-12-009-HAND validateVerifiedPermissionSnapshotV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateVerifiedPermissionSnapshotV1");
    expect(SOURCE).toContain("permission-snapshot-v1");
    expect(SOURCE).not.toContain("computePermissionSnapshotContentHashV1");
    expect(SOURCE).not.toContain("compilePermissionSnapshotPersistIntentV1");
    expect(SOURCE).not.toContain("readPermissionSnapshotExactRefV1");
    expect(SOURCE).not.toContain("validatePermissionSnapshotV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("revalidate");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("attach");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "handoff-legal") {
      const result = validateVerifiedPermissionSnapshotV1(legalMin());
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(Object.keys(result)).toEqual(["status", "value"]);
      expect(Object.keys(result.value)).toEqual(["schemaVersion", "snapshotVersion", "ref", "hash"]);
      expect(result.value.schemaVersion).toBe(1);
      expect(result.value.snapshotVersion).toBe("permission-snapshot-v1");
      expect(result.value.hash).toBe(DIGEST);
      expect(result.value.hash).toBe(result.value.ref.id);
      expect(result.value.ref).toEqual({
        kind: "permission-snapshot",
        id: DIGEST,
        revision: 1,
      });
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.ref)).toBe(true);
      return;
    }
    if (row.operation === "handoff-missing-snapshot-version") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        ref: legalMin().ref,
        hash: DIGEST,
      }));
      expect(result).toEqual(INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    if (row.operation === "handoff-extra-value") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        ...legalMin(),
        value: Object.freeze({}),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-extra-candidate") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        ...legalMin(),
        candidateRef: legalMin().ref,
        contentHash: DIGEST,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-extra-current") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        ...legalMin(),
        contextRef: Object.freeze({ kind: "run-context", id: "ctx-1", revision: 1 }),
        current: true,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-hash-mismatch") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        ...legalMin(),
        hash: OTHER_DIGEST,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-digest-not-sha256") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: Object.freeze({
          kind: "permission-snapshot",
          id: NON_SHA,
          revision: 1,
        }),
        hash: NON_SHA,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-hash-root") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        value: Object.freeze({}),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "handoff-revision-not-one") {
      const result = validateVerifiedPermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: Object.freeze({
          kind: "permission-snapshot",
          id: DIGEST,
          revision: 2,
        }),
        hash: DIGEST,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover schemaVersion pins and repeats the same input", () => {
    expect(validateVerifiedPermissionSnapshotV1(Object.freeze({
      ...legalMin(),
      schemaVersion: "1",
    }))).toEqual(INVALID);
    expect(validateVerifiedPermissionSnapshotV1(Object.freeze({
      ...legalMin(),
      schemaVersion: -0,
    }))).toEqual(INVALID);
    expect(validateVerifiedPermissionSnapshotV1(Object.freeze({
      ...legalMin(),
      issue: true,
    }))).toEqual(INVALID);
    const first = validateVerifiedPermissionSnapshotV1(legalMin());
    const second = validateVerifiedPermissionSnapshotV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
