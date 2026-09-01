import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import type { MemoryDeletePersistIntentV1 } from "../domain/delete-cas.js";
import {
  intersectAndPrepareMemoryWriteV1,
  type MemoryOwnerCasResultV1,
  type MemoryPersistIntentV1,
} from "../domain/owner-cas.js";

export type PersistMemoryWriteValueV1 = Readonly<{
  readonly persistIntent: MemoryPersistIntentV1;
  readonly memoryRef: ExactRef<"memory">;
  readonly storeRevision: number;
}>;

export type PersistMemoryWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistMemoryWriteValueV1 }>
  | MemoryOwnerCasResultV1;

type LastCommandV1 = Readonly<{
  readonly idempotencyKey: string;
  readonly command: "create" | "update" | "delete";
  readonly inputFingerprint: `sha256:${string}`;
}>;

export type MemoryEntryStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly memoryRef: ExactRef<"memory">;
  readonly persistIntent: MemoryPersistIntentV1 | MemoryDeletePersistIntentV1;
  readonly lastCommand: LastCommandV1;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "scope",
  "create",
  "update",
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
] as const);
const ENTRY_KIND = "memory-entry";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): PersistMemoryWriteResultV1 {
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

function memoryIdFromFingerprint(fingerprint: `sha256:${string}`): string {
  return `m${fingerprint.slice(7)}`;
}

function isEnvelope(value: unknown): value is MemoryEntryStoreEnvelopeV1 {
  if (typeof value !== "object" || value === null) return false;
  const schemaVersion = Object.getOwnPropertyDescriptor(value, "schemaVersion")?.value;
  const memoryRef = Object.getOwnPropertyDescriptor(value, "memoryRef")?.value;
  const persistIntent = Object.getOwnPropertyDescriptor(value, "persistIntent")?.value;
  const lastCommand = Object.getOwnPropertyDescriptor(value, "lastCommand")?.value;
  if (schemaVersion !== 1 || typeof memoryRef !== "object" || memoryRef === null) return false;
  if (typeof persistIntent !== "object" || persistIntent === null) return false;
  if (typeof lastCommand !== "object" || lastCommand === null) return false;
  const id = Object.getOwnPropertyDescriptor(memoryRef, "id")?.value;
  const kind = Object.getOwnPropertyDescriptor(memoryRef, "kind")?.value;
  const revision = Object.getOwnPropertyDescriptor(memoryRef, "revision")?.value;
  const key = Object.getOwnPropertyDescriptor(lastCommand, "idempotencyKey")?.value;
  const command = Object.getOwnPropertyDescriptor(lastCommand, "command")?.value;
  const inputFingerprint = Object.getOwnPropertyDescriptor(lastCommand, "inputFingerprint")?.value;
  return (
    kind === "memory" &&
    typeof id === "string" &&
    typeof revision === "number" &&
    typeof key === "string" &&
    (command === "create" || command === "update" || command === "delete") &&
    typeof inputFingerprint === "string" &&
    FINGERPRINT_PATTERN.test(inputFingerprint)
  );
}

export const MEMORY_ENTRY_STORE_CODEC: CanonicalStoreCodec<MemoryEntryStoreEnvelopeV1> = Object.freeze({
  codecId: "memory-entry-v1",
  codecVersion: 1,
  encode(value: Readonly<MemoryEntryStoreEnvelopeV1>): Uint8Array {
    if (!isEnvelope(value)) throw Object.freeze({ code: "MEMORY_INVALID_INPUT" });
    return TEXT_ENCODER.encode(JSON.stringify(value));
  },
  decode(bytes: Uint8Array): Readonly<MemoryEntryStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "MEMORY_INVALID_INPUT" });
    }
    if (!isEnvelope(parsed)) throw Object.freeze({ code: "MEMORY_INVALID_INPUT" });
    return parsed;
  },
});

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

function ownerInputFromRoot(
  root: ReadonlyMap<string, unknown>,
  current?: unknown,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    runtimeOwner: root.get("runtimeOwner"),
    command: root.get("command"),
    scope: root.get("scope"),
  };
  if (root.has("create")) payload.create = root.get("create");
  if (root.has("update")) payload.update = root.get("update");
  if (root.has("characterOwner")) payload.characterOwner = root.get("characterOwner");
  if (root.has("sessionOwner")) payload.sessionOwner = root.get("sessionOwner");
  if (current !== undefined) payload.current = current;
  return payload;
}

function okValue(
  persistIntent: MemoryPersistIntentV1,
  memoryRef: ExactRef<"memory">,
  storeRevision: number,
): PersistMemoryWriteResultV1 {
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

export async function persistMemoryWriteV1(input: unknown): Promise<PersistMemoryWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const command = root.get("command");
  if (command !== "create" && command !== "update") return invalid();
  const idempotencyKey = readIdempotencyKey(root.get(command));
  if (!idempotencyKey) return invalid();

  let memoryId: string | undefined;
  let first: MemoryOwnerCasResultV1 | undefined;
  if (command === "update") {
    memoryId = readMemoryId(root.get("update"));
    if (!memoryId) return invalid();
  } else {
    first = intersectAndPrepareMemoryWriteV1(Object.freeze(ownerInputFromRoot(root)));
    if (first.status !== "accepted") return first;
    memoryId = memoryIdFromFingerprint(first.inputFingerprint);
  }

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

  if (command === "update" && row === null) return invalid();

  const prepared = command === "create" && row === null
    ? first
    : intersectAndPrepareMemoryWriteV1(Object.freeze(ownerInputFromRoot(
      root,
      row === null ? undefined : currentFromRow(row),
    )));
  if (!prepared || prepared.status !== "accepted") {
    return prepared ?? invalid();
  }

  if (
    row !== null &&
    prepared.revision === row.value.persistIntent.revision &&
    prepared.inputFingerprint === row.value.lastCommand.inputFingerprint &&
    row.value.lastCommand.idempotencyKey === idempotencyKey
  ) {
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
      command,
      inputFingerprint: prepared.inputFingerprint,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: memoryId,
    expectedRevision: row === null ? 0 : row.ref.revision,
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
