import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCharacterSnapshotBindV1 } from "../../../src/character/core/domain/snapshot-bind.js";
import { validateCharacterSnapshotCoreV1 } from "../../../src/character/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  name?: string;
  skillCount?: number;
  toolCount?: number;
  mcpCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-18/character-snapshot-bind.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/snapshot-bind.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-time",
  "missing-skills",
  "missing-tools",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "character", id: "char.1", revision: 1 }),
  state: "active",
  revision: 1,
  metadata: Object.freeze({ name: "Ada" }),
});

const LEGAL_BIND = Object.freeze({
  ...LEGAL_SNAP,
  skillRefs: Object.freeze([]),
  toolRefs: Object.freeze([]),
  mcpServerRefs: Object.freeze([]),
});

function makeRefs(
  kind: string,
  count: number,
): readonly { readonly kind: string; readonly id: string; readonly revision: number }[] {
  return Array.from({ length: count }, (_, index) =>
    Object.freeze({ kind, id: `${kind}.${index + 1}`, revision: 1 }),
  );
}

describe("FX-ITEM-18-030 CharacterSnapshot bind envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterSnapshotBindV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_BIND_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.skillRefs)).toBe(true);
    expect(Object.isFrozen(result.value.toolRefs)).toBe(true);
    expect(Object.isFrozen(result.value.mcpServerRefs)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "metadata",
      "skillRefs",
      "toolRefs",
      "mcpServerRefs",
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
    expect(result.value.skillRefs).toHaveLength(row.expected.skillCount ?? 0);
    expect(result.value.toolRefs).toHaveLength(row.expected.toolCount ?? 0);
    expect(result.value.mcpServerRefs).toHaveLength(row.expected.mcpCount ?? 0);
    expect(Object.prototype.hasOwnProperty.call(result.value, "integrityFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "createdAt")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "promptRef")).toBe(false);
  });

  it("SNAP five-key and BIND eight-key envelopes are independently illegal across domains", () => {
    expect(validateCharacterSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateCharacterSnapshotBindV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotCoreV1(LEGAL_BIND)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    const result = validateCharacterSnapshotBindV1(LEGAL_BIND);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("char.1");
    expect(result.value.skillRefs).toEqual([]);
  });

  it("missing mcpServerRefs does not fall back to SNAP", () => {
    expect(
      validateCharacterSnapshotBindV1({
        ...LEGAL_SNAP,
        skillRefs: [],
        toolRefs: [],
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("128 refs are ok and 129 is CHARACTER_INPUT_INVALID", () => {
    const atLimit = validateCharacterSnapshotBindV1({
      ...LEGAL_SNAP,
      skillRefs: makeRefs("skill", 128),
      toolRefs: [],
      mcpServerRefs: [],
    });
    expect(atLimit.status).toBe("ok");
    if (atLimit.status !== "ok") throw new Error("expected ok");
    expect(atLimit.value.skillRefs).toHaveLength(128);
    expect(
      validateCharacterSnapshotBindV1({
        ...LEGAL_SNAP,
        skillRefs: makeRefs("skill", 129),
        toolRefs: [],
        mcpServerRefs: [],
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("duplicate skill id is ok and schemaVersion string 1 is CHARACTER_INPUT_INVALID", () => {
    const duplicate = validateCharacterSnapshotBindV1({
      ...LEGAL_SNAP,
      skillRefs: [
        { kind: "skill", id: "skill.1", revision: 1 },
        { kind: "skill", id: "skill.1", revision: 2 },
      ],
      toolRefs: [],
      mcpServerRefs: [],
    });
    expect(duplicate.status).toBe("ok");
    if (duplicate.status !== "ok") throw new Error("expected ok");
    expect(duplicate.value.skillRefs).toHaveLength(2);
    expect(
      validateCharacterSnapshotBindV1({
        ...LEGAL_BIND,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source extracts SNAP and does not invent bind codes", () => {
    expect(SOURCE).toContain("validateCharacterSnapshotCoreV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterBindingWriteV1");
    expect(SOURCE).not.toContain("classifyCharacterBindingAvailabilityV1");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_BIND_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
