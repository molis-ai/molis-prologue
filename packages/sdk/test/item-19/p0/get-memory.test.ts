import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
import { getMemoryWriteV1 } from "../../../src/memory/core/application/get-memory.js";
import {
  MEMORY_ENTRY_STORE_CODEC,
  persistMemoryWriteV1,
} from "../../../src/memory/core/application/persist-memory.js";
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
  scope?: Record<string, unknown>;
  create?: Record<string, unknown>;
  memoryRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-memory";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/get-memory.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/application/get-memory.ts", import.meta.url),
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
  kind: "memory" as const,
  id: "m0000000000000000000000000000000000000000000000000000000000000000",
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
): Promise<Extract<Awaited<ReturnType<typeof persistMemoryWriteV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "create" || row.create === undefined || row.scope === undefined) return undefined;
  const created = await persistMemoryWriteV1({
    store,
    runtimeOwner: OWNER,
    command: "create",
    scope: row.scope,
    create: row.create,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

function getInput(
  store: unknown,
  row: CaseInput,
  seeded?: { memoryRef: { kind: "memory"; id: string; revision: number } },
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    memoryRef: row.memoryRef ?? seeded?.memoryRef ?? MISSING_REF,
  };
  if (row.extra === true) envelope.latest = true;
  return envelope;
}

describe("WO-ITEM-19-003-B getMemoryWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-memory");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedCreate(wrapped, row.input);
    const getCountAfterSeed = counts.get;
    const result = await getMemoryWriteV1(getInput(wrapped, row.input, seeded));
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
    expect(result.value.memoryRef).toEqual(seeded.memoryRef);
    expect(result.value.persistIntent).toEqual(seeded.persistIntent);
  });

  it("stale revision after update is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const created = await persistMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      scope: { kind: "owner" },
      create: {
        kind: "note",
        content: { kind: "inline", text: "hello" },
        retention: { kind: "keep" },
        idempotencyKey: "mem:g:upd",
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
        idempotencyKey: "mem:g:upd2",
        content: { kind: "inline", text: "next" },
      },
    });
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    const stale = await getMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      memoryRef: created.value.memoryRef,
    });
    expect(stale).toEqual({ status: "error", code: "MEMORY_NOT_FOUND" });
    const current = await getMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      memoryRef: updated.value.memoryRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.persistIntent).toEqual(updated.value.persistIntent);
    expect(current.value.storeRevision).toBe(2);
  });

  it("other runtime owner cannot observe the row", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const created = await persistMemoryWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      scope: { kind: "owner" },
      create: {
        kind: "note",
        content: { kind: "inline", text: "hello" },
        retention: { kind: "keep" },
        idempotencyKey: "mem:g:own",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const result = await getMemoryWriteV1({
      store: wrapped,
      runtimeOwner: { appId: "app.1", ownerSubjectId: "other" },
      memoryRef: created.value.memoryRef,
    });
    expect(result).toEqual({ status: "error", code: "MEMORY_NOT_FOUND" });
  });

  it("stored persistIntent owner mismatch is denied", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const fingerprint = `sha256:${"aa".repeat(32)}` as const;
    const id = `m${"aa".repeat(32)}`;
    const memoryRef = Object.freeze({ kind: "memory" as const, id, revision: 1 });
    const persistIntent = Object.freeze({
      schemaVersion: 1 as const,
      owner: Object.freeze({ appId: "app.1", ownerSubjectId: "other" }),
      scope: Object.freeze({ kind: "owner" as const }),
      state: "active" as const,
      revision: 1,
      command: "create" as const,
      inputFingerprint: fingerprint,
    });
    const value = Object.freeze({
      schemaVersion: 1 as const,
      memoryRef,
      persistIntent,
      lastCommand: Object.freeze({
        idempotencyKey: "seed",
        command: "create" as const,
        inputFingerprint: fingerprint,
      }),
    });
    const commitInput = Object.freeze({
      owner: OWNER,
      kind: "memory-entry",
      id,
      expectedRevision: 0,
      value,
      codec: MEMORY_ENTRY_STORE_CODEC,
    });
    await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: "seed",
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    const result = await getMemoryWriteV1({
      store,
      runtimeOwner: OWNER,
      memoryRef,
    });
    expect(result).toEqual({ status: "error", code: "MEMORY_SCOPE_DENIED" });
  });

  it("source stays in memory/application and kernel", () => {
    expect(SOURCE).toContain("getMemoryWriteV1");
    expect(SOURCE).toContain("MEMORY_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistMemoryWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
