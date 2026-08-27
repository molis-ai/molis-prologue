import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { AGENT_RUN_STORE_CODEC } from "./start-agent.js";
import {
  transitionSteerQueueV1,
  type SteerQueueReceiptV1,
  type SteerQueueV1,
} from "../domain/steer.js";
import {
  cloneExactRef,
  copyExactRefForAgent,
  freezeDeep,
  isDomainFingerprint,
  isDomainId,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
  type CommandFingerprintV1,
} from "../domain/run.js";

export type PersistAgentSteerErrorCodeV1 =
  | "STEER_INPUT_INVALID"
  | "STEER_TOO_LARGE"
  | "STEER_QUEUE_FULL"
  | "STEER_QUEUE_EMPTY"
  | "RUN_NOT_RUNNING"
  | "TURN_NOT_ACTIVE"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_REVISION_CONFLICT";

export type PersistAgentSteerValueV1 = Readonly<{
  readonly queue: SteerQueueV1;
  readonly receipt: SteerQueueReceiptV1;
  readonly runRef: ExactRef<"agent-run">;
  readonly storeRevision: number;
}>;

export type PersistAgentSteerResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistAgentSteerValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistAgentSteerErrorCodeV1 }>;

export type AgentSteerPersistCommandV1 =
  | Readonly<{
    readonly kind: "enqueue";
    readonly idempotencyKey: string;
    readonly size: number;
    readonly fingerprint: CommandFingerprintV1;
  }>
  | Readonly<{
    readonly kind: "consume";
  }>;

export type AgentSteerStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly queue: SteerQueueV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
    readonly command: AgentSteerPersistCommandV1;
    readonly receipt: SteerQueueReceiptV1;
  }>;
}>;

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const RUN_KIND = "agent-run";
const STEER_KIND = "agent-steer";
const INPUT_REQUIRED = Object.freeze([
  "store",
  "owner",
  "runRef",
  "command",
  "facts",
  "idempotencyKey",
] as const);
const INPUT_OPTIONAL = Object.freeze(["initialQueue"] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const STORE_ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "queue",
  "lastCommand",
] as const);
const LAST_COMMAND_REQUIRED = Object.freeze(["idempotencyKey", "command", "receipt"] as const);
const QUEUE_REQUIRED = Object.freeze(["schemaVersion", "items"] as const);
const ITEM_REQUIRED = Object.freeze(["ordinal", "idempotencyKey", "size", "fingerprint"] as const);
const RECEIPT_REQUIRED = Object.freeze(["ordinal", "state"] as const);
const ENQUEUE_REQUIRED = Object.freeze(["kind", "idempotencyKey", "size", "fingerprint"] as const);
const CONSUME_REQUIRED = Object.freeze(["kind"] as const);
const FORBIDDEN_KEYS = Object.freeze(["message", "text", "prompt"] as const);
const MAX_QUEUE_ITEMS = 8;

type DecodedInput = Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  command: unknown;
  facts: unknown;
  idempotencyKey: string;
  initialQueue?: unknown;
}>;

class DecodeFailure {
  readonly code: PersistAgentSteerErrorCodeV1;
  constructor(code: PersistAgentSteerErrorCodeV1) {
    this.code = code;
  }
}

