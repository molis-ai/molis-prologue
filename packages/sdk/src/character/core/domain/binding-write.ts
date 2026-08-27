import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  classifyCharacterBindingAvailabilityV1,
  type CharacterBindingAvailabilityV1,
} from "./binding-availability.js";
import { classifyCharacterStateV1 } from "./character-state.js";

export type CharacterBindingWriteErrorCodeV1 =
  | "CHARACTER_INPUT_INVALID"
  | "CHARACTER_STALE_REVISION"
  | "IDEMPOTENCY_CONFLICT"
  | "CHARACTER_BINDING_NOT_FOUND"
  | "CHARACTER_BINDING_DENIED"
  | "CHARACTER_BINDING_STALE";

export type CharacterBindingRefKindV1 =
  | "prompt-template"
  | "skill"
  | "tool"
  | "mcp-server"
  | "memory-policy";

export type CharacterBindingExactRefV1 = ExactRef<CharacterBindingRefKindV1>;

export type CharacterDeclaredBindingsV1 = Readonly<{
  readonly promptRef?: ExactRef<"prompt-template">;
  readonly skillRefs: readonly ExactRef<"skill">[];
  readonly toolRefs: readonly ExactRef<"tool">[];
  readonly mcpServerRefs: readonly ExactRef<"mcp-server">[];
  readonly memoryPolicyRef?: ExactRef<"memory-policy">;
}>;

export type CharacterResolvedBindingTargetV1 = Readonly<{
  readonly ref: CharacterBindingExactRefV1;
  readonly availability: CharacterBindingAvailabilityV1;
  readonly fingerprint: `sha256:${string}`;
}>;

export type CharacterBindingPersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly state: "active";
  readonly revision: number;
  readonly command: "replaceBindings";
  readonly inputFingerprint: `sha256:${string}`;
  readonly characterRef: ExactRef<"character">;
  readonly bindings: CharacterDeclaredBindingsV1;
  readonly resolvedTargets: readonly CharacterResolvedBindingTargetV1[];
}>;

export type CharacterBindingWriteAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly state: "active";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: CharacterBindingPersistIntentV1;
}>;

export type CharacterBindingWriteResultV1 =
  | CharacterBindingWriteAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: CharacterBindingWriteErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtimeOwner",
  "command",
  "replaceBindings",
  "current",
  "resolvedTargets",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const REPLACE_KEYS = Object.freeze([
  "characterRef",
  "expectedRevision",
  "idempotencyKey",
  "bindings",
] as const);
const BINDING_KEYS = Object.freeze([
  "promptRef",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "memoryPolicyRef",
] as const);
const CURRENT_KEYS = Object.freeze([
  "owner",
  "revision",
  "state",
  "inputFingerprint",
  "lastIdempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const TARGET_KEYS = Object.freeze(["ref", "availability", "fingerprint"] as const);
const BINDING_KINDS = Object.freeze([
  "prompt-template",
  "skill",
  "tool",
  "mcp-server",
  "memory-policy",
] as const);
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
  "callback",
  "grant",
  "add",
  "remove",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const REF_MAX = 128;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const BINDINGS_TAG = "prologue.character.bindings.v1\0";
const BINDINGS_ENCODING_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): CharacterBindingWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function stale(): CharacterBindingWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_STALE_REVISION" as const });
}

