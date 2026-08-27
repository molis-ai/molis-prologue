import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import type { EffectRecordV1 } from "../domain/effect.js";
import {
  proposePendingTransitionV1,
  type AcceptedPendingResponseV1,
  type PendingRecordV1,
} from "../domain/pending.js";
import {
  decodeEffectPairEnvelopeV1,
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectPairEnvelopeV1,
  type EffectRecordStoreEnvelopeV1,
} from "./persist-effect.js";
import {
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryAcceptedPendingResponseV1,
  type OrdinaryPendingTerminalV1,
  type PendingRecordStoreEnvelopeV1,
} from "./persist-pending.js";

export type PersistHitlPairErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_NOT_OPEN"
  | "PENDING_KIND_MISMATCH"
  | "PENDING_RESPONSE_INVALID"
  | "PENDING_EFFECT_MISMATCH"
  | "PENDING_ALREADY_EXISTS"
  | "PENDING_STALE_REVISION"
  | "PENDING_REVISION_EXHAUSTED"
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_INVALID_TRANSITION"
  | "EFFECT_STALE_REVISION"
  | "EFFECT_REVISION_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT";

export type PersistHitlPairValueV1 = Readonly<{
  readonly effectRecord: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly effectStoreRevision: number;
  readonly pendingRecord: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly pendingStoreRevision: number;
  readonly acceptedResponse?: OrdinaryAcceptedPendingResponseV1;
  readonly terminal?: OrdinaryPendingTerminalV1;
}>;

export type PersistHitlPairResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistHitlPairValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistHitlPairErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "idempotencyKey",
  "pendingCreate",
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
] as const);
const TEXT_ENCODER = new TextEncoder();
const PENDING_MATERIALIZE_TAG = "prologue.hitl.pending.materialize.v1\0";

function fail(code: PersistHitlPairErrorCodeV1): PersistHitlPairResultV1 {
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
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

export function hitlPendingMaterializeStoreKeyV1(idempotencyKey: string): string {
  const tag = TEXT_ENCODER.encode(PENDING_MATERIALIZE_TAG);
  const framed = frame(TEXT_ENCODER.encode(idempotencyKey));
  const preimage = new Uint8Array(tag.byteLength + framed.byteLength);
  preimage.set(tag, 0);
  preimage.set(framed, tag.byteLength);
  const digest = sha256Digest(preimage);
  return `hitl-pending:${digest.slice("sha256:".length)}`;
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function mapDomain(
  code: string,
): PersistHitlPairErrorCodeV1 {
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

function pendingRefFromRecord(record: PendingRecordV1): ExactRef<"pending"> {
  return Object.freeze({ kind: "pending" as const, id: record.ref.id, revision: record.ref.revision });
}

function pairFrom(
  pendingRecord: PendingRecordV1,
  acceptedResponse?: AcceptedPendingResponseV1,
  terminal?: OrdinaryPendingTerminalV1,
): EffectPairEnvelopeV1 | undefined {
  return decodeEffectPairEnvelopeV1(Object.freeze({
    schemaVersion: 1 as const,
    pendingRecord,
    ...(acceptedResponse ? { acceptedResponse } : {}),
    ...(terminal ? { terminal } : {}),
  }));
}

function okValue(
  effectRecord: EffectRecordV1,
  effectStoreRevision: number,
  pendingRecord: PendingRecordV1,
  pendingStoreRevision: number,
  acceptedResponse?: OrdinaryAcceptedPendingResponseV1,
  terminal?: OrdinaryPendingTerminalV1,
): PersistHitlPairResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      effectRecord,
      effectRef: effectRecord.ref,
      effectStoreRevision,
      pendingRecord,
      pendingRef: pendingRecord.ref,
      pendingStoreRevision,
      ...(acceptedResponse ? { acceptedResponse } : {}),
      ...(terminal ? { terminal } : {}),
    }),
  });
}

function commandKind(command: unknown): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(command, "kind")?.value;
  return typeof kind === "string" ? kind : undefined;
}

function pendingRefFromCommand(command: unknown): ExactRef<"pending"> | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  try {
    return requireExactRef(Object.getOwnPropertyDescriptor(command, "pendingRef")?.value, "pending");
  } catch {
    return undefined;
  }
}

function pendingCreateRef(pendingCreate: unknown): ExactRef<"pending"> | undefined {
  if (typeof pendingCreate !== "object" || pendingCreate === null) return undefined;
  try {
    return requireExactRef(Object.getOwnPropertyDescriptor(pendingCreate, "ref")?.value, "pending");
  } catch {
    return undefined;
  }
}

