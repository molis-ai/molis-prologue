import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionPersistenceV1 } from "../../src/session/domain/session-persistence.js";

type Expected = Readonly<{
  status: "ok" | "error";
  persistence?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "session-persistence";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/session-persistence.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-persistence.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["ephemeral", "encrypted", "unknown-literal", "extra-key"]);

describe("WO-ITEM-04-001-C classifySessionPersistenceV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("session-persistence");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySessionPersistenceV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { persistence: row.expected.persistence },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["persistence"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, memory literal, and forbidden state extra-key", () => {
    expect(classifySessionPersistenceV1({})).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionPersistenceV1({ persistence: "" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionPersistenceV1({ persistence: "memory" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionPersistenceV1({ persistence: "encrypted-at-rest" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(
      classifySessionPersistenceV1({
        persistence: "ephemeral",
        state: "active",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySessionPersistenceV1");
    expect(SOURCE).toContain("ephemeral");
    expect(SOURCE).toContain("encrypted");
    expect(SOURCE).toContain("SESSION_INVALID");
    expect(SOURCE).not.toContain("SESSION_PERSISTENCE_INVALID");
    expect(SOURCE).not.toContain("session.ts");
    expect(SOURCE).not.toContain("SecureContent");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
