import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistRewindSessionIndexV1 } from "../../../src/checkpoint/core/application/persist-rewind-session-index.js";
import { persistRewindV1 } from "../../../src/checkpoint/core/application/persist-rewind.js";
import { getRewindV1 } from "../../../src/checkpoint/core/application/get-rewind.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "prepare" | "none";
  rewindId: string;
  key: string;
  sessionRef: Record<string, unknown>;
  targetCheckpointRef: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-rewind-session-index";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/persist-rewind-session-index.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/persist-rewind-session-index.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "index-after-prepare",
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

async function seedPrepare(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistRewindV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "prepare") return undefined;
  const created = await persistRewindV1({
    store,
    runtimeOwner: OWNER,
    rewindId: row.rewindId,
    command: { kind: "prepare-rewind" },
    idempotencyKey: `rw:seed:${row.rewindId}`,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

describe("WO-ITEM-16-001-J persistRewindSessionIndexV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-rewind-session-index");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedPrepare(wrapped, row.input);
    const commitsAfterSeed = counts.commit;
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: row.input.rewindId,
      sessionRef: row.input.sessionRef,
      targetCheckpointRef: row.input.targetCheckpointRef,
      idempotencyKey: row.input.key,
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistRewindSessionIndexV1(payload);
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
    expect(result.value.rewindRef).toEqual(seeded.rewindRef);
    expect(result.value.sessionRef).toEqual(row.input.sessionRef);
    expect(result.value.targetCheckpointRef).toEqual(row.input.targetCheckpointRef);
    expect(Object.keys(result.value)).toEqual(["rewindRef", "sessionRef", "targetCheckpointRef", "storeRevision"]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("replay writes zero and rebound session is stale", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const prepared = await persistRewindV1({
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: "rw.combo",
      command: { kind: "prepare-rewind" },
      idempotencyKey: "rw:prepare",
    });
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const bind = {
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: "rw.combo",
      sessionRef: { kind: "session" as const, id: "session.combo", revision: 1 },
      targetCheckpointRef: { kind: "checkpoint" as const, id: "cp.combo", revision: 1 },
      idempotencyKey: "rw:idx",
    };
    const first = await persistRewindSessionIndexV1(bind);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const commitsAfterBind = counts.commit;
    const replay = await persistRewindSessionIndexV1(bind);
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterBind);
    expect(replay.value).toEqual(first.value);
    expect(
      await persistRewindSessionIndexV1({
        ...bind,
        sessionRef: { kind: "session", id: "session.other", revision: 1 },
        idempotencyKey: "rw:rebind",
      }),
    ).toEqual({ status: "error", code: "REWIND_STALE_REVISION" });
    const got = await getRewindV1({
      store: wrapped,
      runtimeOwner: OWNER,
      rewindRef: prepared.value.rewindRef,
    });
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value.record).toEqual(prepared.value.record);
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("persistRewindSessionIndexV1");
    expect(SOURCE).toContain("rewind-session-index-v1");
    expect(SOURCE).toContain("REWIND_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("Date");
  });
});
