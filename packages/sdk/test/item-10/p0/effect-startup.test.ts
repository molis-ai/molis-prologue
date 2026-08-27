import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPersistedEffectStartupV1 } from "../../../src/agent/core/application/classify-effect-startup.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  persistPreparedEffectV1,
} from "../../../src/agent/core/application/persist-effect.js";
import { persistPreparedEffectTerminalV1 } from "../../../src/agent/core/application/persist-effect-terminal.js";
import { classifyEffectStartupV1 } from "../../../src/agent/core/domain/effect-startup.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  class?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/effect-startup.v1.json", import.meta.url), "utf8"),
) as Fixture;
const APP_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/classify-effect-startup.ts", import.meta.url),
  "utf8",
);
const DOMAIN_SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/effect-startup.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-prepared", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const HASH = `sha256:${"aa".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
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

const BASE_IDENTITY = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "tool-1", revision: 1 }),
  effectClass: "mutating_local" as const,
  inputHash: HASH,
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "perm-1",
    revision: 1,
  }),
});

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

function authorizedRecord(id: string) {
  return Object.freeze({
    ...BASE_IDENTITY,
    ref: Object.freeze({ kind: "effect" as const, id, revision: 1 }),
    state: "authorized" as const,
    policyReceiptRef: Object.freeze({
      kind: "policy-receipt" as const,
      id: "policy-1",
      revision: 1,
    }),
    authorizationSource: "policy" as const,
  });
}

describe("WO-ITEM-10-004-H classifyPersistedEffectStartupV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-020");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(APP_SOURCE).toContain("classifyEffectStartupV1");
    expect(APP_SOURCE).toContain("getEffectRecordV1");
    expect(DOMAIN_SOURCE).toContain("re-evaluate");
    expect(APP_SOURCE).not.toContain("new Date");
    expect(APP_SOURCE).not.toContain("host/");
    expect(APP_SOURCE).not.toContain("https://");
    expect(APP_SOURCE).not.toContain("fetch(");
    expect(DOMAIN_SOURCE).not.toContain("new Date");
    expect(DOMAIN_SOURCE).not.toContain("host/");
    expect(DOMAIN_SOURCE).not.toContain("policy/");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    if (row.operation === "prepared") {
      const seeded = await persistPreparedEffectV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        prepare: PREPARE,
        effectRef: EFFECT_REF,
        idempotencyKey: "persist-1",
      }));
      expect(seeded.status).toBe("ok");
      const result = await classifyPersistedEffectStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("recoverable-wait");
        expect(result.value.record.state).toBe("prepared");
      }
      return;
    }
    if (row.operation === "extra") {
      const result = await classifyPersistedEffectStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    const result = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
  });

  it("authorized citation is re-evaluate and cancelled is local-replay", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    const authRef = Object.freeze({ kind: "effect" as const, id: "effect-auth", revision: 1 });
    const envelope = Object.freeze({
      schemaVersion: 1 as const,
      owner: OWNER,
      effectId: authRef.id,
      record: authorizedRecord(authRef.id),
      lastCommand: Object.freeze({ idempotencyKey: "plant-1" }),
    });
    const commitInput = Object.freeze({
      owner: OWNER,
      kind: EFFECT_RECORD_KIND,
      id: authRef.id,
      expectedRevision: 0,
      value: envelope,
      codec: EFFECT_RECORD_STORE_CODEC,
    });
    await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: "plant-1",
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    const authorized = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: authRef,
    }));
    expect(authorized.status).toBe("ok");
    if (authorized.status === "ok") {
      expect(authorized.value.class).toBe("re-evaluate");
      expect(authorized.value.record.state).toBe("authorized");
      expect(authorized.value.record.policyReceiptRef?.id).toBe("policy-1");
    }

    const denyRef = Object.freeze({ kind: "effect" as const, id: "effect-deny", revision: 1 });
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: { ...PREPARE, idempotencyKey: "persist-deny" },
      effectRef: denyRef,
      idempotencyKey: "persist-deny",
    }));
    expect(seeded.status).toBe("ok");
    const cancelled = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({ kind: "cancel", effectRef: denyRef }),
      idempotencyKey: "cancel-1",
    }));
    expect(cancelled.status).toBe("ok");
    if (cancelled.status !== "ok") return;
    const replay = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: cancelled.value.effectRef,
    }));
    expect(replay.status).toBe("ok");
    if (replay.status === "ok") {
      expect(replay.value.class).toBe("local-replay");
      expect(replay.value.record.state).toBe("cancelled");
    }
  });

  it("domain maps awaiting to wait and dispatching to reconcile", () => {
    const awaiting = classifyEffectStartupV1(Object.freeze({
      schemaVersion: 1,
      record: Object.freeze({
        ...BASE_IDENTITY,
        ref: Object.freeze({ kind: "effect" as const, id: "effect-await", revision: 1 }),
        state: "awaiting-approval",
        policyReceiptRef: Object.freeze({
          kind: "policy-receipt" as const,
          id: "policy-1",
          revision: 1,
        }),
        approvalPendingRef: Object.freeze({
          kind: "pending" as const,
          id: "pending-1",
          revision: 1,
        }),
      }),
    }));
    expect(awaiting).toEqual({
      status: "ok",
      value: { schemaVersion: 1, class: "recoverable-wait" },
    });

    const dispatching = classifyEffectStartupV1(Object.freeze({
      schemaVersion: 1,
      record: Object.freeze({
        ...BASE_IDENTITY,
        ref: Object.freeze({ kind: "effect" as const, id: "effect-disp", revision: 2 }),
        state: "dispatching",
        policyReceiptRef: Object.freeze({
          kind: "policy-receipt" as const,
          id: "policy-1",
          revision: 1,
        }),
        authorizationSource: "policy",
        fenceRef: Object.freeze({
          kind: "dispatch-fence" as const,
          id: "fence-1",
          revision: 1,
        }),
      }),
    }));
    expect(dispatching).toEqual({
      status: "ok",
      value: { schemaVersion: 1, class: "reconcile" },
    });

    const extra = classifyEffectStartupV1(Object.freeze({
      schemaVersion: 1,
      record: authorizedRecord("effect-auth"),
      liveAuthority: "active",
    }));
    expect(extra).toEqual({ status: "error", code: "EFFECT_INVALID" });
  });
});
