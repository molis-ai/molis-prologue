import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCapableStore,
  type AtomicBatchCommitInput,
  type AtomicBatchInspectInput,
  type AtomicBatchStorePort,
  type AtomicStorePort,
} from "../../src/kernel/store.js";
import { hashAtomicBatchCommitIdentity } from "../../src/kernel/atomic-commit-fingerprint.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import { createFaultHost } from "../../src/testing/fault-host.js";
import {
  createMemoryHost,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

const OWNER = Object.freeze({
  appId: "com.prologue.atomic-batch",
  ownerSubjectId: "owner:atomic-batch",
});
const OWNER_DIGEST = deriveOwnerNamespaceDigest(OWNER);
const KIND = "app-data-header";
const CODEC_ID = "app-data-header-v1";
const RESERVED_BATCH_KINDS = Object.freeze([
  "permission-snapshot",
  "result-resource-head",
  "result-resource-use",
  "result-resource-refgate",
  "model-network-dispatch",
  "authorization-grant",
  "storage-txn-handle",
] as const);
const SEED = `sha256:${"9".repeat(64)}` as const;
const TEXT_CODEC = Object.freeze({
  codecId: CODEC_ID,
  codecVersion: 1,
  encode(value: Readonly<string>): Uint8Array {
    return new TextEncoder().encode(value);
  },
  decode(bytes: Uint8Array): Readonly<string> {
    return new TextDecoder().decode(bytes);
  },
});

function batchInput(
  ids: readonly [string, string],
  expectedRevision: number,
  values: readonly [string, string],
  idempotencyKey: string,
): AtomicBatchCommitInput<string> {
  const items = ids.map((id, index) => {
    const value = values[index] as string;
    return Object.freeze({
      id,
      expectedRevision,
      value,
      inputFingerprint: computeAtomicCommitFingerprint(Object.freeze({
        owner: OWNER,
        kind: KIND,
        id,
        expectedRevision,
        codec: TEXT_CODEC,
        value,
      })),
    });
  });
  const inputFingerprint = hashAtomicBatchCommitIdentity(Object.freeze({
    ownerDigest: OWNER_DIGEST,
    kind: KIND,
    codecId: CODEC_ID,
    codecVersion: 1,
    items: Object.freeze(items.map((item) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      valueDigest: sha256Digest(TEXT_CODEC.encode(item.value)),
      inputFingerprint: item.inputFingerprint,
    }))),
  }));
  return Object.freeze({
    owner: OWNER,
    kind: KIND,
    codec: TEXT_CODEC,
    items: Object.freeze(items),
    idempotencyKey,
    inputFingerprint,
  });
}

function inspectInput(input: AtomicBatchCommitInput<string>): AtomicBatchInspectInput {
  return Object.freeze({
    owner: input.owner,
    kind: input.kind,
    codecId: input.codec.codecId,
    codecVersion: input.codec.codecVersion,
    items: Object.freeze(input.items.map((item) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      valueDigest: sha256Digest(input.codec.encode(item.value)),
      inputFingerprint: item.inputFingerprint,
    }))),
    idempotencyKey: input.idempotencyKey,
    inputFingerprint: input.inputFingerprint,
  });
}

function batchStore(store: AtomicStorePort): AtomicBatchStorePort {
  const descriptor = Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE);
  expect(descriptor).toMatchObject({
    enumerable: false,
    configurable: false,
    writable: false,
  });
  expect(Object.isFrozen(store)).toBe(true);
  expect(Object.isFrozen(descriptor?.value)).toBe(true);
  return (store as AtomicBatchCapableStore)[ATOMIC_BATCH_STORE];
}

function request(capabilities: readonly MemoryHostCapabilityId[]) {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 }),
    }),
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze(capabilities.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    }))),
    optionalCapabilities: Object.freeze([]),
  });
}

function memoryHost(capabilities: readonly MemoryHostCapabilityId[], onSample?: () => void) {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: Object.freeze([...capabilities]),
    secureContentMode: "disabled" as const,
    clock: Object.freeze({
      now() {
        onSample?.();
        return Object.freeze({
          wallTimeMs: 10_000,
          monotonicMs: 5_000,
          clockFingerprint: "clock:atomic-batch",
        });
      },
    }),
  }));
}

