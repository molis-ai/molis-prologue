import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryEntryStateV1 } from "../../../src/memory/core/domain/entry-state.js";
import { validateMemoryScopeV1 } from "../../../src/memory/core/domain/scope.js";
import { validateMemorySnapshotCoreV1 } from "../../../src/memory/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  scopeKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/memory-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/snapshot-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-kind",
  "missing-scope",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_STATE = Object.freeze({ state: "active" });
const LEGAL_SCOPE = Object.freeze({ kind: "owner" });
const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
  state: "active",
  revision: 1,
  scope: LEGAL_SCOPE,
});

describe("FX-ITEM-19-026 MemorySnapshot core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemorySnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("MEMORY_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.scope)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "scope",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "artifactRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "inputFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "createdAt")).toBe(false);
  });

  it("001-E one-key and 001-J owner-scope envelopes are independently illegal here", () => {
    expect(classifyMemoryEntryStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateMemoryScopeV1(LEGAL_SCOPE).status).toBe("ok");
    expect(validateMemorySnapshotCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotCoreV1(LEGAL_SCOPE)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryEntryStateV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemoryScopeV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const result = validateMemorySnapshotCoreV1(LEGAL_SNAP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("mem.1");
    expect(result.value.scope).toEqual({ kind: "owner" });
  });

  it("revision=-0 is MEMORY_INVALID_INPUT", () => {
    expect(
      validateMemorySnapshotCoreV1({
        ...LEGAL_SNAP,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("revision=2 with ref.revision=1 is ok and schemaVersion string 1 is MEMORY_INVALID_INPUT", () => {
    const unequal = validateMemorySnapshotCoreV1({
      ...LEGAL_SNAP,
      revision: 2,
    });
    expect(unequal.status).toBe("ok");
    if (unequal.status !== "ok") throw new Error("expected ok");
    expect(unequal.value.revision).toBe(2);
    expect(unequal.value.ref.revision).toBe(1);
    expect(
      validateMemorySnapshotCoreV1({
        ...LEGAL_SNAP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source extracts 001-E and 001-J and does not invent snapshot codes", () => {
    expect(SOURCE).toContain("classifyMemoryEntryStateV1");
    expect(SOURCE).toContain("validateMemoryScopeV1");
    expect(SOURCE).not.toContain("intersectAndPrepareMemoryWriteV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("MEMORY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
