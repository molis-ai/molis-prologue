import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareMemoryDeleteV1 } from "../../../src/memory/core/domain/delete-cas.js";
import { intersectAndPrepareMemoryWriteV1 } from "../../../src/memory/core/domain/owner-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  replay?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "delete-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/delete-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/delete-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "delete-active",
  "delete-replay",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const MEMORY_REF = Object.freeze({ kind: "memory" as const, id: "m1", revision: 1 });

function runCase(row: FixtureCase): ReturnType<typeof intersectAndPrepareMemoryDeleteV1> {
  if (row.expected.replay !== true) {
    return intersectAndPrepareMemoryDeleteV1(row.input);
  }
  const seed = {
    runtimeOwner: row.input.runtimeOwner,
    command: "delete",
    scope: row.input.scope,
    delete: {
      memoryRef: (row.input.delete as { memoryRef: unknown }).memoryRef,
      expectedRevision: 1,
      idempotencyKey: (row.input.delete as { idempotencyKey: string }).idempotencyKey,
    },
    current: {
      owner: (row.input.current as { owner: unknown }).owner,
      scope: (row.input.current as { scope: unknown }).scope,
      revision: 1,
      state: "active",
    },
  };
  const first = intersectAndPrepareMemoryDeleteV1(seed);
  if (first.status !== "accepted") return first;
  return intersectAndPrepareMemoryDeleteV1({
    ...row.input,
    current: {
      ...(row.input.current as Record<string, unknown>),
      inputFingerprint: first.inputFingerprint,
    },
  });
}

describe("WO-ITEM-19-001-DELETE intersectAndPrepareMemoryDeleteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("delete-cas");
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

  it("revision conflict and same-key fingerprint mismatch", () => {
    const base = {
      runtimeOwner: OWNER,
      command: "delete" as const,
      scope: { kind: "owner" as const },
      delete: {
        memoryRef: MEMORY_REF,
        expectedRevision: 1,
        idempotencyKey: "mem:d:cas",
      },
      current: {
        owner: OWNER,
        scope: { kind: "owner" as const },
        revision: 1,
        state: "active" as const,
      },
    };
    expect(
      intersectAndPrepareMemoryDeleteV1({
        ...base,
        delete: { ...base.delete, expectedRevision: 2 },
      }),
    ).toEqual({ status: "error", code: "MEMORY_REVISION_CONFLICT" });

    const first = intersectAndPrepareMemoryDeleteV1(base);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    expect(
      intersectAndPrepareMemoryDeleteV1({
        ...base,
        delete: {
          memoryRef: { kind: "memory", id: "m2", revision: 1 },
          expectedRevision: 2,
          idempotencyKey: "mem:d:cas",
        },
        current: {
          ...base.current,
          revision: 2,
          state: "tombstoned",
          lastIdempotencyKey: "mem:d:cas",
          inputFingerprint: first.inputFingerprint,
        },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
  });

  it("character owner mismatch is denied", () => {
    expect(
      intersectAndPrepareMemoryDeleteV1({
        runtimeOwner: OWNER,
        command: "delete",
        scope: {
          kind: "character",
          characterRef: { kind: "character", id: "char.1", revision: 1 },
        },
        characterOwner: { appId: "app.1", ownerSubjectId: "other" },
        delete: {
          memoryRef: MEMORY_REF,
          expectedRevision: 1,
          idempotencyKey: "mem:d:ch",
        },
        current: {
          owner: OWNER,
          scope: {
            kind: "character",
            characterRef: { kind: "character", id: "char.1", revision: 1 },
          },
          revision: 1,
          state: "active",
        },
      }),
    ).toEqual({ status: "error", code: "MEMORY_SCOPE_DENIED" });
    expect(
      intersectAndPrepareMemoryWriteV1({
        runtimeOwner: OWNER,
        command: "create",
        scope: { kind: "owner" },
        create: {
          kind: "note",
          content: { kind: "inline", text: "hello" },
          retention: { kind: "keep" },
          idempotencyKey: "mem:d:own",
        },
      }).status,
    ).toBe("accepted");
  });

  it("source stays in memory/domain and does not persist", () => {
    expect(SOURCE).toContain("intersectAndPrepareMemoryDeleteV1");
    expect(SOURCE).toContain("classifyMemoryEntryStateV1");
    expect(SOURCE).toContain("prologue.memory.delete.v1");
    expect(SOURCE).not.toContain("computeMemoryInputFingerprintV1");
    expect(SOURCE).not.toContain("persistMemoryWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
