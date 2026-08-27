import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistCheckpointSessionIndexV1 } from "../../../src/checkpoint/core/application/persist-checkpoint-session-index.js";
import { persistCheckpointV1 } from "../../../src/checkpoint/core/application/persist-checkpoint.js";
import { getCheckpointV1 } from "../../../src/checkpoint/core/application/get-checkpoint.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "begin" | "none";
  checkpointId: string;
  key: string;
  sessionRef: Record<string, unknown>;
  operationRef: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-checkpoint-session-index";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/persist-checkpoint-session-index.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/persist-checkpoint-session-index.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "index-after-begin",
  "missing",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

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

async function seedBegin(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistCheckpointV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "begin") return undefined;
  const created = await persistCheckpointV1({
    store,
    runtimeOwner: OWNER,
    checkpointId: row.checkpointId,
    command: { kind: "begin-capture" },
    idempotencyKey: `cp:seed:${row.checkpointId}`,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

describe("WO-ITEM-16-001-I persistCheckpointSessionIndexV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-checkpoint-session-index");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedBegin(wrapped, row.input);
    const commitsAfterSeed = counts.commit;
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: row.input.checkpointId,
      sessionRef: row.input.sessionRef,
      operationRef: row.input.operationRef,
      idempotencyKey: row.input.key,
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistCheckpointSessionIndexV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit - commitsAfterSeed).toBe(row.expected.commitCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || seeded === undefined) return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.checkpointRef).toEqual(seeded.checkpointRef);
    expect(result.value.sessionRef).toEqual(row.input.sessionRef);
    expect(result.value.operationRef).toEqual(row.input.operationRef);
    expect(Object.keys(result.value)).toEqual(["checkpointRef", "sessionRef", "operationRef", "storeRevision"]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("replay writes zero and rebound session is stale", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const begin = await persistCheckpointV1({
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: "cp.combo",
      command: { kind: "begin-capture" },
      idempotencyKey: "cp:begin",
    });
    expect(begin.status).toBe("ok");
    if (begin.status !== "ok") return;
    const bind = {
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: "cp.combo",
      sessionRef: { kind: "session" as const, id: "session.combo", revision: 1 },
      operationRef: { kind: "operation" as const, id: "operation.combo", revision: 1 },
      idempotencyKey: "cp:idx",
    };
    const first = await persistCheckpointSessionIndexV1(bind);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const commitsAfterBind = counts.commit;
    const replay = await persistCheckpointSessionIndexV1(bind);
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterBind);
    expect(replay.value).toEqual(first.value);
    expect(
      await persistCheckpointSessionIndexV1({
        ...bind,
        sessionRef: { kind: "session", id: "session.other", revision: 1 },
        idempotencyKey: "cp:rebind",
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_STALE_REVISION" });
    const got = await getCheckpointV1({
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointRef: begin.value.checkpointRef,
    });
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value.record).toEqual(begin.value.record);
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("persistCheckpointSessionIndexV1");
    expect(SOURCE).toContain("checkpoint-session-index-v1");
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
