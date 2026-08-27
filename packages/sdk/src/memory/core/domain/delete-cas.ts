import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { classifyMemoryEntryStateV1 } from "./entry-state.js";
import { validateMemoryScopeV1, type MemoryScopeV1 } from "./scope.js";

export type MemoryDeleteCasErrorCodeV1 =
  | "MEMORY_INVALID_INPUT"
  | "MEMORY_SCOPE_DENIED"
  | "MEMORY_REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT";

export type MemoryDeletePersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly scope: MemoryScopeV1;
  readonly state: "tombstoned";
  readonly revision: number;
  readonly command: "delete";
  readonly inputFingerprint: `sha256:${string}`;
  readonly memoryRef: ExactRef<"memory">;
}>;

export type MemoryDeleteCasAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly scope: MemoryScopeV1;
  readonly state: "tombstoned";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: MemoryDeletePersistIntentV1;
}>;

export type MemoryDeleteCasResultV1 =
  | MemoryDeleteCasAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: MemoryDeleteCasErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtimeOwner",
  "command",
  "scope",
  "delete",
  "current",
  "characterOwner",
  "sessionOwner",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const DELETE_KEYS = Object.freeze(["memoryRef", "expectedRevision", "idempotencyKey"] as const);
const CURRENT_KEYS = Object.freeze([
  "owner",
  "scope",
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
  "purgeState",
  "tombstoneRef",
  "preview",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const DELETE_TAG = "prologue.memory.delete.v1\0";
const DELETE_ENCODING_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): MemoryDeleteCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function denied(): MemoryDeleteCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_SCOPE_DENIED" as const });
}

function conflict(): MemoryDeleteCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_REVISION_CONFLICT" as const });
}

function idempotencyConflict(): MemoryDeleteCasResultV1 {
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

function isOwnerPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function isIdempotencyKey(value: unknown): value is string {
  return isOwnerPart(value);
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

function scopesEqual(left: MemoryScopeV1, right: MemoryScopeV1): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "owner" || left.kind === "app") return true;
  if (left.kind === "character" && right.kind === "character") {
    return (
      left.characterRef.kind === right.characterRef.kind &&
      left.characterRef.id === right.characterRef.id &&
      left.characterRef.revision === right.characterRef.revision
    );
  }
  if (left.kind === "session" && right.kind === "session") {
    return (
      left.sessionRef.kind === right.sessionRef.kind &&
      left.sessionRef.id === right.sessionRef.id &&
      left.sessionRef.revision === right.sessionRef.revision
    );
  }
  return false;
}

function readMemoryRef(input: unknown): ExactRef<"memory"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "memory" || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "memory" as const, id, revision });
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

function computeDeleteFingerprint(memoryRef: ExactRef<"memory">): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({ command: "delete", memoryRef }),
    limits: DELETE_ENCODING_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([
    TEXT_ENCODER.encode(DELETE_TAG),
    frame(encoded.bytes),
  ]));
}

function intersectScope(
  scope: MemoryScopeV1,
  runtimeOwner: OwnerScope,
  characterOwner: OwnerScope | undefined,
  sessionOwner: OwnerScope | undefined,
  hadCharacter: boolean,
  hadSession: boolean,
): MemoryDeleteCasResultV1 | { status: "ok" } {
  if (scope.kind === "owner" || scope.kind === "app") {
    if (hadCharacter || hadSession) return invalid();
    return { status: "ok" };
  }
  if (scope.kind === "character") {
    if (hadSession) return invalid();
    if (!characterOwner || !sameOwner(characterOwner, runtimeOwner)) return denied();
    return { status: "ok" };
  }
  if (hadCharacter) return invalid();
  if (!sessionOwner || !sameOwner(sessionOwner, runtimeOwner)) return denied();
  return { status: "ok" };
}