describe("ITEM-02 generic atomic batch", () => {
  it("locks the independent 666-byte fingerprint oracle and caller order", async () => {
    const fixture = JSON.parse(await readFile(
      new URL("../fixtures/item-02/atomic-batch-v1.json", import.meta.url),
      "utf8",
    )) as { literal: string; byteLength: number; digest: string };
    expect(Buffer.byteLength(fixture.literal, "utf8")).toBe(666);
    expect(createHash("sha256").update(fixture.literal, "utf8").digest("hex"))
      .toBe(fixture.digest.slice(7));
    const identity = Object.freeze({
      ownerDigest: `sha256:${"a".repeat(64)}`,
      kind: KIND,
      codecId: CODEC_ID,
      codecVersion: 1,
      items: Object.freeze([
        Object.freeze({
          id: "collection:a",
          expectedRevision: 0,
          valueDigest: `sha256:${"b".repeat(64)}`,
          inputFingerprint: `sha256:${"d".repeat(64)}`,
        }),
        Object.freeze({
          id: "collection:b",
          expectedRevision: 2,
          valueDigest: `sha256:${"e".repeat(64)}`,
          inputFingerprint: `sha256:${"f".repeat(64)}`,
        }),
      ]),
    });
    expect(hashAtomicBatchCommitIdentity(identity)).toBe(fixture.digest);
    for (const kind of RESERVED_BATCH_KINDS) {
      expect(() => hashAtomicBatchCommitIdentity(Object.freeze({ ...identity, kind })))
        .toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    }
  });

  it("commits and inspects one ordered batch on the shared Atomic kernel", async () => {
    const kernel = createAtomicStoreKernel(Object.freeze({
      cursorEpoch: `sha256:${"1".repeat(64)}`,
    }));
    const companion = batchStore(kernel);
    const input = batchInput(["collection:a", "collection:b"], 0, ["alpha", "beta"], "batch:key");
    const ordinaryCore = Object.freeze({
      owner: OWNER,
      kind: KIND,
      id: "collection:ordinary",
      expectedRevision: 0,
      value: "ordinary",
      codec: TEXT_CODEC,
    });
    await kernel.commit(Object.freeze({
      ...ordinaryCore,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(ordinaryCore),
    }));
    expect(await companion.inspectBatch(inspectInput(input))).toEqual({
      kind: "absent",
      current: [
        { id: "collection:a", fact: { kind: "absent" } },
        { id: "collection:b", fact: { kind: "absent" } },
      ],
    });
    const committed = await companion.commitBatch(input);
    expect(committed).toMatchObject({ kind: "committed", receipt: { items: [{ revision: 1 }, { revision: 1 }] } });
    expect(await companion.commitBatch(input)).toEqual(committed);
    expect(await companion.inspectBatch(inspectInput(input))).toEqual({
      kind: "committed",
      receipt: committed.kind === "committed" ? committed.receipt : undefined,
    });
  });

  it("keeps Memory batch capability independent and gates before Clock/state", async () => {
    let missingSamples = 0;
    const missing = memoryHost(["clock.monotonic@1"], () => { missingSamples += 1; });
    const input = batchInput(["collection:a", "collection:b"], 0, ["alpha", "beta"], "batch:key");
    await expect(batchStore(missing.atomicStore).commitBatch(input)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
    await missing.handshake(request(["clock.monotonic@1"]));
    expect(missingSamples).toBe(1);
    let encodeCalls = 0;
    const countingCodec = Object.freeze({
      ...TEXT_CODEC,
      encode(value: Readonly<string>): Uint8Array {
        encodeCalls += 1;
        return TEXT_CODEC.encode(value);
      },
    });
    const countedInput = Object.freeze({ ...input, codec: countingCodec });
    await expect(batchStore(missing.atomicStore).commitBatch(countedInput)).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(encodeCalls).toBe(input.items.length * 3);
    expect(missingSamples).toBe(1);

    let batchOnlySamples = 0;
    const batchOnly = memoryHost(
      ["clock.monotonic@1", "storage.atomic-batch@1"],
      () => { batchOnlySamples += 1; },
    );
    const receipt = await batchOnly.handshake(request(["clock.monotonic@1", "storage.atomic-batch@1"]));
    expect(receipt.manifest.capabilities.map((row) => row.id)).toEqual([
      "clock.monotonic@1",
      "storage.atomic-batch@1",
    ]);
    expect(batchOnlySamples).toBe(1);
    const batchOnlyStore = batchStore(batchOnly.atomicStore);
    const reservedCommit = Object.freeze({ ...input, kind: RESERVED_BATCH_KINDS[0] });
    const reservedInspect = Object.freeze({
      ...inspectInput(input),
      kind: RESERVED_BATCH_KINDS[0],
    });
    await expect(batchOnlyStore.commitBatch(reservedCommit)).rejects.toMatchObject({
      code: "RUNTIME_OPTIONS_INVALID",
    });
    await expect(batchOnlyStore.inspectBatch(reservedInspect)).rejects.toMatchObject({
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(batchOnlySamples).toBe(1);
    expect(await batchOnlyStore.inspectBatch(inspectInput(input))).toMatchObject({ kind: "absent" });
    expect(await batchOnlyStore.commitBatch(input)).toMatchObject({ kind: "committed" });
    expect(batchOnlySamples).toBe(2);
    await expect(batchOnly.atomicStore.get({} as never)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  });

  it("FaultHost after gate ignores CAS conflict and fires on the next committed batch", async () => {
    const delegate = memoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
    await delegate.handshake(request(["clock.monotonic@1", "storage.atomic-batch@1"]));
    const seeded = batchInput(["collection:a", "collection:b"], 0, ["alpha", "beta"], "batch:seed");
    await batchStore(delegate.atomicStore).commitBatch(seeded);

    const fault = createFaultHost(Object.freeze({
      schemaVersion: 1 as const,
      delegate,
      plan: Object.freeze({
        schemaVersion: 1 as const,
        faultId: "fault:batch-after",
        pointId: "atomic.commit.after-commit-before-receipt" as const,
        occurrence: 1,
      }),
    }));
    const conflict = batchInput(["collection:a", "collection:b"], 0, ["other", "values"], "batch:conflict");
    expect(await batchStore(fault.host.atomicStore).commitBatch(conflict)).toEqual({
      kind: "revision_conflict",
      id: "collection:a",
      currentRevision: 1,
    });
    expect(fault.inspect()).toMatchObject({ state: "armed", reached: 0 });

    const next = batchInput(["collection:c", "collection:d"], 0, ["gamma", "delta"], "batch:next");
    await expect(batchStore(fault.host.atomicStore).commitBatch(next)).rejects.toMatchObject({
      code: "HOST_TRANSPORT_UNAVAILABLE",
    });
    expect(fault.inspect()).toMatchObject({ state: "fired", reached: 1 });
    expect(await batchStore(fault.host.atomicStore).inspectBatch(inspectInput(next)))
      .toMatchObject({ kind: "committed" });
  });
});
