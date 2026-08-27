import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort } from "../../../kernel/store.js";
import {
  classifyEffectStartupV1,
  type EffectStartupClassV1,
} from "../domain/effect-startup.js";
import type { EffectRecordV1 } from "../domain/effect.js";
import { getEffectRecordV1 } from "./get-effect.js";

export type ClassifyPersistedEffectStartupValueV1 = Readonly<{
  readonly class: EffectStartupClassV1;
  readonly record: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
}>;

export type ClassifyPersistedEffectStartupResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ClassifyPersistedEffectStartupValueV1 }>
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
  "policyReceiptRef",
  "inspect",
  "liveAuthority",
] as const);

function invalid(): ClassifyPersistedEffectStartupResultV1 {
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

export async function classifyPersistedEffectStartupV1(
  input: unknown,
): Promise<ClassifyPersistedEffectStartupResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = root.get("effectRef");
  if (!store || !owner || effectRef === undefined) return invalid();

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
