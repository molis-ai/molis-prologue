import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistRewindV1 } from "../../../src/checkpoint/core/application/persist-rewind.js";
import { transitionRewindV1 } from "../../../src/checkpoint/core/domain/rewind.js";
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
  rewindId: string;
  key: string;
  command: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-rewind";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/persist-rewind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/persist-rewind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "prepare-rewind",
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

describe("WO-ITEM-16-001-F persistRewindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-rewind");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: row.input.rewindId,
      command: row.input.command,
      idempotencyKey: row.input.key,
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistRewindV1(payload);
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
    expect(result.value.rewindRef).toEqual({
      kind: "rewind",
      id: row.input.rewindId,
      revision: row.expected.revision,
    });
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["record", "rewindRef", "storeRevision"]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.record)).toBe(true);
  });

  it("request-approval, replay writes zero, same key conflicts, terminal settle is invalid", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const prepare = {
      store: wrapped,
      runtimeOwner: OWNER,
      rewindId: "rw.combo",
      command: { kind: "prepare-rewind" as const },
      idempotencyKey: "rw:prepare",
    };
    const started = await persistRewindV1(prepare);
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.value.record.state).toBe("prepared");
    expect(
      await persistRewindV1({
        ...prepare,
        command: { kind: "request-approval" },
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    const awaiting = await persistRewindV1({
      ...prepare,
      command: { kind: "request-approval" },
      idempotencyKey: "rw:ask",
    });
    expect(awaiting.status).toBe("ok");
    if (awaiting.status !== "ok") return;
    expect(awaiting.value.record.state).toBe("awaiting_approval");
    expect(awaiting.value.record.revision).toBe(2);
    const commitsAfterAsk = counts.commit;
    const replay = await persistRewindV1({
      ...prepare,
      command: { kind: "request-approval" },
      idempotencyKey: "rw:ask",
    });
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterAsk);
    expect(replay.value.record).toEqual(awaiting.value.record);
    const dispatched = await persistRewindV1({
      ...prepare,
      command: { kind: "begin-dispatch" },
      idempotencyKey: "rw:go",
    });
    expect(dispatched.status).toBe("ok");
    if (dispatched.status !== "ok") return;
    expect(dispatched.value.record.state).toBe("dispatching");
    const settled = await persistRewindV1({
      ...prepare,
      command: { kind: "settle-rewind", outcome: "completed" },
      idempotencyKey: "rw:done",
    });
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    expect(settled.value.record.state).toBe("completed");
    expect(settled.value.rewindRef.revision).toBe(4);
    expect(
      await persistRewindV1({
        ...prepare,
        command: { kind: "settle-rewind", outcome: "completed" },
        idempotencyKey: "rw:again",
      }),
    ).toEqual({ status: "error", code: "REWIND_INVALID_TRANSITION" });
    expect(
      transitionRewindV1({
        record: null,
        command: { kind: "prepare-rewind" },
      }).status,
    ).toBe("ok");
  });

  it("source stays in checkpoint/application and kernel", () => {
    expect(SOURCE).toContain("persistRewindV1");
    expect(SOURCE).toContain("transitionRewindV1");
    expect(SOURCE).toContain("rewind-entry-v1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("checkpoint-entry");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("Date");
  });
});
