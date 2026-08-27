import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { proposeEffectTransitionV1, type EffectRecordV1 } from "../domain/effect.js";
import {
  proposePendingTransitionV1,
  type PendingRecordV1,
} from "../domain/pending.js";
import { getEffectRecordV1 } from "./get-effect.js";
import { getPendingRecordV1 } from "./get-pending.js";
import {
  decodeEffectPairEnvelopeV1,
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectRecordStoreEnvelopeV1,
} from "./persist-effect.js";
import {
  hitlPendingMaterializeStoreKeyV1,
  type PersistHitlPairErrorCodeV1,
} from "./persist-hitl-pair.js";
import {
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryAcceptedPendingResponseV1,
  type PendingRecordStoreEnvelopeV1,
} from "./persist-pending.js";

export type PersistHitlAdjustValueV1 = Readonly<{
  readonly effectRecord: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly effectStoreRevision: number;
  readonly pendingRecord: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly pendingStoreRevision: number;
  readonly acceptedResponse: OrdinaryAcceptedPendingResponseV1;
}>;

export type PersistHitlAdjustResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistHitlAdjustValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistHitlPairErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "inputHash",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "nonce",
  "channelProofDigest",
  "inspect",
  "identityFingerprint",
  "requestFingerprint",
  "permissionSnapshotHash",
  "Date",
  "pendingCreate",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function fail(code: PersistHitlPairErrorCodeV1): PersistHitlAdjustResultV1 {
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

function decodeOwnerPart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.includes("\0")) return undefined;
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function pendingRefFromCommand(command: unknown): ExactRef<"pending"> | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const pendingRef = Object.getOwnPropertyDescriptor(command, "pendingRef")?.value;
  if (typeof pendingRef !== "object" || pendingRef === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(pendingRef, "kind")?.value;
  const id = Object.getOwnPropertyDescriptor(pendingRef, "id")?.value;
  const revision = Object.getOwnPropertyDescriptor(pendingRef, "revision")?.value;
  if (kind !== "pending" || typeof id !== "string" || typeof revision !== "number") return undefined;
  return Object.freeze({ kind: "pending" as const, id, revision });
}

function mapDomain(code: string): PersistHitlPairErrorCodeV1 {
  const allowed: readonly PersistHitlPairErrorCodeV1[] = [
    "PENDING_INVALID",
    "PENDING_NOT_FOUND",
    "PENDING_NOT_OPEN",
    "PENDING_KIND_MISMATCH",
    "PENDING_RESPONSE_INVALID",
    "PENDING_EFFECT_MISMATCH",
    "PENDING_ALREADY_EXISTS",
    "PENDING_STALE_REVISION",
    "PENDING_REVISION_EXHAUSTED",
    "EFFECT_INVALID",
    "EFFECT_NOT_FOUND",
    "EFFECT_INVALID_TRANSITION",
    "EFFECT_STALE_REVISION",
    "EFFECT_REVISION_EXHAUSTED",
    "IDEMPOTENCY_CONFLICT",
  ];
  return (allowed as readonly string[]).includes(code)
    ? (code as PersistHitlPairErrorCodeV1)
    : "PENDING_INVALID";
}

