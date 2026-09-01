import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type OwnerScope } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createAdminFreezeService } from "../../src/admin/core/application/freeze-service.js";
import { createProductFunctionPrepareFreezePersist } from "../../src/function/core/application/prepare-freeze-persist.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
} from "../../src/admin/core/domain/snapshot.js";
import {
  createAdminStoredRecordCodec,
  createLiveAdminStoredRecord,
  type AdminStoredRecord,
} from "../../src/admin/core/domain/stored-record.js";
import { createAdminTombstoneCodec } from "../../src/admin/core/domain/tombstone.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

type Definition = Readonly<{ readonly label: string }>;

type Expected = Readonly<{
  result: "error";
  code: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-freeze-persist";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-06-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-06/prepare-freeze-persist.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-freeze-persist.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key", "same-ref"]);
const OWNER = Object.freeze({
  appId: "prologue.prepare.freeze.persist",
  ownerSubjectId: "owner-005-b",
}) satisfies OwnerScope;
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 });
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-005-b"));
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

function utf8(value: string): Uint8Array {
  return ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  output[0] = (bytes.byteLength >>> 24) & 255;
  output[1] = (bytes.byteLength >>> 16) & 255;
  output[2] = (bytes.byteLength >>> 8) & 255;
  output[3] = bytes.byteLength & 255;
  output.set(bytes, 4);
  return output;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function definitionCodec<K extends string>(kind: K): AdminSnapshotCodec<K, Definition> {
  return Object.freeze({
    kind,
    schemaVersion: "1",
    maxCanonicalBytes: 1024,
    parse(input: unknown): Definition {
      if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
        throw new Error("invalid");
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, "label");
      if (
        Reflect.ownKeys(input).length !== 1 ||
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        typeof descriptor.value !== "string"
      ) {
        throw new Error("invalid");
      }
      return Object.freeze({ label: descriptor.value });
    },
    canonicalBytes(value: Readonly<Definition>): Uint8Array {
      return utf8(JSON.stringify({ label: value.label }));
    },
  });
}

function snapshotCodec<K extends string>(kind: K): CanonicalStoreCodec<AdminSnapshot<K, Definition>> {
  const prefix = utf8(`prepare-freeze-persist-snapshot-v1:${kind}\0`);
  return Object.freeze({
    codecId: `prepare-freeze-persist-snapshot-${kind}`,
    codecVersion: 1,
    encode(snapshot: Readonly<AdminSnapshot<K, Definition>>): Uint8Array {
      const body = JSON.stringify({
        kind: snapshot.ref.kind,
        id: snapshot.ref.id,
        revision: snapshot.ref.revision,
        appId: snapshot.owner.appId,
        ownerSubjectId: snapshot.owner.ownerSubjectId,
        state: snapshot.state,
        fingerprint: snapshot.fingerprint,
        label: snapshot.value.label,
        createdAtMs: snapshot.createdAtMs,
        updatedAtMs: snapshot.updatedAtMs,
      });
      return concatBytes([prefix, frame(utf8(body))]);
    },
    decode(bytes: Uint8Array): Readonly<AdminSnapshot<K, Definition>> {
      const source = new Uint8Array(bytes);
      if (
        source.byteLength < prefix.byteLength + 4 ||
        !prefix.every((byte, index) => source[index] === byte)
      ) {
        throw new Error("corrupt");
      }
      const offset = prefix.byteLength;
      const length =
        ((source[offset] ?? 0) * 16777216) +
        ((source[offset + 1] ?? 0) << 16) +
        ((source[offset + 2] ?? 0) << 8) +
        (source[offset + 3] ?? 0);
      if (offset + 4 + length !== source.byteLength) throw new Error("corrupt");
      const parsed = JSON.parse(DECODER.decode(source.subarray(offset + 4))) as {
        kind: K;
        id: string;
        revision: number;
        appId: string;
        ownerSubjectId: string;
        state: "active" | "disabled";
        fingerprint: `sha256:${string}`;
        label: string;
        createdAtMs: number;
        updatedAtMs: number;
      };
      return Object.freeze({
        ref: Object.freeze({ kind: parsed.kind, id: parsed.id, revision: parsed.revision }),
        owner: Object.freeze({ appId: parsed.appId, ownerSubjectId: parsed.ownerSubjectId }),
        state: parsed.state,
        fingerprint: parsed.fingerprint,
        value: Object.freeze({ label: parsed.label }),
        createdAtMs: parsed.createdAtMs,
        updatedAtMs: parsed.updatedAtMs,
      });
    },
  });
}

