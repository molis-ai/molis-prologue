import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getPendingRecordV1 } from "../../../src/agent/core/application/get-pending.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistOrdinaryPendingRespondV1 } from "../../../src/agent/core/application/persist-pending-respond.js";
import { persistOrdinaryPendingTerminalV1 } from "../../../src/agent/core/application/persist-pending-terminal.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-pending-terminal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-pending-terminal.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-cancel", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const TEXT_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-text", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "text" as const,
  safePromptSummary: "ask text",
  expiresAt: "2026-08-13T00:00:00.000Z",
  textMaxUtf8Bytes: 64,
});
const EXPIRE_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-expire", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "text" as const,
  safePromptSummary: "ask expire",
  expiresAt: "2026-08-13T00:00:00.000Z",
  textMaxUtf8Bytes: 64,
});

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

function cancelCommand(id = "pending-text", reasonCode?: string) {
  return Object.freeze({
    kind: "cancel" as const,
    pendingRef: Object.freeze({ kind: "pending" as const, id, revision: 1 }),
    ...(reasonCode !== undefined ? { reasonCode } : {}),
  });
}

describe("WO-ITEM-10-004-E persistOrdinaryPendingTerminalV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-016");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "cancel") {
      const opened = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(opened.status).toBe("ok");
      const result = await persistOrdinaryPendingTerminalV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: cancelCommand(),
        idempotencyKey: "cancel-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.record.state).toBe("cancelled");
      expect(result.value.record.ref.revision).toBe(2);
      expect(result.value.terminal).toEqual({ kind: "cancel" });
      expect(counts.commit).toBe(2);
      return;
    }
    if (row.operation === "cancel-extra") {
      const result = await persistOrdinaryPendingTerminalV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: cancelCommand(),
        idempotencyKey: "cancel-1",
        boundEffect: true,
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand(),
      idempotencyKey: "cancel-1",
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on different reason, and expires", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const opened = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(opened.status).toBe("ok");
    const first = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand("pending-text", "user-dismissed"),
      idempotencyKey: "cancel-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand("pending-text", "user-dismissed"),
      idempotencyKey: "cancel-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const conflicted = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand("pending-text", "other-reason"),
      idempotencyKey: "cancel-1",
    }));
    expect(conflicted).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    const got = await getPendingRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending-text", revision: 2 },
    }));
    expect(got.status).toBe("ok");
    if (got.status === "ok") {
      expect(got.value.record.state).toBe("cancelled");
      expect(got.value.terminal).toEqual({ kind: "cancel", reasonCode: "user-dismissed" });
    }
    const expireOpen = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: EXPIRE_PENDING,
      idempotencyKey: "pending-expire",
    }));
    expect(expireOpen.status).toBe("ok");
    const expired = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "expire",
        pendingRef: EXPIRE_PENDING.ref,
      }),
      idempotencyKey: "expire-1",
    }));
    expect(expired.status).toBe("ok");
    if (expired.status === "ok") {
      expect(expired.value.record.state).toBe("expired");
      expect(expired.value.terminal).toEqual({ kind: "expire" });
    }
    const respondGone = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: TEXT_PENDING.ref,
        response: Object.freeze({ kind: "text", text: "hello" }),
      }),
      idempotencyKey: "respond-after-cancel",
    }));
    expect(respondGone).toEqual({ status: "error", code: "PENDING_STALE_REVISION" });
  });
});
