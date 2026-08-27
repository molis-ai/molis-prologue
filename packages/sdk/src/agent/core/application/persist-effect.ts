import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { decodeEffectRecordV1, type EffectRecordV1 } from "../domain/effect.js";
import { decodePendingRecordV1, type PendingRecordV1 } from "../domain/pending.js";
import { assemblePreparedEffectRecordV1 } from "../domain/prepare-effect-record.js";

export type PersistPreparedEffectErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "EFFECT_STALE_REVISION";

export type PersistPreparedEffectValueV1 = Readonly<{
  readonly record: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
}>;

export type PersistPreparedEffectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistPreparedEffectValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistPreparedEffectErrorCodeV1 }>;

export type PreparedEffectTerminalV1 = Readonly<{
  readonly kind: "cancel" | "deny";
  readonly reasonCode?: string;
}>;

export type EffectPairAcceptedResponseV1 =
  | Readonly<{ readonly kind: "allow" }>
  | Readonly<{ readonly kind: "adjust"; readonly canonicalInput: unknown }>
  | Readonly<{ readonly kind: "deny"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "later" }>;

export type EffectPairPendingTerminalV1 =
  | Readonly<{ readonly kind: "cancel"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "expire" }>;

export type EffectPairEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly pendingRecord: PendingRecordV1;
  readonly acceptedResponse?: EffectPairAcceptedResponseV1;
  readonly terminal?: EffectPairPendingTerminalV1;
}>;

export type EffectRecordStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly effectId: string;
  readonly record: EffectRecordV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
  readonly terminal?: PreparedEffectTerminalV1;
  readonly pair?: EffectPairEnvelopeV1;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "prepare",
  "effectRef",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "policyRequestFingerprint",
  "identityFingerprint",
  "requestFingerprint",
  "permissionSnapshotHash",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "effectId",
  "record",
  "lastCommand",
  "terminal",
  "pair",
] as const);
const PAIR_KEYS = Object.freeze([
  "schemaVersion",
  "pendingRecord",
  "acceptedResponse",
  "terminal",
] as const);
const PAIR_ACCEPTED_KEYS = Object.freeze(["kind", "canonicalInput", "reasonCode"] as const);
const PAIR_TERMINAL_KEYS = Object.freeze(["kind", "reasonCode"] as const);
const TERMINAL_KEYS = Object.freeze(["kind", "reasonCode"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
export const EFFECT_RECORD_KIND = "effect-record";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function exists(): PersistPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_ALREADY_EXISTS" as const });
}

function conflict(): PersistPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_STALE_REVISION" as const });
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
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  return readClosed(input, allow, FORBIDDEN);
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

function decodeEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  try {
    const ref = requireExactRef(value, "effect");
    if (ref.revision !== 1) return undefined;
    return ref;
  } catch {
    return undefined;
  }
}

function decodeRecord(value: unknown): EffectRecordV1 | undefined {
  const decoded = decodeEffectRecordV1(value);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function decodePairAcceptedResponse(
  value: unknown,
): EffectPairAcceptedResponseV1 | undefined {
  const values = readClosed(value, PAIR_ACCEPTED_KEYS, []);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (kind === "allow") {
    if (values.size !== 1) return undefined;
    return Object.freeze({ kind: "allow" as const });
  }
  if (kind === "later") {
    if (values.size !== 1) return undefined;
    return Object.freeze({ kind: "later" as const });
  }
  if (kind === "deny") {
    if (values.size === 1) return Object.freeze({ kind: "deny" as const });
    if (values.size !== 2) return undefined;
    const reasonCode = values.get("reasonCode");
    if (typeof reasonCode !== "string") return undefined;
    return Object.freeze({ kind: "deny" as const, reasonCode });
  }
  if (kind === "adjust") {
    if (values.size !== 2) return undefined;
    return Object.freeze({
      kind: "adjust" as const,
      canonicalInput: values.get("canonicalInput"),
    });
  }
  return undefined;
}

function decodePairTerminal(
  value: unknown,
): EffectPairPendingTerminalV1 | undefined {
  const values = readClosed(value, PAIR_TERMINAL_KEYS, []);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (kind === "expire") {
    if (values.size !== 1) return undefined;
    return Object.freeze({ kind: "expire" as const });
  }
  if (kind !== "cancel") return undefined;
  if (values.size === 1) return Object.freeze({ kind: "cancel" as const });
  if (values.size !== 2) return undefined;
  const reasonCode = values.get("reasonCode");
  if (typeof reasonCode !== "string") return undefined;
  return Object.freeze({ kind: "cancel" as const, reasonCode });
}

export function decodeEffectPairEnvelopeV1(
  value: unknown,
): EffectPairEnvelopeV1 | undefined {
  const values = readClosed(value, PAIR_KEYS, []);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  if (values.size !== 2 && values.size !== 3 && values.size !== 4) return undefined;
  const pendingDecoded = decodePendingRecordV1(values.get("pendingRecord"));
  if (pendingDecoded.status !== "ok") return undefined;
  const acceptedRaw = values.get("acceptedResponse");
  const acceptedResponse = acceptedRaw === undefined
    ? undefined
    : decodePairAcceptedResponse(acceptedRaw);
  if (acceptedRaw !== undefined && !acceptedResponse) return undefined;
  const terminalRaw = values.get("terminal");
  const terminal = terminalRaw === undefined
    ? undefined
    : decodePairTerminal(terminalRaw);
  if (terminalRaw !== undefined && !terminal) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    pendingRecord: pendingDecoded.value,
    ...(acceptedResponse ? { acceptedResponse } : {}),
    ...(terminal ? { terminal } : {}),
  });
}

