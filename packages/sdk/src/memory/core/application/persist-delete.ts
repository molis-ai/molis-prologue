import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  intersectAndPrepareMemoryDeleteV1,
  type MemoryDeleteCasResultV1,
  type MemoryDeletePersistIntentV1,
} from "../domain/delete-cas.js";
import {
  MEMORY_ENTRY_STORE_CODEC,
  type MemoryEntryStoreEnvelopeV1,
} from "./persist-memory.js";

export type PersistMemoryDeleteValueV1 = Readonly<{
  readonly persistIntent: MemoryDeletePersistIntentV1;
  readonly memoryRef: ExactRef<"memory">;
  readonly storeRevision: number;
}>;

export type PersistMemoryDeleteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistMemoryDeleteValueV1 }>
  | MemoryDeleteCasResultV1;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "scope",
  "delete",
  "characterOwner",
  "sessionOwner",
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
  "current",
  "latest",
  "purgeState",
  "tombstoneRef",
  "preview",
] as const);
const ENTRY_KIND = "memory-entry";

function invalid(): PersistMemoryDeleteResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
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
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") return undefined;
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

function readIdempotencyKey(command: unknown): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const key = Object.getOwnPropertyDescriptor(command, "idempotencyKey")?.value;
  return typeof key === "string" && key.length > 0 ? key : undefined;
}

function readMemoryId(command: unknown): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const ref = Object.getOwnPropertyDescriptor(command, "memoryRef")?.value;
  if (typeof ref !== "object" || ref === null) return undefined;
  const id = Object.getOwnPropertyDescriptor(ref, "id")?.value;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function currentFromRow(row: StoredEnvelope<MemoryEntryStoreEnvelopeV1>): unknown {
  const intent = row.value.persistIntent;
  return Object.freeze({
    owner: intent.owner,
    scope: intent.scope,
    revision: intent.revision,
    state: intent.state,
    inputFingerprint: intent.inputFingerprint,
    lastIdempotencyKey: row.value.lastCommand.idempotencyKey,
  });
}

function deleteInputFromRoot(
  root: ReadonlyMap<string, unknown>,
  current: unknown,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    runtimeOwner: root.get("runtimeOwner"),
    command: "delete",
    scope: root.get("scope"),
    delete: root.get("delete"),
    current,
  };
  if (root.has("characterOwner")) payload.characterOwner = root.get("characterOwner");
  if (root.has("sessionOwner")) payload.sessionOwner = root.get("sessionOwner");
  return payload;
}

function okValue(
  persistIntent: MemoryDeletePersistIntentV1,
  memoryRef: ExactRef<"memory">,
  storeRevision: number,
): PersistMemoryDeleteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, memoryRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistMemoryDeleteV1(input: unknown): Promise<PersistMemoryDeleteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || !root.has("store") || !root.has("runtimeOwner") || !root.has("scope") || !root.has("delete")) {
    return invalid();
  }
  if (root.get("command") !== "delete") return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const idempotencyKey = readIdempotencyKey(root.get("delete"));
  const memoryId = readMemoryId(root.get("delete"));
  if (!idempotencyKey || !memoryId) return invalid();

  let row: StoredEnvelope<MemoryEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: memoryId,
      codec: MEMORY_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return invalid();

  const prepared = intersectAndPrepareMemoryDeleteV1(
    Object.freeze(deleteInputFromRoot(root, currentFromRow(row))),
  );
  if (prepared.status !== "accepted") return prepared;

  if (
    prepared.revision === row.value.persistIntent.revision &&
    prepared.inputFingerprint === row.value.lastCommand.inputFingerprint &&
    row.value.lastCommand.idempotencyKey === idempotencyKey
  ) {
    if (row.value.persistIntent.command !== "delete" || row.value.persistIntent.state !== "tombstoned") {
      return invalid();
    }
    return okValue(row.value.persistIntent, row.value.memoryRef, row.ref.revision);
  }

  const memoryRef = Object.freeze({
    kind: "memory" as const,
    id: memoryId,
    revision: prepared.revision,
  });
  const envelope: MemoryEntryStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    memoryRef,
    persistIntent: prepared.persistIntent,
    lastCommand: Object.freeze({
      idempotencyKey,
      command: "delete" as const,
      inputFingerprint: prepared.inputFingerprint,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: memoryId,
    expectedRevision: row.ref.revision,
    value: envelope,
    codec: MEMORY_ENTRY_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(prepared.persistIntent, memoryRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      return Object.freeze({ status: "error" as const, code: "MEMORY_REVISION_CONFLICT" as const });
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
    }
    return invalid();
  }
}
