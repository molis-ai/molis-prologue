import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getMemoryWriteV1 } from "../../../src/memory/core/application/get-memory.js";
import { persistMemoryDeleteV1 } from "../../../src/memory/core/application/persist-delete.js";
import { persistMemoryWriteV1 } from "../../../src/memory/core/application/persist-memory.js";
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
  operation: "persist-delete";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/persist-delete.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/application/persist-delete.ts", import.meta.url),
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

describe("WO-ITEM-19-003-D persistMemoryDeleteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-delete");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      scope: { kind: "owner" },
      create: row.input.create,
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "delete",
      scope: { kind: "owner" },
      delete: {
        memoryRef: created.value.memoryRef,
        expectedRevision: created.value.persistIntent.revision,
        idempotencyKey: row.input.deleteKey,
      },
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistMemoryDeleteV1(payload);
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
    expect(result.value.memoryRef.revision).toBe(row.expected.intentRevision);
  });

  it("replay writes zero and old exact ref is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      scope: { kind: "owner" },
      create: {
        kind: "note",
        content: { kind: "inline", text: "hello" },
        retention: { kind: "keep" },
        idempotencyKey: "mem:pd:r1",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const firstDelete = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "delete" as const,
      scope: { kind: "owner" as const },
      delete: {
        memoryRef: created.value.memoryRef,
        expectedRevision: 1,
        idempotencyKey: "mem:pd:rd",
      },
    };
    const deleted = await persistMemoryDeleteV1(firstDelete);
    expect(deleted.status).toBe("ok");
    if (deleted.status !== "ok") return;
    const commitsAfterDelete = counts.commit;
    const replay = await persistMemoryDeleteV1(firstDelete);
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterDelete);
    expect(replay.value.persistIntent).toEqual(deleted.value.persistIntent);
    expect(
      await getMemoryWriteV1({
        store: wrapped,
        runtimeOwner: OWNER,
        memoryRef: created.value.memoryRef,
      }),
    ).toEqual({ status: "error", code: "MEMORY_NOT_FOUND" });
    const current = await getMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      memoryRef: deleted.value.memoryRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.persistIntent.state).toBe("tombstoned");
  });

  it("source stays in memory/application and kernel", () => {
    expect(SOURCE).toContain("persistMemoryDeleteV1");
    expect(SOURCE).toContain("intersectAndPrepareMemoryDeleteV1");
    expect(SOURCE).toContain("MEMORY_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistMemoryWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
