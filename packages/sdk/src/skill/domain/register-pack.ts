import {
  validateSkillManifestHeadV1,
  type SkillManifestHeadErrorCodeV1,
  type SkillManifestHeadV1,
} from "./manifest-head.js";
import {
  validateSkillRegisterMetaV1,
  type SkillRegisterMetaV1,
} from "./register-meta.js";

export type SkillRegisterPackV1 = Readonly<{
  readonly origin: SkillRegisterMetaV1["origin"];
  readonly provenance: string;
  readonly licenseId: string;
  readonly idempotencyKey: string;
  readonly manifest: SkillManifestHeadV1;
}>;

export type SkillRegisterPackResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillRegisterPackV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillManifestHeadErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "origin",
  "provenance",
  "licenseId",
  "idempotencyKey",
  "manifest",
] as const);
const MANIFEST_KEYS = Object.freeze([
  "schemaVersion",
  "id",
  "version",
  "description",
  "execution",
  "idempotency",
  "trigger",
] as const);
const FORBIDDEN = Object.freeze([
  "content",
  "contentRef",
  "timeoutMs",
  "requiredSecrets",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const MANIFEST_FORBIDDEN = Object.freeze([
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
  "origin",
  "content",
  "contentRef",
] as const);

function invalid(): SkillRegisterPackResultV1 {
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
  forbidden: readonly string[] = FORBIDDEN,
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

export function validateSkillRegisterPackV1(input: unknown): SkillRegisterPackResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const meta = validateSkillRegisterMetaV1(
      Object.freeze({
        origin: root.get("origin"),
        provenance: root.get("provenance"),
        licenseId: root.get("licenseId"),
        idempotencyKey: root.get("idempotencyKey"),
      }),
    );
    if (meta.status === "error") return meta;
    const nested = readClosedOwn(root.get("manifest"), MANIFEST_KEYS, MANIFEST_FORBIDDEN);
    if (!nested || nested.size !== 7) return invalid();
    for (const key of MANIFEST_KEYS) {
      if (!nested.has(key)) return invalid();
    }
    const head = validateSkillManifestHeadV1(
      Object.freeze({
        schemaVersion: nested.get("schemaVersion"),
        id: nested.get("id"),
        version: nested.get("version"),
        description: nested.get("description"),
        execution: nested.get("execution"),
        idempotency: nested.get("idempotency"),
        trigger: nested.get("trigger"),
      }),
    );
    if (head.status === "error") return head;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        origin: meta.value.origin,
        provenance: meta.value.provenance,
        licenseId: meta.value.licenseId,
        idempotencyKey: meta.value.idempotencyKey,
        manifest: head.value,
      }),
    });
  } catch {
    return invalid();
  }
}
