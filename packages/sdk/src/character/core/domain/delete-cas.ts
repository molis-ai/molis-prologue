import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { classifyCharacterStateV1 } from "./character-state.js";

export type CharacterDeleteCasErrorCodeV1 =
  | "CHARACTER_INPUT_INVALID"
  | "CHARACTER_STALE_REVISION"
  | "IDEMPOTENCY_CONFLICT";

export type CharacterDeletePersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly state: "tombstoned";
  readonly revision: number;
  readonly command: "delete";
  readonly inputFingerprint: `sha256:${string}`;
  readonly characterRef: ExactRef<"character">;
}>;

export type CharacterDeleteCasAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly state: "tombstoned";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: CharacterDeletePersistIntentV1;
}>;

export type CharacterDeleteCasResultV1 =
  | CharacterDeleteCasAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: CharacterDeleteCasErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtimeOwner",
  "command",
  "delete",
  "current",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const DELETE_KEYS = Object.freeze(["characterRef", "expectedRevision", "idempotencyKey"] as const);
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
  "disable",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const DELETE_TAG = "prologue.character.delete.v1\0";
const DELETE_ENCODING_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): CharacterDeleteCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function stale(): CharacterDeleteCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_STALE_REVISION" as const });
}

function idempotencyConflict(): CharacterDeleteCasResultV1 {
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

function readCharacterRef(input: unknown): ExactRef<"character"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "character" || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "character" as const, id, revision });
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

function computeDeleteFingerprint(characterRef: ExactRef<"character">): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({ command: "delete", characterRef }),
    limits: DELETE_ENCODING_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([
    TEXT_ENCODER.encode(DELETE_TAG),
    frame(encoded.bytes),
  ]));
}

function accepted(
  owner: OwnerScope,
  revision: number,
  inputFingerprint: `sha256:${string}`,
  characterRef: ExactRef<"character">,
): CharacterDeleteCasAcceptedV1 {
  const persistIntent = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    state: "tombstoned" as const,
    revision,
    command: "delete" as const,
    inputFingerprint,
    characterRef,
  });
  return Object.freeze({
    status: "accepted" as const,
    owner,
    state: "tombstoned" as const,
    revision,
    inputFingerprint,
    persistIntent,
  });
}

export function intersectAndPrepareCharacterDeleteV1(input: unknown): CharacterDeleteCasResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtimeOwner") || !root.has("command") || !root.has("delete") || !root.has("current")) {
      return invalid();
    }
    if (root.get("command") !== "delete") return invalid();
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();

    const deleted = readClosedOwn(root.get("delete"), DELETE_KEYS, Object.freeze([]));
    if (
      !deleted ||
      !deleted.has("characterRef") ||
      !deleted.has("expectedRevision") ||
      !deleted.has("idempotencyKey")
    ) {
      return invalid();
    }
    const characterRef = readCharacterRef(deleted.get("characterRef"));
    const expectedRevision = deleted.get("expectedRevision");
    const idempotencyKey = deleted.get("idempotencyKey");
    if (!characterRef || !isExactRevision(expectedRevision) || !isOwnerPart(idempotencyKey)) {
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

    const inputFingerprint = computeDeleteFingerprint(characterRef);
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
          return accepted(runtimeOwner, currentRevision, inputFingerprint, characterRef);
        }
        return idempotencyConflict();
      }
    }

    if (
      (classified.value.state !== "active" && classified.value.state !== "disabled") ||
      expectedRevision !== currentRevision
    ) {
      return stale();
    }
    const nextRevision = currentRevision + 1;
    if (nextRevision > REVISION_MAX) return invalid();
    return accepted(runtimeOwner, nextRevision, inputFingerprint, characterRef);
  } catch {
    return invalid();
  }
}
