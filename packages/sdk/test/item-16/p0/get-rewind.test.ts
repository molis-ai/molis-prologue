import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getRewindV1 } from "../../../src/checkpoint/core/application/get-rewind.js";
import { persistRewindV1 } from "../../../src/checkpoint/core/application/persist-rewind.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  revision?: number;
  storeRevision?: number;
  getCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "prepare" | "none";
  rewindId?: string;
  key?: string;
  rewindRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-rewind";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/get-rewind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/get-rewind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-after-prepare",
  "missing",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const MISSING_REF = Object.freeze({
  kind: "rewind" as const,
  id: "rw.missing",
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

async function seedPrepare(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistRewindV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "prepare" || row.rewindId === undefined || row.key === undefined) {
    return undefined;
  }
  const created = await persistRewindV1({
    store,
    runtimeOwner: OWNER,
    rewindId: row.rewindId,
    command: { kind: "prepare-rewind" },
    idempotencyKey: row.key,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

function getInput(
  store: unknown,
  row: CaseInput,
  seeded?: { rewindRef: { kind: "rewind"; id: string; revision: number } },
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    rewindRef: row.rewindRef ?? seeded?.rewindRef ?? MISSING_REF,
  };
  if (row.extra === true) envelope.latest = true;
  return envelope;
}

describe("WO-ITEM-16-001-H getRewindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-rewind");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedPrepare(wrapped, row.input);
    const getCountAfterSeed = counts.get;
    const result = await getRewindV1(getInput(wrapped, row.input, seeded));
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.getCalls !== undefined) {
        expect(counts.get - getCountAfterSeed).toBe(row.expected.getCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || seeded === undefined) return;
    expect(result.value.record).toEqual(seeded.record);
    expect(result.value.rewindRef).toEqual(seeded.rewindRef);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.revision).toBe(row.expected.revision);
  });

  it("old revision is not silent latest and foreign owner is not found", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const prepared = await persistRewindV1({
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: "rw.combo",
      command: { kind: "prepare-rewind" },
      idempotencyKey: "rw:prepare",
    });
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const awaiting = await persistRewindV1({
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: "rw.combo",
      command: { kind: "request-approval" },
      idempotencyKey: "rw:ask",
    });
    expect(awaiting.status).toBe("ok");
    if (awaiting.status !== "ok") return;
    expect(
      await getRewindV1({
        store: wrapped,
        runtimeOwner: OWNER,
        rewindRef: prepared.value.rewindRef,
      }),
    ).toEqual({ status: "error", code: "REWIND_NOT_FOUND" });
    const current = await getRewindV1({
      store: wrapped,
      runtimeOwner: OWNER,
      rewindRef: awaiting.value.rewindRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.record).toEqual(awaiting.value.record);
    expect(
      await getRewindV1({
        store: wrapped,
        runtimeOwner: { appId: "app.other", ownerSubjectId: "owner.other" },
        rewindRef: awaiting.value.rewindRef,
      }),
    ).toEqual({ status: "error", code: "REWIND_NOT_FOUND" });
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("getRewindV1");
    expect(SOURCE).toContain("REWIND_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("getCheckpointV1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("Date");
  });
});