export async function persistHitlAdjustV1(
  input: unknown,
): Promise<PersistHitlAdjustResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== 5) return fail("EFFECT_INVALID");
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  const inputHash = root.get("inputHash");
  const command = root.get("command");
  if (!store || !owner || !idempotencyKey) return fail("EFFECT_INVALID");
  if (typeof inputHash !== "string" || !DIGEST_PATTERN.test(inputHash)) return fail("EFFECT_INVALID");
  const pendingRef = pendingRefFromCommand(command);
  if (!pendingRef) return fail("PENDING_INVALID");
  const pendingGot = await getPendingRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    pendingRef,
  }));
  if (pendingGot.status !== "ok") {
    return fail(pendingGot.code === "PENDING_NOT_FOUND" ? "PENDING_NOT_FOUND" : "PENDING_INVALID");
  }
  const boundRef = pendingGot.value.record.effectRef;
  if (!boundRef) return fail("PENDING_EFFECT_MISMATCH");
  const effectGot = await getEffectRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    effectRef: boundRef,
  }));
  if (effectGot.status !== "ok") {
    return fail(effectGot.code === "EFFECT_NOT_FOUND" ? "EFFECT_NOT_FOUND" : "EFFECT_INVALID");
  }
  if (
    effectGot.value.record.state === "prepared"
    && effectGot.value.record.inputHash === inputHash
    && pendingGot.value.record.state === "resolved"
    && pendingGot.value.acceptedResponse?.kind === "adjust"
    && effectGot.value.pair
    && pendingGot.value.storeRevision >= 1
  ) {
    const lastKey = (await store.get({
      owner,
      kind: EFFECT_RECORD_KIND,
      id: boundRef.id,
      codec: EFFECT_RECORD_STORE_CODEC,
    }))?.value.lastCommand.idempotencyKey;
    if (lastKey === idempotencyKey) {
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          effectRecord: effectGot.value.record,
          effectRef: effectGot.value.record.ref,
          effectStoreRevision: effectGot.value.storeRevision,
          pendingRecord: pendingGot.value.record,
          pendingRef: pendingGot.value.record.ref,
          pendingStoreRevision: pendingGot.value.storeRevision,
          acceptedResponse: pendingGot.value.acceptedResponse,
        }),
      });
    }
  }
  const intent = proposePendingTransitionV1(Object.freeze({
    record: pendingGot.value.record,
    command,
    boundEffect: effectGot.value.record,
  }));
  if (intent.status !== "ok") return fail(mapDomain(intent.code));
  if (!("proposalKind" in intent.value) || intent.value.proposalKind !== "adjustment-intent") {
    return fail("PENDING_INVALID");
  }
  const composed = proposeEffectTransitionV1(Object.freeze({
    record: effectGot.value.record,
    command: Object.freeze({
      kind: "commit-adjusted-prepared",
      effectRef: intent.value.adjustmentIntent.beforeEffectRef,
      inputHash,
    }),
  }));
  if (composed.status !== "ok") return fail(mapDomain(composed.code));
  const afterEffect = composed.value.afterEffect;
  const afterPending = intent.value.afterPending;
  if (
    afterPending.effectRef === undefined
    || afterPending.effectRef.id !== afterEffect.ref.id
    || afterPending.effectRef.revision !== afterEffect.ref.revision
    || afterEffect.state !== "prepared"
  ) {
    return fail("PENDING_EFFECT_MISMATCH");
  }
  const acceptedResponse = intent.value.acceptedResponse;
  const pair = decodeEffectPairEnvelopeV1(Object.freeze({
    schemaVersion: 1 as const,
    pendingRecord: afterPending,
    acceptedResponse,
  }));
  if (!pair) return fail("PENDING_INVALID");
  const effectEnvelope: EffectRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId: afterEffect.ref.id,
    record: afterEffect,
    lastCommand: Object.freeze({ idempotencyKey }),
    pair,
  });
  const effectCommitInput = Object.freeze({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: afterEffect.ref.id,
    expectedRevision: effectGot.value.storeRevision,
    value: effectEnvelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  let effectRevision: number;
  try {
    const receipt = await store.commit(Object.freeze({
      ...effectCommitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(effectCommitInput),
    }));
    effectRevision = receipt.revision;
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return fail("EFFECT_STALE_REVISION");
    if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
    return fail("EFFECT_INVALID");
  }
  const pendingEnvelope: PendingRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: afterPending.ref.id,
    record: afterPending,
    lastCommand: Object.freeze({ idempotencyKey }),
    acceptedResponse,
  });
  const pendingCommitInput = Object.freeze({
    owner,
    kind: PENDING_RECORD_KIND,
    id: afterPending.ref.id,
    expectedRevision: pendingGot.value.storeRevision,
    value: pendingEnvelope,
    codec: PENDING_RECORD_STORE_CODEC,
  });
  let pendingRevision: number;
  try {
    const receipt = await store.commit(Object.freeze({
      ...pendingCommitInput,
      idempotencyKey: hitlPendingMaterializeStoreKeyV1(idempotencyKey),
      inputFingerprint: computeAtomicCommitFingerprint(pendingCommitInput),
    }));
    pendingRevision = receipt.revision;
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return fail("PENDING_STALE_REVISION");
    if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
    return fail("PENDING_INVALID");
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      effectRecord: afterEffect,
      effectRef: afterEffect.ref,
      effectStoreRevision: effectRevision,
      pendingRecord: afterPending,
      pendingRef: afterPending.ref,
      pendingStoreRevision: pendingRevision,
      acceptedResponse,
    }),
  });
}
