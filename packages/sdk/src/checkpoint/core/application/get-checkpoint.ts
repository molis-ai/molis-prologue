import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import {
  CHECKPOINT_ENTRY_STORE_CODEC,
  type CheckpointEntryStoreEnvelopeV1,
  type PersistCheckpointValueV1,
} from "./persist-checkpoint.js";

export type GetCheckpointResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCheckpointValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "CHECKPOINT_INPUT_INVALID" | "CHECKPOINT_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "checkpointRef"] as const);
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
const ENTRY_KIND = "checkpoint-entry";
const TEXT_ENCODER = new TextEncoder();

function invalid(): GetCheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function notFound(): GetCheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_NOT_FOUND" as const });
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

function decodeOwnerPart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.includes("\0")) return undefined;
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function decodeCheckpointRef(value: unknown): ExactRef<"checkpoint"> | undefined {
  const closed = readClosedOwn(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const kind = closed.get("kind");
  const id = decodeOwnerPart(closed.get("id"));
  const revision = closed.get("revision");
  if (kind !== "checkpoint" || !id || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: "checkpoint" as const, id, revision });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function okValue(
  record: CheckpointEntryStoreEnvelopeV1["record"],
  checkpointRef: ExactRef<"checkpoint">,
  storeRevision: number,
): GetCheckpointResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, checkpointRef, storeRevision }),
  });
}

export async function getCheckpointV1(input: unknown): Promise<GetCheckpointResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const checkpointRef = decodeCheckpointRef(root.get("checkpointRef"));
  if (!store || !owner || !checkpointRef) return invalid();

  let row: StoredEnvelope<CheckpointEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: checkpointRef.id,
      codec: CHECKPOINT_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (!sameOwner(envelope.owner, owner)) return invalid();
  if (
    envelope.checkpointId !== checkpointRef.id ||
    envelope.record.revision !== checkpointRef.revision
  ) {
    return notFound();
  }

  return okValue(
    envelope.record,
    Object.freeze({
      kind: "checkpoint" as const,
      id: envelope.checkpointId,
      revision: envelope.record.revision,
    }),
    row.ref.revision,
  );
}
