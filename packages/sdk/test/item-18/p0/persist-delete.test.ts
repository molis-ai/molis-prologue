import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCharacterWriteV1 } from "../../../src/character/core/application/get-character.js";
import { persistCharacterWriteV1 } from "../../../src/character/core/application/persist-character.js";
import { persistCharacterDeleteV1 } from "../../../src/character/core/application/persist-delete.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  intentRevision?: number;
  state?: string;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  create: Record<string, unknown>;
  deleteKey: string;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-character-delete";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/persist-delete.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/application/persist-delete.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "delete-persist",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

describe("WO-ITEM-18-003-D persistCharacterDeleteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-character-delete");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: row.input.create,
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "delete",
      delete: {
        characterRef: created.value.characterRef,
        expectedRevision: created.value.persistIntent.revision,
        idempotencyKey: row.input.deleteKey,
      },
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistCharacterDeleteV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.persistIntent.revision).toBe(row.expected.intentRevision);
    expect(result.value.persistIntent.state).toBe("tombstoned");
    expect(result.value.persistIntent.command).toBe("delete");
    expect(result.value.characterRef.revision).toBe(row.expected.intentRevision);
  });

  it("replay writes zero and old exact ref is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:pd:r1",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const firstDelete = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "delete" as const,
      delete: {
        characterRef: created.value.characterRef,
        expectedRevision: 1,
        idempotencyKey: "char:pd:rd",
      },
    };
    const deleted = await persistCharacterDeleteV1(firstDelete);
    expect(deleted.status).toBe("ok");
    if (deleted.status !== "ok") return;
    const commitsAfterDelete = counts.commit;
    const replay = await persistCharacterDeleteV1(firstDelete);
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterDelete);
    expect(replay.value.persistIntent).toEqual(deleted.value.persistIntent);
    expect(
      await getCharacterWriteV1({
        store: wrapped,
        runtimeOwner: OWNER,
        characterRef: created.value.characterRef,
      }),
    ).toEqual({ status: "error", code: "CHARACTER_NOT_FOUND" });
    const current = await getCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      characterRef: deleted.value.characterRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.persistIntent.state).toBe("tombstoned");
  });

  it("source stays in character/application and kernel", () => {
    expect(SOURCE).toContain("persistCharacterDeleteV1");
    expect(SOURCE).toContain("intersectAndPrepareCharacterDeleteV1");
    expect(SOURCE).toContain("CHARACTER_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistCharacterWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
