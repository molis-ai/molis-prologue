import type { CanonicalJson } from "../../../kernel/contract-schema.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  decodePendingRecordV1,
  type PendingRecordV1,
} from "../domain/pending.js";
import { getPreparedEffectV1 } from "./get-effect.js";

export type PersistOpenPendingErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "PENDING_STALE_REVISION"
  | "EFFECT_NOT_FOUND";

export type PersistOpenPendingValueV1 = Readonly<{
  readonly record: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly storeRevision: number;
}>;

export type PersistOpenPendingResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistOpenPendingValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistOpenPendingErrorCodeV1 }>;

export type OrdinaryAcceptedPendingResponseV1 =
  | Readonly<{ readonly kind: "text"; readonly text: string }>
  | Readonly<{
      readonly kind: "single_choice";
      readonly optionId: string;
      readonly selectedValue: string;
    }>
  | Readonly<{ readonly kind: "confirmation"; readonly confirmed: boolean }>
  | Readonly<{ readonly kind: "allow" }>
  | Readonly<{ readonly kind: "adjust"; readonly canonicalInput: CanonicalJson }>
  | Readonly<{ readonly kind: "deny"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "later" }>;

export type OrdinaryPendingTerminalV1 =
  | Readonly<{ readonly kind: "cancel"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "expire" }>;

export type PendingRecordStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly pendingId: string;
  readonly record: PendingRecordV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
  readonly acceptedResponse?: OrdinaryAcceptedPendingResponseV1;
  readonly terminal?: OrdinaryPendingTerminalV1;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "record",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "respond",
  "adjust",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "pendingId",
  "record",
  "lastCommand",
  "acceptedResponse",
  "terminal",
] as const);
const ACCEPTED_KEYS = Object.freeze([
  "kind",
  "text",
  "optionId",
  "selectedValue",
  "confirmed",
  "canonicalInput",
  "reasonCode",
] as const);
const TERMINAL_KEYS = Object.freeze(["kind", "reasonCode"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
export const PENDING_RECORD_KIND = "pending-record";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function exists(): PersistOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_ALREADY_EXISTS" as const });
}

function conflict(): PersistOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_STALE_REVISION" as const });
}

function effectMissing(): PersistOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_NOT_FOUND" as const });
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

function decodeRecord(value: unknown): PendingRecordV1 | undefined {
  const decoded = decodePendingRecordV1(value);
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function decodeOrdinaryAcceptedPendingResponseV1(
  value: unknown,
): OrdinaryAcceptedPendingResponseV1 | undefined {
  const values = readClosed(value, ACCEPTED_KEYS, []);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (kind === "text") {
    if (values.size !== 2) return undefined;
    const text = values.get("text");
    if (typeof text !== "string") return undefined;
    return Object.freeze({ kind: "text" as const, text });
  }
  if (kind === "single_choice") {
    if (values.size !== 3) return undefined;
    const optionId = values.get("optionId");
    const selectedValue = values.get("selectedValue");
    if (typeof optionId !== "string" || typeof selectedValue !== "string") return undefined;
    return Object.freeze({ kind: "single_choice" as const, optionId, selectedValue });
  }
  if (kind === "confirmation") {
    if (values.size !== 2) return undefined;
    const confirmed = values.get("confirmed");
    if (typeof confirmed !== "boolean") return undefined;
    return Object.freeze({ kind: "confirmation" as const, confirmed });
  }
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
      canonicalInput: values.get("canonicalInput") as CanonicalJson,
    });
  }
  return undefined;
}

export function decodeOrdinaryPendingTerminalV1(
  value: unknown,
): OrdinaryPendingTerminalV1 | undefined {
  const values = readClosed(value, TERMINAL_KEYS, []);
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

function readEnvelope(value: unknown): PendingRecordStoreEnvelopeV1 | undefined {
  const values = readClosed(value, ENVELOPE_KEYS, []);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const pendingId = decodeOwnerPart(values.get("pendingId"));
  const record = decodeRecord(values.get("record"));
  const last = readClosed(values.get("lastCommand"), LAST_COMMAND_KEYS, []);
  if (!owner || !pendingId || !record || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  const acceptedRaw = values.get("acceptedResponse");
  const acceptedResponse = acceptedRaw === undefined
    ? undefined
    : decodeOrdinaryAcceptedPendingResponseV1(acceptedRaw);
  if (acceptedRaw !== undefined && !acceptedResponse) return undefined;
  const terminalRaw = values.get("terminal");
  const terminal = terminalRaw === undefined
    ? undefined
    : decodeOrdinaryPendingTerminalV1(terminalRaw);
  if (terminalRaw !== undefined && !terminal) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId,
    record,
    lastCommand: Object.freeze({ idempotencyKey }),
    ...(acceptedResponse ? { acceptedResponse } : {}),
    ...(terminal ? { terminal } : {}),
  });
}

export const PENDING_RECORD_STORE_CODEC: CanonicalStoreCodec<PendingRecordStoreEnvelopeV1> = Object.freeze({
  codecId: "pending-record-v1",
  codecVersion: 1,
  encode(value: Readonly<PendingRecordStoreEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "PENDING_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<PendingRecordStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "PENDING_INVALID" });
    }
    const envelope = readEnvelope(parsed);
    if (!envelope) throw Object.freeze({ code: "PENDING_INVALID" });
    return envelope;
  },
});

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRecord(left: PendingRecordV1, right: PendingRecordV1): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function okValue(
  record: PendingRecordV1,
  pendingRef: ExactRef<"pending">,
  storeRevision: number,
): PersistOpenPendingResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, pendingRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistOpenPendingV1(input: unknown): Promise<PersistOpenPendingResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const record = decodeRecord(root.get("record"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !record || !idempotencyKey) return invalid();
  if (record.state !== "open" || record.ref.revision !== 1) return invalid();
  if (record.kind === "effect_approval") {
    if (!record.effectRef) return invalid();
    const effect = await getPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: owner,
      effectRef: record.effectRef,
    }));
    if (effect.status !== "ok") {
      return effect.code === "EFFECT_NOT_FOUND" ? effectMissing() : invalid();
    }
  } else if (record.effectRef) {
    return invalid();
  }

  let row: StoredEnvelope<PendingRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RECORD_KIND,
      id: record.ref.id,
      codec: PENDING_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row !== null) {
    if (!sameOwner(row.value.owner, owner) || row.value.pendingId !== record.ref.id) {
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

  const envelope: PendingRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: record.ref.id,
    record,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_RECORD_KIND,
    id: record.ref.id,
    expectedRevision: 0,
    value: envelope,
    codec: PENDING_RECORD_STORE_CODEC,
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
