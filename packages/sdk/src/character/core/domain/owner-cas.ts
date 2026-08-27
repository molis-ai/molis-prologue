import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { classifyCharacterStateV1 } from "./character-state.js";

export type CharacterOwnerCasErrorCodeV1 =
  | "CHARACTER_INPUT_INVALID"
  | "CHARACTER_STALE_REVISION"
  | "IDEMPOTENCY_CONFLICT";

export type CharacterPersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly state: "active";
  readonly revision: number;
  readonly command: "create" | "update";
  readonly inputFingerprint: `sha256:${string}`;
  readonly name: string;
  readonly role?: string;
  readonly description?: string;
  readonly promptRef?: ExactRef<"prompt-template">;
  readonly developerInstructionsRef?: ExactRef<"result-resource">;
  readonly skillRefs: readonly ExactRef<"skill">[];
  readonly toolRefs: readonly ExactRef<"tool">[];
  readonly mcpServerRefs: readonly ExactRef<"mcp-server">[];
  readonly memoryPolicyRef?: ExactRef<"memory-policy">;
  readonly characterRef?: ExactRef<"character">;
}>;

export type CharacterOwnerCasAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly state: "active";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: CharacterPersistIntentV1;
}>;

export type CharacterOwnerCasResultV1 =
  | CharacterOwnerCasAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: CharacterOwnerCasErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtimeOwner",
  "command",
  "create",
  "update",
  "current",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const DRAFT_KEYS = Object.freeze([
  "name",
  "role",
  "description",
  "promptRef",
  "developerInstructionsRef",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "memoryPolicyRef",
] as const);
const CREATE_KEYS = Object.freeze(["idempotencyKey", ...DRAFT_KEYS] as const);
const UPDATE_KEYS = Object.freeze([
  "characterRef",
  "expectedRevision",
  "idempotencyKey",
  ...DRAFT_KEYS,
] as const);
const CURRENT_KEYS = Object.freeze([
  "owner",
  "revision",
  "state",
  "inputFingerprint",
  "lastIdempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "permissionSnapshot",
  "createdAt",
  "updatedAt",
  "queryFingerprint",
  "owner",
  "appId",
  "subjectId",
  "ownerFingerprint",
  "latest",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const REF_MAX = 128;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const INPUT_TAG = "prologue.character.input.v1\0";
const ENCODING_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): CharacterOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function stale(): CharacterOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_STALE_REVISION" as const });
}

function idempotencyConflict(): CharacterOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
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

function isOwnerPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
  );
}

function isName(value: unknown): value is string {
  return isOwnerPart(value);
}

function isOptionalText(value: unknown, maximum: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) <= maximum
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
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

function readOwner(input: unknown): OwnerScope | undefined {
  const values = readClosedOwn(input, OWNER_KEYS, Object.freeze([]));
  if (!values || values.size !== 2) return undefined;
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (!isOwnerPart(appId) || !isOwnerPart(ownerSubjectId)) return undefined;
  return Object.freeze({ appId, ownerSubjectId });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

function isDenseArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
  }
  return true;
}

