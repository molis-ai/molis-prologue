import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCharacterWriteV1 } from "../../../src/character/core/application/get-character.js";
import { listCharacterWriteV1 } from "../../../src/character/core/application/list-character.js";
import { persistCharacterWriteV1 } from "../../../src/character/core/application/persist-character.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  itemCount?: number;
  listCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  limit: number;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "list-character";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/list-character.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/application/list-character.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty",
  "invalid-limit",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { list: number },
) {
  return {
    get: store.get.bind(store),
    async list(request: Parameters<typeof store.list>[0]) {
      counts.list += 1;
      return store.list(request);
    },
    commit: store.commit.bind(store),
  };
}

function listInput(
  store: unknown,
  row: CaseInput,
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    limit: row.limit,
  };
  if (row.extra === true) envelope.states = ["active"];
  return envelope;
}

async function persistGuide(store: unknown, name: string, key: string) {
  const created = await persistCharacterWriteV1({
    store,
    runtimeOwner: OWNER,
    command: "create",
    create: {
      name,
      skillRefs: [],
      toolRefs: [],
      mcpServerRefs: [],
      idempotencyKey: key,
    },
  });
  expect(created.status).toBe("ok");
  return created;
}

describe("WO-ITEM-18-003-C listCharacterWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("list-character");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { list: 0 };
    const wrapped = wrapStore(store, counts);
    const result = await listCharacterWriteV1(listInput(wrapped, row.input));
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.listCalls !== undefined) {
        expect(counts.list).toBe(row.expected.listCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.items).toHaveLength(row.expected.itemCount ?? 0);
    expect(result.value.nextCursor).toBeUndefined();
  });

  it("lists two persisted entries then pages by host cursor", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { list: 0 });
    const first = await persistGuide(wrapped, "Alpha", "char:l:1");
    const second = await persistGuide(wrapped, "Beta", "char:l:2");
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;

    const pageOne = await listCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      limit: 1,
    });
    expect(pageOne.status).toBe("ok");
    if (pageOne.status !== "ok") return;
    expect(pageOne.value.items).toHaveLength(1);
    expect(typeof pageOne.value.nextCursor).toBe("string");

    const pageTwo = await listCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      limit: 1,
      cursor: pageOne.value.nextCursor,
    });
    expect(pageTwo.status).toBe("ok");
    if (pageTwo.status !== "ok") return;
    expect(pageTwo.value.items).toHaveLength(1);
    expect(pageTwo.value.nextCursor).toBeUndefined();

    const ids = [
      pageOne.value.items[0]?.characterRef.id,
      pageTwo.value.items[0]?.characterRef.id,
    ];
    expect(new Set(ids)).toEqual(new Set([
      first.value.characterRef.id,
      second.value.characterRef.id,
    ]));

    const replay = await listCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      limit: 1,
      cursor: pageOne.value.nextCursor,
    });
    expect(replay).toEqual({ status: "error", code: "CHARACTER_CURSOR_INVALID" });

    const current = await getCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      characterRef: first.value.characterRef,
    });
    expect(current.status).toBe("ok");
  });

  it("source stays in character/application and kernel", () => {
    expect(SOURCE).toContain("listCharacterWriteV1");
    expect(SOURCE).toContain("validateCharacterListLimitV1");
    expect(SOURCE).toContain("prologue.character.list.v1");
    expect(SOURCE).toContain("CHARACTER_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistCharacterWriteV1");
    expect(SOURCE).not.toContain("getCharacterWriteV1");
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
