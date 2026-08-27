import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCharacterSnapshotStampV1,
  type CharacterSnapshotStampResultV1,
  type CharacterSnapshotStampV1,
} from "./snapshot-stamp.js";

export type CharacterSnapshotPromptV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotStampV1["schemaVersion"];
  readonly ref: CharacterSnapshotStampV1["ref"];
  readonly state: CharacterSnapshotStampV1["state"];
  readonly revision: CharacterSnapshotStampV1["revision"];
  readonly metadata: CharacterSnapshotStampV1["metadata"];
  readonly skillRefs: CharacterSnapshotStampV1["skillRefs"];
  readonly toolRefs: CharacterSnapshotStampV1["toolRefs"];
  readonly mcpServerRefs: CharacterSnapshotStampV1["mcpServerRefs"];
  readonly createdAt: CharacterSnapshotStampV1["createdAt"];
  readonly updatedAt: CharacterSnapshotStampV1["updatedAt"];
  readonly promptRef: ExactRef<"prompt-template">;
}>;

export type CharacterSnapshotPromptResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotPromptV1 }>
  | Extract<CharacterSnapshotStampResultV1, { readonly status: "error" }>;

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
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const PROMPT_KIND = "prompt-template";

function invalid(): CharacterSnapshotPromptResultV1 {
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

export function validateCharacterSnapshotPromptV1(input: unknown): CharacterSnapshotPromptResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 11) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const stamped = validateCharacterSnapshotStampV1(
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
      }),
    );
    if (stamped.status === "error") return stamped;
    const promptRef = readExactRef(root.get("promptRef"), PROMPT_KIND);
    if (!promptRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: stamped.value.schemaVersion,
        ref: stamped.value.ref,
        state: stamped.value.state,
        revision: stamped.value.revision,
        metadata: stamped.value.metadata,
        skillRefs: stamped.value.skillRefs,
        toolRefs: stamped.value.toolRefs,
        mcpServerRefs: stamped.value.mcpServerRefs,
        createdAt: stamped.value.createdAt,
        updatedAt: stamped.value.updatedAt,
        promptRef,
      }),
    });
  } catch {
    return invalid();
  }
}
