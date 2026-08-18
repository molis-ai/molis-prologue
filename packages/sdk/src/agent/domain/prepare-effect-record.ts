import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { decodeEffectRecordV1, type EffectRecordV1 } from "./effect.js";
import { compilePrepareEffectInputV1 } from "./prepare-effect-input.js";

export type AssemblePreparedEffectRecordResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: EffectRecordV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "prepare", "effectRef"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "identityFingerprint",
  "requestFingerprint",
  "policyRequestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "policyReceiptRef",
] as const);

function invalid(): AssemblePreparedEffectRecordResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_INVALID" as const,
  });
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

function readEffectRef(input: unknown): ExactRef<"effect"> | undefined {
  try {
    const ref = validateExactRef(input, "effect");
    if (ref.revision !== 1) return undefined;
    return ref;
  } catch {
    return undefined;
  }
}

export function assemblePreparedEffectRecordV1(
  input: unknown,
): AssemblePreparedEffectRecordResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 3 || root.get("schemaVersion") !== 1) return invalid();
  const effectRef = readEffectRef(root.get("effectRef"));
  if (!effectRef) return invalid();
  const compiled = compilePrepareEffectInputV1(root.get("prepare"));
  if (compiled.status !== "ok") return invalid();
  const decoded = decodeEffectRecordV1(Object.freeze({
    schemaVersion: 1,
    ref: effectRef,
    sessionRef: compiled.value.sessionRef,
    operationRef: compiled.value.operationRef,
    capability: compiled.value.capability,
    implementationRef: compiled.value.implementationRef,
    effectClass: compiled.value.effectClass,
    state: "prepared",
    inputHash: compiled.value.inputHash,
    permissionSnapshotRef: compiled.value.permissionSnapshotRef,
    ...(compiled.value.expiresAt !== undefined ? { expiresAt: compiled.value.expiresAt } : {}),
  }));
  if (decoded.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: decoded.value,
  });
}
