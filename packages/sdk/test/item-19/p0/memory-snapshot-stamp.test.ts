import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMemorySnapshotRefsV1 } from "../../../src/memory/core/domain/snapshot-refs.js";
import { validateMemorySnapshotStampV1 } from "../../../src/memory/core/domain/snapshot-stamp.js";
import { validateMemorySnapshotTimeV1 } from "../../../src/memory/core/domain/snapshot-time.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  scopeKind?: string;
  createdAt?: string;
  updatedAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-19/memory-snapshot-stamp.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/snapshot-stamp.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-kind",
  "missing-updated",
  "missing-created",
  "empty-updated",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_SCOPE = Object.freeze({ kind: "owner" });
const LEGAL_REFS = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
  state: "active",
  revision: 1,
  scope: LEGAL_SCOPE,
  artifactRefs: Object.freeze([]),
});
const LEGAL_TIME = Object.freeze({
  ...LEGAL_REFS,
  createdAt: "created.1",
});
const LEGAL_STAMP = Object.freeze({
  ...LEGAL_TIME,
  updatedAt: "updated.1",
});

describe("FX-ITEM-19-029 MemorySnapshot updatedAt envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemorySnapshotStampV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("MEMORY_STAMP_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_TIME_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.artifactRefs)).toBe(true);
    expect(Object.isFrozen(result.value.scope)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "scope",
      "artifactRefs",
      "createdAt",
      "updatedAt",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "memory",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.scope).toEqual({ kind: row.expected.scopeKind });
    expect(result.value.artifactRefs).toEqual([]);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "inputFingerprint")).toBe(false);
  });

  it("TIME seven-key, STAMP eight-key, and REFS six-key envelopes are independently illegal across domains", () => {
    expect(validateMemorySnapshotTimeV1(LEGAL_TIME).status).toBe("ok");
    expect(validateMemorySnapshotRefsV1(LEGAL_REFS).status).toBe("ok");
    expect(validateMemorySnapshotStampV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotStampV1(LEGAL_REFS)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotTimeV1(LEGAL_STAMP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const result = validateMemorySnapshotStampV1(LEGAL_STAMP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.updatedAt).toBe("updated.1");
  });

  it("schemaVersion string 1 is MEMORY_INVALID_INPUT", () => {
    expect(
      validateMemorySnapshotStampV1({
        ...LEGAL_STAMP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source extracts TIME and does not invent stamp codes", () => {
    expect(SOURCE).toContain("validateMemorySnapshotTimeV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotRefsV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("MEMORY_STAMP_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