function readRefArray<K extends string>(
  input: unknown,
  expectedKind: K,
): readonly ExactRef<K>[] | undefined {
  if (!isDenseArray(input) || input.length > REF_MAX) return undefined;
  const refs: ExactRef<K>[] = [];
  for (const item of input) {
    const ref = readExactRef(item, expectedKind);
    if (!ref) return undefined;
    refs.push(ref);
  }
  return Object.freeze(refs);
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

type DraftV1 = Readonly<{
  readonly name: string;
  readonly role?: string;
  readonly description?: string;
  readonly promptRef?: ExactRef<"prompt-template">;
  readonly developerInstructionsRef?: ExactRef<"result-resource">;
  readonly skillRefs: readonly ExactRef<"skill">[];
  readonly toolRefs: readonly ExactRef<"tool">[];
  readonly mcpServerRefs: readonly ExactRef<"mcp-server">[];
  readonly memoryPolicyRef?: ExactRef<"memory-policy">;
}>;

function readDraft(values: ReadonlyMap<string, unknown>): DraftV1 | undefined {
  if (!values.has("name") || !values.has("skillRefs") || !values.has("toolRefs") || !values.has("mcpServerRefs")) {
    return undefined;
  }
  const name = values.get("name");
  if (!isName(name)) return undefined;
  const skillRefs = readRefArray(values.get("skillRefs"), "skill");
  const toolRefs = readRefArray(values.get("toolRefs"), "tool");
  const mcpServerRefs = readRefArray(values.get("mcpServerRefs"), "mcp-server");
  if (!skillRefs || !toolRefs || !mcpServerRefs) return undefined;
  const draft: {
    name: string;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    role?: string;
    description?: string;
    promptRef?: ExactRef<"prompt-template">;
    developerInstructionsRef?: ExactRef<"result-resource">;
    memoryPolicyRef?: ExactRef<"memory-policy">;
  } = { name, skillRefs, toolRefs, mcpServerRefs };
  if (values.has("role")) {
    const role = values.get("role");
    if (!isOptionalText(role, 1024)) return undefined;
    draft.role = role;
  }
  if (values.has("description")) {
    const description = values.get("description");
    if (!isOptionalText(description, 1024)) return undefined;
    draft.description = description;
  }
  if (values.has("promptRef")) {
    const promptRef = readExactRef(values.get("promptRef"), "prompt-template");
    if (!promptRef) return undefined;
    draft.promptRef = promptRef;
  }
  if (values.has("developerInstructionsRef")) {
    const developerInstructionsRef = readExactRef(
      values.get("developerInstructionsRef"),
      "result-resource",
    );
    if (!developerInstructionsRef) return undefined;
    draft.developerInstructionsRef = developerInstructionsRef;
  }
  if (values.has("memoryPolicyRef")) {
    const memoryPolicyRef = readExactRef(values.get("memoryPolicyRef"), "memory-policy");
    if (!memoryPolicyRef) return undefined;
    draft.memoryPolicyRef = memoryPolicyRef;
  }
  return Object.freeze(draft);
}

function fingerprintValue(value: unknown): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: ENCODING_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([
    TEXT_ENCODER.encode(INPUT_TAG),
    frame(encoded.bytes),
  ]));
}

function accepted(
  owner: OwnerScope,
  revision: number,
  command: "create" | "update",
  inputFingerprint: `sha256:${string}`,
  draft: DraftV1,
  characterRef?: ExactRef<"character">,
): CharacterOwnerCasAcceptedV1 {
  const persistIntent: Record<string, unknown> = {
    schemaVersion: 1,
    owner,
    state: "active",
    revision,
    command,
    inputFingerprint,
    name: draft.name,
    skillRefs: draft.skillRefs,
    toolRefs: draft.toolRefs,
    mcpServerRefs: draft.mcpServerRefs,
  };
  if (draft.role !== undefined) persistIntent.role = draft.role;
  if (draft.description !== undefined) persistIntent.description = draft.description;
  if (draft.promptRef !== undefined) persistIntent.promptRef = draft.promptRef;
  if (draft.developerInstructionsRef !== undefined) {
    persistIntent.developerInstructionsRef = draft.developerInstructionsRef;
  }
  if (draft.memoryPolicyRef !== undefined) persistIntent.memoryPolicyRef = draft.memoryPolicyRef;
  if (characterRef !== undefined) persistIntent.characterRef = characterRef;
  return Object.freeze({
    status: "accepted" as const,
    owner,
    state: "active" as const,
    revision,
    inputFingerprint,
    persistIntent: Object.freeze(persistIntent) as CharacterPersistIntentV1,
  });
}

