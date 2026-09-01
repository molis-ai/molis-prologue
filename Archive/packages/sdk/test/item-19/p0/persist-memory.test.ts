import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistMemoryWriteV1 } from "../../../src/memory/core/application/persist-memory.js";
import { intersectAndPrepareMemoryWriteV1 } from "../../../src/memory/core/domain/owner-cas.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  intentRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  command: "create" | "update";
  scope: Record<string, unknown>;
  create?: Record<string, unknown>;
  characterOwner?: Record<string, string>;
  extra?: boolean;
  replay?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-memory";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/persist-memory.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/application/persist-memory.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "create-persist",
  "create-replay",
  "owner-denied",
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

function persistInput(
  store: unknown,
  row: CaseInput,
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    command: row.command,
    scope: row.scope,
  };
  if (row.create) envelope.create = row.create;
  if (row.characterOwner) envelope.characterOwner = row.characterOwner;
  if (row.extra === true) envelope.ownerFingerprint = "x";
  return envelope;
}

describe("WO-ITEM-19-003-A persistMemoryWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-memory");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const first = persistInput(wrapped, row.input);
    const firstResult = await persistMemoryWriteV1(first);
    const result = row.input.replay === true
      ? await persistMemoryWriteV1(first)
      : firstResult;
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
    expect(result.value.memoryRef.kind).toBe("memory");
    expect(result.value.memoryRef.revision).toBe(row.expected.intentRevision);
    if (row.expected.commitCalls !== undefined) {
      expect(counts.commit).toBe(row.expected.commitCalls);
    }
  });

  it("update after create increments store revision", async () => {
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
        idempotencyKey: "mem:p:upd",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const updated = await persistMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "update",
      scope: { kind: "owner" },
      update: {
        memoryRef: created.value.memoryRef,
        expectedRevision: 1,
        idempotencyKey: "mem:p:upd2",
        content: { kind: "inline", text: "next" },
      },
    });
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    expect(updated.value.storeRevision).toBe(2);
    expect(updated.value.persistIntent.revision).toBe(2);
    expect(updated.value.persistIntent.command).toBe("update");
    expect(counts.commit).toBe(2);
    expect(
      intersectAndPrepareMemoryWriteV1({
        runtimeOwner: OWNER,
        command: "create",
        scope: { kind: "owner" },
        create: {
          kind: "note",
          content: { kind: "inline", text: "hello" },
          retention: { kind: "keep" },
          idempotencyKey: "mem:p:upd",
        },
      }).status,
    ).toBe("accepted");
  });

  it("source stays in memory/application and kernel", () => {
    expect(SOURCE).toContain("persistMemoryWriteV1");
    expect(SOURCE).toContain("intersectAndPrepareMemoryWriteV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("memory-entry-v1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
