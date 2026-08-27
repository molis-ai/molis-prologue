import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMemoryScopeV1 } from "../../../src/memory/core/domain/scope.js";

type ExactRefShape = Readonly<{
  kind: string;
  id: string;
  revision: number;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  characterRef?: ExactRefShape;
  sessionRef?: ExactRefShape;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "scope";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/scope.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(new URL("../../../src/memory/core/domain/scope.ts", import.meta.url), "utf8");

const REQUIRED_IDS = Object.freeze([
  "owner",
  "app",
  "character",
  "session",
  "character-missing-ref",
  "owner-extra-characterRef",
  "character-session-ref",
  "revision-0",
  "extra-key-ownerFingerprint",
  "unknown-kind",
]);

function expectedValue(row: FixtureCase): Record<string, unknown> {
  if (row.expected.kind === "character") {
    return { kind: "character", characterRef: row.expected.characterRef };
  }
  if (row.expected.kind === "session") {
    return { kind: "session", sessionRef: row.expected.sessionRef };
  }
  return { kind: row.expected.kind };
}

describe("WO-ITEM-19-001-J validateMemoryScopeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("scope");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemoryScopeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedValue(row),
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    if (result.value.kind === "owner" || result.value.kind === "app") {
      expect(Object.keys(result.value)).toEqual(["kind"]);
      return;
    }
    if (result.value.kind === "character") {
      expect(Object.keys(result.value)).toEqual(["kind", "characterRef"]);
      expect(Object.keys(result.value.characterRef)).toEqual(["kind", "id", "revision"]);
      expect(Object.isFrozen(result.value.characterRef)).toBe(true);
      return;
    }
    expect(Object.keys(result.value)).toEqual(["kind", "sessionRef"]);
    expect(Object.keys(result.value.sessionRef)).toEqual(["kind", "id", "revision"]);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
  });

  it("rejects -0 revision, empty object, and forbidden latest", () => {
    expect(
      validateMemoryScopeV1({
        kind: "character",
        characterRef: { kind: "character", id: "char.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(validateMemoryScopeV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemoryScopeV1({ kind: "app", latest: true })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateMemoryScopeV1");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("MEMORY_SCOPE_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SCOPE_DENIED");
    expect(SOURCE).not.toContain("MEMORY_CONTENT_TOO_LARGE");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("exact-ref");
    expect(SOURCE).not.toContain("memory-scope");
    expect(SOURCE).not.toContain("scenario-pack");
    expect(SOURCE).not.toContain("export-include-content");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
