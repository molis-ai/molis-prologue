import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterDeleteV1 } from "../../../src/character/core/domain/delete-cas.js";
import { intersectAndPrepareCharacterWriteV1 } from "../../../src/character/core/domain/owner-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  replay?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "character-delete-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/delete-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/delete-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "delete-active",
  "delete-replay",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const CHARACTER_REF = Object.freeze({ kind: "character" as const, id: "c1", revision: 1 });

function runCase(row: FixtureCase): ReturnType<typeof intersectAndPrepareCharacterDeleteV1> {
  if (row.expected.replay !== true) {
    return intersectAndPrepareCharacterDeleteV1(row.input);
  }
  const seed = {
    runtimeOwner: row.input.runtimeOwner,
    command: "delete",
    delete: {
      characterRef: (row.input.delete as { characterRef: unknown }).characterRef,
      expectedRevision: 1,
      idempotencyKey: (row.input.delete as { idempotencyKey: string }).idempotencyKey,
    },
    current: {
      owner: (row.input.current as { owner: unknown }).owner,
      revision: 1,
      state: "active",
    },
  };
  const first = intersectAndPrepareCharacterDeleteV1(seed);
  if (first.status !== "accepted") return first;
  return intersectAndPrepareCharacterDeleteV1({
    ...row.input,
    current: {
      ...(row.input.current as Record<string, unknown>),
      inputFingerprint: first.inputFingerprint,
    },
  });
}

describe("WO-ITEM-18-001-DELETE intersectAndPrepareCharacterDeleteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("character-delete-cas");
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
    expect(result.state).toBe("tombstoned");
    expect(result.persistIntent.state).toBe("tombstoned");
    expect(result.persistIntent.command).toBe("delete");
    expect(result.persistIntent.revision).toBe(row.expected.revision);
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
  });

  it("stale revision, tombstoned current, and same-key fingerprint mismatch", () => {
    const base = {
      runtimeOwner: OWNER,
      command: "delete" as const,
      delete: {
        characterRef: CHARACTER_REF,
        expectedRevision: 1,
        idempotencyKey: "char:d:cas",
      },
      current: {
        owner: OWNER,
        revision: 1,
        state: "active" as const,
      },
    };
    expect(
      intersectAndPrepareCharacterDeleteV1({
        ...base,
        delete: { ...base.delete, expectedRevision: 2 },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
    expect(
      intersectAndPrepareCharacterDeleteV1({
        ...base,
        current: { ...base.current, state: "disabled" },
      }),
    ).toMatchObject({ status: "accepted", state: "tombstoned", revision: 2 });

    const first = intersectAndPrepareCharacterDeleteV1(base);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    expect(
      intersectAndPrepareCharacterDeleteV1({
        ...base,
        delete: {
          characterRef: { kind: "character", id: "c2", revision: 1 },
          expectedRevision: 2,
          idempotencyKey: "char:d:cas",
        },
        current: {
          ...base.current,
          revision: 2,
          state: "tombstoned",
          lastIdempotencyKey: "char:d:cas",
          inputFingerprint: first.inputFingerprint,
        },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    expect(
      intersectAndPrepareCharacterWriteV1({
        runtimeOwner: OWNER,
        command: "create",
        create: {
          name: "Guide",
          skillRefs: [],
          toolRefs: [],
          mcpServerRefs: [],
          idempotencyKey: "char:d:own",
        },
      }).status,
    ).toBe("accepted");
  });

  it("source stays in character/domain and kernel", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterDeleteV1");
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).toContain("prologue.character.delete.v1");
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