function effectIdFromPendingCreate(pendingCreate: unknown): string | undefined {
  if (typeof pendingCreate !== "object" || pendingCreate === null) return undefined;
  const effectRef = Object.getOwnPropertyDescriptor(pendingCreate, "effectRef")?.value;
  if (typeof effectRef !== "object" || effectRef === null) return undefined;
  const id = Object.getOwnPropertyDescriptor(effectRef, "id")?.value;
  return typeof id === "string" ? id : undefined;
}

function preparedEffectRef(pendingCreate: unknown): ExactRef<"effect"> | undefined {
  if (typeof pendingCreate !== "object" || pendingCreate === null) return undefined;
  try {
    const next = requireExactRef(
      Object.getOwnPropertyDescriptor(pendingCreate, "effectRef")?.value,
      "effect",
    );
    if (next.revision <= 1) return undefined;
    return Object.freeze({ kind: "effect" as const, id: next.id, revision: next.revision - 1 });
  } catch {
    return undefined;
  }
}

async function loadEffectRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  effectId: string,
): Promise<StoredEnvelope<EffectRecordStoreEnvelopeV1> | null> {
  return store.get({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: effectId,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
}

async function loadPendingRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  pendingId: string,
): Promise<StoredEnvelope<PendingRecordStoreEnvelopeV1> | null> {
  return store.get({
    owner,
    kind: PENDING_RECORD_KIND,
    id: pendingId,
    codec: PENDING_RECORD_STORE_CODEC,
  });
}

function readResponseKind(command: unknown): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const response = Object.getOwnPropertyDescriptor(command, "response")?.value;
  if (typeof response !== "object" || response === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(response, "kind")?.value;
  return typeof kind === "string" ? kind : undefined;
}

function readGrantRef(command: unknown): ExactRef<"authorization-grant"> | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const facts = Object.getOwnPropertyDescriptor(command, "approvalFacts")?.value;
  if (typeof facts !== "object" || facts === null) return undefined;
  try {
    return requireExactRef(
      Object.getOwnPropertyDescriptor(facts, "grantRef")?.value,
      "authorization-grant",
    );
  } catch {
    return undefined;
  }
}

function isCommandReplay(
  command: unknown,
  kind: string,
  effectRow: StoredEnvelope<EffectRecordStoreEnvelopeV1>,
  pendingRow: StoredEnvelope<PendingRecordStoreEnvelopeV1>,
): boolean {
  const pair = effectRow.value.pair;
  if (!pair || !sameJson(pair.pendingRecord, pendingRow.value.record)) return false;
  const record = effectRow.value.record;
  const pending = pendingRow.value.record;
  if (kind === "respond") {
    const responseKind = readResponseKind(command);
    if (responseKind === "allow") {
      const grantRef = readGrantRef(command);
      return (
        record.state === "authorized"
        && record.authorizationSource === "approval"
        && grantRef !== undefined
        && record.grantRef !== undefined
        && sameRef(record.grantRef, grantRef)
        && pending.state === "resolved"
        && pair.acceptedResponse?.kind === "allow"
      );
    }
    if (responseKind === "later") {
      return (
        record.state === "awaiting-approval"
        && pending.state === "open"
        && pair.acceptedResponse?.kind === "later"
      );
    }
    if (responseKind === "deny") {
      return (
        record.state === "denied"
        && pending.state === "resolved"
        && pair.acceptedResponse?.kind === "deny"
      );
    }
    return false;
  }
  if (kind === "cancel") {
    return record.state === "cancelled" && pending.state === "cancelled";
  }
  if (kind === "expire") {
    return (
      record.state === "denied"
      && record.denialReasonCode === "approval-expired"
      && pending.state === "expired"
    );
  }
  return false;
}

async function commitEffect(
  store: AtomicStorePort,
  owner: OwnerScope,
  expectedRevision: number,
  envelope: EffectRecordStoreEnvelopeV1,
  idempotencyKey: string,
): Promise<{ revision: number } | PersistHitlPairResultV1> {
  const commitInput = Object.freeze({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: envelope.effectId,
    expectedRevision,
    value: envelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return { revision: receipt.revision };
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return fail("EFFECT_STALE_REVISION");
    if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
    return fail("EFFECT_INVALID");
  }
}

async function materializePending(
  store: AtomicStorePort,
  owner: OwnerScope,
  expectedRevision: number,
  envelope: PendingRecordStoreEnvelopeV1,
  idempotencyKey: string,
): Promise<{ revision: number } | PersistHitlPairResultV1> {
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_RECORD_KIND,
    id: envelope.pendingId,
    expectedRevision,
    value: envelope,
    codec: PENDING_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: hitlPendingMaterializeStoreKeyV1(idempotencyKey),
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return { revision: receipt.revision };
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return fail("PENDING_STALE_REVISION");
    if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
    return fail("PENDING_INVALID");
  }
}

