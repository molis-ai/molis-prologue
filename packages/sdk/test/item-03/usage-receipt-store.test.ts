import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { AtomicStorePort, CanonicalStoreCodec, CanonicalStoreData, StoreCommit, StoreGet, StoreList } from "../../src/host/contract.js";
import { computeAtomicCommitFingerprint } from "../../src/kernel/store.js";
import { bindUsageReceiptStoreV2, USAGE_RECEIPT_STORE_CODEC_V2 } from "../../src/model/application/usage-receipt-store.js";
import { createTokenUsageObservationV1, prepareFrozenUsagePricingV1, prepareUsageReceiptV2, type UsageReceiptV2 } from "../../src/model/domain/usage.js";
import { USAGE_RECEIPT_CODEC_ID, USAGE_RECEIPT_CODEC_VERSION, USAGE_RECEIPT_STORE_KIND } from "../../src/model/ports/usage-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "prologue.test", ownerSubjectId: "usage-store-owner" });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation:usage-store", revision: 3 });
const ATTEMPT_REF = Object.freeze({ kind: "attempt" as const, id: "attempt:usage-store", revision: 2 });
const D = (label: string): `sha256:${string}` => `sha256:${createHash("sha256").update(label).digest("hex")}`;

function makeReceipt(
  label = "base",
  operationRef = OPERATION_REF,
  attemptRef = ATTEMPT_REF,
): UsageReceiptV2 {
  const tokenUsage = createTokenUsageObservationV1(Object.freeze({
    schemaVersion: 1 as const, provenance: "reported" as const, inputTokens: 10, outputTokens: 20,
  }));
  const pricing = prepareFrozenUsagePricingV1(Object.freeze({
    schemaVersion: 1 as const, currency: "USD" as const,
    inputUsdMicrosPerMillion: 1_000_000, outputUsdMicrosPerMillion: 2_000_000, priceVersion: "price-v1",
  }));
  return prepareUsageReceiptV2(Object.freeze({
    schemaVersion: 2 as const, tokenUsage, operationRef, attemptRef,
    terminalFingerprint: D("terminal:" + label),
    resolution: Object.freeze({
      resolutionReceiptDigest: D("resolution"),
      frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle:usage", revision: 1 }),
      frozenBundleReceiptDigest: D("bundle"),
      modelRef: Object.freeze({ kind: "model" as const, id: "model:usage", revision: 4 }),
      modelFingerprint: D("model"), providerId: "openai",
      adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "provider-adapter:openai", revision: 1 }),
      adapterDescriptorDigest: D("adapter"),
    }), recordedAtMs: 100, recordedMonotonicMs: 50, clockFingerprint: "clock:usage-store", pricing,
  }));
}

function makeAtomic() {
  const kernel = createAtomicStoreKernel({ cursorEpoch: D("usage-store-cursor") });
  let getCalls = 0;
  let commitCalls = 0;
  const store: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => { getCalls += 1; return kernel.get(input); },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => kernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>) => { commitCalls += 1; return kernel.commit(input); },
  });
  return { kernel, store, counts: () => ({ getCalls, commitCalls }) };
}

function bind(store: Readonly<{ get: AtomicStorePort["get"]; commit: AtomicStorePort["commit"] }>) {
  return bindUsageReceiptStoreV2(Object.freeze({ schemaVersion: 1 as const, store, owner: OWNER }));
}

