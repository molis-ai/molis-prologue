import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import type { EffectRecordV1 } from "../domain/effect.js";
import type { PendingRecordV1 } from "../domain/pending.js";
import { getEffectRecordV1 } from "./get-effect.js";
import { getPendingRecordV1 } from "./get-pending.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
} from "./persist-effect.js";
import {
  hitlPendingMaterializeStoreKeyV1,
  type PersistHitlPairErrorCodeV1,
} from "./persist-hitl-pair.js";
import {
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryAcceptedPendingResponseV1,
  type OrdinaryPendingTerminalV1,
  type PendingRecordStoreEnvelopeV1,
} from "./persist-pending.js";

export type RecoverHitlPairValueV1 = Readonly<{
  readonly effectRecord: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly effectStoreRevision: number;
  readonly pendingRecord?: PendingRecordV1;
  readonly pendingRef?: ExactRef<"pending">;
  readonly pendingStoreRevision?: number;
  readonly acceptedResponse?: OrdinaryAcceptedPendingResponseV1;
  readonly terminal?: OrdinaryPendingTerminalV1;
}>;

export type RecoverHitlPairResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RecoverHitlPairValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistHitlPairErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "effectRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "idempotencyKey",
  "identityFingerprint",
  "requestFingerprint",
  "permissionSnapshotHash",
  "Date",
] as const);

function fail(code: PersistHitlPairErrorCodeV1): RecoverHitlPairResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (forbidden as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const appId = Object.getOwnPropertyDescriptor(value, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(value, "ownerSubjectId")?.value;
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
    const owner = Object.freeze({ appId, ownerSubjectId });
    deriveOwnerNamespaceDigest(owner);
    return owner;
  } catch {
    return undefined;
  }
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export async function recoverHitlPairAtStartupV1(
  input: unknown,
): Promise<RecoverHitlPairResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== 3) return fail("EFFECT_INVALID");
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return fail("EFFECT_INVALID");
  const got = await getEffectRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    effectRef: root.get("effectRef"),
  }));
  if (got.status !== "ok") {
    return fail(got.code === "EFFECT_NOT_FOUND" ? "EFFECT_NOT_FOUND" : "EFFECT_INVALID");
  }
  const pair = got.value.pair;
  if (!pair) {
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        effectRecord: got.value.record,
        effectRef: got.value.effectRef,
        effectStoreRevision: got.value.storeRevision,
      }),
    });
  }
  const pendingGot = await getPendingRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    pendingRef: pair.pendingRecord.ref,
  }));
  if (
    pendingGot.status === "ok"
    && pendingGot.value.record.ref.id === pair.pendingRecord.ref.id
    && pendingGot.value.record.ref.revision === pair.pendingRecord.ref.revision
    && sameJson(pendingGot.value.record, pair.pendingRecord)
  ) {
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        effectRecord: got.value.record,
        effectRef: got.value.effectRef,
        effectStoreRevision: got.value.storeRevision,
        pendingRecord: pendingGot.value.record,
        pendingRef: pendingGot.value.pendingRef,
        pendingStoreRevision: pendingGot.value.storeRevision,
        ...(pendingGot.value.acceptedResponse
          ? { acceptedResponse: pendingGot.value.acceptedResponse }
          : {}),
        ...(pendingGot.value.terminal ? { terminal: pendingGot.value.terminal } : {}),
      }),
    });
  }
  const expectedRevision = pendingGot.status === "ok" ? pendingGot.value.storeRevision : 0;
  const effectRow = await store.get({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: got.value.effectRef.id,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  const idempotencyKey = effectRow?.value.lastCommand.idempotencyKey;
  if (!idempotencyKey) return fail("EFFECT_INVALID");
  const envelope: PendingRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: pair.pendingRecord.ref.id,
    record: pair.pendingRecord,
    lastCommand: Object.freeze({
      idempotencyKey,
    }),
    ...(pair.acceptedResponse
      ? { acceptedResponse: pair.acceptedResponse as OrdinaryAcceptedPendingResponseV1 }
      : {}),
    ...(pair.terminal ? { terminal: pair.terminal as OrdinaryPendingTerminalV1 } : {}),
  });
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_RECORD_KIND,
    id: pair.pendingRecord.ref.id,
    expectedRevision,
    value: envelope,
    codec: PENDING_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: hitlPendingMaterializeStoreKeyV1(envelope.lastCommand.idempotencyKey),
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        effectRecord: got.value.record,
        effectRef: got.value.effectRef,
        effectStoreRevision: got.value.storeRevision,
        pendingRecord: pair.pendingRecord,
        pendingRef: pair.pendingRecord.ref,
        pendingStoreRevision: receipt.revision,
        ...(pair.acceptedResponse
          ? { acceptedResponse: pair.acceptedResponse as OrdinaryAcceptedPendingResponseV1 }
          : {}),
        ...(pair.terminal ? { terminal: pair.terminal as OrdinaryPendingTerminalV1 } : {}),
      }),
    });
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return fail("PENDING_STALE_REVISION");
    if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
    return fail("PENDING_INVALID");
  }
}