function rejected(code: PersistAgentSteerErrorCodeV1): PersistAgentSteerResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function reject(code: PersistAgentSteerErrorCodeV1): never {
  throw new DecodeFailure(code);
}

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function readErrorCode(error: unknown): string | null {
  const own = ownData(error, "code");
  if (typeof own === "string") return own;
  if (typeof error !== "object" || error === null) return null;
  try {
    const code = Reflect.get(error, "code");
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isNonNegInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isOrdinal(value: unknown): value is number {
  return isNonNegInt(value) && value >= 1;
}

function isReceiptState(value: unknown): value is SteerQueueReceiptV1["state"] {
  return value === "queued" || value === "consumed";
}

function hasForbiddenKey(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return true;
  seen.add(value);
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto === Array.prototype) {
      if (!Array.isArray(value)) return true;
      for (const item of value) {
        if (hasForbiddenKey(item, seen)) return true;
      }
      return false;
    }
    if (proto !== Object.prototype) return true;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return true;
      if ((FORBIDDEN_KEYS as readonly string[]).includes(key)) return true;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return true;
      }
      if (hasForbiddenKey(descriptor.value, seen)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function payloadHasForbiddenKey(input: DecodedInput): boolean {
  if (hasForbiddenKey(input.command, new Set())) return true;
  if (hasForbiddenKey(input.facts, new Set())) return true;
  return input.initialQueue !== undefined && hasForbiddenKey(input.initialQueue, new Set());
}

function jsonDataEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right) return false;
  if (left === null || right === null) return left === right;
  if (typeof left !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    if (Object.getPrototypeOf(left) !== Array.prototype || Object.getPrototypeOf(right) !== Array.prototype) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!jsonDataEqual(left[index], right[index])) return false;
    }
    return true;
  }
  try {
    if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype) {
      return false;
    }
    const leftKeys = Reflect.ownKeys(left);
    const rightKeys = Reflect.ownKeys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    const rightSet = new Set(rightKeys);
    for (const key of leftKeys) {
      if (typeof key !== "string" || !rightSet.has(key)) return false;
      const leftDesc = Object.getOwnPropertyDescriptor(left, key);
      const rightDesc = Object.getOwnPropertyDescriptor(right, key);
      if (
        !leftDesc ||
        !rightDesc ||
        !("value" in leftDesc) ||
        !("value" in rightDesc) ||
        leftDesc.enumerable !== true ||
        rightDesc.enumerable !== true
      ) {
        return false;
      }
      if (!jsonDataEqual(leftDesc.value, rightDesc.value)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function copyCommand(input: unknown): AgentSteerPersistCommandV1 | undefined {
  const kindSnapshot = readClosedDataObject(input, ["kind"], ["idempotencyKey", "size", "fingerprint"]);
  const kind = kindSnapshot ? snapshotValue(kindSnapshot, "kind") : undefined;
  if (kind === "consume") {
    return readClosedDataObject(input, CONSUME_REQUIRED) ? Object.freeze({ kind: "consume" as const }) : undefined;
  }
  if (kind !== "enqueue") return undefined;
  const snapshot = readClosedDataObject(input, ENQUEUE_REQUIRED);
  if (!snapshot) return undefined;
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const size = snapshotValue(snapshot, "size");
  const fingerprint = snapshotValue(snapshot, "fingerprint");
  if (!isDomainId(idempotencyKey) || !isNonNegInt(size) || !isDomainFingerprint(fingerprint)) return undefined;
  return Object.freeze({
    kind: "enqueue" as const,
    idempotencyKey,
    size,
    fingerprint,
  });
}

function copyItem(input: unknown): SteerQueueV1["items"][number] | undefined {
  const snapshot = readClosedDataObject(input, ITEM_REQUIRED);
  if (!snapshot) return undefined;
  const ordinal = snapshotValue(snapshot, "ordinal");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const size = snapshotValue(snapshot, "size");
  const fingerprint = snapshotValue(snapshot, "fingerprint");
  if (!isOrdinal(ordinal) || !isDomainId(idempotencyKey) || !isNonNegInt(size) || !isDomainFingerprint(fingerprint)) {
    return undefined;
  }
  return Object.freeze({ ordinal, idempotencyKey, size, fingerprint });
}

function copyQueue(input: unknown): SteerQueueV1 | undefined {
  const snapshot = readClosedDataObject(input, QUEUE_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const rawItems = snapshotValue(snapshot, "items");
  if (!Array.isArray(rawItems) || Object.getPrototypeOf(rawItems) !== Array.prototype) return undefined;
  if (rawItems.length > MAX_QUEUE_ITEMS) return undefined;
  const items: Array<SteerQueueV1["items"][number]> = [];
  const seenOrdinals = new Set<number>();
  const seenKeys = new Set<string>();
  let previous = 0;
  for (const entry of rawItems) {
    const item = copyItem(entry);
    if (!item || seenOrdinals.has(item.ordinal) || seenKeys.has(item.idempotencyKey) || item.ordinal <= previous) {
      return undefined;
    }
    seenOrdinals.add(item.ordinal);
    seenKeys.add(item.idempotencyKey);
    previous = item.ordinal;
    items.push(item);
  }
  return Object.freeze({ schemaVersion: 1 as const, items: Object.freeze(items) });
}

function copyReceipt(input: unknown): SteerQueueReceiptV1 | undefined {
  const snapshot = readClosedDataObject(input, RECEIPT_REQUIRED);
  if (!snapshot) return undefined;
  const ordinal = snapshotValue(snapshot, "ordinal");
  const state = snapshotValue(snapshot, "state");
  if (!isOrdinal(ordinal) || !isReceiptState(state)) return undefined;
  return Object.freeze({ ordinal, state });
}

function copyLastCommand(
  input: unknown,
): AgentSteerStoreEnvelopeV1["lastCommand"] | undefined {
  const snapshot = readClosedDataObject(input, LAST_COMMAND_REQUIRED);
  if (!snapshot) return undefined;
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const command = copyCommand(snapshotValue(snapshot, "command"));
  const receipt = copyReceipt(snapshotValue(snapshot, "receipt"));
  if (!isDomainId(idempotencyKey) || !command || !receipt) return undefined;
  return freezeDeep({ idempotencyKey, command, receipt });
}

function readStoreEnvelope(value: unknown): AgentSteerStoreEnvelopeV1 | undefined {
  const snapshot = readClosedDataObject(value, STORE_ENVELOPE_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const queue = copyQueue(snapshotValue(snapshot, "queue"));
  const lastCommand = copyLastCommand(snapshotValue(snapshot, "lastCommand"));
  if (!runRef || !queue || !lastCommand) return undefined;
  return freezeDeep({
    schemaVersion: 1 as const,
    runRef,
    queue,
    lastCommand,
  });
}

export const AGENT_STEER_STORE_CODEC: CanonicalStoreCodec<AgentSteerStoreEnvelopeV1> = Object.freeze({
  codecId: "agent-steer-v1",
  codecVersion: 1,
  encode(value: Readonly<AgentSteerStoreEnvelopeV1>): Uint8Array {
    const envelope = readStoreEnvelope(value);
    if (!envelope) reject("STEER_INPUT_INVALID");
    return UTF8.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<AgentSteerStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(UTF8_DECODER.decode(bytes));
    } catch {
      reject("STEER_INPUT_INVALID");
    }
    const envelope = readStoreEnvelope(parsed);
    if (!envelope) reject("STEER_INPUT_INVALID");
    return envelope;
  },
});

function decodeOwner(value: unknown): OwnerScope {
  const snapshot = readClosedDataObject(value, OWNER_REQUIRED);
  if (!snapshot) reject("STEER_INPUT_INVALID");
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") reject("STEER_INPUT_INVALID");
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    reject("STEER_INPUT_INVALID");
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  if (typeof value !== "object" || value === null) reject("STEER_INPUT_INVALID");
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") reject("STEER_INPUT_INVALID");
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("STEER_INPUT_INVALID");
  }
  return value as AtomicStorePort;
}

function decodeInput(value: unknown): DecodedInput {
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED, INPUT_OPTIONAL);
  if (!snapshot) reject("STEER_INPUT_INVALID");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!isDomainId(idempotencyKey) || !runRef) reject("STEER_INPUT_INVALID");
  const decoded: {
    store: AtomicStorePort;
    owner: OwnerScope;
    runRef: ExactRef<"agent-run">;
    command: unknown;
    facts: unknown;
    idempotencyKey: string;
    initialQueue?: unknown;
  } = {
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    runRef,
    command: snapshotValue(snapshot, "command"),
    facts: snapshotValue(snapshot, "facts"),
    idempotencyKey,
  };
  if (snapshotHas(snapshot, "initialQueue")) {
    decoded.initialQueue = snapshotValue(snapshot, "initialQueue");
  }
  return Object.freeze(decoded);
}

