import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCheckpointV1 } from "../../../src/checkpoint/core/application/get-checkpoint.js";
import { persistCheckpointV1 } from "../../../src/checkpoint/core/application/persist-checkpoint.js";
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
  seed: "begin" | "none";
  checkpointId?: string;
  key?: string;
  checkpointRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-checkpoint";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/get-checkpoint.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/get-checkpoint.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-after-begin",
  "missing",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const MISSING_REF = Object.freeze({
  kind: "checkpoint" as const,
  id: "cp.missing",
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

async function seedBegin(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistCheckpointV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "begin" || row.checkpointId === undefined || row.key === undefined) {
    return undefined;
  }
  const created = await persistCheckpointV1({
    store,
    runtimeOwner: OWNER,
    checkpointId: row.checkpointId,
    command: { kind: "begin-capture" },
    idempotencyKey: row.key,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

function getInput(
  store: unknown,
  row: CaseInput,
  seeded?: { checkpointRef: { kind: "checkpoint"; id: string; revision: number } },
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    checkpointRef: row.checkpointRef ?? seeded?.checkpointRef ?? MISSING_REF,
  };
  if (row.extra === true) envelope.latest = true;
  return envelope;
}

describe("WO-ITEM-16-001-G getCheckpointV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-checkpoint");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedBegin(wrapped, row.input);
    const getCountAfterSeed = counts.get;
    const result = await getCheckpointV1(getInput(wrapped, row.input, seeded));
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
    expect(result.value.checkpointRef).toEqual(seeded.checkpointRef);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.revision).toBe(row.expected.revision);
  });

  it("old revision is not silent latest and foreign owner is not found", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const begin = await persistCheckpointV1({
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: "cp.combo",
      command: { kind: "begin-capture" },
      idempotencyKey: "cp:begin",
    });
    expect(begin.status).toBe("ok");
    if (begin.status !== "ok") return;
    const finished = await persistCheckpointV1({
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: "cp.combo",
      command: { kind: "finish-capture" },
      idempotencyKey: "cp:finish",
    });
    expect(finished.status).toBe("ok");
    if (finished.status !== "ok") return;
    expect(
      await getCheckpointV1({
        store: wrapped,
        runtimeOwner: OWNER,
        checkpointRef: begin.value.checkpointRef,
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_NOT_FOUND" });
    const current = await getCheckpointV1({
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointRef: finished.value.checkpointRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.record).toEqual(finished.value.record);
    expect(
      await getCheckpointV1({
        store: wrapped,
        runtimeOwner: { appId: "app.other", ownerSubjectId: "owner.other" },
        checkpointRef: finished.value.checkpointRef,
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_NOT_FOUND" });
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("getCheckpointV1");
    expect(SOURCE).toContain("CHECKPOINT_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("Date");
  });
});
