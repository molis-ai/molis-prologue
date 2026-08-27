import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import type { CharacterDeletePersistIntentV1 } from "../domain/delete-cas.js";
import type { CharacterDisablePersistIntentV1 } from "../domain/disable-cas.js";
import type { CharacterBindingPersistIntentV1 } from "../domain/binding-write.js";
import type { CharacterEnablePersistIntentV1 } from "../domain/enable-cas.js";
import {
  intersectAndPrepareCharacterWriteV1,
  type CharacterOwnerCasResultV1,
  type CharacterPersistIntentV1,
} from "../domain/owner-cas.js";

export type PersistCharacterWriteValueV1 = Readonly<{
  readonly persistIntent: CharacterPersistIntentV1;
  readonly characterRef: ExactRef<"character">;
  readonly storeRevision: number;
}>;

export type PersistCharacterWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCharacterWriteValueV1 }>
  | CharacterOwnerCasResultV1;

type LastCommandV1 = Readonly<{
  readonly idempotencyKey: string;
  readonly command: "create" | "update" | "delete" | "disable" | "enable" | "replaceBindings";
  readonly inputFingerprint: `sha256:${string}`;
}>;

export type CharacterEntryStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly characterRef: ExactRef<"character">;
  readonly persistIntent: CharacterPersistIntentV1 | CharacterDeletePersistIntentV1 | CharacterDisablePersistIntentV1 | CharacterEnablePersistIntentV1 | CharacterBindingPersistIntentV1;
  readonly lastCommand: LastCommandV1;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "create",
  "update",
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
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
] as const);
const ENTRY_KIND = "character-entry";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): PersistCharacterWriteResultV1 {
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

function characterIdFromFingerprint(fingerprint: `sha256:${string}`): string {
  return `c${fingerprint.slice(7)}`;
}

function isEnvelope(value: unknown): value is CharacterEntryStoreEnvelopeV1 {
  if (typeof value !== "object" || value === null) return false;
  const schemaVersion = Object.getOwnPropertyDescriptor(value, "schemaVersion")?.value;
  const characterRef = Object.getOwnPropertyDescriptor(value, "characterRef")?.value;
  const persistIntent = Object.getOwnPropertyDescriptor(value, "persistIntent")?.value;
  const lastCommand = Object.getOwnPropertyDescriptor(value, "lastCommand")?.value;
  if (schemaVersion !== 1 || typeof characterRef !== "object" || characterRef === null) return false;
  if (typeof persistIntent !== "object" || persistIntent === null) return false;
  if (typeof lastCommand !== "object" || lastCommand === null) return false;
  const id = Object.getOwnPropertyDescriptor(characterRef, "id")?.value;
  const kind = Object.getOwnPropertyDescriptor(characterRef, "kind")?.value;
  const revision = Object.getOwnPropertyDescriptor(characterRef, "revision")?.value;
  const key = Object.getOwnPropertyDescriptor(lastCommand, "idempotencyKey")?.value;
  const command = Object.getOwnPropertyDescriptor(lastCommand, "command")?.value;
  const inputFingerprint = Object.getOwnPropertyDescriptor(lastCommand, "inputFingerprint")?.value;
  return (
    kind === "character" &&
    typeof id === "string" &&
    typeof revision === "number" &&
    typeof key === "string" &&
    (command === "create" || command === "update" || command === "delete" || command === "disable" || command === "enable" || command === "replaceBindings") &&
    typeof inputFingerprint === "string" &&
    FINGERPRINT_PATTERN.test(inputFingerprint)
  );
}

export const CHARACTER_ENTRY_STORE_CODEC: CanonicalStoreCodec<CharacterEntryStoreEnvelopeV1> = Object.freeze({
  codecId: "character-entry-v1",
  codecVersion: 1,
  encode(value: Readonly<CharacterEntryStoreEnvelopeV1>): Uint8Array {
    if (!isEnvelope(value)) throw Object.freeze({ code: "CHARACTER_INPUT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(value));
  },
  decode(bytes: Uint8Array): Readonly<CharacterEntryStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "CHARACTER_INPUT_INVALID" });
    }
    if (!isEnvelope(parsed)) throw Object.freeze({ code: "CHARACTER_INPUT_INVALID" });
    return parsed;
  },
});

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

function ownerInputFromRoot(
  root: ReadonlyMap<string, unknown>,
  current?: unknown,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    runtimeOwner: root.get("runtimeOwner"),
    command: root.get("command"),
  };
  if (root.has("create")) payload.create = root.get("create");
  if (root.has("update")) payload.update = root.get("update");
  if (current !== undefined) payload.current = current;
  return payload;
}

function okValue(
  persistIntent: CharacterPersistIntentV1,
  characterRef: ExactRef<"character">,
  storeRevision: number,
): PersistCharacterWriteResultV1 {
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

export async function persistCharacterWriteV1(input: unknown): Promise<PersistCharacterWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const command = root.get("command");
  if (command !== "create" && command !== "update") return invalid();
  const idempotencyKey = readIdempotencyKey(root.get(command));
  if (!idempotencyKey) return invalid();

  let characterId: string | undefined;
  let first: CharacterOwnerCasResultV1 | undefined;
  if (command === "update") {
    characterId = readCharacterId(root.get("update"));
    if (!characterId) return invalid();
  } else {
    first = intersectAndPrepareCharacterWriteV1(Object.freeze(ownerInputFromRoot(root)));
    if (first.status !== "accepted") return first;
    characterId = characterIdFromFingerprint(first.inputFingerprint);
  }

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

  if (command === "update" && row === null) return invalid();

  const prepared = command === "create" && row === null
    ? first
    : intersectAndPrepareCharacterWriteV1(Object.freeze(ownerInputFromRoot(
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
    if (
      row.value.persistIntent.command === "delete" ||
      row.value.persistIntent.command === "disable" ||
      row.value.persistIntent.command === "enable" ||
      row.value.persistIntent.command === "replaceBindings"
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
      command,
      inputFingerprint: prepared.inputFingerprint,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: characterId,
    expectedRevision: row === null ? 0 : row.ref.revision,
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
