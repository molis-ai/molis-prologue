import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMemorySnapshotCoreV1 } from "../../../src/memory/core/domain/snapshot-core.js";
import { validateMemorySnapshotRefsV1 } from "../../../src/memory/core/domain/snapshot-refs.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  scopeKind?: string;
  artifactCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-19/memory-snapshot-refs.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/snapshot-refs.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-kind",
  "missing-refs",
  "missing-scope",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_SCOPE = Object.freeze({ kind: "owner" });
const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
  state: "active",
  revision: 1,
  scope: LEGAL_SCOPE,
});
const LEGAL_REFS = Object.freeze({
  ...LEGAL_SNAP,
  artifactRefs: Object.freeze([]),
});

function makeRefs(
  count: number,
): readonly { readonly kind: string; readonly id: string; readonly revision: number }[] {
  return Array.from({ length: count }, (_, index) =>
    Object.freeze({ kind: "artifact", id: `art.${index + 1}`, revision: 1 }),
  );
}

describe("FX-ITEM-19-027 MemorySnapshot artifactRefs envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemorySnapshotRefsV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("MEMORY_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_REFS_INVALID");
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
    expect(result.value.artifactRefs).toHaveLength(row.expected.artifactCount ?? 0);
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "inputFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "createdAt")).toBe(false);
  });

  it("SNAP five-key and REFS six-key envelopes are independently illegal across domains", () => {
    expect(validateMemorySnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateMemorySnapshotRefsV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotCoreV1(LEGAL_REFS)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const result = validateMemorySnapshotRefsV1(LEGAL_REFS);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("mem.1");
    expect(result.value.artifactRefs).toEqual([]);
  });

  it("128 refs are ok and 129 is MEMORY_INVALID_INPUT", () => {
    const atLimit = validateMemorySnapshotRefsV1({
      ...LEGAL_SNAP,
      artifactRefs: makeRefs(128),
    });
    expect(atLimit.status).toBe("ok");
    if (atLimit.status !== "ok") throw new Error("expected ok");
    expect(atLimit.value.artifactRefs).toHaveLength(128);
    expect(
      validateMemorySnapshotRefsV1({
        ...LEGAL_SNAP,
        artifactRefs: makeRefs(129),
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("duplicate artifact id is ok and schemaVersion string 1 is MEMORY_INVALID_INPUT", () => {
    const duplicate = validateMemorySnapshotRefsV1({
      ...LEGAL_SNAP,
      artifactRefs: [
        { kind: "artifact", id: "art.1", revision: 1 },
        { kind: "artifact", id: "art.1", revision: 2 },
      ],
    });
    expect(duplicate.status).toBe("ok");
    if (duplicate.status !== "ok") throw new Error("expected ok");
    expect(duplicate.value.artifactRefs).toHaveLength(2);
    expect(
      validateMemorySnapshotRefsV1({
        ...LEGAL_REFS,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source extracts SNAP and does not invent refs codes", () => {
    expect(SOURCE).toContain("validateMemorySnapshotCoreV1");
    expect(SOURCE).not.toContain("intersectAndPrepareMemoryWriteV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("MEMORY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("MEMORY_REFS_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
