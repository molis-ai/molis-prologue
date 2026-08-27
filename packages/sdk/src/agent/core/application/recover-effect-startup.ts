import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort } from "../../../kernel/store.js";
import {
  classifyEffectStartupV1,
  type EffectStartupClassV1,
} from "../domain/effect-startup.js";
import type { EffectRecordV1 } from "../domain/effect.js";
import { getEffectRecordV1 } from "./get-effect.js";
import { persistEffectRequireReconciliationV1 } from "./persist-effect-reconcile.js";

export type RecoverPersistedEffectAtStartupErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_INVALID_TRANSITION"
  | "EFFECT_STALE_REVISION"
  | "EFFECT_REVISION_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT";

export type RecoverPersistedEffectAtStartupValueV1 = Readonly<{
  readonly class: EffectStartupClassV1;
  readonly record: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
}>;

export type RecoverPersistedEffectAtStartupResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RecoverPersistedEffectAtStartupValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: RecoverPersistedEffectAtStartupErrorCodeV1;
    }>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "effectRef",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "command",
  "inspect",
  "liveAuthority",
  "keep-reconciliation",
  "settle",
  "record",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "latest",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): RecoverPersistedEffectAtStartupResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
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

export async function recoverPersistedEffectAtStartupV1(
  input: unknown,
): Promise<RecoverPersistedEffectAtStartupResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = root.get("effectRef");
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || effectRef === undefined || !idempotencyKey) return invalid();

  const loaded = await getEffectRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    effectRef,
  }));
  if (loaded.status !== "ok") return loaded;

  const classified = classifyEffectStartupV1(Object.freeze({
    schemaVersion: 1,
    record: loaded.value.record,
  }));
  if (classified.status !== "ok") return invalid();

  if (classified.value.class === "reconcile" && loaded.value.record.state === "dispatching") {
    const persisted = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: owner,
      command: Object.freeze({
        kind: "require-reconciliation" as const,
        effectRef: loaded.value.record.ref,
      }),
      idempotencyKey,
    }));
    if (persisted.status !== "ok") return persisted;

    const afterClass = classifyEffectStartupV1(Object.freeze({
      schemaVersion: 1,
      record: persisted.value.record,
    }));
    if (afterClass.status !== "ok") return invalid();

    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        class: afterClass.value.class,
        record: persisted.value.record,
        effectRef: persisted.value.effectRef,
        storeRevision: persisted.value.storeRevision,
      }),
    });
  }

  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      class: classified.value.class,
      record: loaded.value.record,
      effectRef: loaded.value.effectRef,
      storeRevision: loaded.value.storeRevision,
    }),
  });
}
