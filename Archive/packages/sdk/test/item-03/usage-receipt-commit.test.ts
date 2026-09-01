import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { AtomicStorePort, CanonicalStoreData, StoreCommit, StoreGet, StoreList } from "../../src/host/contract.js";
import { bindUsageReceiptStoreV2 } from "../../src/model/adapters/usage-receipt-store.js";
import { bindUsageReceiptCommitV2 } from "../../src/model/core/application/commit-usage.js";
import { createTokenUsageObservationV1, prepareUsageReceiptV2 } from "../../src/model/core/domain/usage.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const SOURCE = readFileSync(new URL("../../src/model/core/application/commit-usage.ts", import.meta.url), "utf8");
const OWNER = Object.freeze({ appId: "prologue.test", ownerSubjectId: "usage-commit-owner" });
const D = (label: string): `sha256:${string}` => `sha256:${createHash("sha256").update(label).digest("hex")}`;

function receipt() {
  return prepareUsageReceiptV2(Object.freeze({
    schemaVersion: 2 as const,
    tokenUsage: createTokenUsageObservationV1(Object.freeze({
      schemaVersion: 1 as const, provenance: "unknown" as const,
      inputTokens: null, outputTokens: null, reasonCode: "provider_missing" as const,
    })),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation:commit", revision: 2 }),
    attemptRef: Object.freeze({ kind: "attempt" as const, id: "attempt:commit", revision: 1 }),
    terminalFingerprint: D("terminal"),
    resolution: Object.freeze({
      resolutionReceiptDigest: D("resolution"),
      frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle:commit", revision: 1 }),
      frozenBundleReceiptDigest: D("bundle"),
      modelRef: Object.freeze({ kind: "model" as const, id: "model:commit", revision: 1 }),
      modelFingerprint: D("model"), providerId: "openai",
      adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "adapter:commit", revision: 1 }),
      adapterDescriptorDigest: D("adapter"),
    }), recordedAtMs: 10, recordedMonotonicMs: 5, clockFingerprint: "clock:commit",
  }));
}

function application() {
  const kernel = createAtomicStoreKernel({ cursorEpoch: D("usage-commit-cursor") });
  const store: AtomicStorePort = Object.freeze({
    get: <T extends CanonicalStoreData>(input: StoreGet<T>) => kernel.get(input),
    list: <T extends CanonicalStoreData>(input: StoreList<T>) => kernel.list(input),
    commit: <T extends CanonicalStoreData>(input: StoreCommit<T>) => kernel.commit(input),
  });
  const repository = bindUsageReceiptStoreV2(Object.freeze({ schemaVersion: 1 as const, store, owner: OWNER }));
  return bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1 as const, repository }));
}

describe("CTR-ITEM-03-087 usage commit Application V2", () => {
  it("accepts only prepared receipt + key and exposes exact frozen commit/get/inspect", async () => {
    const app = application();
    expect(Object.keys(app)).toEqual(["commit", "get", "inspect"]);
    expect(Object.isFrozen(app)).toBe(true);
    const expected = receipt();
    expect(await app.inspect({ schemaVersion: 1, ref: expected.ref })).toEqual({ state: "absent" });
    expect(await app.commit({ schemaVersion: 1, receipt: expected, idempotencyKey: "usage-commit:first" })).toEqual(expected);
    expect(await app.get({ schemaVersion: 1, ref: expected.ref })).toEqual(expected);
    expect(await app.inspect({ schemaVersion: 1, ref: expected.ref })).toEqual({ state: "present", receipt: expected });
  });

  it.each([
    { schemaVersion: 1, receipt: receipt(), idempotencyKey: "x", source: {} },
    { schemaVersion: 1, source: {}, idempotencyKey: "x" },
    { schemaVersion: 1, receipt: receipt(), idempotencyKey: "x", clock: {} },
  ])("rejects obsolete source/Clock/extra command shape %#", async (input) => {
    await expect(application().commit(input as never)).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
  });

  it("contains no V1 shim, source preparation, Clock, second ledger, or retry", () => {
    for (const legacy of ["bindUsageReceiptCommitV1", "bindUsageReceiptStoreV1", "prepareUsageReceiptV1",
      "UsageReceiptV1", '"source"', "clock", "retry"]) expect(SOURCE).not.toContain(legacy);
    expect(SOURCE).not.toContain("bindUsageReceiptStoreV2");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain('"store"');
    expect(SOURCE).not.toContain('"owner"');
    expect(SOURCE).not.toMatch(/new Map<[^>]*UsageReceipt|usage(Cache|Ledger)|latest/i);
  });

  it("captures exact repository methods once and preserves their original receiver", async () => {
    const expected = receipt();
    const receivers: unknown[] = [];
    const repository = {
      persist: async function () { receivers.push(this); return expected; },
      get: async function () { receivers.push(this); return expected; },
      inspect: async function () {
        receivers.push(this);
        return Object.freeze({ state: "present" as const, receipt: expected });
      },
    };
    const originalPersist = repository.persist;
    const originalGet = repository.get;
    const originalInspect = repository.inspect;
    const app = bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1 as const, repository }));
    repository.persist = async () => { throw new Error("mutated persist"); };
    repository.get = async () => { throw new Error("mutated get"); };
    repository.inspect = async () => { throw new Error("mutated inspect"); };

    await expect(app.commit({ schemaVersion: 1, receipt: expected, idempotencyKey: "captured" }))
      .resolves.toBe(expected);
    await expect(app.get({ schemaVersion: 1, ref: expected.ref })).resolves.toBe(expected);
    await expect(app.inspect({ schemaVersion: 1, ref: expected.ref }))
      .resolves.toEqual({ state: "present", receipt: expected });
    expect(receivers).toEqual([repository, repository, repository]);
    expect(originalPersist).not.toBe(repository.persist);
    expect(originalGet).not.toBe(repository.get);
    expect(originalInspect).not.toBe(repository.inspect);
  });

  it("rejects obsolete bind input and malformed repository dependencies before invocation", () => {
    expect(() => bindUsageReceiptCommitV2(Object.freeze({
      schemaVersion: 1, store: {}, owner: OWNER,
    }))).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
    expect(() => bindUsageReceiptCommitV2(Object.freeze({
      schemaVersion: 1,
      repository: Object.freeze({ persist: async () => receipt(), get: async () => receipt(),
        inspect: async () => ({ state: "absent" }), extra: true }),
    }))).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));

    let accessorReads = 0;
    const accessorRepository = Object.defineProperties({}, {
      persist: { enumerable: true, get() { accessorReads += 1; return async () => receipt(); } },
      get: { enumerable: true, value: async () => receipt() },
      inspect: { enumerable: true, value: async () => ({ state: "absent" }) },
    });
    expect(() => bindUsageReceiptCommitV2(Object.freeze({
      schemaVersion: 1, repository: accessorRepository,
    }))).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
    expect(accessorReads).toBe(0);

    let proxyReads = 0;
    const proxied = new Proxy({
      persist: async () => receipt(), get: async () => receipt(),
      inspect: async () => ({ state: "absent" as const }),
    }, {
      ownKeys() { proxyReads += 1; throw new Error("proxy reflection denied"); },
      get() { proxyReads += 1; throw new Error("proxy property read denied"); },
    });
    expect(() => bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1, repository: proxied })))
      .toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
    expect(proxyReads).toBe(1);

    const inherited = Object.create({ persist: async () => receipt() }) as Record<string, unknown>;
    inherited.get = async () => receipt();
    inherited.inspect = async () => ({ state: "absent" });
    expect(() => bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1, repository: inherited })))
      .toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
  });
});
