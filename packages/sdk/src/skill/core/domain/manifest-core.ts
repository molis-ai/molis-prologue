import {
  validateSkillExecutionV1,
  type SkillExecutionErrorCodeV1,
} from "./execution.js";
import {
  validateFiniteSkillExecutionV1,
  type FiniteSkillExecutionErrorCodeV1,
  type FiniteSkillExecutionV1,
} from "./finite-execution.js";
import {
  classifySkillIdempotencyV1,
  type SkillIdempotencyV1,
} from "./idempotency.js";
import type { SkillInlineForkContentV1 } from "./inline-fork-content.js";

export type SkillManifestCoreV1 = Readonly<{
  readonly execution: FiniteSkillExecutionV1 | SkillInlineForkContentV1;
  readonly idempotency: SkillIdempotencyV1;
}>;

export type SkillManifestCoreErrorCodeV1 =
  | SkillExecutionErrorCodeV1
  | FiniteSkillExecutionErrorCodeV1;

export type SkillManifestCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillManifestCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillManifestCoreErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["execution", "idempotency"] as const);
const FORBIDDEN = Object.freeze([
  "timeoutMs",
  "requiredSecrets",
  "schemaVersion",
  "trigger",
  "permissions",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "persist",
] as const);

function invalid(): SkillManifestCoreResultV1 {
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

export function validateSkillManifestCoreV1(input: unknown): SkillManifestCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2 || !root.has("execution") || !root.has("idempotency")) {
      return invalid();
    }
    const idem = classifySkillIdempotencyV1(
      Object.freeze({ idempotency: root.get("idempotency") }),
    );
    if (idem.status === "error") {
      return Object.freeze({ status: "error" as const, code: idem.code });
    }
    const rawExecution = root.get("execution");
    const exec = validateSkillExecutionV1(Object.freeze({ execution: rawExecution }));
    if (exec.status === "error") {
      return Object.freeze({ status: "error" as const, code: exec.code });
    }
    if (exec.value.kind === "finite") {
      const finite = validateFiniteSkillExecutionV1(Object.freeze({ execution: rawExecution }));
      if (finite.status === "error") {
        return Object.freeze({ status: "error" as const, code: finite.code });
      }
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          execution: finite.value,
          idempotency: idem.value.idempotency,
        }),
      });
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        execution: exec.value,
        idempotency: idem.value.idempotency,
      }),
    });
  } catch {
    return invalid();
  }
}
