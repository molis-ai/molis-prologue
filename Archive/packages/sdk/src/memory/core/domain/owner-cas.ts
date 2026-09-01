import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { computeMemoryInputFingerprintV1 } from "./input-fingerprint.js";
import { validateMemoryScopeV1, type MemoryScopeV1 } from "./scope.js";

export type MemoryOwnerCasErrorCodeV1 =
  | "MEMORY_INVALID_INPUT"
  | "MEMORY_SCOPE_DENIED"
  | "MEMORY_REVISION_CONFLICT"
  | "MEMORY_CONTENT_TOO_LARGE"
  | "IDEMPOTENCY_CONFLICT";

export type MemoryPersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly scope: MemoryScopeV1;
  readonly state: "active";
  readonly revision: number;
  readonly command: "create" | "update";
  readonly inputFingerprint: `sha256:${string}`;
  readonly kind?: unknown;
  readonly content?: unknown;
  readonly tags?: unknown;
  readonly artifactRefs?: unknown;
  readonly retention?: unknown;
  readonly memoryRef?: ExactRef<"memory">;
}>;

export type MemoryOwnerCasAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly scope: MemoryScopeV1;
  readonly state: "active";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: MemoryPersistIntentV1;
}>;

export type MemoryOwnerCasResultV1 =
  | MemoryOwnerCasAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: MemoryOwnerCasErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtimeOwner",
  "command",
  "scope",
  "create",
  "update",
  "current",
  "characterOwner",
  "sessionOwner",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const CREATE_KEYS = Object.freeze([
  "kind",
  "content",
  "retention",
  "idempotencyKey",
  "tags",
  "artifactRefs",
] as const);
const UPDATE_KEYS = Object.freeze([
  "memoryRef",
  "expectedRevision",
  "idempotencyKey",
  "kind",
  "content",
  "tags",
  "artifactRefs",
  "retention",
] as const);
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
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): MemoryOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function denied(): MemoryOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_SCOPE_DENIED" as const });
}

function conflict(): MemoryOwnerCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_REVISION_CONFLICT" as const });
}