function isEmptyInitialQueue(input: unknown): boolean {
  const queue = copyQueue(input);
  return queue !== undefined && queue.items.length === 0;
}

function isReplay(
  lastCommand: AgentSteerStoreEnvelopeV1["lastCommand"],
  key: string,
  command: unknown,
): boolean {
  if (lastCommand.idempotencyKey !== key) return false;
  const copied = copyCommand(command);
  if (!copied) return false;
  return jsonDataEqual(lastCommand.command, copied);
}

function okValue(
  queue: SteerQueueV1,
  receipt: SteerQueueReceiptV1,
  runRef: ExactRef<"agent-run">,
  storeRevision: number,
): PersistAgentSteerResultV1 {
  return freezeDeep({
    status: "ok" as const,
    value: {
      queue,
      receipt,
      runRef: cloneExactRef(runRef),
      storeRevision,
    },
  });
}

function replayValue(row: StoredEnvelope<AgentSteerStoreEnvelopeV1>): PersistAgentSteerResultV1 {
  return okValue(
    row.value.queue,
    row.value.lastCommand.receipt,
    row.value.runRef,
    row.ref.revision,
  );
}

async function loadRun(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<unknown> | null> {
  try {
    return await store.get({
      owner,
      kind: RUN_KIND,
      id: runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
  } catch {
    return null;
  }
}

async function loadSteer(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentSteerStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: STEER_KIND,
      id: runId,
      codec: AGENT_STEER_STORE_CODEC,
    });
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("STEER_INPUT_INVALID");
  }
}