export function intersectAndPrepareCharacterWriteV1(input: unknown): CharacterOwnerCasResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtimeOwner") || !root.has("command")) return invalid();
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();
    const command = root.get("command");
    if (command !== "create" && command !== "update") return invalid();

    if (command === "create") {
      if (root.has("update")) return invalid();
      const create = readClosedOwn(root.get("create"), CREATE_KEYS, Object.freeze([]));
      if (!create || !create.has("idempotencyKey")) return invalid();
      const idempotencyKey = create.get("idempotencyKey");
      if (!isOwnerPart(idempotencyKey)) return invalid();
      const draft = readDraft(create);
      if (!draft) return invalid();
      const inputFingerprint = fingerprintValue(Object.freeze({
        command: "create",
        ...draft,
      }));
      if (inputFingerprint === undefined) return invalid();
      if (!root.has("current")) {
        return accepted(runtimeOwner, 1, "create", inputFingerprint, draft);
      }
      const current = readClosedOwn(root.get("current"), CURRENT_KEYS, Object.freeze([]));
      if (
        !current ||
        !current.has("owner") ||
        !current.has("revision") ||
        !current.has("state") ||
        !current.has("lastIdempotencyKey")
      ) {
        return invalid();
      }
      const currentOwner = readOwner(current.get("owner"));
      const currentRevision = current.get("revision");
      const classified = classifyCharacterStateV1(Object.freeze({ state: current.get("state") }));
      const lastKey = current.get("lastIdempotencyKey");
      if (
        !currentOwner ||
        !isExactRevision(currentRevision) ||
        classified.status !== "ok" ||
        !isOwnerPart(lastKey)
      ) {
        return invalid();
      }
      if (!sameOwner(currentOwner, runtimeOwner) || lastKey !== idempotencyKey) return invalid();
      const lastFingerprint = current.get("inputFingerprint");
      if (
        typeof lastFingerprint === "string" &&
        FINGERPRINT_PATTERN.test(lastFingerprint) &&
        lastFingerprint === inputFingerprint
      ) {
        return accepted(runtimeOwner, currentRevision, "create", inputFingerprint, draft);
      }
      return idempotencyConflict();
    }

    if (root.has("create")) return invalid();
    const update = readClosedOwn(root.get("update"), UPDATE_KEYS, Object.freeze([]));
    if (
      !update ||
      !update.has("characterRef") ||
      !update.has("expectedRevision") ||
      !update.has("idempotencyKey")
    ) {
      return invalid();
    }
    const characterRef = readExactRef(update.get("characterRef"), "character");
    const expectedRevision = update.get("expectedRevision");
    const idempotencyKey = update.get("idempotencyKey");
    const draft = readDraft(update);
    if (
      !characterRef ||
      !isExactRevision(expectedRevision) ||
      !isOwnerPart(idempotencyKey) ||
      !draft
    ) {
      return invalid();
    }
    const current = readClosedOwn(root.get("current"), CURRENT_KEYS, Object.freeze([]));
    if (!current || !current.has("owner") || !current.has("revision") || !current.has("state")) {
      return invalid();
    }
    const currentOwner = readOwner(current.get("owner"));
    const currentRevision = current.get("revision");
    const classified = classifyCharacterStateV1(Object.freeze({ state: current.get("state") }));
    if (!currentOwner || !isExactRevision(currentRevision) || classified.status !== "ok") {
      return invalid();
    }
    if (!sameOwner(currentOwner, runtimeOwner)) return invalid();
    const inputFingerprint = fingerprintValue(Object.freeze({
      command: "update",
      characterRef,
      ...draft,
    }));
    if (inputFingerprint === undefined) return invalid();
    if (current.has("lastIdempotencyKey")) {
      const lastKey = current.get("lastIdempotencyKey");
      if (!isOwnerPart(lastKey)) return invalid();
      if (lastKey === idempotencyKey) {
        const lastFingerprint = current.get("inputFingerprint");
        if (
          typeof lastFingerprint === "string" &&
          FINGERPRINT_PATTERN.test(lastFingerprint) &&
          lastFingerprint === inputFingerprint
        ) {
          return accepted(
            runtimeOwner,
            currentRevision,
            "update",
            inputFingerprint,
            draft,
            characterRef,
          );
        }
        return idempotencyConflict();
      }
    }
    if (classified.value.state !== "active" || expectedRevision !== currentRevision) return stale();
    const nextRevision = currentRevision + 1;
    if (nextRevision > REVISION_MAX) return invalid();
    return accepted(runtimeOwner, nextRevision, "update", inputFingerprint, draft, characterRef);
  } catch {
    return invalid();
  }
}
