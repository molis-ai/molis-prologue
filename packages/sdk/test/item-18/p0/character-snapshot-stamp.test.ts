import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCharacterSnapshotBindV1 } from "../../../src/character/core/domain/snapshot-bind.js";
import { validateCharacterSnapshotStampV1 } from "../../../src/character/core/domain/snapshot-stamp.js";
import { validateCharacterSnapshotTimeV1 } from "../../../src/character/core/domain/snapshot-time.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  name?: string;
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
  fixtureId: "FX-ITEM-18-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-18/character-snapshot-stamp.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/snapshot-stamp.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "missing-updated",
  "missing-created",
  "empty-updated",
  "missing-skills",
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

const LEGAL_STAMP = Object.freeze({
  ...LEGAL_TIME,
  updatedAt: "updated.1",
});

describe("FX-ITEM-18-032 CharacterSnapshot updatedAt envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterSnapshotStampV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_STAMP_INVALID");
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
      "updatedAt",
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
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "integrityFingerprint")).toBe(false);
  });

  it("TIME nine-key, STAMP ten-key, and BIND eight-key envelopes are independently illegal across domains", () => {
    expect(validateCharacterSnapshotTimeV1(LEGAL_TIME).status).toBe("ok");
    expect(validateCharacterSnapshotBindV1(LEGAL_BIND).status).toBe("ok");
    expect(validateCharacterSnapshotStampV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotStampV1(LEGAL_BIND)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotTimeV1(LEGAL_STAMP)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    const result = validateCharacterSnapshotStampV1(LEGAL_STAMP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.updatedAt).toBe("updated.1");
  });

  it("schemaVersion string 1 is CHARACTER_INPUT_INVALID", () => {
    expect(
      validateCharacterSnapshotStampV1({
        ...LEGAL_STAMP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source extracts TIME and does not invent stamp codes", () => {
    expect(SOURCE).toContain("validateCharacterSnapshotTimeV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotBindV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotCoreV1");
    expect(SOURCE).not.toContain("CHARACTER_STAMP_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
