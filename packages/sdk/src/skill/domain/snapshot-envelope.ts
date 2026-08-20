import {
  validateSkillManifestHeadV1,
  type SkillManifestHeadErrorCodeV1,
  type SkillManifestHeadV1,
} from "./manifest-head.js";
import {
  validateSkillSnapshotStatusV1,
  type SkillSnapshotStatusV1,
} from "./snapshot-status.js";

export type SkillSnapshotEnvelopeV1 = Readonly<{
  readonly schemaVersion: SkillSnapshotStatusV1["schemaVersion"];
  readonly ref: SkillSnapshotStatusV1["ref"];
  readonly state: SkillSnapshotStatusV1["state"];
  readonly registryRevision: number;
  readonly semanticVersion: string;
  readonly manifest: SkillManifestHeadV1;
}>;

export type SkillSnapshotEnvelopeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillSnapshotEnvelopeV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillManifestHeadErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "registryRevision",
  "semanticVersion",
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
  "contentHash",
  "sourceFingerprint",
  "snapshotFingerprint",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "timeoutMs",
  "requiredSecrets",
  "origin",
  "content",
  "contentRef",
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
  "contentHash",
  "sourceFingerprint",
  "snapshotFingerprint",
] as const);

function invalid(): SkillSnapshotEnvelopeResultV1 {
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

export function validateSkillSnapshotEnvelopeV1(
  input: unknown,
): SkillSnapshotEnvelopeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const status = validateSkillSnapshotStatusV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        registryRevision: root.get("registryRevision"),
        semanticVersion: root.get("semanticVersion"),
      }),
    );
    if (status.status === "error") return status;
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
        schemaVersion: status.value.schemaVersion,
        ref: status.value.ref,
        state: status.value.state,
        registryRevision: status.value.registryRevision,
        semanticVersion: status.value.semanticVersion,
        manifest: head.value,
      }),
    });
  } catch {
    return invalid();
  }
}
