import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getEffectRecordV1, getPreparedEffectV1 } from "../../../src/agent/core/application/get-effect.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistPreparedEffectTerminalV1 } from "../../../src/agent/core/application/persist-effect-terminal.js";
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
  fixtureId: "FX-ITEM-10-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect-terminal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-terminal.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-cancel", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const DENY_REF = Object.freeze({ kind: "effect" as const, id: "effect-deny", revision: 1 });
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

async function seedEffect(
  store: ReturnType<typeof wrapStore>,
  effectRef = EFFECT_REF,
  key = "persist-1",
): Promise<void> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: { ...PREPARE, idempotencyKey: key },
    effectRef,
    idempotencyKey: key,
  }));
  expect(seeded.status).toBe("ok");
}

function cancelCommand(effectRef = EFFECT_REF, reasonCode?: string) {
  return Object.freeze({
    kind: "cancel" as const,
    effectRef,
    ...(reasonCode !== undefined ? { reasonCode } : {}),
  });
}

describe("WO-ITEM-10-004-G persistPreparedEffectTerminalV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-018");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposeEffectTransitionV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "cancel") {
      await seedEffect(store);
      const result = await persistPreparedEffectTerminalV1(Object.freeze({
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
      const result = await persistPreparedEffectTerminalV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: cancelCommand(),
        idempotencyKey: "cancel-1",
        grant: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand(),
      idempotencyKey: "cancel-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on different reason, and denies", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedEffect(store);
    const first = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand(EFFECT_REF, "user-dismissed"),
      idempotencyKey: "cancel-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand(EFFECT_REF, "user-dismissed"),
      idempotencyKey: "cancel-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const conflicted = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: cancelCommand(EFFECT_REF, "other-reason"),
      idempotencyKey: "cancel-1",
    }));
    expect(conflicted).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    const got = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: { kind: "effect", id: "effect-1", revision: 2 },
    }));
    expect(got.status).toBe("ok");
    if (got.status === "ok") {
      expect(got.value.record.state).toBe("cancelled");
      expect(got.value.terminal).toEqual({ kind: "cancel", reasonCode: "user-dismissed" });
    }
    const preparedGone = await getPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(preparedGone).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    await seedEffect(store, DENY_REF, "persist-deny");
    const denied = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "deny",
        effectRef: DENY_REF,
        reasonCode: "hard-deny",
      }),
      idempotencyKey: "deny-1",
    }));
    expect(denied.status).toBe("ok");
    if (denied.status === "ok") {
      expect(denied.value.record.state).toBe("denied");
      expect(denied.value.record.denialReasonCode).toBe("hard-deny");
      expect(denied.value.terminal).toEqual({ kind: "deny", reasonCode: "hard-deny" });
    }
  });
});
