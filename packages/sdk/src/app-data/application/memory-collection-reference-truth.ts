import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoreCommitReceipt,
} from "../../host/contract.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createAdminDeleteService, type AdminDeleteService } from "../../kernel/admin/delete-service.js";
import type {
  AdminReferenceTruthAdapter,
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "../../kernel/admin/delete-policy.js";
import { createAdminError } from "../../kernel/admin/errors.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { AdminMutationLedger } from "../../kernel/admin/mutation-service.js";
import type { AdminStoredRecord } from "../../kernel/admin/stored-record.js";
import type { CanonicalAppDataCollectionDefinitionV1 } from "../domain/collection.js";
import type { AppDataRecordEnvelopeV1 } from "../domain/record.js";
import {
  APP_DATA_RECORD_KIND,
  computeAppDataRecordQueryFingerprintV1,
  createAppDataRecordEnvelopeCodecV1,
} from "./record-store-codec.js";

const KIND = "app-data-collection" as const;
const REFERENCE_SET_PREFIX = "prologue-app-data-collection-reference-set-v1\0";
const LIST_LIMIT = 200;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const FACTORY_KEYS = ["owner", "store"] as const;
const OWNER_KEYS = ["appId", "ownerSubjectId"] as const;
const INSPECT_KEYS = ["targetRef", "commandFingerprint"] as const;
const COMMIT_INPUT_KEYS = ["policy", "prepared", "commit"] as const;
const GUARD_KEYS = ["targetRef", "guardRevision", "referenceCount", "referenceSetDigest"] as const;
const DELETION_KEYS = ["owner", "ledger", "store", "storedRecordCodec"] as const;
const TEXT_ENCODER = new TextEncoder();

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function readClosedDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) return undefined;
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function copyOwner(input: unknown): OwnerScope {
  const values = readClosedDataValues(input, OWNER_KEYS);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") return rejectInput();
  const owner = Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return rejectInput();
  }
  return owner;
}