export function decodePreparedEffectTerminalV1(
  value: unknown,
): PreparedEffectTerminalV1 | undefined {
  const values = readClosed(value, TERMINAL_KEYS, []);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (kind !== "cancel" && kind !== "deny") return undefined;
  if (values.size === 1) return Object.freeze({ kind });
  if (values.size !== 2) return undefined;
  const reasonCode = values.get("reasonCode");
  if (typeof reasonCode !== "string") return undefined;
  return Object.freeze({ kind, reasonCode });
}

function readEnvelope(value: unknown): EffectRecordStoreEnvelopeV1 | undefined {
  const values = readClosed(value, ENVELOPE_KEYS, []);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const effectId = decodeOwnerPart(values.get("effectId"));
  const record = decodeRecord(values.get("record"));
  const last = readClosed(values.get("lastCommand"), LAST_COMMAND_KEYS, []);
  if (!owner || !effectId || !record || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  const terminalRaw = values.get("terminal");
  const terminal = terminalRaw === undefined
    ? undefined
    : decodePreparedEffectTerminalV1(terminalRaw);
  if (terminalRaw !== undefined && !terminal) return undefined;
  const pairRaw = values.get("pair");
  const pair = pairRaw === undefined ? undefined : decodeEffectPairEnvelopeV1(pairRaw);
  if (pairRaw !== undefined && !pair) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId,
    record,
    lastCommand: Object.freeze({ idempotencyKey }),
    ...(terminal ? { terminal } : {}),
    ...(pair ? { pair } : {}),
  });
}

export const EFFECT_RECORD_STORE_CODEC: CanonicalStoreCodec<EffectRecordStoreEnvelopeV1> = Object.freeze({
  codecId: "effect-record-v1",
  codecVersion: 1,
  encode(value: Readonly<EffectRecordStoreEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "EFFECT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<EffectRecordStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "EFFECT_INVALID" });
    }
    const envelope = readEnvelope(parsed);
    if (!envelope) throw Object.freeze({ code: "EFFECT_INVALID" });
    return envelope;
  },
});

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRecord(left: EffectRecordV1, right: EffectRecordV1): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function okValue(
  record: EffectRecordV1,
  effectRef: ExactRef<"effect">,
  storeRevision: number,
): PersistPreparedEffectResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, effectRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

async function loadRow(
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

export async function persistPreparedEffectV1(
  input: unknown,
): Promise<PersistPreparedEffectResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeEffectRef(root.get("effectRef"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !effectRef || !idempotencyKey) return invalid();
  const assembled = assemblePreparedEffectRecordV1(Object.freeze({
    schemaVersion: 1,
    prepare: root.get("prepare"),
    effectRef,
  }));
  if (assembled.status !== "ok") return invalid();
  const record = assembled.value;

  let row: StoredEnvelope<EffectRecordStoreEnvelopeV1> | null;
  try {
    row = await loadRow(store, owner, effectRef.id);
  } catch {
    return invalid();
  }
  if (row !== null) {
    if (!sameOwner(row.value.owner, owner) || row.value.effectId !== effectRef.id) {
      return invalid();
    }
    if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
      if (sameRecord(row.value.record, record)) {
        return okValue(row.value.record, row.value.record.ref, row.ref.revision);
      }
      return conflict();
    }
    return exists();
  }

  const envelope: EffectRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId: effectRef.id,
    record,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: effectRef.id,
    expectedRevision: 0,
    value: envelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(record, record.ref, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