describe("CTR-ITEM-03-087 usage receipt Store V2", () => {
  it("persists, validates, inspects, gets and replays one immutable schema2 row", async () => {
    const parts = makeAtomic();
    const repository = bind(parts.store);
    const receipt = makeReceipt();
    expect(await repository.inspect({ schemaVersion: 1, ref: receipt.ref })).toEqual({ state: "absent" });
    const first = await repository.persist({ schemaVersion: 1, receipt, idempotencyKey: "usage-store:first" });
    expect(first).toEqual(receipt);
    expect(await repository.get({ schemaVersion: 1, ref: receipt.ref })).toEqual(receipt);
    expect(await repository.inspect({ schemaVersion: 1, ref: receipt.ref })).toEqual({ state: "present", receipt });
    expect(await repository.persist({ schemaVersion: 1, receipt, idempotencyKey: "usage-store:replay" })).toEqual(receipt);
    expect(parts.counts().commitCalls).toBe(1);
    expect(Object.isFrozen(first)).toBe(true);
    expect(USAGE_RECEIPT_STORE_CODEC_V2.codecId).toBe(USAGE_RECEIPT_CODEC_ID);
    expect(USAGE_RECEIPT_STORE_CODEC_V2.codecVersion).toBe(2);
    expect(USAGE_RECEIPT_CODEC_VERSION).toBe(2);
  });

  it("rejects a different stable source for the same operation+attempt ref", async () => {
    const repository = bind(makeAtomic().store);
    await repository.persist({ schemaVersion: 1, receipt: makeReceipt("a"), idempotencyKey: "usage-store:a" });
    await expect(repository.persist({ schemaVersion: 1, receipt: makeReceipt("b"), idempotencyKey: "usage-store:b" }))
      .rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
  });

  it("treats an old codec/schema1 row as STORAGE_CORRUPT without dual-read", async () => {
    const parts = makeAtomic();
    const receipt = makeReceipt();
    const oldCodec: CanonicalStoreCodec<Readonly<object>> = Object.freeze({
      codecId: USAGE_RECEIPT_CODEC_ID, codecVersion: 1,
      encode: (value) => new TextEncoder().encode(JSON.stringify(value)),
      decode: (bytes) => JSON.parse(new TextDecoder().decode(bytes)) as Readonly<object>,
    });
    const base = Object.freeze({
      owner: OWNER, kind: USAGE_RECEIPT_STORE_KIND, id: receipt.ref.id, expectedRevision: 0,
      value: Object.freeze({ schemaVersion: 1, ref: receipt.ref, resolutionRef: { kind: "model-resolution-receipt", id: "old", revision: 1 } }),
      codec: oldCodec,
    });
    await parts.store.commit(Object.freeze({ ...base, idempotencyKey: "old-schema1",
      inputFingerprint: computeAtomicCommitFingerprint(base) }));
    await expect(bind(parts.store).inspect({ schemaVersion: 1, ref: receipt.ref }))
      .rejects.toMatchObject({ code: "STORAGE_CORRUPT", recovery: "manual_storage_repair" });
  });

  it("does zero post-read and zero retry after any Atomic commit throw", async () => {
    let getCalls = 0;
    let commitCalls = 0;
    const receiver = {
      get: async function () { expect(this).toBe(receiver); getCalls += 1; return null; },
      commit: async function () { expect(this).toBe(receiver); commitCalls += 1; throw Object.freeze({ code: "REVISION_CONFLICT" }); },
      list: async () => { throw new Error("unreachable"); },
    };
    const repository = bind(receiver as unknown as AtomicStorePort);
    await expect(repository.persist({ schemaVersion: 1, receipt: makeReceipt(), idempotencyKey: "loss" }))
      .rejects.toMatchObject({ code: "USAGE_UNAVAILABLE", retry: "same_operation" });
    expect({ getCalls, commitCalls }).toEqual({ getCalls: 1, commitCalls: 1 });
  });

  it("rejects a valid foreign row returned for a different requested receipt ref", async () => {
    const parts = makeAtomic();
    const foreign = makeReceipt("foreign-ref",
      Object.freeze({ kind: "operation" as const, id: "operation:foreign-usage-store", revision: 1 }),
      Object.freeze({ kind: "attempt" as const, id: "attempt:foreign-usage-store", revision: 1 }));
    await bind(parts.store).persist({ schemaVersion: 1, receipt: foreign, idempotencyKey: "foreign-ref" });
    const crossed = Object.freeze({
      get: <T extends CanonicalStoreData>(input: StoreGet<T>) => parts.kernel.get(Object.freeze({
        ...input, id: foreign.ref.id,
      })),
      commit: parts.store.commit,
    });
    await expect(bind(crossed).inspect({ schemaVersion: 1, ref: makeReceipt().ref }))
      .rejects.toMatchObject({ code: "STORAGE_CORRUPT", recovery: "manual_storage_repair" });
  });

  it("rejects foreign-owner, codec-version and value-digest envelope drift", async () => {
    const parts = makeAtomic();
    const receipt = makeReceipt("envelope-drift");
    const foreignOwner = Object.freeze({ appId: "prologue.test", ownerSubjectId: "foreign-usage-owner" });
    const foreignRepository = bindUsageReceiptStoreV2(Object.freeze({
      schemaVersion: 1 as const, store: parts.store, owner: foreignOwner,
    }));
    await foreignRepository.persist({ schemaVersion: 1, receipt, idempotencyKey: "foreign-owner" });
    const foreignOwnerStore = Object.freeze({
      get: <T extends CanonicalStoreData>(input: StoreGet<T>) => parts.kernel.get(Object.freeze({
        ...input, owner: foreignOwner,
      })),
      commit: parts.store.commit,
    });
    await expect(bind(foreignOwnerStore).inspect({ schemaVersion: 1, ref: receipt.ref }))
      .rejects.toMatchObject({ code: "STORAGE_CORRUPT" });

    const local = makeAtomic();
    await bind(local.store).persist({ schemaVersion: 1, receipt, idempotencyKey: "local-envelope" });
    for (const drift of [
      (row: NonNullable<Awaited<ReturnType<AtomicStorePort["get"]>>>) => Object.freeze({ ...row, codecVersion: 1 }),
      (row: NonNullable<Awaited<ReturnType<AtomicStorePort["get"]>>>) => Object.freeze({ ...row, valueDigest: D("wrong-envelope-value") }),
    ]) {
      const store = Object.freeze({
        get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => {
          const row = await local.kernel.get(input);
          return row === null ? null : drift(row) as typeof row;
        },
        commit: local.store.commit,
      });
      await expect(bind(store).inspect({ schemaVersion: 1, ref: receipt.ref }))
        .rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
    }
  });

  it("allows accepted Atomic Store extras but rejects accessor dependencies", () => {
    expect(() => bind(makeAtomic().store)).not.toThrow();
    let accesses = 0;
    const accessor = Object.defineProperties({}, {
      get: { enumerable: true, get() { accesses += 1; return async () => null; } },
      commit: { enumerable: true, value: async () => null },
    });
    expect(() => bind(accessor as never)).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
    expect(accesses).toBe(0);
  });
});