function copyTargetRef(input: unknown): ExactRef<"app-data-collection"> {
  let ref: ExactRef<"app-data-collection">;
  try {
    ref = validateExactRef(input, KIND);
  } catch {
    return rejectContract();
  }
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function copyGuard(input: unknown): ReferenceGuardSnapshot<"app-data-collection"> {
  const values = readClosedDataValues(input, GUARD_KEYS);
  if (
    !values
    || typeof values[1] !== "number"
    || !Number.isInteger(values[1])
    || Object.is(values[1], -0)
    || values[1] < 0
    || values[1] > 2_147_483_647
    || typeof values[2] !== "number"
    || !Number.isInteger(values[2])
    || Object.is(values[2], -0)
    || values[2] < 0
    || values[2] > 2_147_483_647
    || typeof values[3] !== "string"
    || !DIGEST_PATTERN.test(values[3])
  ) {
    return rejectContract();
  }
  return Object.freeze({
    targetRef: copyTargetRef(values[0]),
    guardRevision: values[1],
    referenceCount: values[2],
    referenceSetDigest: values[3] as `sha256:${string}`,
  });
}

function hasStoreMethods(input: unknown): input is AtomicStorePort {
  if (typeof input !== "object" || input === null) return false;
  try {
    return typeof Reflect.get(input, "get") === "function"
      && typeof Reflect.get(input, "list") === "function"
      && typeof Reflect.get(input, "commit") === "function";
  } catch {
    return false;
  }
}

function frameUtf8(text: string): Uint8Array {
  const bytes = TEXT_ENCODER.encode(text);
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.byteLength;
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function digestReferenceSet(recordIds: readonly string[]): `sha256:${string}` {
  const sorted = recordIds.slice().sort();
  return sha256Digest(concatenate([
    TEXT_ENCODER.encode(REFERENCE_SET_PREFIX),
    ...sorted.map(frameUtf8),
  ]));
}

function freezeGuard(
  targetRef: ExactRef<"app-data-collection">,
  recordIds: readonly string[],
): ReferenceGuardSnapshot<"app-data-collection"> {
  return Object.freeze({
    targetRef: Object.freeze({
      kind: targetRef.kind,
      id: targetRef.id,
      revision: targetRef.revision,
    }),
    guardRevision: 0,
    referenceCount: recordIds.length,
    referenceSetDigest: digestReferenceSet(recordIds),
  });
}

async function listMatchingRecordIds(
  owner: OwnerScope,
  store: AtomicStorePort,
  targetRef: ExactRef<"app-data-collection">,
): Promise<readonly string[]> {
  const codec = createAppDataRecordEnvelopeCodecV1();
  const queryFingerprint = computeAppDataRecordQueryFingerprintV1({
    schemaVersion: 1,
    collectionRef: Object.freeze({
      kind: KIND,
      id: targetRef.id,
      revision: targetRef.revision,
    }),
  });
  const ids: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = cursor === undefined
      ? await store.list<AppDataRecordEnvelopeV1>({
        owner,
        kind: APP_DATA_RECORD_KIND,
        queryFingerprint,
        limit: LIST_LIMIT,
        codec,
      })
      : await store.list<AppDataRecordEnvelopeV1>({
        owner,
        kind: APP_DATA_RECORD_KIND,
        queryFingerprint,
        limit: LIST_LIMIT,
        cursor,
        codec,
      });
    for (const row of page.items) {
      if (row.value.collectionRef.id === targetRef.id) {
        ids.push(row.value.ref.id);
      }
    }
    if (page.nextCursor === undefined) break;
    cursor = page.nextCursor;
  }
  return Object.freeze(ids);
}

export function createMemoryAppDataCollectionReferenceTruth(input: {
  readonly owner: OwnerScope;
  readonly store: AtomicStorePort;
}): AdminReferenceTruthAdapter<"app-data-collection", CanonicalAppDataCollectionDefinitionV1> {
  const values = readClosedDataValues(input, FACTORY_KEYS);
  if (!values) return rejectInput();
  const owner = copyOwner(values[0]);
  if (!hasStoreMethods(values[1])) return rejectInput();
  const store = values[1];

  const inspect = async (
    raw: Readonly<{
      targetRef: ExactRef<"app-data-collection">;
      commandFingerprint: `sha256:${string}`;
    }>,
  ): Promise<ReferenceGuardSnapshot<"app-data-collection">> => {
    const inspectValues = readClosedDataValues(raw, INSPECT_KEYS);
    if (!inspectValues || typeof inspectValues[1] !== "string" || !DIGEST_PATTERN.test(inspectValues[1])) {
      return rejectContract();
    }
    const targetRef = copyTargetRef(inspectValues[0]);
    const recordIds = await listMatchingRecordIds(owner, store, targetRef);
    return freezeGuard(targetRef, recordIds);
  };

  const commitTombstone = async (
    raw: Readonly<{
      policy: "preserve_frozen_snapshot" | "revoke_on_next_use" | "deny_while_referenced";
      prepared: ReferenceGuardSnapshot<"app-data-collection">;
      commit: Parameters<AtomicStorePort["commit"]>[0];
    }>,
  ): Promise<GuardedTombstoneCommitResult<"app-data-collection">> => {
    const inputValues = readClosedDataValues(raw, COMMIT_INPUT_KEYS);
    if (!inputValues) return rejectContract();
    const prepared = copyGuard(inputValues[1]);
    const recordIds = await listMatchingRecordIds(owner, store, prepared.targetRef);
    if (recordIds.length > 0) {
      return Object.freeze({
        outcome: "references_present" as const,
        referenceCount: recordIds.length,
      });
    }
    const storeReceipt = await store.commit(inputValues[2] as typeof raw.commit) as StoreCommitReceipt;
    return Object.freeze({
      outcome: "committed" as const,
      storeReceipt,
      committedGuard: Object.freeze({
        targetRef: Object.freeze({
          kind: prepared.targetRef.kind,
          id: prepared.targetRef.id,
          revision: prepared.targetRef.revision,
        }),
        guardRevision: prepared.guardRevision,
        referenceCount: prepared.referenceCount,
        referenceSetDigest: prepared.referenceSetDigest,
      }),
    });
  };

  return Object.freeze({ inspect, commitTombstone });
}

export function createAppDataCollectionAdminDeletion(input: {
  readonly owner: OwnerScope;
  readonly ledger: AdminMutationLedger;
  readonly store: AtomicStorePort;
  readonly storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>
  >;
}): AdminDeleteService<"app-data-collection"> {
  const values = readClosedDataValues(input, DELETION_KEYS);
  if (!values) return rejectInput();
  const owner = copyOwner(values[0]);
  const ledger = values[1];
  const store = values[2];
  const storedRecordCodec = values[3];
  if (
    typeof ledger !== "object"
    || ledger === null
    || typeof (ledger as AdminMutationLedger).execute !== "function"
    || !hasStoreMethods(store)
    || typeof storedRecordCodec !== "object"
    || storedRecordCodec === null
  ) {
    return rejectInput();
  }
  const referenceTruth = createMemoryAppDataCollectionReferenceTruth(Object.freeze({
    owner,
    store,
  }));
  return createAdminDeleteService({
    owner,
    resourceKind: KIND,
    deleteCapability: "enabled",
    deletePolicy: "deny_while_referenced",
    ledger: ledger as AdminMutationLedger,
    store,
    storedRecordCodec: storedRecordCodec as CanonicalStoreCodec<
      AdminStoredRecord<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>
    >,
    referenceTruth,
  });
}
