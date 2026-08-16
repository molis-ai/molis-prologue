import {
  freezeDeep,
  isAgentRunState,
  isAgentTurnState,
  isDomainFingerprint,
  isDomainId,
  readClosedDataObject,
  snapshotValue,
  type AgentRunState,
  type AgentTurnState,
  type CommandFingerprintV1,
} from "./run.js";

export const MAX_STEER_BYTES = 65_536;
export const MAX_STEER_QUEUE = 8;

export type SteerQueueErrorCodeV1 =
  | "STEER_INPUT_INVALID"
  | "STEER_TOO_LARGE"
  | "STEER_QUEUE_FULL"
  | "STEER_QUEUE_EMPTY"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_NOT_RUNNING"
  | "TURN_NOT_ACTIVE";

export type SteerQueueItemStateV1 = "queued" | "consumed";

export type SteerQueueItemV1 = Readonly<{
  readonly ordinal: number;
  readonly idempotencyKey: string;
  readonly size: number;
  readonly fingerprint: CommandFingerprintV1;
}>;

export type SteerQueueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SteerQueueItemV1[];
}>;

export type SteerQueueReceiptV1 = Readonly<{
  readonly ordinal: number;
  readonly state: SteerQueueItemStateV1;
}>;

export type SteerQueueValueV1 = Readonly<{
  readonly queue: SteerQueueV1;
  readonly receipt: SteerQueueReceiptV1;
}>;

export type SteerQueueResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SteerQueueValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SteerQueueErrorCodeV1 }>;

const ROOT_REQUIRED = Object.freeze(["queue", "command", "facts"] as const);
const QUEUE_REQUIRED = Object.freeze(["schemaVersion", "items"] as const);
const ITEM_REQUIRED = Object.freeze(["ordinal", "idempotencyKey", "size", "fingerprint"] as const);
const FACTS_REQUIRED = Object.freeze(["runState", "turnState"] as const);
const ENQUEUE_REQUIRED = Object.freeze(["kind", "idempotencyKey", "size", "fingerprint"] as const);
const CONSUME_REQUIRED = Object.freeze(["kind"] as const);
const FORBIDDEN_KEYS = Object.freeze(["message", "text", "prompt"] as const);
const ELIGIBLE_TURN = Object.freeze(["receiving", "awaiting-tools"] as const);

function fail(code: SteerQueueErrorCodeV1): SteerQueueResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function ok(queue: SteerQueueV1, receipt: SteerQueueReceiptV1): SteerQueueResultV1 {
  return freezeDeep({
    status: "ok" as const,
    value: { queue, receipt },
  });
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

function decodeItem(input: unknown): SteerQueueItemV1 | undefined {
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

function decodeQueue(input: unknown): SteerQueueV1 | undefined {
  const snapshot = readClosedDataObject(input, QUEUE_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const rawItems = snapshotValue(snapshot, "items");
  if (!Array.isArray(rawItems) || Object.getPrototypeOf(rawItems) !== Array.prototype) return undefined;
  if (rawItems.length > MAX_STEER_QUEUE) return undefined;
  const items: SteerQueueItemV1[] = [];
  const seenOrdinals = new Set<number>();
  const seenKeys = new Set<string>();
  let previous = 0;
  for (const entry of rawItems) {
    const item = decodeItem(entry);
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

function decodeFacts(input: unknown): Readonly<{ runState: AgentRunState; turnState: AgentTurnState }> | undefined {
  const snapshot = readClosedDataObject(input, FACTS_REQUIRED);
  if (!snapshot) return undefined;
  const runState = snapshotValue(snapshot, "runState");
  const turnState = snapshotValue(snapshot, "turnState");
  if (!isAgentRunState(runState) || !isAgentTurnState(turnState)) return undefined;
  return Object.freeze({ runState, turnState });
}

type EnqueueCommand = Readonly<{
  kind: "enqueue";
  idempotencyKey: string;
  size: number;
  fingerprint: CommandFingerprintV1;
}>;

type ConsumeCommand = Readonly<{ kind: "consume" }>;

function decodeCommand(input: unknown): EnqueueCommand | ConsumeCommand | undefined {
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
  return Object.freeze({ kind: "enqueue" as const, idempotencyKey, size, fingerprint });
}

function eligible(facts: Readonly<{ runState: AgentRunState; turnState: AgentTurnState }>): SteerQueueErrorCodeV1 | undefined {
  if (facts.runState !== "running") return "RUN_NOT_RUNNING";
  if (!(ELIGIBLE_TURN as readonly string[]).includes(facts.turnState)) return "TURN_NOT_ACTIVE";
  return undefined;
}

function nextQueue(items: readonly SteerQueueItemV1[]): SteerQueueV1 {
  return Object.freeze({ schemaVersion: 1 as const, items: Object.freeze(items) });
}

function applyEnqueue(queue: SteerQueueV1, command: EnqueueCommand): SteerQueueResultV1 {
  if (command.size > MAX_STEER_BYTES) return fail("STEER_TOO_LARGE");
  const existing = queue.items.find((item) => item.idempotencyKey === command.idempotencyKey);
  if (existing) {
    if (existing.fingerprint !== command.fingerprint) return fail("IDEMPOTENCY_CONFLICT");
    return ok(queue, Object.freeze({ ordinal: existing.ordinal, state: "queued" as const }));
  }
  if (queue.items.length >= MAX_STEER_QUEUE) return fail("STEER_QUEUE_FULL");
  const last = queue.items[queue.items.length - 1];
  const ordinal = last === undefined ? 1 : last.ordinal + 1;
  const item = Object.freeze({
    ordinal,
    idempotencyKey: command.idempotencyKey,
    size: command.size,
    fingerprint: command.fingerprint,
  });
  return ok(nextQueue([...queue.items, item]), Object.freeze({ ordinal, state: "queued" as const }));
}

function applyConsume(queue: SteerQueueV1): SteerQueueResultV1 {
  const first = queue.items[0];
  if (first === undefined) return fail("STEER_QUEUE_EMPTY");
  return ok(
    nextQueue(queue.items.slice(1)),
    Object.freeze({ ordinal: first.ordinal, state: "consumed" as const }),
  );
}

export function transitionSteerQueueV1(input: unknown): SteerQueueResultV1 {
  try {
    if (hasForbiddenKey(input, new Set())) return fail("STEER_INPUT_INVALID");
    const root = readClosedDataObject(input, ROOT_REQUIRED);
    if (!root) return fail("STEER_INPUT_INVALID");
    const queue = decodeQueue(snapshotValue(root, "queue"));
    const command = decodeCommand(snapshotValue(root, "command"));
    const facts = decodeFacts(snapshotValue(root, "facts"));
    if (!queue || !command || !facts) return fail("STEER_INPUT_INVALID");
    const denied = eligible(facts);
    if (denied) return fail(denied);
    return command.kind === "enqueue" ? applyEnqueue(queue, command) : applyConsume(queue);
  } catch {
    return fail("STEER_INPUT_INVALID");
  }
}
