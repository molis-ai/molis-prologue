import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../kernel/store.js";
import type { EffectRecordV1 } from "../domain/effect.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectPairEnvelopeV1,
  type EffectRecordStoreEnvelopeV1,
  type PersistPreparedEffectValueV1,
  type PreparedEffectTerminalV1,
} from "./persist-effect.js";

export type GetPreparedEffectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistPreparedEffectValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "EFFECT_INVALID" | "EFFECT_NOT_FOUND";
    }>;

export type GetEffectRecordValueV1 = Readonly<{
  readonly record: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
  readonly terminal?: PreparedEffectTerminalV1;
  readonly pair?: EffectPairEnvelopeV1;
}>;

export type GetEffectRecordResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GetEffectRecordValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "EFFECT_INVALID" | "EFFECT_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "effectRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "latest",
  "current",
  "prepare",
  "idempotencyKey",
] as const);

function invalid(): GetPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function notFound(): GetPreparedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_NOT_FOUND" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    if (typeof get !== "function") return undefined;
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

function decodeEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  try {
    const ref = validateExactRef(value, "effect");
    if (ref.revision !== 1) return undefined;
    return ref;
  } catch {
    return undefined;
  }
}

function decodeExactEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  try {
    return validateExactRef(value, "effect");
  } catch {
    return undefined;
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

export async function getPreparedEffectV1(input: unknown): Promise<GetPreparedEffectResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeEffectRef(root.get("effectRef"));
  if (!store || !owner || !effectRef) return invalid();

  let row: StoredEnvelope<EffectRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: EFFECT_RECORD_KIND,
      id: effectRef.id,
      codec: EFFECT_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner)) return invalid();
  if (row.value.effectId !== effectRef.id || row.value.record.ref.revision !== effectRef.revision) {
    return notFound();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      record: row.value.record,
      effectRef: row.value.record.ref,
      storeRevision: row.ref.revision,
    }),
  });
}

export async function getEffectRecordV1(input: unknown): Promise<GetEffectRecordResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeExactEffectRef(root.get("effectRef"));
  if (!store || !owner || !effectRef) return invalid();

  let row: StoredEnvelope<EffectRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: EFFECT_RECORD_KIND,
      id: effectRef.id,
      codec: EFFECT_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner)) return invalid();
  if (row.value.effectId !== effectRef.id || row.value.record.ref.revision !== effectRef.revision) {
    return notFound();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      record: row.value.record,
      effectRef: row.value.record.ref,
      storeRevision: row.ref.revision,
      ...(row.value.terminal ? { terminal: row.value.terminal } : {}),
      ...(row.value.pair ? { pair: row.value.pair } : {}),
    }),
  });
}
