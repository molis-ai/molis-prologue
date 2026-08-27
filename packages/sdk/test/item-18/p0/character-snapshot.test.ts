import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyCharacterStateV1 } from "../../../src/character/core/domain/character-state.js";
import { validateCharacterSnapshotCoreV1 } from "../../../src/character/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  name?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/character-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/snapshot-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-skills",
  "missing-metadata",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_STATE = Object.freeze({ state: "active" });

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "character", id: "char.1", revision: 1 }),
  state: "active",
  revision: 1,
  metadata: Object.freeze({ name: "Ada" }),
});

describe("FX-ITEM-18-029 CharacterSnapshot core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterSnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_SNAPSHOT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.metadata)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "metadata",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "character",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.metadata).toEqual({ name: row.expected.name });
    expect(Object.prototype.hasOwnProperty.call(result.value, "integrityFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "skillRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "createdAt")).toBe(false);
  });

  it("001-B one-key envelope is independently illegal here", () => {
    expect(classifyCharacterStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateCharacterSnapshotCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(classifyCharacterStateV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    const result = validateCharacterSnapshotCoreV1(LEGAL_SNAP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("char.1");
    expect(result.value.metadata.name).toBe("Ada");
  });

  it("revision=-0 is CHARACTER_INPUT_INVALID and empty name is ok", () => {
    expect(
      validateCharacterSnapshotCoreV1({
        ...LEGAL_SNAP,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
    const emptyName = validateCharacterSnapshotCoreV1({
      ...LEGAL_SNAP,
      metadata: { name: "" },
    });
    expect(emptyName.status).toBe("ok");
    if (emptyName.status !== "ok") throw new Error("expected ok");
    expect(emptyName.value.metadata.name).toBe("");
  });

  it("revision=2 with ref.revision=1 is ok and schemaVersion string 1 is CHARACTER_INPUT_INVALID", () => {
    const unequal = validateCharacterSnapshotCoreV1({
      ...LEGAL_SNAP,
      revision: 2,
    });
    expect(unequal.status).toBe("ok");
    if (unequal.status !== "ok") throw new Error("expected ok");
    expect(unequal.value.revision).toBe(2);
    expect(unequal.value.ref.revision).toBe(1);
    expect(
      validateCharacterSnapshotCoreV1({
        ...LEGAL_SNAP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("nested metadata.role is CHARACTER_INPUT_INVALID", () => {
    expect(
      validateCharacterSnapshotCoreV1({
        ...LEGAL_SNAP,
        metadata: { name: "Ada", role: "guide" },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source extracts 001-B and does not invent snapshot codes", () => {
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterOwnerWriteV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterBindingWriteV1");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("agent/domain");
    expect(SOURCE).not.toContain("hooks/domain");
  });
});