function idempotencyConflict(): MemoryOwnerCasResultV1 {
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

function accepted(input: {
  owner: OwnerScope;
  scope: MemoryScopeV1;
  revision: number;
  command: "create" | "update";
  inputFingerprint: `sha256:${string}`;
  kind?: unknown;
  content?: unknown;
  tags?: unknown;
  artifactRefs?: unknown;
  retention?: unknown;
  memoryRef?: ExactRef<"memory">;
}): MemoryOwnerCasAcceptedV1 {
  const persistIntent: Record<string, unknown> = {
    schemaVersion: 1,
    owner: input.owner,
    scope: input.scope,
    state: "active",
    revision: input.revision,
    command: input.command,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.kind !== undefined) persistIntent.kind = input.kind;
  if (input.content !== undefined) persistIntent.content = input.content;
  if (input.tags !== undefined) persistIntent.tags = input.tags;
  if (input.artifactRefs !== undefined) persistIntent.artifactRefs = input.artifactRefs;
  if (input.retention !== undefined) persistIntent.retention = input.retention;
  if (input.memoryRef !== undefined) persistIntent.memoryRef = input.memoryRef;
  const frozenIntent = Object.freeze(persistIntent) as MemoryPersistIntentV1;
  return Object.freeze({
    status: "accepted" as const,
    owner: input.owner,
    scope: input.scope,
    state: "active" as const,
    revision: input.revision,
    inputFingerprint: input.inputFingerprint,
    persistIntent: frozenIntent,
  });
}

function fingerprintCreate(
  scope: MemoryScopeV1,
  create: ReadonlyMap<string, unknown>,
): MemoryOwnerCasResultV1 | { status: "ok"; inputFingerprint: `sha256:${string}` } {
  const payload: Record<string, unknown> = {
    command: "create",
    scope,
    kind: create.get("kind"),
    content: create.get("content"),
    retention: create.get("retention"),
  };
  if (create.has("tags")) payload.tags = create.get("tags");
  if (create.has("artifactRefs")) payload.artifactRefs = create.get("artifactRefs");
  const hashed = computeMemoryInputFingerprintV1(Object.freeze(payload));
  if (hashed.status !== "ok") {
    return Object.freeze({ status: "error" as const, code: hashed.code });
  }
  return { status: "ok", inputFingerprint: hashed.value.inputFingerprint };
}

function fingerprintUpdate(
  update: ReadonlyMap<string, unknown>,
): MemoryOwnerCasResultV1 | { status: "ok"; inputFingerprint: `sha256:${string}` } {
  const payload: Record<string, unknown> = {
    command: "update",
    memoryRef: update.get("memoryRef"),
  };
  for (const key of ["kind", "content", "tags", "artifactRefs", "retention"] as const) {
    if (update.has(key)) payload[key] = update.get(key);
  }
  const hashed = computeMemoryInputFingerprintV1(Object.freeze(payload));
  if (hashed.status !== "ok") {
    return Object.freeze({ status: "error" as const, code: hashed.code });
  }
  return { status: "ok", inputFingerprint: hashed.value.inputFingerprint };
}

function intersectScope(
  scope: MemoryScopeV1,
  runtimeOwner: OwnerScope,
  characterOwner: OwnerScope | undefined,
  sessionOwner: OwnerScope | undefined,
  hadCharacter: boolean,
  hadSession: boolean,
): MemoryOwnerCasResultV1 | { status: "ok" } {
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

export function intersectAndPrepareMemoryWriteV1(input: unknown): MemoryOwnerCasResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtimeOwner") || !root.has("command") || !root.has("scope")) {
      return invalid();
    }
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();
    const command = root.get("command");
    if (command !== "create" && command !== "update") return invalid();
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

    if (command === "create") {
      if (root.has("update")) return invalid();
      const create = readClosedOwn(root.get("create"), CREATE_KEYS, Object.freeze([]));
      if (
        !create ||
        !create.has("kind") ||
        !create.has("content") ||
        !create.has("retention") ||
        !create.has("idempotencyKey")
      ) {
        return invalid();
      }
      const idempotencyKey = create.get("idempotencyKey");
      if (!isIdempotencyKey(idempotencyKey)) return invalid();
      const hashed = fingerprintCreate(scope, create);
      if (hashed.status !== "ok") return hashed;
      if (!root.has("current")) {
        return accepted({
          owner: runtimeOwner,
          scope,
          revision: 1,
          command: "create",
          inputFingerprint: hashed.inputFingerprint,
          kind: create.get("kind"),
          content: create.get("content"),
          tags: create.get("tags"),
          artifactRefs: create.get("artifactRefs"),
          retention: create.get("retention"),
        });
      }
      const current = readClosedOwn(root.get("current"), CURRENT_KEYS, Object.freeze([]));
      if (
        !current ||
        !current.has("owner") ||
        !current.has("scope") ||
        !current.has("revision") ||
        !current.has("state") ||
        !current.has("lastIdempotencyKey")
      ) {
        return invalid();
      }
      const currentOwner = readOwner(current.get("owner"));
      const currentScope = validateMemoryScopeV1(current.get("scope"));
      if (!currentOwner || currentScope.status !== "ok") return invalid();
      if (!sameOwner(currentOwner, runtimeOwner) || !scopesEqual(currentScope.value, scope)) {
        return denied();
      }
      if (!isExactRevision(current.get("revision"))) return invalid();
      const lastKey = current.get("lastIdempotencyKey");
      if (!isIdempotencyKey(lastKey) || lastKey !== idempotencyKey) return invalid();
      const lastFingerprint = current.get("inputFingerprint");
      if (
        typeof lastFingerprint === "string" &&
        FINGERPRINT_PATTERN.test(lastFingerprint) &&
        lastFingerprint === hashed.inputFingerprint
      ) {
        return accepted({
          owner: runtimeOwner,
          scope,
          revision: current.get("revision") as number,
          command: "create",
          inputFingerprint: hashed.inputFingerprint,
          kind: create.get("kind"),
          content: create.get("content"),
          tags: create.get("tags"),
          artifactRefs: create.get("artifactRefs"),
          retention: create.get("retention"),
        });
      }
      return idempotencyConflict();
    }

    if (root.has("create")) return invalid();
    const update = readClosedOwn(root.get("update"), UPDATE_KEYS, Object.freeze([]));
    if (
      !update ||
      !update.has("memoryRef") ||
      !update.has("expectedRevision") ||
      !update.has("idempotencyKey")
    ) {
      return invalid();
    }
    const memoryRef = readMemoryRef(update.get("memoryRef"));
    const expectedRevision = update.get("expectedRevision");
    const idempotencyKey = update.get("idempotencyKey");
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
    if (!currentOwner || currentScope.status !== "ok" || !isExactRevision(currentRevision)) {
      return invalid();
    }
    if (!sameOwner(currentOwner, runtimeOwner) || !scopesEqual(currentScope.value, scope)) {
      return denied();
    }
    if (current.get("state") !== "active" || expectedRevision !== currentRevision) {
      return conflict();
    }
    const hashed = fingerprintUpdate(update);
    if (hashed.status !== "ok") return hashed;
    if (current.has("lastIdempotencyKey")) {
      const lastKey = current.get("lastIdempotencyKey");
      if (!isIdempotencyKey(lastKey)) return invalid();
      if (lastKey === idempotencyKey) {
        const lastFingerprint = current.get("inputFingerprint");
        if (
          typeof lastFingerprint === "string" &&
          FINGERPRINT_PATTERN.test(lastFingerprint) &&
          lastFingerprint === hashed.inputFingerprint
        ) {
          return accepted({
            owner: runtimeOwner,
            scope,
            revision: currentRevision,
            command: "update",
            inputFingerprint: hashed.inputFingerprint,
            kind: update.get("kind"),
            content: update.get("content"),
            tags: update.get("tags"),
            artifactRefs: update.get("artifactRefs"),
            retention: update.get("retention"),
            memoryRef,
          });
        }
        return idempotencyConflict();
      }
    }
    const nextRevision = currentRevision + 1;
    if (nextRevision > REVISION_MAX) return invalid();
    return accepted({
      owner: runtimeOwner,
      scope,
      revision: nextRevision,
      command: "update",
      inputFingerprint: hashed.inputFingerprint,
      kind: update.get("kind"),
      content: update.get("content"),
      tags: update.get("tags"),
      artifactRefs: update.get("artifactRefs"),
      retention: update.get("retention"),
      memoryRef,
    });
  } catch {
    return invalid();
  }
}
