import {
  validateSkillManifestCoreV1,
  type SkillManifestCoreErrorCodeV1,
  type SkillManifestCoreV1,
} from "./manifest-core.js";
import { validateSkillTriggerV1, type SkillTriggerV1 } from "./trigger.js";

export type SkillManifestBodyV1 = Readonly<{
  readonly execution: SkillManifestCoreV1["execution"];
  readonly idempotency: SkillManifestCoreV1["idempotency"];
  readonly trigger: SkillTriggerV1["trigger"];
}>;

export type SkillManifestBodyErrorCodeV1 = SkillManifestCoreErrorCodeV1;

export type SkillManifestBodyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillManifestBodyV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillManifestBodyErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["execution", "idempotency", "trigger"] as const);
const FORBIDDEN = Object.freeze([
  "timeoutMs",
  "requiredSecrets",
  "schemaVersion",
  "id",
  "permissions",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "persist",
] as const);

function invalid(): SkillManifestBodyResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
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

export function validateSkillManifestBodyV1(input: unknown): SkillManifestBodyResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateSkillManifestCoreV1(
      Object.freeze({
        execution: root.get("execution"),
        idempotency: root.get("idempotency"),
      }),
    );
    if (core.status === "error") return core;
    const trigger = validateSkillTriggerV1(Object.freeze({ trigger: root.get("trigger") }));
    if (trigger.status === "error") return trigger;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        execution: core.value.execution,
        idempotency: core.value.idempotency,
        trigger: trigger.value.trigger,
      }),
    });
  } catch {
    return invalid();
  }
}