async function commitSteer(input: Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  queue: SteerQueueV1;
  receipt: SteerQueueReceiptV1;
  idempotencyKey: string;
  command: AgentSteerPersistCommandV1;
}>): Promise<PersistAgentSteerResultV1> {
  const value = freezeDeep({
    schemaVersion: 1 as const,
    runRef: cloneExactRef(input.runRef),
    queue: input.queue,
    lastCommand: {
      idempotencyKey: input.idempotencyKey,
      command: input.command,
      receipt: input.receipt,
    },
  });
  const commitInput = Object.freeze({
    owner: input.owner,
    kind: STEER_KIND,
    id: input.runRef.id,
    expectedRevision: input.expectedRevision,
    value,
    codec: AGENT_STEER_STORE_CODEC,
  });
  try {
    const receipt = await input.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(input.queue, input.receipt, input.runRef, receipt.revision);
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadSteer(input.store, input.owner, input.runRef.id);
      if (winner !== null && isReplay(winner.value.lastCommand, input.idempotencyKey, input.command)) {
        return replayValue(winner);
      }
      reject("RUN_REVISION_CONFLICT");
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      reject("IDEMPOTENCY_CONFLICT");
    }
    throw error;
  }
}

function applyTransition(
  queue: unknown,
  command: unknown,
  facts: unknown,
): Readonly<{
  queue: SteerQueueV1;
  receipt: SteerQueueReceiptV1;
  command: AgentSteerPersistCommandV1;
}> {
  const transitioned = transitionSteerQueueV1(Object.freeze({
    queue,
    command,
    facts,
  }));
  if (transitioned.status !== "ok") reject(transitioned.code);
  const copied = copyCommand(command);
  if (!copied) reject("STEER_INPUT_INVALID");
  return Object.freeze({
    queue: transitioned.value.queue,
    receipt: transitioned.value.receipt,
    command: copied,
  });
}

async function persistInner(raw: unknown): Promise<PersistAgentSteerResultV1> {
  const input = decodeInput(raw);
  if (payloadHasForbiddenKey(input)) reject("STEER_INPUT_INVALID");
  const runRow = await loadRun(input.store, input.owner, input.runRef.id);
  if (runRow === null) reject("STEER_INPUT_INVALID");
  const steerRow = await loadSteer(input.store, input.owner, input.runRef.id);
  if (steerRow === null) {
    if (input.initialQueue === undefined || !isEmptyInitialQueue(input.initialQueue)) {
      reject("STEER_INPUT_INVALID");
    }
    const applied = applyTransition(input.initialQueue, input.command, input.facts);
    return commitSteer({
      store: input.store,
      owner: input.owner,
      runRef: input.runRef,
      expectedRevision: 0,
      queue: applied.queue,
      receipt: applied.receipt,
      idempotencyKey: input.idempotencyKey,
      command: applied.command,
    });
  }
  if (input.initialQueue !== undefined) reject("STEER_INPUT_INVALID");
  if (steerRow.value.lastCommand.idempotencyKey === input.idempotencyKey) {
    if (isReplay(steerRow.value.lastCommand, input.idempotencyKey, input.command)) {
      return replayValue(steerRow);
    }
    reject("IDEMPOTENCY_CONFLICT");
  }
  const applied = applyTransition(steerRow.value.queue, input.command, input.facts);
  return commitSteer({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    expectedRevision: steerRow.ref.revision,
    queue: applied.queue,
    receipt: applied.receipt,
    idempotencyKey: input.idempotencyKey,
    command: applied.command,
  });
}

export async function persistAgentSteerV1(input: unknown): Promise<PersistAgentSteerResultV1> {
  try {
    return await persistInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.code);
    throw caught;
  }
}
