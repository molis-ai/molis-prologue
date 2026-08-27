import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCharacterSnapshotCoreV1,
  type CharacterSnapshotCoreResultV1,
  type CharacterSnapshotCoreV1,
} from "./snapshot-core.js";

export type CharacterSnapshotBindV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotCoreV1["schemaVersion"];
  readonly ref: CharacterSnapshotCoreV1["ref"];
  readonly state: CharacterSnapshotCoreV1["state"];
  readonly revision: CharacterSnapshotCoreV1["revision"];
  readonly metadata: CharacterSnapshotCoreV1["metadata"];
  readonly skillRefs: readonly ExactRef<"skill">[];
  readonly toolRefs: readonly ExactRef<"tool">[];
  readonly mcpServerRefs: readonly ExactRef<"mcp-server">[];
}>;

export type CharacterSnapshotBindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotBindV1 }>
  | Extract<CharacterSnapshotCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "metadata",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
  "promptRef",
  "developerInstructionsRef",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
  "memoryPolicyRef",
  "createdAt",
  "updatedAt",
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
const ARRAY_LIMIT = 128;
const TEXT_ENCODER = new TextEncoder();
const SKILL_KIND = "skill";
const TOOL_KIND = "tool";
const MCP_KIND = "mcp-server";

function invalid(): CharacterSnapshotBindResultV1 {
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

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function readExactRefArray<K extends string>(
  value: unknown,
  kind: K,
): readonly ExactRef<K>[] | undefined {
  const raw = readDenseArray(value, ARRAY_LIMIT);
  if (raw === undefined) return undefined;
  const items: ExactRef<K>[] = [];
  for (const item of raw) {
    const ref = readExactRef(item, kind);
    if (!ref) return undefined;
    items.push(ref);
  }
  return Object.freeze(items);
}

export function validateCharacterSnapshotBindV1(input: unknown): CharacterSnapshotBindResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const snap = validateCharacterSnapshotCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        metadata: root.get("metadata"),
      }),
    );
    if (snap.status === "error") return snap;
    const skillRefs = readExactRefArray(root.get("skillRefs"), SKILL_KIND);
    const toolRefs = readExactRefArray(root.get("toolRefs"), TOOL_KIND);
    const mcpServerRefs = readExactRefArray(root.get("mcpServerRefs"), MCP_KIND);
    if (!skillRefs || !toolRefs || !mcpServerRefs) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: snap.value.schemaVersion,
        ref: snap.value.ref,
        state: snap.value.state,
        revision: snap.value.revision,
        metadata: snap.value.metadata,
        skillRefs,
        toolRefs,
        mcpServerRefs,
      }),
    });
  } catch {
    return invalid();
  }
}
