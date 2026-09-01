import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCharacterWriteV1 } from "../../../src/character/core/application/get-character.js";
import { persistCharacterWriteV1 } from "../../../src/character/core/application/persist-character.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  intentRevision?: number;
  getCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "create" | "none";
  create?: Record<string, unknown>;
  characterRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-character";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/get-character.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/application/get-character.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-after-create",
  "missing",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;
const MISSING_REF = Object.freeze({
  kind: "character" as const,
  id: "c0000000000000000000000000000000000000000000000000000000000000000",
  revision: 1,
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { get: number; commit: number },
) {
  return {
    list: store.list.bind(store),
    async get(request: Parameters<typeof store.get>[0]) {
      counts.get += 1;
      return store.get(request);
    },
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

async function seedCreate(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistCharacterWriteV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "create" || row.create === undefined) return undefined;
  const created = await persistCharacterWriteV1({
    store,
    runtimeOwner: OWNER,
    command: "create",
    create: row.create,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

function getInput(
  store: unknown,
  row: CaseInput,
  seeded?: { characterRef: { kind: "character"; id: string; revision: number } },
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    characterRef: row.characterRef ?? seeded?.characterRef ?? MISSING_REF,
  };
  if (row.extra === true) envelope.latest = true;
  return envelope;
}

describe("WO-ITEM-18-003-B getCharacterWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-character");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedCreate(wrapped, row.input);
    const getCountAfterSeed = counts.get;
    const result = await getCharacterWriteV1(getInput(wrapped, row.input, seeded));
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.getCalls !== undefined) {
        expect(counts.get - getCountAfterSeed).toBe(row.expected.getCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || seeded === undefined) return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.persistIntent.revision).toBe(row.expected.intentRevision);
    expect(result.value.characterRef).toEqual(seeded.characterRef);
    expect(result.value.persistIntent).toEqual(seeded.persistIntent);
  });

  it("stale revision after update is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:g:upd",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const updated = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "update",
      update: {
        characterRef: created.value.characterRef,
        expectedRevision: 1,
        name: "Guide",
        role: "helper",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:g:upd2",
      },
    });
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    const stale = await getCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      characterRef: created.value.characterRef,
    });
    expect(stale).toEqual({ status: "error", code: "CHARACTER_NOT_FOUND" });
    const current = await getCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      characterRef: updated.value.characterRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.persistIntent).toEqual(updated.value.persistIntent);
    expect(current.value.storeRevision).toBe(2);
  });

  it("other runtime owner cannot observe the row", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:g:own",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const result = await getCharacterWriteV1({
      store: wrapped,
      runtimeOwner: { appId: "app.1", ownerSubjectId: "other" },
      characterRef: created.value.characterRef,
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_NOT_FOUND" });
  });

  it("source stays in character/application and kernel", () => {
    expect(SOURCE).toContain("getCharacterWriteV1");
    expect(SOURCE).toContain("CHARACTER_ENTRY_STORE_CODEC");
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
