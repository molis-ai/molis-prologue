import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import {
  projectEffectSnapshotV1,
  type EffectSnapshotV1,
} from "../domain/effect.js";
import {
  classifyEffectStartupV1,
  type EffectStartupClassV1,
} from "../domain/effect-startup.js";
import { getEffectRecordV1 } from "./get-effect.js";

export type GetEffectRecoveryViewValueV1 = Readonly<{
  readonly class: EffectStartupClassV1;
  readonly snapshot: EffectSnapshotV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
}>;

export type GetEffectRecoveryViewResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GetEffectRecoveryViewValueV1 }>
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
  "record",
  "terminal",
  "prepare",
  "idempotencyKey",
  "inspect",
  "liveAuthority",
] as const);

function invalid(): GetEffectRecoveryViewResultV1 {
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

function decodeEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  try {
    return validateExactRef(value, "effect");
  } catch {
    return undefined;
  }
}

export async function getEffectRecoveryViewV1(
  input: unknown,
): Promise<GetEffectRecoveryViewResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const effectRef = decodeEffectRef(root.get("effectRef"));
  if (!store || !owner || !effectRef) return invalid();

  const got = await getEffectRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    effectRef,
  }));
  if (got.status !== "ok") return got;

  const classified = classifyEffectStartupV1(Object.freeze({
    schemaVersion: 1,
    record: got.value.record,
  }));
  if (classified.status !== "ok") return invalid();

  const projected = projectEffectSnapshotV1(got.value.record);
  if (projected.status !== "ok") return invalid();

  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      class: classified.value.class,
      snapshot: projected.value,
      effectRef: got.value.effectRef,
      storeRevision: got.value.storeRevision,
    }),
  });
}
