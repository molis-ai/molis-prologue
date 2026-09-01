import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AuthorizedEffectSourceV1 } from "../../../src/agent/adapters/m3-authorized-effect-source.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/m3-authorized-effect-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-10-046"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-authorized-effect-source.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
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

function policyHandle(decision = "allow"): Record<string, unknown> {
  return {
    schemaVersion: 1,
    kind: "m3-policy-decision",
    effectRef: EFFECT_REF,
    inputHash: `sha256:${"ab".repeat(32)}`,
    decision,
    reasonCode: decision === "allow" ? "POLICY_RULE_ALLOW" : "POLICY_RULE_ASK",
    hard: false,
    targetFingerprint: `sha256:${"ef".repeat(32)}`,
    handleDigest: `sha256:${"cd".repeat(32)}`,
  };
}

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  storeRevision: number;
  policyReceiptRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-effect",
      effectRef: {
        kind: input.effectRef.kind,
        id: input.effectRef.id,
        revision: input.effectRef.revision,
      },
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      authorizationSource: "policy",
      policyReceiptRef: {
        kind: input.policyReceiptRef.kind,
        id: input.policyReceiptRef.id,
        revision: input.policyReceiptRef.revision,
      },
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-authorized-effect-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>, counts: { commit: number }) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

async function seedPrepared(store: ReturnType<typeof wrapStore>): Promise<void> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: PREPARE,
    effectRef: EFFECT_REF,
    idempotencyKey: "persist-1",
  }));
  expect(seeded.status).toBe("ok");
}

describe("WO-ITEM-10-010 M3 authorized Effect source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-046");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-authorize",
      "authorize-replay",
      "authorize-extra-key",
      "decision-ask",
      "decision-deny",
      "kind-mismatch",
      "missing-row",
      "factory-extra-key",
    ]);
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("startAgentRunV1");
    expect(SOURCE).not.toContain("createPolicyReceiptService");
    expect(SOURCE).not.toContain("persistEffectBeginDispatch");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).toContain("Reflect.apply");
  });

  it("legal-authorize and independent digest", async () => {
    const counts = { commit: 0 };
    const raw = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const store = wrapStore(raw, counts);
    await seedPrepared(store);
    const source = createM3AuthorizedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const result = await source.authorize({
      schemaVersion: 1,
      policyHandle: policyHandle(),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "effectRef",
      "handleDigest",
      "inputHash",
      "kind",
      "schemaVersion",
      "state",
      "storeRevision",
    ]);
    expect(result.handle.kind).toBe("m3-authorized-effect");
    expect(result.handle.state).toBe("authorized");
    expect(Object.isFrozen(result.handle)).toBe(true);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      storeRevision: result.handle.storeRevision,
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    }));
  });

  it("authorize-replay extra commit is 0", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedPrepared(store);
    const source = createM3AuthorizedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const input = {
      schemaVersion: 1,
      policyHandle: policyHandle(),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    };
    const first = await source.authorize(input);
    const commitsAfterFirst = counts.commit;
    const second = await source.authorize(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(second.handle.storeRevision).toBe(first.handle.storeRevision);
    expect(counts.commit).toBe(commitsAfterFirst);
  });

  it("negatives persist 0", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedPrepared(store);
    const source = createM3AuthorizedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const base = {
      schemaVersion: 1,
      policyHandle: policyHandle(),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    };
    const before = counts.commit;
    expect(await source.authorize({ ...base, zzz: true })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(await source.authorize({ ...base, policyHandle: policyHandle("ask") })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(await source.authorize({ ...base, policyHandle: policyHandle("deny") })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(await source.authorize({
      ...base,
      policyHandle: { ...policyHandle(), kind: "other" },
    })).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("missing-row", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0 });
    const source = createM3AuthorizedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const result = await source.authorize({
      schemaVersion: 1,
      policyHandle: policyHandle(),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    });
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
  });

  it("factory-extra-key and store replacement no-op", async () => {
    try {
      createM3AuthorizedEffectSourceV1({
        schemaVersion: 1,
        store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0 }),
        runtimeOwner: OWNER,
        zzz: true,
      });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
    const counts = { commit: 0 };
    const raw = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const store = wrapStore(raw, counts) as ReturnType<typeof wrapStore> & { get?: unknown; commit?: unknown };
    await seedPrepared(store);
    const source = createM3AuthorizedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    store.get = async () => {
      throw new Error("replaced");
    };
    store.commit = async () => {
      throw new Error("replaced");
    };
    const result = await source.authorize({
      schemaVersion: 1,
      policyHandle: policyHandle(),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    });
    expect(result.status).toBe("ok");
  });
});
