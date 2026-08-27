import { describe, expect, it } from "vitest";

import { getEffectSnapshotV1 } from "../../../src/agent/core/application/get-effect-snapshot.js";
import { getPendingSnapshotV1 } from "../../../src/agent/core/application/get-pending-snapshot.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistOrdinaryPendingRespondV1 } from "../../../src/agent/core/application/persist-pending-respond.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const SECRET_CANARY = "secret-canary:sk-item-10-007-redaction";
const PATH_CANARY = "/Users/example/private/item-10-007-canary.txt";
const LONG_BODY_CANARY = `long-body-canary:${"x".repeat(65_000)}`;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-redaction", revision: 1 });
const PENDING_REF = Object.freeze({ kind: "pending" as const, id: "pending-redaction", revision: 1 });
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-redaction", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-redaction", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-redaction", revision: 1 }),
  effectClass: "safe_read" as const,
  canonicalInput: Object.freeze({
    secret: SECRET_CANARY,
    absolutePath: PATH_CANARY,
    body: LONG_BODY_CANARY,
  }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snapshot-redaction",
    revision: 1,
  }),
  idempotencyKey: "prepare-redaction",
});
const TEXT_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: PENDING_REF,
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "text" as const,
  safePromptSummary: "Provide the requested text",
  expiresAt: "2026-08-24T12:00:00.000Z",
  textMaxUtf8Bytes: 65_536,
});

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

describe("WO-ITEM-10-007 redaction", () => {
  it("keeps secret, absolute path, and long body canaries out of safe snapshots", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    const prepared = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: EFFECT_REF,
      idempotencyKey: "persist-redaction",
    }));
    expect(prepared.status).toBe("ok");

    const effect = await getEffectSnapshotV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(effect.status).toBe("ok");
    if (effect.status !== "ok") return;
    expect(effect.value.snapshot.state).toBe("prepared");
    expect(effect.value.snapshot).toHaveProperty("inputHash");
    expect(effect.value.snapshot).not.toHaveProperty("canonicalInput");
    const serializedEffect = JSON.stringify(effect.value.snapshot);
    expect(serializedEffect).not.toContain(SECRET_CANARY);
    expect(serializedEffect).not.toContain(PATH_CANARY);
    expect(serializedEffect).not.toContain(LONG_BODY_CANARY);

    const opened = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "open-redaction",
    }));
    expect(opened.status).toBe("ok");
    const responded = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond" as const,
        pendingRef: PENDING_REF,
        response: Object.freeze({ kind: "text" as const, text: LONG_BODY_CANARY }),
      }),
      idempotencyKey: "respond-redaction",
    }));
    expect(responded.status).toBe("ok");
    if (responded.status !== "ok") return;

    const pending = await getPendingSnapshotV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: responded.value.pendingRef,
    }));
    expect(pending.status).toBe("ok");
    if (pending.status !== "ok") return;
    expect(pending.value.snapshot.state).toBe("resolved");
    expect(pending.value.snapshot).not.toHaveProperty("text");
    expect(pending.value.snapshot).not.toHaveProperty("acceptedResponse");
    const serializedPending = JSON.stringify(pending.value.snapshot);
    expect(serializedPending).not.toContain(SECRET_CANARY);
    expect(serializedPending).not.toContain(PATH_CANARY);
    expect(serializedPending).not.toContain(LONG_BODY_CANARY);
  });

  it("maps raw dependency errors to stable codes without copying their cause", async () => {
    const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const rawCause = new Error(`${SECRET_CANARY}\n${PATH_CANARY}\n${LONG_BODY_CANARY}`);
    const faultStore = {
      list: kernel.list.bind(kernel),
      commit: kernel.commit.bind(kernel),
      get() {
        throw rawCause;
      },
    };

    const effect = await getEffectSnapshotV1(Object.freeze({
      store: faultStore,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    const pending = await getPendingSnapshotV1(Object.freeze({
      store: faultStore,
      runtimeOwner: OWNER,
      pendingRef: PENDING_REF,
    }));

    expect(effect).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(pending).toEqual({ status: "error", code: "PENDING_INVALID" });
    const serializedErrors = JSON.stringify({ effect, pending });
    expect(serializedErrors).not.toContain(SECRET_CANARY);
    expect(serializedErrors).not.toContain(PATH_CANARY);
    expect(serializedErrors).not.toContain(LONG_BODY_CANARY);
  });
});
