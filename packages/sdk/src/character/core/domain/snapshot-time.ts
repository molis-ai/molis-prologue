import {
  validateCharacterSnapshotBindV1,
  type CharacterSnapshotBindResultV1,
  type CharacterSnapshotBindV1,
} from "./snapshot-bind.js";

export type CharacterSnapshotTimeV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotBindV1["schemaVersion"];
  readonly ref: CharacterSnapshotBindV1["ref"];
  readonly state: CharacterSnapshotBindV1["state"];
  readonly revision: CharacterSnapshotBindV1["revision"];
  readonly metadata: CharacterSnapshotBindV1["metadata"];
  readonly skillRefs: CharacterSnapshotBindV1["skillRefs"];
  readonly toolRefs: CharacterSnapshotBindV1["toolRefs"];
  readonly mcpServerRefs: CharacterSnapshotBindV1["mcpServerRefs"];
  readonly createdAt: string;
}>;

export type CharacterSnapshotTimeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotTimeV1 }>
  | Extract<CharacterSnapshotBindResultV1, { readonly status: "error" }>;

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
] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
  "updatedAt",
  "promptRef",
  "developerInstructionsRef",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
  "memoryPolicyRef",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): CharacterSnapshotTimeResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

export function validateCharacterSnapshotTimeV1(input: unknown): CharacterSnapshotTimeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const bind = validateCharacterSnapshotBindV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        metadata: root.get("metadata"),
        skillRefs: root.get("skillRefs"),
        toolRefs: root.get("toolRefs"),
        mcpServerRefs: root.get("mcpServerRefs"),
      }),
    );
    if (bind.status === "error") return bind;
    const createdAt = root.get("createdAt");
    if (!isIdentityString(createdAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: bind.value.schemaVersion,
        ref: bind.value.ref,
        state: bind.value.state,
        revision: bind.value.revision,
        metadata: bind.value.metadata,
        skillRefs: bind.value.skillRefs,
        toolRefs: bind.value.toolRefs,
        mcpServerRefs: bind.value.mcpServerRefs,
        createdAt,
      }),
    });
  } catch {
    return invalid();
  }
}
