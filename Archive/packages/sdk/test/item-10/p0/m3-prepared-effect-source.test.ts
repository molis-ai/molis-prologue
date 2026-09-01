import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3PreparedEffectSourceV1 } from "../../../src/agent/adapters/m3-prepared-effect-source.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/m3-prepared-effect-source.v1.json", import.meta.url), "utf8"),
) as {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-045";
  contractVersion: 1;
  cases: readonly { id: string }[];
};
const SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-prepared-effect-source.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const LEGAL_PREPARE = Object.freeze({
  schemaVersion: 1,
  prepare: Object.freeze({
    schemaVersion: 1,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
    capability: Object.freeze({ kind: "tool", operation: "invoke" }),
    implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
    effectClass: "safe_read",
    canonicalInput: Object.freeze({ k: "v" }),
    permissionSnapshotRef: Object.freeze({ kind: "permission-snapshot" as const, id: "snap-1", revision: 1 }),
    idempotencyKey: "prepare-1",
  }),
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
  idempotencyKey: "persist-1",
});

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  storeRevision: number;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-prepared-effect",
      effectRef: {
        kind: input.effectRef.kind,
        id: input.effectRef.id,
        revision: input.effectRef.revision,
      },
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-prepared-effect-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>, counts: { commit: number; get: number }) {
  return {
    list: store.list.bind(store),
    get: (input: Parameters<typeof store.get>[0]) => {
      counts.get += 1;
      return store.get(input);
    },
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

describe("WO-ITEM-10-009 M3 prepared Effect source", () => {
  it("fixture identity", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-045");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-prepare",
      "prepare-replay",
      "prepare-extra-key",
      "inspect-prepared",
      "inspect-absent",
      "factory-extra-key",
    ]);
    expect(SOURCE).not.toContain("authorize(");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("startAgentRunV1");
  });

  it("legal-prepare and independent digest", async () => {
    const counts = { commit: 0, get: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3PreparedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const result = await source.prepare(LEGAL_PREPARE);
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
    expect(result.handle.kind).toBe("m3-prepared-effect");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      storeRevision: result.handle.storeRevision,
      idempotencyKey: LEGAL_PREPARE.idempotencyKey,
    }));
    expect(counts.commit).toBe(1);
  });

  it("prepare-replay same digest and no second commit", async () => {
    const counts = { commit: 0, get: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3PreparedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const first = await source.prepare(LEGAL_PREPARE);
    const second = await source.prepare(LEGAL_PREPARE);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(second.handle.storeRevision).toBe(first.handle.storeRevision);
    expect(counts.commit).toBe(1);
  });

  it("prepare-extra-key", async () => {
    const counts = { commit: 0, get: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3PreparedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const result = await source.prepare({ ...LEGAL_PREPARE, zzz: true });
    expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(counts.commit).toBe(0);
  });

  it("inspect-prepared and inspect-absent", async () => {
    const counts = { commit: 0, get: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3PreparedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const prepared = await source.prepare(LEGAL_PREPARE);
    expect(prepared.status).toBe("ok");
    const commitsAfterPrepare = counts.commit;
    const hit = await source.inspect({
      schemaVersion: 1,
      originalPreparedEffectRef: LEGAL_PREPARE.effectRef,
    });
    expect(hit.status).toBe("ok");
    if (hit.status !== "ok") return;
    expect(hit.value.state).toBe("prepared");
    expect(counts.commit).toBe(commitsAfterPrepare);
    const missing = await source.inspect({
      schemaVersion: 1,
      originalPreparedEffectRef: Object.freeze({ kind: "effect", id: "effect-missing", revision: 1 }),
    });
    expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(commitsAfterPrepare);
  });

  it("factory-extra-key", () => {
    expect(() => createM3PreparedEffectSourceV1({
      schemaVersion: 1,
      store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0, get: 0 }),
      runtimeOwner: OWNER,
      zzz: true,
    })).toThrow();
    try {
      createM3PreparedEffectSourceV1({
        schemaVersion: 1,
        store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0, get: 0 }),
        runtimeOwner: OWNER,
        zzz: true,
      });
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });

  it("post-factory store replacement is a no-op", async () => {
    const counts = { commit: 0, get: 0 };
    const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const store = wrapStore(kernel, counts) as {
      get: typeof kernel.get;
      commit: typeof kernel.commit;
      list: typeof kernel.list;
    };
    const source = createM3PreparedEffectSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    store.get = async () => null;
    store.commit = async () => {
      throw new Error("replaced");
    };
    const result = await source.prepare(LEGAL_PREPARE);
    expect(result.status).toBe("ok");
    expect(counts.commit).toBe(1);
  });
});