function idempotencyConflict(): CharacterBindingWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function bindingCode(
  code: "CHARACTER_BINDING_NOT_FOUND" | "CHARACTER_BINDING_DENIED" | "CHARACTER_BINDING_STALE",
): CharacterBindingWriteResultV1 {
  return Object.freeze({ status: "error" as const, code });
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

function isOwnerPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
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

function isFingerprint(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && FINGERPRINT_PATTERN.test(value);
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

function readBindingRef(input: unknown): CharacterBindingExactRefV1 | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (
    typeof kind !== "string" ||
    !(BINDING_KINDS as readonly string[]).includes(kind) ||
    !isExactId(id) ||
    !isExactRevision(revision)
  ) {
    return undefined;
  }
  return Object.freeze({ kind: kind as CharacterBindingRefKindV1, id, revision });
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

function refKey(ref: { readonly kind: string; readonly id: string; readonly revision: number }): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
}

function readBindings(input: unknown): CharacterDeclaredBindingsV1 | undefined {
  const values = readClosedOwn(input, BINDING_KEYS, Object.freeze([]));
  if (!values || !values.has("skillRefs") || !values.has("toolRefs") || !values.has("mcpServerRefs")) {
    return undefined;
  }
  const skillRefs = readRefArray(values.get("skillRefs"), "skill");
  const toolRefs = readRefArray(values.get("toolRefs"), "tool");
  const mcpServerRefs = readRefArray(values.get("mcpServerRefs"), "mcp-server");
  if (!skillRefs || !toolRefs || !mcpServerRefs) return undefined;
  const bindings: {
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    promptRef?: ExactRef<"prompt-template">;
    memoryPolicyRef?: ExactRef<"memory-policy">;
  } = { skillRefs, toolRefs, mcpServerRefs };
  if (values.has("promptRef")) {
    const promptRef = readExactRef(values.get("promptRef"), "prompt-template");
    if (!promptRef) return undefined;
    bindings.promptRef = promptRef;
  }
  if (values.has("memoryPolicyRef")) {
    const memoryPolicyRef = readExactRef(values.get("memoryPolicyRef"), "memory-policy");
    if (!memoryPolicyRef) return undefined;
    bindings.memoryPolicyRef = memoryPolicyRef;
  }
  return Object.freeze(bindings);
}

function declaredKeys(bindings: CharacterDeclaredBindingsV1): ReadonlySet<string> {
  const keys = new Set<string>();
  if (bindings.promptRef) keys.add(refKey(bindings.promptRef));
  if (bindings.memoryPolicyRef) keys.add(refKey(bindings.memoryPolicyRef));
  for (const ref of bindings.skillRefs) keys.add(refKey(ref));
  for (const ref of bindings.toolRefs) keys.add(refKey(ref));
  for (const ref of bindings.mcpServerRefs) keys.add(refKey(ref));
  return keys;
}

function readResolvedTargets(
  input: unknown,
): readonly CharacterResolvedBindingTargetV1[] | undefined {
  if (!isDenseArray(input) || input.length > REF_MAX * 3 + 2) return undefined;
  const targets: CharacterResolvedBindingTargetV1[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const values = readClosedOwn(item, TARGET_KEYS, Object.freeze([]));
    if (!values || values.size !== 3) return undefined;
    const ref = readBindingRef(values.get("ref"));
    const fingerprint = values.get("fingerprint");
    if (!ref || !isFingerprint(fingerprint)) return undefined;
    const classified = classifyCharacterBindingAvailabilityV1(
      Object.freeze({ availability: values.get("availability") }),
    );
    if (classified.status !== "ok") return undefined;
    const key = refKey(ref);
    if (seen.has(key)) return undefined;
    seen.add(key);
    targets.push(
      Object.freeze({
        ref,
        availability: classified.value.availability,
        fingerprint,
      }),
    );
  }
  return Object.freeze(targets);
}

function mapAvailability(
  availability: CharacterBindingAvailabilityV1,
): CharacterBindingWriteResultV1 | undefined {
  if (availability === "available") return undefined;
  if (availability === "missing") return bindingCode("CHARACTER_BINDING_NOT_FOUND");
  if (availability === "stale") return bindingCode("CHARACTER_BINDING_STALE");
  return bindingCode("CHARACTER_BINDING_DENIED");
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

function computeBindingsFingerprint(
  characterRef: ExactRef<"character">,
  bindings: CharacterDeclaredBindingsV1,
  resolvedTargets: readonly CharacterResolvedBindingTargetV1[],
): `sha256:${string}` | undefined {
  const sortedTargets = [...resolvedTargets].sort((left, right) => {
    const keyLeft = refKey(left.ref);
    const keyRight = refKey(right.ref);
    if (keyLeft < keyRight) return -1;
    if (keyLeft > keyRight) return 1;
    return 0;
  });
  const encoded = encodeCanonicalJsonValueV1(
    Object.freeze({
      schemaVersion: 1,
      value: Object.freeze({
        command: "replaceBindings",
        characterRef,
        bindings,
        resolvedTargets: Object.freeze(sortedTargets),
      }),
      limits: BINDINGS_ENCODING_LIMITS,
    }),
  );
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([TEXT_ENCODER.encode(BINDINGS_TAG), frame(encoded.bytes)]));
}

function accepted(
  owner: OwnerScope,
  revision: number,
  inputFingerprint: `sha256:${string}`,
  characterRef: ExactRef<"character">,
  bindings: CharacterDeclaredBindingsV1,
  resolvedTargets: readonly CharacterResolvedBindingTargetV1[],
): CharacterBindingWriteAcceptedV1 {
  const persistIntent = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    state: "active" as const,
    revision,
    command: "replaceBindings" as const,
    inputFingerprint,
    characterRef,
    bindings,
    resolvedTargets,
  });
  return Object.freeze({
    status: "accepted" as const,
    owner,
    state: "active" as const,
    revision,
    inputFingerprint,
    persistIntent,
  });
}

