import {
  validateSkillManifestBodyV1,
  type SkillManifestBodyErrorCodeV1,
  type SkillManifestBodyV1,
} from "./manifest-body.js";
import {
  validateSkillManifestIdentityV1,
  type SkillManifestIdentityV1,
} from "./manifest-identity.js";

export type SkillManifestHeadV1 = Readonly<{
  readonly schemaVersion: SkillManifestIdentityV1["schemaVersion"];
  readonly id: string;
  readonly version: string;
  readonly description: string;
  readonly execution: SkillManifestBodyV1["execution"];
  readonly idempotency: SkillManifestBodyV1["idempotency"];
  readonly trigger: SkillManifestBodyV1["trigger"];
}>;

export type SkillManifestHeadErrorCodeV1 = SkillManifestBodyErrorCodeV1;

export type SkillManifestHeadResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillManifestHeadV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillManifestHeadErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "id",
  "version",
  "description",
  "execution",
  "idempotency",
  "trigger",
] as const);
const FORBIDDEN = Object.freeze([
  "timeoutMs",
  "requiredSecrets",
  "permissions",
  "fingerprint",
  "persist",
  "inputSchema",
  "outputSchema",
  "allowedToolRefs",
  "resources",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): SkillManifestHeadResultV1 {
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

export function validateSkillManifestHeadV1(input: unknown): SkillManifestHeadResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const identity = validateSkillManifestIdentityV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        id: root.get("id"),
        version: root.get("version"),
        description: root.get("description"),
      }),
    );
    if (identity.status === "error") return identity;
    const body = validateSkillManifestBodyV1(
      Object.freeze({
        execution: root.get("execution"),
        idempotency: root.get("idempotency"),
        trigger: root.get("trigger"),
      }),
    );
    if (body.status === "error") return body;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: identity.value.schemaVersion,
        id: identity.value.id,
        version: identity.value.version,
        description: identity.value.description,
        execution: body.value.execution,
        idempotency: body.value.idempotency,
        trigger: body.value.trigger,
      }),
    });
  } catch {
    return invalid();
  }
}