function accepted(
  owner: OwnerScope,
  scope: MemoryScopeV1,
  revision: number,
  inputFingerprint: `sha256:${string}`,
  memoryRef: ExactRef<"memory">,
): MemoryDeleteCasAcceptedV1 {
  const persistIntent = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    scope,
    state: "tombstoned" as const,
    revision,
    command: "delete" as const,
    inputFingerprint,
    memoryRef,
  });
  return Object.freeze({
    status: "accepted" as const,
    owner,
    scope,
    state: "tombstoned" as const,
    revision,
    inputFingerprint,
    persistIntent,
  });
}

export function intersectAndPrepareMemoryDeleteV1(input: unknown): MemoryDeleteCasResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (
      !root ||
      !root.has("runtimeOwner") ||
      !root.has("command") ||
      !root.has("scope") ||
      !root.has("delete") ||
      !root.has("current")
    ) {
      return invalid();
    }
    if (root.get("command") !== "delete") return invalid();
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();
    const scoped = validateMemoryScopeV1(root.get("scope"));
    if (scoped.status !== "ok") return invalid();
    const scope = scoped.value;
    const hadCharacter = root.has("characterOwner");
    const hadSession = root.has("sessionOwner");
    const characterOwner = hadCharacter ? readOwner(root.get("characterOwner")) : undefined;
    if (hadCharacter && !characterOwner) return invalid();
    const sessionOwner = hadSession ? readOwner(root.get("sessionOwner")) : undefined;
    if (hadSession && !sessionOwner) return invalid();
    const intersection = intersectScope(
      scope,
      runtimeOwner,
      characterOwner,
      sessionOwner,
      hadCharacter,
      hadSession,
    );
    if (intersection.status !== "ok") return intersection;

    const deleted = readClosedOwn(root.get("delete"), DELETE_KEYS, Object.freeze([]));
    if (
      !deleted ||
      !deleted.has("memoryRef") ||
      !deleted.has("expectedRevision") ||
      !deleted.has("idempotencyKey")
    ) {
      return invalid();
    }
    const memoryRef = readMemoryRef(deleted.get("memoryRef"));
    const expectedRevision = deleted.get("expectedRevision");
    const idempotencyKey = deleted.get("idempotencyKey");
    if (!memoryRef || !isExactRevision(expectedRevision) || !isIdempotencyKey(idempotencyKey)) {
      return invalid();
    }

    const current = readClosedOwn(root.get("current"), CURRENT_KEYS, Object.freeze([]));
    if (
      !current ||
      !current.has("owner") ||
      !current.has("scope") ||
      !current.has("revision") ||
      !current.has("state")
    ) {
      return invalid();
    }
    const currentOwner = readOwner(current.get("owner"));
    const currentScope = validateMemoryScopeV1(current.get("scope"));
    const currentRevision = current.get("revision");
    const classified = classifyMemoryEntryStateV1(Object.freeze({ state: current.get("state") }));
    if (!currentOwner || currentScope.status !== "ok" || !isExactRevision(currentRevision)) {
      return invalid();
    }
    if (classified.status !== "ok") return invalid();
    if (!sameOwner(currentOwner, runtimeOwner) || !scopesEqual(currentScope.value, scope)) {
      return denied();
    }

    const inputFingerprint = computeDeleteFingerprint(memoryRef);
    if (inputFingerprint === undefined) return invalid();

    if (current.has("lastIdempotencyKey")) {
      const lastKey = current.get("lastIdempotencyKey");
      if (!isIdempotencyKey(lastKey)) return invalid();
      if (lastKey === idempotencyKey) {
        const lastFingerprint = current.get("inputFingerprint");
        if (
          typeof lastFingerprint === "string" &&
          FINGERPRINT_PATTERN.test(lastFingerprint) &&
          lastFingerprint === inputFingerprint
        ) {
          return accepted(runtimeOwner, scope, currentRevision, inputFingerprint, memoryRef);
        }
        return idempotencyConflict();
      }
    }

    if (classified.value.state !== "active" || expectedRevision !== currentRevision) {
      return conflict();
    }
    const nextRevision = currentRevision + 1;
    if (nextRevision > REVISION_MAX) return invalid();
    return accepted(runtimeOwner, scope, nextRevision, inputFingerprint, memoryRef);
  } catch {
    return invalid();
  }
}
