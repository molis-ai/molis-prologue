import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { validateCharacterListLimitV1 } from "../domain/list-limit.js";
import {
  CHARACTER_ENTRY_STORE_CODEC,
  type CharacterEntryStoreEnvelopeV1,
  type PersistCharacterWriteValueV1,
} from "./persist-character.js";

export type ListCharacterWriteValueV1 = Readonly<{
  readonly items: readonly PersistCharacterWriteValueV1[];
  readonly nextCursor?: string;
}>;

export type ListCharacterWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ListCharacterWriteValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "CHARACTER_INPUT_INVALID" | "CHARACTER_CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "limit", "cursor"] as const);
const REQUIRED_KEYS = Object.freeze(["store", "runtimeOwner", "limit"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "permissionSnapshot",
  "createdAt",
  "updatedAt",
  "queryFingerprint",
  "owner",
  "appId",
  "subjectId",
  "ownerFingerprint",
  "current",
  "latest",
  "command",
  "create",
  "update",
  "states",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
] as const);
const ENTRY_KIND = "character-entry";
const LIST_TAG = "prologue.character.list.v1\0";
const LIST_ENCODING_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 1024,
});
const TEXT_ENCODER = new TextEncoder();

function invalid(): ListCharacterWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function cursorInvalid(): ListCharacterWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_CURSOR_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function decodeStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const list = Reflect.get(value, "list");
    if (typeof list !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const appId = Object.getOwnPropertyDescriptor(value, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(value, "ownerSubjectId")?.value;
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
    const owner = Object.freeze({ appId, ownerSubjectId });
    deriveOwnerNamespaceDigest(owner);
    return owner;
  } catch {
    return undefined;
  }
}

function sameOwner(left: unknown, right: OwnerScope): boolean {
  if (typeof left !== "object" || left === null) return false;
  try {
    const appId = Object.getOwnPropertyDescriptor(left, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(left, "ownerSubjectId")?.value;
    return appId === right.appId && ownerSubjectId === right.ownerSubjectId;
  } catch {
    return false;
  }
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

function computeListQueryFingerprint(): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({ kind: ENTRY_KIND }),
    limits: LIST_ENCODING_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([
    TEXT_ENCODER.encode(LIST_TAG),
    frame(encoded.bytes),
  ]));
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function projectRow(
  row: StoredEnvelope<CharacterEntryStoreEnvelopeV1>,
  owner: OwnerScope,
): PersistCharacterWriteValueV1 | ListCharacterWriteResultV1 {
  const envelope = row.value;
  if (!sameOwner(envelope.persistIntent.owner, owner)) return invalid();
  if (
    envelope.characterRef.kind !== "character" ||
    envelope.characterRef.revision !== envelope.persistIntent.revision
  ) {
    return invalid();
  }
  return Object.freeze({
    persistIntent: envelope.persistIntent,
    characterRef: envelope.characterRef,
    storeRevision: row.ref.revision,
  });
}

export async function listCharacterWriteV1(input: unknown): Promise<ListCharacterWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root) return invalid();
  for (const key of REQUIRED_KEYS) {
    if (!root.has(key)) return invalid();
  }
  if (root.size !== REQUIRED_KEYS.length + (root.has("cursor") ? 1 : 0)) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const limited = validateCharacterListLimitV1(Object.freeze({ limit: root.get("limit") }));
  if (limited.status !== "ok") return invalid();
  const cursor = root.get("cursor");
  if (root.has("cursor") && typeof cursor !== "string") return invalid();
  const queryFingerprint = computeListQueryFingerprint();
  if (queryFingerprint === undefined) return invalid();

  let page: Awaited<ReturnType<AtomicStorePort["list"]>>;
  try {
    page = await store.list(Object.freeze({
      owner,
      kind: ENTRY_KIND,
      queryFingerprint,
      limit: limited.value.limit,
      ...(typeof cursor === "string" ? { cursor } : {}),
      codec: CHARACTER_ENTRY_STORE_CODEC,
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "CURSOR_INVALID" || code === "STORAGE_CORRUPT") return cursorInvalid();
    return invalid();
  }

  const items: PersistCharacterWriteValueV1[] = [];
  for (const row of page.items) {
    const projected = projectRow(row as StoredEnvelope<CharacterEntryStoreEnvelopeV1>, owner);
    if ("status" in projected) return projected;
    items.push(projected);
  }

  const nextCursor = page.nextCursor;
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      items: Object.freeze(items),
      ...(typeof nextCursor === "string" ? { nextCursor } : {}),
    }),
  });
}