function makeSnapshot<K extends string>(
  kind: K,
  id: string,
  revision: number,
  label: string,
): AdminSnapshot<K, Definition> {
  const definition = canonicalizeAdminDefinition({ label }, definitionCodec(kind));
  return createImmutableAdminSnapshot({
    ref: Object.freeze({ kind, id, revision }),
    owner: OWNER,
    state: "active",
    definition,
    createdAtMs: 1700000000000,
    updatedAtMs: 1700000000000,
  });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

function countingFreeze() {
  const calls: unknown[] = [];
  return Object.freeze({
    calls,
    freeze: async (input: unknown) => {
      calls.push(input);
      throw new Error("freeze-should-not-run");
    },
  });
}

async function seedRecord<K extends string>(
  store: AtomicStorePort,
  kind: K,
  codec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>,
  snapshot: AdminSnapshot<K, Definition>,
): Promise<void> {
  const record = createLiveAdminStoredRecord(snapshot);
  const base = Object.freeze({
    owner: OWNER,
    kind,
    id: snapshot.ref.id,
    expectedRevision: 0,
    value: record,
    codec,
  });
  await store.commit({
    ...base,
    idempotencyKey: `seed-${kind}-${snapshot.ref.id}`,
    inputFingerprint: computeAtomicCommitFingerprint(base),
  });
}

async function makeLive() {
  const functionCodec = createAdminStoredRecordCodec({
    kind: "product-function",
    registrationVersion: 1,
    snapshotCodec: snapshotCodec("product-function"),
    tombstoneCodec: createAdminTombstoneCodec("product-function"),
  });
  const contractCodec = createAdminStoredRecordCodec({
    kind: "contract",
    registrationVersion: 1,
    snapshotCodec: snapshotCodec("contract"),
    tombstoneCodec: createAdminTombstoneCodec("contract"),
  });
  const inner = createAtomicStoreKernel({
    cursorEpoch: sha256Digest(utf8("cursor-005-b")),
  });
  const counts = { functionFreeze: 0, contractFreeze: 0, bundleCommit: 0 };
  const store: AtomicStorePort = Object.freeze({
    get: async <T>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => inner.get(input),
    list: async <T>(input: StoreList<T>) => inner.list(input),
    commit: async <T>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      if (input.kind === "frozen-resource-bundle") counts.bundleCommit += 1;
      return inner.commit(input);
    },
  });
  const functionSnapshot = makeSnapshot("product-function", "fn-1", 1, "function");
  const inputSnapshot = makeSnapshot("contract", "z-in", 1, "input");
  const outputSnapshot = makeSnapshot("contract", "a-out", 1, "output");
  await seedRecord(store, "product-function", functionCodec, functionSnapshot);
  await seedRecord(store, "contract", contractCodec, inputSnapshot);
  await seedRecord(store, "contract", contractCodec, outputSnapshot);
  const clock = Object.freeze({
    now: () => Object.freeze({
      wallTimeMs: 1700000001000,
      monotonicMs: 1000,
      clockFingerprint: "clock-005-b",
    }),
  });
  const functionService = createAdminFreezeService({
    owner: OWNER,
    resourceKind: "product-function" as const,
    deletePolicy: "preserve_frozen_snapshot",
    store,
    clock,
    storedRecordCodec: functionCodec,
  });
  const contractService = createAdminFreezeService({
    owner: OWNER,
    resourceKind: "contract" as const,
    deletePolicy: "preserve_frozen_snapshot",
    store,
    clock,
    storedRecordCodec: contractCodec,
  });
  const functionHost = Object.freeze({
    freeze: async (input: unknown) => {
      counts.functionFreeze += 1;
      return functionService.freeze(input as never);
    },
  });
  const contractHost = Object.freeze({
    freeze: async (input: unknown) => {
      counts.contractFreeze += 1;
      return contractService.freeze(input as never);
    },
  });
  const persist = createProductFunctionPrepareFreezePersist({
    functionFreeze: functionHost,
    contractFreeze: contractHost,
    capabilityContextDigest: CONTEXT,
  });
  return Object.freeze({
    persist,
    counts,
    functionSnapshot,
    inputSnapshot,
    outputSnapshot,
    legalInput: Object.freeze({
      sessionRef: SESSION_REF,
      operationRef: OPERATION_REF,
      functionRef: functionSnapshot.ref,
      functionFingerprint: functionSnapshot.fingerprint,
      inputContractRef: inputSnapshot.ref,
      inputContractFingerprint: inputSnapshot.fingerprint,
      outputContractRef: outputSnapshot.ref,
      outputContractFingerprint: outputSnapshot.fingerprint,
      functionIdempotencyKey: "pfp:function:legal",
      contractIdempotencyKey: "pfp:contracts:legal",
    }),
  });
}

