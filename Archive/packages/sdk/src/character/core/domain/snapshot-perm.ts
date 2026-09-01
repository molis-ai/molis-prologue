import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCharacterSnapshotInstrV1,
  type CharacterSnapshotInstrResultV1,
  type CharacterSnapshotInstrV1,
} from "./snapshot-instr.js";

export type CharacterSnapshotPermV1 = Readonly<{
  readonly schemaVersion: CharacterSnapshotInstrV1["schemaVersion"];
  readonly ref: CharacterSnapshotInstrV1["ref"];
  readonly state: CharacterSnapshotInstrV1["state"];
  readonly revision: CharacterSnapshotInstrV1["revision"];
  readonly metadata: CharacterSnapshotInstrV1["metadata"];
  readonly skillRefs: CharacterSnapshotInstrV1["skillRefs"];
  readonly toolRefs: CharacterSnapshotInstrV1["toolRefs"];
  readonly mcpServerRefs: CharacterSnapshotInstrV1["mcpServerRefs"];
  readonly createdAt: CharacterSnapshotInstrV1["createdAt"];
  readonly updatedAt: CharacterSnapshotInstrV1["updatedAt"];
  readonly promptRef: CharacterSnapshotInstrV1["promptRef"];
  readonly developerInstructionsRef: CharacterSnapshotInstrV1["developerInstructionsRef"];
  readonly permissionProfileRef: ExactRef<"permission-profile">;
}>;

export type CharacterSnapshotPermResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterSnapshotPermV1 }>
  | Extract<CharacterSnapshotInstrResultV1, { readonly status: "error" }>;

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
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "integrityFingerprint",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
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
const PERM_KIND = "permission-profile";

function invalid(): CharacterSnapshotPermResultV1 {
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

export function validateCharacterSnapshotPermV1(input: unknown): CharacterSnapshotPermResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 13) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const instructed = validateCharacterSnapshotInstrV1(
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
      }),
    );
    if (instructed.status === "error") return instructed;
    const permissionProfileRef = readExactRef(root.get("permissionProfileRef"), PERM_KIND);
    if (!permissionProfileRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: instructed.value.schemaVersion,
        ref: instructed.value.ref,
        state: instructed.value.state,
        revision: instructed.value.revision,
        metadata: instructed.value.metadata,
        skillRefs: instructed.value.skillRefs,
        toolRefs: instructed.value.toolRefs,
        mcpServerRefs: instructed.value.mcpServerRefs,
        createdAt: instructed.value.createdAt,
        updatedAt: instructed.value.updatedAt,
        promptRef: instructed.value.promptRef,
        developerInstructionsRef: instructed.value.developerInstructionsRef,
        permissionProfileRef,
      }),
    });
  } catch {
    return invalid();
  }
}