function pendingEnvelope(
  owner: OwnerScope,
  pendingRecord: PendingRecordV1,
  idempotencyKey: string,
  acceptedResponse?: OrdinaryAcceptedPendingResponseV1,
  terminal?: OrdinaryPendingTerminalV1,
): PendingRecordStoreEnvelopeV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: pendingRecord.ref.id,
    record: pendingRecord,
    lastCommand: Object.freeze({ idempotencyKey }),
    ...(acceptedResponse ? { acceptedResponse } : {}),
    ...(terminal ? { terminal } : {}),
  });
}

function effectEnvelope(
  owner: OwnerScope,
  record: EffectRecordV1,
  idempotencyKey: string,
  pair: EffectPairEnvelopeV1,
  terminal?: EffectRecordStoreEnvelopeV1["terminal"],
): EffectRecordStoreEnvelopeV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId: record.ref.id,
    record,
    lastCommand: Object.freeze({ idempotencyKey }),
    ...(terminal ? { terminal } : {}),
    pair,
  });
}

function terminalFromCommand(
  kind: string,
  command: unknown,
): OrdinaryPendingTerminalV1 | undefined {
  if (kind === "expire") return Object.freeze({ kind: "expire" as const });
  if (kind !== "cancel") return undefined;
  if (typeof command !== "object" || command === null) {
    return Object.freeze({ kind: "cancel" as const });
  }
  const reasonCode = Object.getOwnPropertyDescriptor(command, "reasonCode")?.value;
  if (reasonCode === undefined) return Object.freeze({ kind: "cancel" as const });
  if (typeof reasonCode !== "string") return undefined;
  return Object.freeze({ kind: "cancel" as const, reasonCode });
}

