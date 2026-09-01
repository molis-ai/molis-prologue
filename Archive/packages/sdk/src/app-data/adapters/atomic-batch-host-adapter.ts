import type { HostCapabilityManifest } from "../../host/contract.js";
import { validateHostManifest } from "../../host/manifest.js";
import {
  computeAtomicCommitFingerprint,
  hashAtomicBatchCommitIdentity,
  restoreAtomicBatchCommitInput,
  restoreAtomicBatchInspectInput,
  snapshotAtomicBatchCommitInput,
  snapshotAtomicBatchInspectInput,
} from "../../kernel/atomic-commit-fingerprint.js";
import { deriveOwnerNamespaceDigest, type OwnerScope } from "../../kernel/identity.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCommitInput,
  type AtomicBatchInspection,
  type AtomicBatchStorePort,
  type AtomicStorePort,
  type CanonicalStoreData,
  type StoreCommitReceipt,
} from "../../kernel/store.js";
import {
  validateAppDataRecordEnvelopeV1,
  type AppDataRecordEnvelopeV1,
} from "../core/domain/record.js";
import {
  APP_DATA_RECORD_CODEC_VERSION,
  APP_DATA_RECORD_ENVELOPE_CODEC_ID,
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";
import type {
  AppDataAtomicHeaderBatchV1,
  AppDataAtomicHeaderCommitPortV1,
} from "./app-data-batch-service.js";

export type AppDataAtomicHeaderInspectionV1 =
  | Readonly<{ status: "not_committed" }>
  | Readonly<{ status: "committed"; items: readonly StoreCommitReceipt[] }>
  | Readonly<{ status: "conflict" }>
  | Readonly<{ status: "reconciliation" }>;

export interface HostAppDataAtomicHeaderAdapterV1 {
  readonly commitPort: AppDataAtomicHeaderCommitPortV1;
  inspectAtomic(
    input: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderInspectionV1>;
}

type ClosedDataSnapshot = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

type PreparedRelationItem = Readonly<{
  id: string;
  expectedRevision: number;
  revision: number;
  inputFingerprint: `sha256:${string}`;
  valueDigest: `sha256:${string}`;
}>;

type PreparedBatch = Readonly<{
  commitInput: AtomicBatchCommitInput<CanonicalStoreData>;
  inspectInput: ReturnType<typeof restoreAtomicBatchInspectInput>;
  inputFingerprint: `sha256:${string}`;
  items: readonly PreparedRelationItem[];
}>;

const FACTORY_KEYS = ["store", "hostManifest"] as const;
const BATCH_KEYS = ["owner", "items"] as const;
const ITEM_KEYS = [
  "id",
  "expectedRevision",
  "value",
  "inputFingerprint",
  "idempotencyKey",
] as const;
const OWNER_KEYS = ["appId", "ownerSubjectId"] as const;
const BATCH_RESULT_COMMITTED_KEYS = ["kind", "receipt"] as const;
const BATCH_RESULT_CONFLICT_KEYS = ["kind", "id", "currentRevision"] as const;
const BATCH_RECEIPT_KEYS = ["schemaVersion", "inputFingerprint", "items"] as const;
const ITEM_RECEIPT_KEYS = [
  "ref",
  "previousRevision",
  "revision",
  "inputFingerprint",
  "valueDigest",
] as const;
const REF_KEYS = ["kind", "id", "revision"] as const;
const INSPECTION_ABSENT_KEYS = ["kind", "current"] as const;
const INSPECTION_CURRENT_KEYS = ["id", "fact"] as const;
const ABSENT_FACT_KEYS = ["kind"] as const;
const LIVE_FACT_KEYS = ["kind", "revision", "codecId", "codecVersion", "valueDigest"] as const;
const INSPECTION_COMMITTED_KEYS = ["kind", "receipt"] as const;
const INSPECTION_CONFLICT_KEYS = ["kind"] as const;
const BATCH_CAPABILITY = "storage.atomic-batch@1";
const BATCH_COMMAND = "plugin:prologue-host|atomic_batch_v1";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_REVISION = 2_147_483_647;

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function isObject(input: unknown): input is object {
  return (typeof input === "object" && input !== null) || typeof input === "function";
}

function readClosedDataObject(
  input: unknown,
  expectedKeys: readonly string[],
): ClosedDataSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    for (const key of expectedKeys) {
      if (!ownKeys.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    if (ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

function snapshotValue(snapshot: ClosedDataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function readDenseArray(
  input: unknown,
  minimum: number,
  maximum: number,
): readonly unknown[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor
      || !("value" in lengthDescriptor)
      || lengthDescriptor.value !== input.length
      || !Number.isSafeInteger(input.length)
      || input.length < minimum
      || input.length > maximum
    ) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== input.length + 1) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    for (const key of ownKeys) {
      if (key === "length") {
        continue;
      }
      if (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key)) {
        return undefined;
      }
      const index = Number(key);
      if (!Number.isSafeInteger(index) || index < 0 || index >= input.length) {
        return undefined;
      }
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isRevision(input: unknown): input is number {
  return typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= 0
    && input <= MAX_REVISION;
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function readOwner(input: unknown): Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
}> {
  const snapshot = readClosedDataObject(input, OWNER_KEYS);
  if (!snapshot) {
    return rejectOptions();
  }
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return rejectOptions();
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    return Object.freeze({ owner, ownerDigest: deriveOwnerNamespaceDigest(owner) });
  } catch {
    return rejectOptions();
  }
}

function refsEqual(
  left: Readonly<{ kind: string; id: string; revision: number }>,
  right: Readonly<{ kind: string; id: string; revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function prepareBatch(input: unknown): PreparedBatch {
  try {
    const root = readClosedDataObject(input, BATCH_KEYS);
    if (!root) {
      return rejectOptions();
    }
    const ownerResult = readOwner(snapshotValue(root, "owner"));
    const sourceItems = readDenseArray(snapshotValue(root, "items"), 1, 100);
    if (!sourceItems) {
      return rejectOptions();
    }

    const itemSnapshots: ClosedDataSnapshot[] = [];
    let commonKey: string | undefined;
    for (const sourceItem of sourceItems) {
      const item = readClosedDataObject(sourceItem, ITEM_KEYS);
      if (!item) {
        return rejectOptions();
      }
      const idempotencyKey = snapshotValue(item, "idempotencyKey");
      if (typeof idempotencyKey !== "string") {
        return rejectOptions();
      }
      if (commonKey === undefined) {
        commonKey = idempotencyKey;
      } else if (idempotencyKey !== commonKey) {
        return rejectOptions();
      }
      itemSnapshots.push(item);
    }
    if (commonKey === undefined) {
      return rejectOptions();
    }

    const codec = createAppDataRecordEnvelopeCodecV1();
    const seenIds = new Set<string>();
    let collectionRef: Readonly<{ kind: "app-data-collection"; id: string; revision: number }> | undefined;
    const commitItems: Array<Readonly<{
      id: string;
      expectedRevision: number;
      value: CanonicalStoreData;
      inputFingerprint: `sha256:${string}`;
    }>> = [];
    const fingerprintItems: Array<Readonly<{
      id: string;
      expectedRevision: number;
      valueDigest: `sha256:${string}`;
      inputFingerprint: `sha256:${string}`;
    }>> = [];

    for (const item of itemSnapshots) {
      const id = snapshotValue(item, "id");
      const expectedRevision = snapshotValue(item, "expectedRevision");
      const callerFingerprint = snapshotValue(item, "inputFingerprint");
      if (
        typeof id !== "string"
        || !isRevision(expectedRevision)
        || expectedRevision >= MAX_REVISION
        || !isDigest(callerFingerprint)
        || seenIds.has(id)
      ) {
        return rejectOptions();
      }
      seenIds.add(id);

      const validated = validateAppDataRecordEnvelopeV1(snapshotValue(item, "value"));
      if (validated.status !== "ok") {
        return rejectOptions();
      }
      const envelope = validated.value;
      if (
        envelope.owner.appId !== ownerResult.owner.appId
        || envelope.owner.ownerSubjectId !== ownerResult.owner.ownerSubjectId
        || envelope.ref.kind !== APP_DATA_RECORD_KIND
        || envelope.ref.id !== id
        || envelope.ref.revision !== expectedRevision + 1
      ) {
        return rejectOptions();
      }
      if (collectionRef === undefined) {
        collectionRef = envelope.collectionRef;
      } else if (!refsEqual(envelope.collectionRef, collectionRef)) {
        return rejectOptions();
      }
      if (envelope.state === "live") {
        if (envelope.secureBody.presence !== "absent") {
          return rejectOptions();
        }
      } else if (envelope.state === "tombstone") {
        if (
          envelope.lastLiveRef.id !== id
          || envelope.lastLiveRef.revision !== expectedRevision
        ) {
          return rejectOptions();
        }
      } else {
        return rejectOptions();
      }

      const ordinaryFingerprint = computeOrdinaryFingerprint({
        owner: ownerResult.owner,
        id,
        expectedRevision,
        envelope,
        codec,
      });
      if (ordinaryFingerprint !== callerFingerprint) {
        return rejectOptions();
      }
      const valueDigest = sha256Digest(codec.encode(envelope));
      commitItems.push(Object.freeze({
        id,
        expectedRevision,
        value: envelope,
        inputFingerprint: callerFingerprint,
      }));
      fingerprintItems.push(Object.freeze({
        id,
        expectedRevision,
        valueDigest,
        inputFingerprint: callerFingerprint,
      }));
    }

    const inputFingerprint = hashAtomicBatchCommitIdentity(Object.freeze({
      ownerDigest: ownerResult.ownerDigest,
      kind: APP_DATA_RECORD_KIND,
      codecId: APP_DATA_RECORD_ENVELOPE_CODEC_ID,
      codecVersion: APP_DATA_RECORD_CODEC_VERSION,
      items: Object.freeze(fingerprintItems),
    }));
    const commitSnapshot = snapshotAtomicBatchCommitInput(Object.freeze({
      owner: ownerResult.owner,
      kind: APP_DATA_RECORD_KIND,
      codec,
      items: Object.freeze(commitItems),
      idempotencyKey: commonKey,
      inputFingerprint,
    }));
    const commitInput = restoreAtomicBatchCommitInput(commitSnapshot);
    const inspectSnapshot = snapshotAtomicBatchInspectInput(Object.freeze({
      owner: commitSnapshot.owner,
      kind: commitSnapshot.kind,
      codecId: commitSnapshot.codec.codecId,
      codecVersion: commitSnapshot.codec.codecVersion,
      items: Object.freeze(commitSnapshot.items.map((item) => Object.freeze({
        id: item.id,
        expectedRevision: item.expectedRevision,
        valueDigest: item.value.valueDigest,
        inputFingerprint: item.inputFingerprint,
      }))),
      idempotencyKey: commitSnapshot.idempotencyKey,
      inputFingerprint: commitSnapshot.inputFingerprint,
    }));
    const relationItems = commitSnapshot.items.map((item) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      revision: item.expectedRevision + 1,
      inputFingerprint: item.inputFingerprint,
      valueDigest: item.value.valueDigest,
    }));
    return Object.freeze({
      commitInput,
      inspectInput: restoreAtomicBatchInspectInput(inspectSnapshot),
      inputFingerprint: commitSnapshot.inputFingerprint,
      items: Object.freeze(relationItems),
    });
  } catch {
    return rejectOptions();
  }
}

function computeOrdinaryFingerprint(input: Readonly<{
  owner: OwnerScope;
  id: string;
  expectedRevision: number;
  envelope: AppDataRecordEnvelopeV1;
  codec: ReturnType<typeof createAppDataRecordEnvelopeCodecV1>;
}>): `sha256:${string}` {
  const commitInput = Object.freeze({
    owner: input.owner,
    kind: APP_DATA_RECORD_KIND,
    id: input.id,
    expectedRevision: input.expectedRevision,
    value: input.envelope,
    codec: input.codec,
  });
  return computeAtomicCommitFingerprint(commitInput);
}

function validateCommittedReceipt(
  input: unknown,
  prepared: PreparedBatch,
): readonly StoreCommitReceipt[] | undefined {
  const receipt = readClosedDataObject(input, BATCH_RECEIPT_KEYS);
  if (
    !receipt
    || snapshotValue(receipt, "schemaVersion") !== 1
    || snapshotValue(receipt, "inputFingerprint") !== prepared.inputFingerprint
  ) {
    return undefined;
  }
  const sourceItems = readDenseArray(snapshotValue(receipt, "items"), prepared.items.length, prepared.items.length);
  if (!sourceItems || sourceItems.length !== prepared.items.length) {
    return undefined;
  }
  const receipts: StoreCommitReceipt[] = [];
  for (let index = 0; index < sourceItems.length; index += 1) {
    const expected = prepared.items[index];
    const item = readClosedDataObject(sourceItems[index], ITEM_RECEIPT_KEYS);
    if (!expected || !item) {
      return undefined;
    }
    const ref = readClosedDataObject(snapshotValue(item, "ref"), REF_KEYS);
    const previousRevision = snapshotValue(item, "previousRevision");
    const revision = snapshotValue(item, "revision");
    if (
      !ref
      || snapshotValue(ref, "kind") !== APP_DATA_RECORD_KIND
      || snapshotValue(ref, "id") !== expected.id
      || snapshotValue(ref, "revision") !== expected.revision
      || previousRevision !== expected.expectedRevision
      || revision !== expected.revision
      || snapshotValue(item, "inputFingerprint") !== expected.inputFingerprint
      || snapshotValue(item, "valueDigest") !== expected.valueDigest
    ) {
      return undefined;
    }
    receipts.push(Object.freeze({
      ref: Object.freeze({
        kind: APP_DATA_RECORD_KIND,
        id: expected.id,
        revision: expected.revision,
      }),
      previousRevision: expected.expectedRevision,
      revision: expected.revision,
      inputFingerprint: expected.inputFingerprint,
      valueDigest: expected.valueDigest,
    }));
  }
  return Object.freeze(receipts);
}

function readCommitResult(
  input: unknown,
  prepared: PreparedBatch,
): Readonly<
  | { status: "ok"; items: readonly StoreCommitReceipt[] }
  | { status: "conflict"; recordId: string; currentRevision: number }
  | { status: "unknown" }
> {
  const committed = readClosedDataObject(input, BATCH_RESULT_COMMITTED_KEYS);
  if (committed && snapshotValue(committed, "kind") === "committed") {
    const receipts = validateCommittedReceipt(snapshotValue(committed, "receipt"), prepared);
    return receipts
      ? Object.freeze({ status: "ok", items: receipts })
      : Object.freeze({ status: "unknown" });
  }
  const conflict = readClosedDataObject(input, BATCH_RESULT_CONFLICT_KEYS);
  if (conflict && snapshotValue(conflict, "kind") === "revision_conflict") {
    const id = snapshotValue(conflict, "id");
    const currentRevision = snapshotValue(conflict, "currentRevision");
    const expected = prepared.items.find((item) => item.id === id);
    if (
      expected
      && isRevision(currentRevision)
      && currentRevision !== expected.expectedRevision
    ) {
      return Object.freeze({
        status: "conflict",
        recordId: expected.id,
        currentRevision,
      });
    }
  }
  return Object.freeze({ status: "unknown" });
}

function hasSafeIdempotencyCode(input: unknown): boolean {
  if (!isObject(input)) {
    return false;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    return descriptor !== undefined
      && "value" in descriptor
      && descriptor.enumerable === true
      && descriptor.value === "IDEMPOTENCY_CONFLICT";
  } catch {
    return false;
  }
}

function reconciliation(): AppDataAtomicHeaderInspectionV1 {
  return Object.freeze({ status: "reconciliation" });
}

function readAbsentInspection(
  input: ClosedDataSnapshot,
  prepared: PreparedBatch,
): AppDataAtomicHeaderInspectionV1 {
  const current = readDenseArray(snapshotValue(input, "current"), prepared.items.length, prepared.items.length);
  if (!current || current.length !== prepared.items.length) {
    return reconciliation();
  }
  for (let index = 0; index < current.length; index += 1) {
    const expected = prepared.items[index];
    const row = readClosedDataObject(current[index], INSPECTION_CURRENT_KEYS);
    if (!expected || !row || snapshotValue(row, "id") !== expected.id) {
      return reconciliation();
    }
    const rawFact = snapshotValue(row, "fact");
    if (expected.expectedRevision === 0) {
      const fact = readClosedDataObject(rawFact, ABSENT_FACT_KEYS);
      if (!fact || snapshotValue(fact, "kind") !== "absent") {
        return reconciliation();
      }
      continue;
    }
    const fact = readClosedDataObject(rawFact, LIVE_FACT_KEYS);
    if (
      !fact
      || snapshotValue(fact, "kind") !== "live"
      || snapshotValue(fact, "revision") !== expected.expectedRevision
      || snapshotValue(fact, "codecId") !== APP_DATA_RECORD_ENVELOPE_CODEC_ID
      || snapshotValue(fact, "codecVersion") !== APP_DATA_RECORD_CODEC_VERSION
      || !isDigest(snapshotValue(fact, "valueDigest"))
    ) {
      return reconciliation();
    }
  }
  return Object.freeze({ status: "not_committed" });
}

function readInspectionResult(
  input: unknown,
  prepared: PreparedBatch,
): AppDataAtomicHeaderInspectionV1 {
  const absent = readClosedDataObject(input, INSPECTION_ABSENT_KEYS);
  if (absent && snapshotValue(absent, "kind") === "absent") {
    return readAbsentInspection(absent, prepared);
  }
  const committed = readClosedDataObject(input, INSPECTION_COMMITTED_KEYS);
  if (committed && snapshotValue(committed, "kind") === "committed") {
    const receipts = validateCommittedReceipt(snapshotValue(committed, "receipt"), prepared);
    return receipts
      ? Object.freeze({ status: "committed", items: receipts })
      : reconciliation();
  }
  const conflict = readClosedDataObject(input, INSPECTION_CONFLICT_KEYS);
  if (conflict && snapshotValue(conflict, "kind") === "conflict") {
    return Object.freeze({ status: "conflict" });
  }
  return reconciliation();
}

function hasAtomicBatchCapability(manifest: Readonly<HostCapabilityManifest>): boolean {
  return manifest.capabilities.some((capability) => (
    capability.id === BATCH_CAPABILITY
    && capability.major === 1
    && capability.commandIds.length === 1
    && capability.commandIds[0] === BATCH_COMMAND
  ));
}

function captureBatchStore(store: AtomicStorePort): Readonly<{
  commitBatch: AtomicBatchStorePort["commitBatch"];
  inspectBatch: AtomicBatchStorePort["inspectBatch"];
}> {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE);
    if (
      !descriptor
      || !("value" in descriptor)
      || descriptor.enumerable !== false
      || descriptor.configurable !== false
      || descriptor.writable !== false
      || descriptor.value === undefined
      || !isObject(descriptor.value)
      || !Object.isFrozen(descriptor.value)
    ) {
      return rejectOptions();
    }
    const companion = descriptor.value;
    const ownKeys = Reflect.ownKeys(companion);
    if (
      ownKeys.length !== 2
      || !ownKeys.includes("commitBatch")
      || !ownKeys.includes("inspectBatch")
      || ownKeys.some((key) => typeof key !== "string")
    ) {
      return rejectOptions();
    }
    const commitDescriptor = Object.getOwnPropertyDescriptor(companion, "commitBatch");
    const inspectDescriptor = Object.getOwnPropertyDescriptor(companion, "inspectBatch");
    if (
      !commitDescriptor
      || !("value" in commitDescriptor)
      || typeof commitDescriptor.value !== "function"
      || !inspectDescriptor
      || !("value" in inspectDescriptor)
      || typeof inspectDescriptor.value !== "function"
    ) {
      return rejectOptions();
    }
    const commitBatch = commitDescriptor.value.bind(companion) as AtomicBatchStorePort["commitBatch"];
    const inspectBatch = inspectDescriptor.value.bind(companion) as AtomicBatchStorePort["inspectBatch"];
    return Object.freeze({ commitBatch, inspectBatch });
  } catch {
    return rejectOptions();
  }
}

function readInitialManifest(input: unknown): unknown {
  try {
    if (typeof input !== "object" || input === null) {
      return undefined;
    }
    return Reflect.get(input, "hostManifest");
  } catch {
    return rejectOptions();
  }
}

export function createHostAppDataAtomicHeaderAdapterV1(input: Readonly<{
  store: AtomicStorePort;
  hostManifest: HostCapabilityManifest;
}>): HostAppDataAtomicHeaderAdapterV1 {
  const initialManifest = readInitialManifest(input);
  const hostManifest = validateHostManifest(initialManifest);
  const deps = readClosedDataObject(input, FACTORY_KEYS);
  if (!deps || snapshotValue(deps, "hostManifest") !== initialManifest) {
    return rejectOptions();
  }
  const store = snapshotValue(deps, "store");
  if (!isObject(store)) {
    return rejectOptions();
  }

  if (!hasAtomicBatchCapability(hostManifest)) {
    const commitPort: AppDataAtomicHeaderCommitPortV1 = Object.freeze({
      capability: "unavailable",
      commitAtomic(_input: AppDataAtomicHeaderBatchV1) {
        return Promise.reject(createRuntimeHostError("HOST_CAPABILITY_MISSING"));
      },
    });
    return Object.freeze({
      commitPort,
      inspectAtomic(_input: AppDataAtomicHeaderBatchV1) {
        return Promise.resolve(reconciliation());
      },
    });
  }

  const captured = captureBatchStore(store as AtomicStorePort);
  const commitPort: AppDataAtomicHeaderCommitPortV1 = Object.freeze({
    capability: "available",
    async commitAtomic(batch: AppDataAtomicHeaderBatchV1) {
      const prepared = prepareBatch(batch);
      try {
        const result = await captured.commitBatch(prepared.commitInput);
        return readCommitResult(result, prepared);
      } catch (error) {
        if (hasSafeIdempotencyCode(error)) {
          throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
        }
        return Object.freeze({ status: "unknown" });
      }
    },
  });
  return Object.freeze({
    commitPort,
    async inspectAtomic(batch: AppDataAtomicHeaderBatchV1) {
      const prepared = prepareBatch(batch);
      try {
        const result: AtomicBatchInspection = await captured.inspectBatch(prepared.inspectInput);
        return readInspectionResult(result, prepared);
      } catch {
        return reconciliation();
      }
    },
  });
}