export function intersectAndPrepareCharacterBindingWriteV1(
  input: unknown,
): CharacterBindingWriteResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (
      !root ||
      !root.has("runtimeOwner") ||
      !root.has("command") ||
      !root.has("replaceBindings") ||
      !root.has("current") ||
      !root.has("resolvedTargets")
    ) {
      return invalid();
    }
    if (root.get("command") !== "replaceBindings") return invalid();
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();

    const replace = readClosedOwn(root.get("replaceBindings"), REPLACE_KEYS, Object.freeze([]));
    if (
      !replace ||
      !replace.has("characterRef") ||
      !replace.has("expectedRevision") ||
      !replace.has("idempotencyKey") ||
      !replace.has("bindings")
    ) {
      return invalid();
    }
    const characterRef = readExactRef(replace.get("characterRef"), "character");
    const expectedRevision = replace.get("expectedRevision");
    const idempotencyKey = replace.get("idempotencyKey");
    const bindings = readBindings(replace.get("bindings"));
    if (
      !characterRef ||
      !isExactRevision(expectedRevision) ||
      !isOwnerPart(idempotencyKey) ||
      !bindings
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
    if (!currentOwner || !isExactRevision(currentRevision)) return invalid();
    if (classified.status !== "ok") return invalid();
    if (!sameOwner(currentOwner, runtimeOwner)) return invalid();

    const resolvedTargets = readResolvedTargets(root.get("resolvedTargets"));
    if (!resolvedTargets) return invalid();
    const declared = declaredKeys(bindings);
    if (declared.size !== resolvedTargets.length) return invalid();
    for (const target of resolvedTargets) {
      if (!declared.has(refKey(target.ref))) return invalid();
    }

    for (const target of resolvedTargets) {
      const mapped = mapAvailability(target.availability);
      if (mapped) return mapped;
    }

    const inputFingerprint = computeBindingsFingerprint(characterRef, bindings, resolvedTargets);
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
            inputFingerprint,
            characterRef,
            bindings,
            resolvedTargets,
          );
        }
        return idempotencyConflict();
      }
    }

    if (classified.value.state !== "active" || expectedRevision !== currentRevision) {
      return stale();
    }

    if (currentRevision >= REVISION_MAX) return invalid();
    return accepted(
      runtimeOwner,
      currentRevision + 1,
      inputFingerprint,
      characterRef,
      bindings,
      resolvedTargets,
    );
  } catch {
    return invalid();
  }
}