export async function persistHitlPairV1(
  input: unknown,
): Promise<PersistHitlPairResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root) return fail("EFFECT_INVALID");
  if (root.size !== 4 && root.size !== 5) return fail("EFFECT_INVALID");
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  const command = root.get("command");
  if (!store || !owner || !idempotencyKey || command === undefined) return fail("EFFECT_INVALID");
  const kind = commandKind(command);
  if (kind === undefined) return fail("PENDING_INVALID");
  const hasCreate = root.has("pendingCreate");
  if (kind === "open-effect-approval") {
    if (!hasCreate || root.size !== 5) return fail("PENDING_INVALID");
  } else if (hasCreate || root.size !== 4) {
    return fail("PENDING_INVALID");
  }

  if (kind === "open-effect-approval") {
    const pendingCreate = root.get("pendingCreate");
    const createRef = pendingCreateRef(pendingCreate);
    const beforeEffectRef = preparedEffectRef(pendingCreate);
    const effectId = effectIdFromPendingCreate(pendingCreate);
    if (!createRef || !beforeEffectRef || !effectId) return fail("PENDING_INVALID");
    const effectRow = await loadEffectRow(store, owner, effectId);
    if (!effectRow) return fail("EFFECT_NOT_FOUND");
    if (!sameOwner(effectRow.value.owner, owner) || effectRow.value.effectId !== effectId) {
      return fail("EFFECT_INVALID");
    }
    const pendingRow = await loadPendingRow(store, owner, createRef.id);
    if (pendingRow) {
      if (!sameOwner(pendingRow.value.owner, owner) || pendingRow.value.pendingId !== createRef.id) {
        return fail("PENDING_INVALID");
      }
      if (
        effectRow.value.lastCommand.idempotencyKey === idempotencyKey
        && effectRow.value.record.state === "awaiting-approval"
        && effectRow.value.pair
        && sameJson(effectRow.value.pair.pendingRecord, pendingRow.value.record)
      ) {
        return okValue(
          effectRow.value.record,
          effectRow.ref.revision,
          pendingRow.value.record,
          pendingRow.ref.revision,
          pendingRow.value.acceptedResponse,
          pendingRow.value.terminal,
        );
      }
      if (effectRow.value.record.state === "prepared") return fail("PENDING_ALREADY_EXISTS");
      if (effectRow.value.lastCommand.idempotencyKey === idempotencyKey) {
        return fail("IDEMPOTENCY_CONFLICT");
      }
      return fail("PENDING_ALREADY_EXISTS");
    }
    if (effectRow.value.record.state !== "prepared") return fail("EFFECT_INVALID_TRANSITION");
    if (effectRow.value.record.ref.revision !== beforeEffectRef.revision) {
      return fail("EFFECT_NOT_FOUND");
    }
    const proposed = proposePendingTransitionV1(Object.freeze({
      pendingCreate,
      command,
      boundEffect: effectRow.value.record,
    }));
    if (proposed.status !== "ok") return fail(mapDomain(proposed.code));
    if (!("pendingCreate" in proposed.value)) return fail("PENDING_INVALID");
    const afterPending = proposed.value.pendingCreate;
    const afterEffect = proposed.value.afterEffect;
    const pair = pairFrom(afterPending);
    if (!pair) return fail("PENDING_INVALID");
    const nextEffect = effectEnvelope(owner, afterEffect, idempotencyKey, pair);
    const effectCommit = await commitEffect(
      store,
      owner,
      effectRow.ref.revision,
      nextEffect,
      idempotencyKey,
    );
    if ("status" in effectCommit) return effectCommit;
    const pendingCommit = await materializePending(
      store,
      owner,
      0,
      pendingEnvelope(owner, afterPending, idempotencyKey),
      idempotencyKey,
    );
    if ("status" in pendingCommit) return pendingCommit;
    return okValue(afterEffect, effectCommit.revision, afterPending, pendingCommit.revision);
  }

  const pendingRef = pendingRefFromCommand(command);
  if (!pendingRef) return fail("PENDING_INVALID");
  const pendingRow = await loadPendingRow(store, owner, pendingRef.id);
  if (!pendingRow) return fail("PENDING_NOT_FOUND");
  if (!sameOwner(pendingRow.value.owner, owner) || pendingRow.value.pendingId !== pendingRef.id) {
    return fail("PENDING_INVALID");
  }
  if (pendingRow.value.record.kind !== "effect_approval") return fail("PENDING_KIND_MISMATCH");
  const boundRef = pendingRow.value.record.effectRef;
  if (!boundRef) return fail("PENDING_EFFECT_MISMATCH");
  const effectRow = await loadEffectRow(store, owner, boundRef.id);
  if (!effectRow) return fail("EFFECT_NOT_FOUND");
  if (!sameOwner(effectRow.value.owner, owner) || effectRow.value.effectId !== boundRef.id) {
    return fail("EFFECT_INVALID");
  }
  if (effectRow.value.lastCommand.idempotencyKey === idempotencyKey) {
    if (isCommandReplay(command, kind, effectRow, pendingRow)) {
      return okValue(
        effectRow.value.record,
        effectRow.ref.revision,
        pendingRow.value.record,
        pendingRow.ref.revision,
        pendingRow.value.acceptedResponse,
        pendingRow.value.terminal,
      );
    }
    return fail("IDEMPOTENCY_CONFLICT");
  }
  if (pendingRow.value.record.ref.revision !== pendingRef.revision) {
    return fail("PENDING_STALE_REVISION");
  }
  if (effectRow.value.record.ref.revision !== boundRef.revision) {
    return fail("EFFECT_NOT_FOUND");
  }
  const proposed = proposePendingTransitionV1(Object.freeze({
    record: pendingRow.value.record,
    command,
    boundEffect: effectRow.value.record,
  }));
  if (proposed.status !== "ok") return fail(mapDomain(proposed.code));
  if (!("proposalKind" in proposed.value) || proposed.value.proposalKind !== "pending-transition") {
    return fail("PENDING_INVALID");
  }
  const afterPending = proposed.value.afterPending;
  const acceptedResponse = proposed.value.acceptedResponse;
  const terminal = terminalFromCommand(kind, command);
  const afterEffect = proposed.value.effectMutation?.afterEffect ?? effectRow.value.record;
  if (kind === "later" && afterEffect.ref.revision !== effectRow.value.record.ref.revision) {
    return fail("EFFECT_INVALID");
  }
  const pair = pairFrom(afterPending, acceptedResponse, terminal);
  if (!pair) return fail("PENDING_INVALID");
  const nextEffect = effectEnvelope(owner, afterEffect, idempotencyKey, pair);
  const effectCommit = await commitEffect(
    store,
    owner,
    effectRow.ref.revision,
    nextEffect,
    idempotencyKey,
  );
  if ("status" in effectCommit) return effectCommit;
  const pendingCommit = await materializePending(
    store,
    owner,
    pendingRow.ref.revision,
    pendingEnvelope(owner, afterPending, idempotencyKey, acceptedResponse, terminal),
    idempotencyKey,
  );
  if ("status" in pendingCommit) return pendingCommit;
  return okValue(
    afterEffect,
    effectCommit.revision,
    afterPending,
    pendingCommit.revision,
    acceptedResponse,
    terminal,
  );
}

export { pendingRefFromRecord };
