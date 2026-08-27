import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  intersectAndPrepareCharacterBindingWriteV1,
  type CharacterBindingPersistIntentV1,
  type CharacterBindingWriteResultV1,
} from "../domain/binding-write.js";
import {
  CHARACTER_ENTRY_STORE_CODEC,
  type CharacterEntryStoreEnvelopeV1,
} from "./persist-character.js";

export type PersistCharacterBindingWriteValueV1 = Readonly<{
  readonly persistIntent: CharacterBindingPersistIntentV1;
  readonly characterRef: ExactRef<"character">;
  readonly storeRevision: number;
}>;

export type PersistCharacterBindingWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCharacterBindingWriteValueV1 }>
  | CharacterBindingWriteResultV1;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "replaceBindings",
  "resolvedTargets",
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
  "create",
  "update",
  "delete",
  "disable",
  "enable",
  "modelBinding",
] as const);
const ENTRY_KIND = "character-entry";

function invalid(): PersistCharacterBindingWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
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

function readCharacterId(command: unknown): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  const ref = Object.getOwnPropertyDescriptor(command, "characterRef")?.value;
  if (typeof ref !== "object" || ref === null) return undefined;
  const id = Object.getOwnPropertyDescriptor(ref, "id")?.value;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function currentFromRow(row: StoredEnvelope<CharacterEntryStoreEnvelopeV1>): unknown {
  const intent = row.value.persistIntent;
  return Object.freeze({
    owner: intent.owner,
    revision: intent.revision,
    state: intent.state,
    inputFingerprint: intent.inputFingerprint,
    lastIdempotencyKey: row.value.lastCommand.idempotencyKey,
  });
}

function bindingInputFromRoot(
  root: ReadonlyMap<string, unknown>,
  current: unknown,
): Record<string, unknown> {
  return {
    runtimeOwner: root.get("runtimeOwner"),
    command: "replaceBindings",
    replaceBindings: root.get("replaceBindings"),
    current,
    resolvedTargets: root.get("resolvedTargets"),
  };
}

function okValue(
  persistIntent: CharacterBindingPersistIntentV1,
  characterRef: ExactRef<"character">,
  storeRevision: number,
): PersistCharacterBindingWriteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, characterRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistCharacterBindingWriteV1(
  input: unknown,
): Promise<PersistCharacterBindingWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (
    !root ||
    !root.has("store") ||
    !root.has("runtimeOwner") ||
    !root.has("replaceBindings") ||
    !root.has("resolvedTargets")
  ) {
    return invalid();
  }
  if (root.get("command") !== "replaceBindings") return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const idempotencyKey = readIdempotencyKey(root.get("replaceBindings"));
  const characterId = readCharacterId(root.get("replaceBindings"));
  if (!idempotencyKey || !characterId) return invalid();

  let row: StoredEnvelope<CharacterEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: characterId,
      codec: CHARACTER_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return invalid();

  const prepared = intersectAndPrepareCharacterBindingWriteV1(
    Object.freeze(bindingInputFromRoot(root, currentFromRow(row))),
  );
  if (prepared.status !== "accepted") return prepared;

  if (
    prepared.revision === row.value.persistIntent.revision &&
    prepared.inputFingerprint === row.value.lastCommand.inputFingerprint &&
    row.value.lastCommand.idempotencyKey === idempotencyKey
  ) {
    if (
      row.value.persistIntent.command !== "replaceBindings" ||
      row.value.persistIntent.state !== "active"
    ) {
      return invalid();
    }
    return okValue(row.value.persistIntent, row.value.characterRef, row.ref.revision);
  }

  const characterRef = Object.freeze({
    kind: "character" as const,
    id: characterId,
    revision: prepared.revision,
  });
  const envelope: CharacterEntryStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    characterRef,
    persistIntent: prepared.persistIntent,
    lastCommand: Object.freeze({
      idempotencyKey,
      command: "replaceBindings" as const,
      inputFingerprint: prepared.inputFingerprint,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: characterId,
    expectedRevision: row.ref.revision,
    value: envelope,
    codec: CHARACTER_ENTRY_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(prepared.persistIntent, characterRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      return Object.freeze({ status: "error" as const, code: "CHARACTER_STALE_REVISION" as const });
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
    }
    return invalid();
  }
}
