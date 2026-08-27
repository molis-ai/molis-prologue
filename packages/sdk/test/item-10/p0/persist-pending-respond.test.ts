import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { getOpenPendingV1, getPendingRecordV1 } from "../../../src/agent/core/application/get-pending.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistOrdinaryPendingRespondV1 } from "../../../src/agent/core/application/persist-pending-respond.js";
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
  fixtureId: "FX-ITEM-10-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-pending-respond.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-pending-respond.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-text", "extra-key", "missing-row"]);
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
const CONFIRM_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-confirm", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "confirmation" as const,
  safePromptSummary: "ask confirm",
  expiresAt: "2026-08-13T00:00:00.000Z",
});
const CHOICE_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-choice", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "single_choice" as const,
  safePromptSummary: "ask choice",
  expiresAt: "2026-08-13T00:00:00.000Z",
  options: Object.freeze([
    Object.freeze({ id: "opt-a", value: "alpha" }),
  ]),
});
const APPROVAL_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-approval", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "approve effect",
  expiresAt: "2026-08-13T00:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
});
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
  effectClass: "safe_read" as const,
  canonicalInput: Object.freeze({ k: "v" }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snap-1",
    revision: 1,
  }),
  idempotencyKey: "prepare-1",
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

function textCommand(revision = 1, text = "hello") {
  return Object.freeze({
    kind: "respond" as const,
    pendingRef: Object.freeze({ kind: "pending" as const, id: "pending-text", revision }),
    response: Object.freeze({ kind: "text" as const, text }),
  });
}

describe("WO-ITEM-10-004-D persistOrdinaryPendingRespondV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-015");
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
    if (row.operation === "respond-text") {
      const opened = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(opened.status).toBe("ok");
      const result = await persistOrdinaryPendingRespondV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: textCommand(),
        idempotencyKey: "respond-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.record.state).toBe("resolved");
      expect(result.value.record.ref.revision).toBe(2);
      expect(result.value.acceptedResponse).toEqual({ kind: "text", text: "hello" });
      expect(counts.commit).toBe(2);
      return;
    }
    if (row.operation === "respond-extra") {
      const result = await persistOrdinaryPendingRespondV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: textCommand(),
        idempotencyKey: "respond-1",
        boundEffect: true,
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: textCommand(),
      idempotencyKey: "respond-1",
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on different text, and gets after-ref", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const opened = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(opened.status).toBe("ok");
    const first = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: textCommand(),
      idempotencyKey: "respond-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: textCommand(),
      idempotencyKey: "respond-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const conflicted = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: textCommand(1, "other"),
      idempotencyKey: "respond-1",
    }));
    expect(conflicted).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    const got = await getPendingRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending-text", revision: 2 },
    }));
    expect(got.status).toBe("ok");
    if (got.status === "ok") {
      expect(got.value.record.state).toBe("resolved");
      expect(got.value.acceptedResponse).toEqual({ kind: "text", text: "hello" });
    }
    const openGone = await getOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(openGone).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    const staleGet = await getPendingRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(staleGet).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    const second = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: textCommand(2, "again"),
      idempotencyKey: "respond-2",
    }));
    expect(second).toEqual({ status: "error", code: "PENDING_NOT_OPEN" });
  });

  it("accepts confirmation and single_choice, rejects allow and approval text", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const confirmOpen = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: CONFIRM_PENDING,
      idempotencyKey: "pending-confirm",
    }));
    expect(confirmOpen.status).toBe("ok");
    const confirmed = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: CONFIRM_PENDING.ref,
        response: Object.freeze({ kind: "confirmation", confirmed: true }),
      }),
      idempotencyKey: "respond-confirm",
    }));
    expect(confirmed.status).toBe("ok");
    if (confirmed.status === "ok") {
      expect(confirmed.value.acceptedResponse).toEqual({ kind: "confirmation", confirmed: true });
    }
    const choiceOpen = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: CHOICE_PENDING,
      idempotencyKey: "pending-choice",
    }));
    expect(choiceOpen.status).toBe("ok");
    const chosen = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: CHOICE_PENDING.ref,
        response: Object.freeze({ kind: "single_choice", optionId: "opt-a" }),
      }),
      idempotencyKey: "respond-choice",
    }));
    expect(chosen.status).toBe("ok");
    if (chosen.status === "ok") {
      expect(chosen.value.acceptedResponse).toEqual({
        kind: "single_choice",
        optionId: "opt-a",
        selectedValue: "alpha",
      });
    }
    const textOpen = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-text",
    }));
    expect(textOpen.status).toBe("ok");
    const kindMismatch = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: TEXT_PENDING.ref,
        response: Object.freeze({ kind: "confirmation", confirmed: true }),
      }),
      idempotencyKey: "respond-mismatch",
    }));
    expect(kindMismatch).toEqual({ status: "error", code: "PENDING_KIND_MISMATCH" });
    const allow = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: TEXT_PENDING.ref,
        response: Object.freeze({ kind: "allow" }),
      }),
      idempotencyKey: "respond-allow",
    }));
    expect(allow).toEqual({ status: "error", code: "PENDING_INVALID" });
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: APPROVAL_PENDING.effectRef,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const approval = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: APPROVAL_PENDING,
      idempotencyKey: "pending-approval",
    }));
    expect(approval.status).toBe("ok");
    const approvalText = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: APPROVAL_PENDING.ref,
        response: Object.freeze({ kind: "text", text: "hello" }),
      }),
      idempotencyKey: "respond-approval",
    }));
    expect(approvalText).toEqual({ status: "error", code: "PENDING_KIND_MISMATCH" });
  });
});
