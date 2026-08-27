import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import {
  MEMORY_ENTRY_STORE_CODEC,
  type MemoryEntryStoreEnvelopeV1,
  type PersistMemoryWriteValueV1,
} from "./persist-memory.js";

export type GetMemoryWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistMemoryWriteValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MEMORY_INVALID_INPUT" | "MEMORY_NOT_FOUND" | "MEMORY_SCOPE_DENIED";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "memoryRef"] as const);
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
] as const);
const ENTRY_KIND = "memory-entry";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): GetMemoryWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function notFound(): GetMemoryWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_NOT_FOUND" as const });
}

function denied(): GetMemoryWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_SCOPE_DENIED" as const });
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

function decodeMemoryRef(value: unknown): ExactRef<"memory"> | undefined {
  const closed = readClosedOwn(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const kind = closed.get("kind");
  const id = closed.get("id");
  const revision = closed.get("revision");
  if (kind !== "memory" || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "memory" as const, id, revision });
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
  persistIntent: MemoryEntryStoreEnvelopeV1["persistIntent"],
  memoryRef: ExactRef<"memory">,
  storeRevision: number,
): GetMemoryWriteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, memoryRef, storeRevision }),
  });
}

export async function getMemoryWriteV1(input: unknown): Promise<GetMemoryWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const memoryRef = decodeMemoryRef(root.get("memoryRef"));
  if (!store || !owner || !memoryRef) return invalid();

  let row: StoredEnvelope<MemoryEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: memoryRef.id,
      codec: MEMORY_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (!sameOwner(envelope.persistIntent.owner, owner)) return denied();
  if (
    envelope.memoryRef.kind !== "memory" ||
    envelope.memoryRef.id !== memoryRef.id ||
    envelope.memoryRef.revision !== envelope.persistIntent.revision ||
    memoryRef.revision !== envelope.persistIntent.revision
  ) {
    return notFound();
  }

  return okValue(envelope.persistIntent, envelope.memoryRef, row.ref.revision);
}
