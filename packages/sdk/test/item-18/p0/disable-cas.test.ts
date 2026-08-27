import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterDeleteV1 } from "../../../src/character/core/domain/delete-cas.js";
import { intersectAndPrepareCharacterDisableV1 } from "../../../src/character/core/domain/disable-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  replay?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "character-disable-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/disable-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/disable-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "disable-active",
  "disable-replay",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const CHARACTER_REF = Object.freeze({ kind: "character" as const, id: "c1", revision: 1 });

function runCase(row: FixtureCase): ReturnType<typeof intersectAndPrepareCharacterDisableV1> {
  if (row.expected.replay !== true) {
    return intersectAndPrepareCharacterDisableV1(row.input);
  }
  const seed = {
    runtimeOwner: row.input.runtimeOwner,
    command: "disable",
    disable: {
      characterRef: (row.input.disable as { characterRef: unknown }).characterRef,
      expectedRevision: 1,
      idempotencyKey: (row.input.disable as { idempotencyKey: string }).idempotencyKey,
    },
    current: {
      owner: (row.input.current as { owner: unknown }).owner,
      revision: 1,
      state: "active",
    },
  };
  const first = intersectAndPrepareCharacterDisableV1(seed);
  if (first.status !== "accepted") return first;
  return intersectAndPrepareCharacterDisableV1({
    ...row.input,
    current: {
      ...(row.input.current as Record<string, unknown>),
      inputFingerprint: first.inputFingerprint,
    },
  });
}

describe("WO-ITEM-18-001-DISABLE intersectAndPrepareCharacterDisableV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("character-disable-cas");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = runCase(row);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(result.revision).toBe(row.expected.revision);
    expect(result.state).toBe("disabled");
    expect(result.persistIntent.state).toBe("disabled");
    expect(result.persistIntent.command).toBe("disable");
    expect(result.persistIntent.revision).toBe(row.expected.revision);
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
  });

  it("stale revision, tombstoned current, and same-key fingerprint mismatch", () => {
    const base = {
      runtimeOwner: OWNER,
      command: "disable" as const,
      disable: {
        characterRef: CHARACTER_REF,
        expectedRevision: 1,
        idempotencyKey: "char:z:cas",
      },
      current: {
        owner: OWNER,
        revision: 1,
        state: "active" as const,
      },
    };
    expect(
      intersectAndPrepareCharacterDisableV1({
        ...base,
        disable: { ...base.disable, expectedRevision: 2 },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
    expect(
      intersectAndPrepareCharacterDisableV1({
        ...base,
        current: { ...base.current, state: "tombstoned" },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });

    const first = intersectAndPrepareCharacterDisableV1(base);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    expect(
      intersectAndPrepareCharacterDisableV1({
        ...base,
        disable: {
          characterRef: { kind: "character", id: "c2", revision: 1 },
          expectedRevision: 2,
          idempotencyKey: "char:z:cas",
        },
        current: {
          ...base.current,
          revision: 2,
          state: "disabled",
          lastIdempotencyKey: "char:z:cas",
          inputFingerprint: first.inputFingerprint,
        },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    expect(
      intersectAndPrepareCharacterDeleteV1({
        runtimeOwner: OWNER,
        command: "delete",
        delete: {
          characterRef: CHARACTER_REF,
          expectedRevision: 1,
          idempotencyKey: "char:d:cas",
        },
        current: {
          owner: OWNER,
          revision: 1,
          state: "active",
        },
      }).status,
    ).toBe("accepted");
  });

  it("source stays in character/domain and kernel", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterDisableV1");
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).toContain("prologue.character.disable.v1");
    expect(SOURCE).not.toContain("persistCharacterWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("policy/");
  });
});
