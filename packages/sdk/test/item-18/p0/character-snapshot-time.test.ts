import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCharacterSnapshotBindV1 } from "../../../src/character/core/domain/snapshot-bind.js";
import { validateCharacterSnapshotTimeV1 } from "../../../src/character/core/domain/snapshot-time.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  name?: string;
  createdAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-18/character-snapshot-time.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/snapshot-time.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-updated",
  "missing-time",
  "missing-skills",
  "empty-time",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_BIND = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "character", id: "char.1", revision: 1 }),
  state: "active",
  revision: 1,
  metadata: Object.freeze({ name: "Ada" }),
  skillRefs: Object.freeze([]),
  toolRefs: Object.freeze([]),
  mcpServerRefs: Object.freeze([]),
});

const LEGAL_TIME = Object.freeze({
  ...LEGAL_BIND,
  createdAt: "created.1",
});

describe("FX-ITEM-18-031 CharacterSnapshot createdAt envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterSnapshotTimeV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_TIME_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_SNAPSHOT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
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
      "createdAt",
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
    expect(result.value.skillRefs).toEqual([]);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "integrityFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "updatedAt")).toBe(false);
  });

  it("BIND eight-key and TIME nine-key envelopes are independently illegal across domains", () => {
    expect(validateCharacterSnapshotBindV1(LEGAL_BIND).status).toBe("ok");
    expect(validateCharacterSnapshotTimeV1(LEGAL_BIND)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotBindV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    const result = validateCharacterSnapshotTimeV1(LEGAL_TIME);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.createdAt).toBe("created.1");
  });

  it("schemaVersion string 1 is CHARACTER_INPUT_INVALID", () => {
    expect(
      validateCharacterSnapshotTimeV1({
        ...LEGAL_TIME,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source extracts BIND and does not invent time codes", () => {
    expect(SOURCE).toContain("validateCharacterSnapshotBindV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotCoreV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterBindingWriteV1");
    expect(SOURCE).not.toContain("CHARACTER_TIME_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
