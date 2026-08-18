import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../kernel/store.js";
import {
  EFFECT_SESSION_INDEX_CODEC,
  EFFECT_SESSION_INDEX_KIND,
  type EffectSessionIndexEnvelopeV1,
  type PersistEffectSessionIndexValueV1,
} from "./persist-effect-session-index.js";

export type GetEffectSessionIndexResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistEffectSessionIndexValueV1 }>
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
  "cursor",
  "idempotencyKey",
] as const);

function invalid(): GetEffectSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function notFound(): GetEffectSessionIndexResultV1 {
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

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

export async function getEffectSessionIndexV1(
  input: unknown,
): Promise<GetEffectSessionIndexResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeEffectRef(root.get("effectRef"));
  if (!store || !owner || !effectRef) return invalid();

  let row: StoredEnvelope<EffectSessionIndexEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: EFFECT_SESSION_INDEX_KIND,
      id: effectRef.id,
      codec: EFFECT_SESSION_INDEX_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner) || row.value.effectId !== effectRef.id) {
    return row.value.effectId !== effectRef.id ? notFound() : invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      effectRef,
      sessionRef: row.value.sessionRef,
      operationRef: row.value.operationRef,
      storeRevision: row.ref.revision,
    }),
  });
}
