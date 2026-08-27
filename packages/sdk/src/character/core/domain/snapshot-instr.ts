import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCharacterSnapshotPromptV1,
  type CharacterSnapshotPromptResultV1,
  type CharacterSnapshotPromptV1,
} from "./snapshot-prompt.js";

export type CharacterSnapshotInstrV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotPromptV1["schemaVersion"];
  readonly ref: CharacterSnapshotPromptV1["ref"];
  readonly state: CharacterSnapshotPromptV1["state"];
  readonly revision: CharacterSnapshotPromptV1["revision"];
  readonly metadata: CharacterSnapshotPromptV1["metadata"];
  readonly skillRefs: CharacterSnapshotPromptV1["skillRefs"];
  readonly toolRefs: CharacterSnapshotPromptV1["toolRefs"];
  readonly mcpServerRefs: CharacterSnapshotPromptV1["mcpServerRefs"];
  readonly createdAt: CharacterSnapshotPromptV1["createdAt"];
  readonly updatedAt: CharacterSnapshotPromptV1["updatedAt"];
  readonly promptRef: CharacterSnapshotPromptV1["promptRef"];
  readonly developerInstructionsRef: ExactRef<"result-resource">;
}>;

export type CharacterSnapshotInstrResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotInstrV1 }>
  | Extract<CharacterSnapshotPromptResultV1, { readonly status: "error" }>;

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
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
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
const RESOURCE_KIND = "result-resource";

function invalid(): CharacterSnapshotInstrResultV1 {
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

export function validateCharacterSnapshotInstrV1(input: unknown): CharacterSnapshotInstrResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 12) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const prompted = validateCharacterSnapshotPromptV1(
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
      }),
    );
    if (prompted.status === "error") return prompted;
    const developerInstructionsRef = readExactRef(
      root.get("developerInstructionsRef"),
      RESOURCE_KIND,
    );
    if (!developerInstructionsRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: prompted.value.schemaVersion,
        ref: prompted.value.ref,
        state: prompted.value.state,
        revision: prompted.value.revision,
        metadata: prompted.value.metadata,
        skillRefs: prompted.value.skillRefs,
        toolRefs: prompted.value.toolRefs,
        mcpServerRefs: prompted.value.mcpServerRefs,
        createdAt: prompted.value.createdAt,
        updatedAt: prompted.value.updatedAt,
        promptRef: prompted.value.promptRef,
        developerInstructionsRef,
      }),
    });
  } catch {
    return invalid();
  }
}
