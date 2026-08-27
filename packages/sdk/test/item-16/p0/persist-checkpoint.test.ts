import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistCheckpointV1 } from "../../../src/checkpoint/core/application/persist-checkpoint.js";
import { transitionCheckpointV1 } from "../../../src/checkpoint/core/domain/checkpoint.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  revision?: number;
  storeRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  checkpointId: string;
  key: string;
  command: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-checkpoint";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/persist-checkpoint.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/persist-checkpoint.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "begin-capture",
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

describe("WO-ITEM-16-001-E persistCheckpointV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-checkpoint");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: row.input.checkpointId,
      command: row.input.command,
      idempotencyKey: row.input.key,
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistCheckpointV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.revision).toBe(row.expected.revision);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.checkpointRef).toEqual({
      kind: "checkpoint",
      id: row.input.checkpointId,
      revision: row.expected.revision,
    });
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["record", "checkpointRef", "storeRevision"]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.record)).toBe(true);
  });

  it("finish to ready, replay writes zero, same key conflicts, terminal finish is invalid", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const begin = {
      store: wrapped,
      runtimeOwner: OWNER,
      checkpointId: "cp.combo",
      command: { kind: "begin-capture" as const },
      idempotencyKey: "cp:begin",
    };
    const started = await persistCheckpointV1(begin);
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.value.record.state).toBe("capturing");
    expect(started.value.record.revision).toBe(1);
    expect(
      await persistCheckpointV1({
        ...begin,
        command: { kind: "finish-capture" },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    const finished = await persistCheckpointV1({
      ...begin,
      command: { kind: "finish-capture" },
      idempotencyKey: "cp:finish",
    });
    expect(finished.status).toBe("ok");
    if (finished.status !== "ok") return;
    expect(finished.value.record.state).toBe("ready");
    expect(finished.value.record.revision).toBe(2);
    expect(finished.value.checkpointRef.revision).toBe(2);
    const commitsAfterFinish = counts.commit;
    const replay = await persistCheckpointV1({
      ...begin,
      command: { kind: "finish-capture" },
      idempotencyKey: "cp:finish",
    });
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterFinish);
    expect(replay.value.record).toEqual(finished.value.record);
    expect(
      await persistCheckpointV1({
        ...begin,
        command: { kind: "finish-capture" },
        idempotencyKey: "cp:again",
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INVALID_TRANSITION" });
    expect(
      await persistCheckpointV1({
        store: wrapped,
        runtimeOwner: OWNER,
        checkpointId: "cp.missing",
        command: { kind: "finish-capture" },
        idempotencyKey: "cp:miss",
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INVALID_TRANSITION" });
    expect(
      transitionCheckpointV1({
        record: null,
        command: { kind: "begin-capture" },
      }).status,
    ).toBe("ok");
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("persistCheckpointV1");
    expect(SOURCE).toContain("transitionCheckpointV1");
    expect(SOURCE).toContain("checkpoint-entry-v1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("rewind");
  });
});
