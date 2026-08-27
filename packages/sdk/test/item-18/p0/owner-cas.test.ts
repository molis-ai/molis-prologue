import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyCharacterStateV1 } from "../../../src/character/core/domain/character-state.js";
import { classifyExecutionProfilePresetV1 } from "../../../src/character/core/domain/execution-profile-preset.js";
import { intersectAndPrepareCharacterWriteV1 } from "../../../src/character/core/domain/owner-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "character-owner-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/owner-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/owner-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "create-owner",
  "update-success",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });

describe("WO-ITEM-18-001-OWNER intersectAndPrepareCharacterWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("character-owner-cas");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectAndPrepareCharacterWriteV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(result.revision).toBe(row.expected.revision);
    expect(result.state).toBe("active");
    expect(result.persistIntent.state).toBe("active");
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
  });

  it("stale revision and same-key fingerprint mismatch", () => {
    const update = {
      runtimeOwner: OWNER,
      command: "update" as const,
      update: {
        characterRef: { kind: "character" as const, id: "c1", revision: 1 },
        expectedRevision: 1,
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:u:cas",
      },
      current: {
        owner: OWNER,
        revision: 1,
        state: "active" as const,
      },
    };
    expect(
      intersectAndPrepareCharacterWriteV1({
        ...update,
        update: { ...update.update, expectedRevision: 2 },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
    const first = intersectAndPrepareCharacterWriteV1(update);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    expect(
      intersectAndPrepareCharacterWriteV1({
        ...update,
        update: { ...update.update, name: "Other" },
        current: {
          ...update.current,
          lastIdempotencyKey: "char:u:cas",
          inputFingerprint: first.inputFingerprint,
        },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    expect(classifyCharacterStateV1({ state: "active" }).status).toBe("ok");
    expect(classifyExecutionProfilePresetV1({ preset: "default" }).status).toBe("ok");
  });

  it("source stays in character/domain and kernel", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterWriteV1");
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).toContain("prologue.character.input.v1");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
  });
});
