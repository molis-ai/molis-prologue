import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { getPreparedEffectV1 } from "./get-effect.js";

export type PersistEffectSessionIndexErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "EFFECT_STALE_REVISION";

export type PersistEffectSessionIndexValueV1 = Readonly<{
  readonly effectRef: ExactRef<"effect">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly storeRevision: number;
}>;

export type PersistEffectSessionIndexResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistEffectSessionIndexValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistEffectSessionIndexErrorCodeV1 }>;

export type EffectSessionIndexEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly effectId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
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
  "cursor",
  "latest",
  "sessionRef",
  "operationRef",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "effectId",
  "sessionRef",
  "operationRef",
  "lastCommand",
] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
export const EFFECT_SESSION_INDEX_KIND = "effect-session-index";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistEffectSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function notFound(): PersistEffectSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_NOT_FOUND" as const });
}

function exists(): PersistEffectSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_ALREADY_EXISTS" as const });
}

function conflict(): PersistEffectSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistEffectSessionIndexResultV1 {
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

function decodeExactRef<K extends "session" | "operation">(
  value: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    return requireExactRef(value, kind);
  } catch {
    return undefined;
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readEnvelope(value: unknown): EffectSessionIndexEnvelopeV1 | undefined {
  const values = readClosed(value, ENVELOPE_KEYS, []);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const effectId = decodeOwnerPart(values.get("effectId"));
  const sessionRef = decodeExactRef(values.get("sessionRef"), "session");
  const operationRef = decodeExactRef(values.get("operationRef"), "operation");
  const last = readClosed(values.get("lastCommand"), LAST_COMMAND_KEYS, []);
  if (!owner || !effectId || !sessionRef || !operationRef || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
}

export const EFFECT_SESSION_INDEX_CODEC: CanonicalStoreCodec<EffectSessionIndexEnvelopeV1> = Object.freeze({
  codecId: "effect-session-index-v1",
  codecVersion: 1,
  encode(value: Readonly<EffectSessionIndexEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "EFFECT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<EffectSessionIndexEnvelopeV1> {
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

function isReplay(
  row: EffectSessionIndexEnvelopeV1,
  key: string,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
): boolean {
  return (
    row.lastCommand.idempotencyKey === key
    && sameRef(row.sessionRef, sessionRef)
    && sameRef(row.operationRef, operationRef)
  );
}

function okValue(
  effectRef: ExactRef<"effect">,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  storeRevision: number,
): PersistEffectSessionIndexResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ effectRef, sessionRef, operationRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistEffectSessionIndexV1(
  input: unknown,
): Promise<PersistEffectSessionIndexResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeEffectRef(root.get("effectRef"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !effectRef || !idempotencyKey) return invalid();

  const prepared = await getPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: owner,
    effectRef,
  }));
  if (prepared.status !== "ok") {
    return prepared.code === "EFFECT_NOT_FOUND" ? notFound() : invalid();
  }
  const sessionRef = prepared.value.record.sessionRef;
  const operationRef = prepared.value.record.operationRef;

  let indexRow: StoredEnvelope<EffectSessionIndexEnvelopeV1> | null;
  try {
    indexRow = await store.get({
      owner,
      kind: EFFECT_SESSION_INDEX_KIND,
      id: effectRef.id,
      codec: EFFECT_SESSION_INDEX_CODEC,
    });
  } catch {
    return invalid();
  }
  if (indexRow !== null) {
    if (!sameOwner(indexRow.value.owner, owner) || indexRow.value.effectId !== effectRef.id) {
      return invalid();
    }
    if (isReplay(indexRow.value, idempotencyKey, sessionRef, operationRef)) {
      return okValue(prepared.value.effectRef, indexRow.value.sessionRef, indexRow.value.operationRef, indexRow.ref.revision);
    }
    if (indexRow.value.lastCommand.idempotencyKey === idempotencyKey) return conflict();
    return exists();
  }

  const envelope: EffectSessionIndexEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId: effectRef.id,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: EFFECT_SESSION_INDEX_KIND,
    id: effectRef.id,
    expectedRevision: 0,
    value: envelope,
    codec: EFFECT_SESSION_INDEX_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(prepared.value.effectRef, sessionRef, operationRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
