import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCharacterSnapshotPermV1,
  type CharacterSnapshotPermResultV1,
  type CharacterSnapshotPermV1,
} from "./snapshot-perm.js";

export type CharacterSnapshotMpolV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotPermV1["schemaVersion"];
  readonly ref: CharacterSnapshotPermV1["ref"];
  readonly state: CharacterSnapshotPermV1["state"];
  readonly revision: CharacterSnapshotPermV1["revision"];
  readonly metadata: CharacterSnapshotPermV1["metadata"];
  readonly skillRefs: CharacterSnapshotPermV1["skillRefs"];
  readonly toolRefs: CharacterSnapshotPermV1["toolRefs"];
  readonly mcpServerRefs: CharacterSnapshotPermV1["mcpServerRefs"];
  readonly createdAt: CharacterSnapshotPermV1["createdAt"];
  readonly updatedAt: CharacterSnapshotPermV1["updatedAt"];
  readonly promptRef: CharacterSnapshotPermV1["promptRef"];
  readonly developerInstructionsRef: CharacterSnapshotPermV1["developerInstructionsRef"];
  readonly permissionProfileRef: CharacterSnapshotPermV1["permissionProfileRef"];
  readonly memoryPolicyRef: ExactRef<"memory-policy">;
}>;

export type CharacterSnapshotMpolResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotMpolV1 }>
  | Extract<CharacterSnapshotPermResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "metadata",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "createdAt",
  "updatedAt",
  "promptRef",
  "developerInstructionsRef",
  "permissionProfileRef",
  "memoryPolicyRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const MPOL_KIND = "memory-policy";

function invalid(): CharacterSnapshotMpolResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateCharacterSnapshotMpolV1(input: unknown): CharacterSnapshotMpolResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 14) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const permitted = validateCharacterSnapshotPermV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        metadata: root.get("metadata"),
        skillRefs: root.get("skillRefs"),
        toolRefs: root.get("toolRefs"),
        mcpServerRefs: root.get("mcpServerRefs"),
        createdAt: root.get("createdAt"),
        updatedAt: root.get("updatedAt"),
        promptRef: root.get("promptRef"),
        developerInstructionsRef: root.get("developerInstructionsRef"),
        permissionProfileRef: root.get("permissionProfileRef"),
      }),
    );
    if (permitted.status === "error") return permitted;
    const memoryPolicyRef = readExactRef(root.get("memoryPolicyRef"), MPOL_KIND);
    if (!memoryPolicyRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: permitted.value.schemaVersion,
        ref: permitted.value.ref,
        state: permitted.value.state,
        revision: permitted.value.revision,
        metadata: permitted.value.metadata,
        skillRefs: permitted.value.skillRefs,
        toolRefs: permitted.value.toolRefs,
        mcpServerRefs: permitted.value.mcpServerRefs,
        createdAt: permitted.value.createdAt,
        updatedAt: permitted.value.updatedAt,
        promptRef: permitted.value.promptRef,
        developerInstructionsRef: permitted.value.developerInstructionsRef,
        permissionProfileRef: permitted.value.permissionProfileRef,
        memoryPolicyRef,
      }),
    });
  } catch {
    return invalid();
  }
}
