import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { AtomicStorePort, CanonicalStoreData, StoreCommit, StoreGet, StoreList } from "../../src/host/contract.js";
import { bindUsageReceiptCommitV2 } from "../../src/model/application/commit-usage.js";
import { createTokenUsageObservationV1, prepareUsageReceiptV2 } from "../../src/model/domain/usage.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const SOURCE = readFileSync(new URL("../../src/model/application/commit-usage.ts", import.meta.url), "utf8");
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
  return bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1 as const, store, owner: OWNER }));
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
    expect(SOURCE.match(/bindUsageReceiptStoreV2/g)).toHaveLength(2);
    expect(SOURCE).not.toMatch(/new Map<[^>]*UsageReceipt|usage(Cache|Ledger)|latest/i);
  });
});
