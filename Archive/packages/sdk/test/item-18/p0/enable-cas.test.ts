import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterDisableV1 } from "../../../src/character/core/domain/disable-cas.js";
import { intersectAndPrepareCharacterEnableV1 } from "../../../src/character/core/domain/enable-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  replay?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "character-enable-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/enable-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/enable-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "enable-disabled",
  "enable-replay",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const CHARACTER_REF = Object.freeze({ kind: "character" as const, id: "c1", revision: 1 });

function runCase(row: FixtureCase): ReturnType<typeof intersectAndPrepareCharacterEnableV1> {
  if (row.expected.replay !== true) {
    return intersectAndPrepareCharacterEnableV1(row.input);
  }
  const seed = {
    runtimeOwner: row.input.runtimeOwner,
    command: "enable",
    enable: {
      characterRef: (row.input.enable as { characterRef: unknown }).characterRef,
      expectedRevision: 2,
      idempotencyKey: (row.input.enable as { idempotencyKey: string }).idempotencyKey,
    },
    current: {
      owner: (row.input.current as { owner: unknown }).owner,
      revision: 2,
      state: "disabled",
    },
  };
  const first = intersectAndPrepareCharacterEnableV1(seed);
  if (first.status !== "accepted") return first;
  return intersectAndPrepareCharacterEnableV1({
    ...row.input,
    current: {
      ...(row.input.current as Record<string, unknown>),
      inputFingerprint: first.inputFingerprint,
    },
  });
}

describe("WO-ITEM-18-001-ENABLE intersectAndPrepareCharacterEnableV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("character-enable-cas");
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
    expect(result.state).toBe("active");
    expect(result.persistIntent.state).toBe("active");
    expect(result.persistIntent.command).toBe("enable");
    expect(result.persistIntent.revision).toBe(row.expected.revision);
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
  });

  it("stale revision, tombstoned current, active current, and same-key fingerprint mismatch", () => {
    const base = {
      runtimeOwner: OWNER,
      command: "enable" as const,
      enable: {
        characterRef: CHARACTER_REF,
        expectedRevision: 2,
        idempotencyKey: "char:e:cas",
      },
      current: {
        owner: OWNER,
        revision: 2,
        state: "disabled" as const,
      },
    };
    expect(
      intersectAndPrepareCharacterEnableV1({
        ...base,
        enable: { ...base.enable, expectedRevision: 3 },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
    expect(
      intersectAndPrepareCharacterEnableV1({
        ...base,
        current: { ...base.current, state: "tombstoned" },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
    expect(
      intersectAndPrepareCharacterEnableV1({
        ...base,
        enable: { ...base.enable, expectedRevision: 1 },
        current: { ...base.current, revision: 1, state: "active" },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });

    const first = intersectAndPrepareCharacterEnableV1(base);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    expect(
      intersectAndPrepareCharacterEnableV1({
        ...base,
        enable: {
          characterRef: { kind: "character", id: "c2", revision: 1 },
          expectedRevision: 3,
          idempotencyKey: "char:e:cas",
        },
        current: {
          ...base.current,
          revision: 3,
          state: "active",
          lastIdempotencyKey: "char:e:cas",
          inputFingerprint: first.inputFingerprint,
        },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    expect(
      intersectAndPrepareCharacterDisableV1({
        runtimeOwner: OWNER,
        command: "disable",
        disable: {
          characterRef: CHARACTER_REF,
          expectedRevision: 1,
          idempotencyKey: "char:z:cas",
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
    expect(SOURCE).toContain("intersectAndPrepareCharacterEnableV1");
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).toContain("prologue.character.enable.v1");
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
