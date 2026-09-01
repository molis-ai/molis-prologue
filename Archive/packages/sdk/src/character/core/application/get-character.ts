import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import {
  CHARACTER_ENTRY_STORE_CODEC,
  type CharacterEntryStoreEnvelopeV1,
  type PersistCharacterWriteValueV1,
} from "./persist-character.js";

export type GetCharacterWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCharacterWriteValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "CHARACTER_INPUT_INVALID" | "CHARACTER_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "characterRef"] as const);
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
  "current",
  "latest",
  "command",
  "create",
  "update",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
] as const);
const ENTRY_KIND = "character-entry";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): GetCharacterWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function notFound(): GetCharacterWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_NOT_FOUND" as const });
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
    const get = Reflect.get(value, "get");
    if (typeof get !== "function") return undefined;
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

function decodeCharacterRef(value: unknown): ExactRef<"character"> | undefined {
  const closed = readClosedOwn(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const kind = closed.get("kind");
  const id = closed.get("id");
  const revision = closed.get("revision");
  if (kind !== "character" || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "character" as const, id, revision });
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

function okValue(
  persistIntent: CharacterEntryStoreEnvelopeV1["persistIntent"],
  characterRef: ExactRef<"character">,
  storeRevision: number,
): GetCharacterWriteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, characterRef, storeRevision }),
  });
}

export async function getCharacterWriteV1(input: unknown): Promise<GetCharacterWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const characterRef = decodeCharacterRef(root.get("characterRef"));
  if (!store || !owner || !characterRef) return invalid();

  let row: StoredEnvelope<CharacterEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: characterRef.id,
      codec: CHARACTER_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (!sameOwner(envelope.persistIntent.owner, owner)) return invalid();
  if (
    envelope.characterRef.kind !== "character" ||
    envelope.characterRef.id !== characterRef.id ||
    envelope.characterRef.revision !== envelope.persistIntent.revision ||
    characterRef.revision !== envelope.persistIntent.revision
  ) {
    return notFound();
  }

  return okValue(envelope.persistIntent, envelope.characterRef, row.ref.revision);
}
