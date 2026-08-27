import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifyCharacterStateV1,
  type CharacterStateResultV1,
  type CharacterStateV1,
} from "./character-state.js";

export type CharacterSnapshotMetadataV1 = Readonly<{
  readonly name: string;
}>;

export type CharacterSnapshotCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"character">;
  readonly state: CharacterStateV1;
  readonly revision: number;
  readonly metadata: CharacterSnapshotMetadataV1;
}>;

export type CharacterSnapshotCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotCoreV1 }>
  | Extract<CharacterStateResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "metadata",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const META_KEYS = Object.freeze(["name"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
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
const META_FORBIDDEN = Object.freeze(["role", "description"] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const NAME_LIMIT = 1024;
const TEXT_ENCODER = new TextEncoder();
const CHARACTER_KIND = "character";

function invalid(): CharacterSnapshotCoreResultV1 {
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

function isMetadataName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) <= NAME_LIMIT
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

function readMetadata(input: unknown): CharacterSnapshotMetadataV1 | undefined {
  const meta = readClosedOwn(input, META_KEYS, META_FORBIDDEN);
  if (!meta || meta.size !== 1) return undefined;
  const name = meta.get("name");
  if (!isMetadataName(name)) return undefined;
  return Object.freeze({ name });
}

export function validateCharacterSnapshotCoreV1(input: unknown): CharacterSnapshotCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (root.get("schemaVersion") !== 1) return invalid();
    const classified = classifyCharacterStateV1(Object.freeze({ state: root.get("state") }));
    if (classified.status === "error") return classified;
    const ref = readExactRef(root.get("ref"), CHARACTER_KIND);
    const revision = root.get("revision");
    const metadata = readMetadata(root.get("metadata"));
    if (!ref || !isExactRevision(revision) || !metadata) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref,
        state: classified.value.state,
        revision,
        metadata,
      }),
    });
  } catch {
    return invalid();
  }
}