describe("WO-ITEM-06-005-B persistProductFunctionPrepareFreezeBundlesV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-freeze-persist");
    }
  });

  it.each(FIXTURE.cases)("$id rejects before freeze", async (row) => {
    const functionHost = countingFreeze();
    const contractHost = countingFreeze();
    const persist = createProductFunctionPrepareFreezePersist({
      functionFreeze: functionHost,
      contractFreeze: contractHost,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() => persist.persist(row.input));
    expect(error).toMatchObject({ code: row.expected.code });
    expect(functionHost.calls).toEqual([]);
    expect(contractHost.calls).toEqual([]);
  });

  it("live persist writes Function then Contract via existing freeze", async () => {
    const live = await makeLive();
    const result = await live.persist.persist(live.legalInput);
    expect(live.counts.functionFreeze).toBe(1);
    expect(live.counts.contractFreeze).toBe(1);
    expect(live.counts.bundleCommit).toBe(2);
    expect(result.functionReceipt.resources).toHaveLength(1);
    expect(result.functionReceipt.resources[0]?.snapshot.ref).toEqual(live.functionSnapshot.ref);
    expect(result.contractReceipt.resources).toHaveLength(2);
    expect(result.contractReceipt.resources.map((entry) => entry.snapshot.ref)).toEqual([
      live.outputSnapshot.ref,
      live.inputSnapshot.ref,
    ]);
    expect(result.functionReceipt.sessionRef).toEqual(SESSION_REF);
    expect(result.functionReceipt.operationRef).toEqual(OPERATION_REF);
    expect(result.functionReceipt.capabilityContextDigest).toBe(CONTEXT);
    expect(result.contractReceipt.capabilityContextDigest).toBe(CONTEXT);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("same-key replay returns original receipts without a second commit", async () => {
    const live = await makeLive();
    const first = await live.persist.persist(live.legalInput);
    live.counts.bundleCommit = 0;
    live.counts.functionFreeze = 0;
    live.counts.contractFreeze = 0;
    const second = await live.persist.persist(live.legalInput);
    expect(second.functionReceipt.receiptDigest).toBe(first.functionReceipt.receiptDigest);
    expect(second.contractReceipt.receiptDigest).toBe(first.contractReceipt.receiptDigest);
    expect(live.counts.functionFreeze).toBe(1);
    expect(live.counts.contractFreeze).toBe(1);
    expect(live.counts.bundleCommit).toBe(0);
  });

  it("stale Function does not call Contract freeze", async () => {
    const live = await makeLive();
    const error = await captureError(() =>
      live.persist.persist({
        ...live.legalInput,
        functionFingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
      }),
    );
    expect(error).toMatchObject({ code: "FINGERPRINT_MISMATCH" });
    expect(live.counts.functionFreeze).toBe(1);
    expect(live.counts.contractFreeze).toBe(0);
    expect(live.counts.bundleCommit).toBe(0);
  });

  it("rejects a factory that omits capability digest or freeze", () => {
    expect(() =>
      createProductFunctionPrepareFreezePersist({
        functionFreeze: countingFreeze(),
        contractFreeze: countingFreeze(),
      }),
    ).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
  });

  it("source only orchestrates accepted freeze and never names createAdminFreezeService", () => {
    expect(SOURCE).toContain("compileProductFunctionPrepareFreezePlanV1");
    expect(SOURCE).toContain("capabilityContextDigest");
    expect(SOURCE).toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
    expect(deriveOwnerNamespaceDigest({
      appId: OWNER.appId,
      ownerSubjectId: OWNER.ownerSubjectId,
    }).startsWith("sha256:")).toBe(true);
  });
});
