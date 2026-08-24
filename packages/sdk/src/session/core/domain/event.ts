import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type CanonicalEventId = string & { readonly __brand: "CanonicalEventIdV1" };
export type EventCursor = string & { readonly __brand: "EventCursorV1" };
export type EventDigest = `sha256:${string}`;

export type SafeEventValue =
  | null
  | boolean
  | number
  | string
  | readonly SafeEventValue[]
  | Readonly<{ readonly [key: string]: SafeEventValue }>;

export type CanonicalEventSourceV1 =
  | Readonly<{
      kind: "operation-command-fact";
      ref: ExactRef<"operation">;
      commandId: EventDigest;
      commandFingerprint: EventDigest;
    }>
  | Readonly<{
      kind: "board-mutation-fact";
      ref: ExactRef<"task-board">;
      mutationId: EventDigest;
      mutationFingerprint: EventDigest;
    }>
  | Readonly<{
      kind: "agent-run-transition-fact";
      ref: ExactRef<"agent-run">;
      transitionId: EventDigest;
      transitionFingerprint: EventDigest;
      operationFact: Readonly<{
        ref: ExactRef<"operation">;
        commandId: EventDigest;
        commandFingerprint: EventDigest;
      }>;
    }>;

export interface CanonicalEventIntentV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly source: CanonicalEventSourceV1;
}

export interface CanonicalEventRecordV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly prevDigest: EventDigest | null;
  readonly digest: EventDigest;
}

export interface CanonicalEvent extends CanonicalEventRecordV1 {
  readonly cursor: EventCursor;
}

export type EventValidationVerdict<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: "EVENT_INVALID" }>;

export interface CanonicalEventPayloadDescriptor {
  readonly kind: string;
  readonly schemaVersion: number;
  readonly maxEncodedBytes: number;
  validate(input: unknown): EventValidationVerdict<SafeEventValue>;
}

export interface CanonicalEventPayloadRegistry {
  get(input: Readonly<{ kind: string; schemaVersion: number }>):
    CanonicalEventPayloadDescriptor | null;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$/;
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const MAX_FRAME_BYTES = 16_384;
const MAX_DEPTH = 8;
const MAX_NODES = 512;
const MAX_ARRAY_ITEMS = 256;
const MAX_OBJECT_KEYS = 128;

type DataSnapshot = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

function invalid<T>(): EventValidationVerdict<T> {
  return Object.freeze({ ok: false, code: "EVENT_INVALID" });
}

function valid<T>(value: T): EventValidationVerdict<T> {
  return Object.freeze({ ok: true, value });
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): DataSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (
      keys.length < required.length ||
      keys.length > allowed.size ||
      keys.some((key) => typeof key !== "string" || !allowed.has(key))
    ) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    for (const key of keys) {
      if (typeof key !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    if (required.some((key) => !entries.some((entry) => entry.key === key))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

function has(snapshot: DataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

function value(snapshot: DataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function utf8Within(input: string, minimum: number, maximum: number): boolean {
  const length = TEXT_ENCODER.encode(input).byteLength;
  return length >= minimum && length <= maximum;
}

function isDigest(input: unknown): input is EventDigest {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isEventId(input: unknown): input is CanonicalEventId {
  return typeof input === "string" && utf8Within(input, 1, 128) && EVENT_ID_PATTERN.test(input);
}

function isKind(input: unknown): input is string {
  return typeof input === "string" && utf8Within(input, 1, 128) && KIND_PATTERN.test(input);
}

function isVersion(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) &&
    input >= 1 && input <= 2_147_483_647;
}

function isTime(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && !Object.is(input, -0) && input >= 0;
}

export function decodeCanonicalEventRefV1<
  K extends "event-stream" | "operation" | "attempt" | "task-board" | "agent-run",
>(input: unknown, expectedKind: K): EventValidationVerdict<ExactRef<K>> {
  if (!["event-stream", "operation", "attempt", "task-board", "agent-run"].includes(expectedKind)) {
    return invalid();
  }
  const snapshot = readClosed(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return invalid();
  }
  const id = value(snapshot, "id");
  const revision = value(snapshot, "revision");
  if (
    value(snapshot, "kind") !== expectedKind ||
    typeof id !== "string" ||
    !utf8Within(id, 1, 256) ||
    !ID_PATTERN.test(id) ||
    !isVersion(revision)
  ) {
    return invalid();
  }
  return valid(Object.freeze({ kind: expectedKind, id, revision }));
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function copySafeValue(
  input: unknown,
  depth: number,
  count: { value: number },
): SafeEventValue | undefined {
  count.value += 1;
  if (count.value > MAX_NODES || depth > MAX_DEPTH) {
    return undefined;
  }
  if (input === null || typeof input === "boolean" || typeof input === "string") {
    if (typeof input === "string" && !utf8Within(input, 0, 4_096)) {
      return undefined;
    }
    return input;
  }
  if (typeof input === "number") {
    if (!Number.isSafeInteger(input)) {
      return undefined;
    }
    return Object.is(input, -0) ? 0 : input;
  }
  try {
    if (Array.isArray(input)) {
      if (Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_ARRAY_ITEMS) {
        return undefined;
      }
      const keys = Reflect.ownKeys(input);
      const expected = Array.from({ length: input.length }, (_, index) => String(index)).concat("length");
      if (keys.length !== expected.length || keys.some((key) => !expected.includes(String(key)))) {
        return undefined;
      }
      const output: SafeEventValue[] = [];
      for (let index = 0; index < input.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
        if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
          return undefined;
        }
        const copied = copySafeValue(descriptor.value, depth + 1, count);
        if (copied === undefined) {
          return undefined;
        }
        output.push(copied);
      }
      return Object.freeze(output);
    }
  } catch {
    return undefined;
  }
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length > MAX_OBJECT_KEYS || keys.some((key) => typeof key !== "string")) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    for (const key of keys) {
      if (typeof key !== "string" || !utf8Within(key, 1, 128)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    const output: { [key: string]: SafeEventValue } = {};
    for (const entry of entries.sort((left, right) =>
      left.key < right.key ? -1 : left.key > right.key ? 1 : 0
    )) {
      const copied = copySafeValue(entry.value, depth + 1, count);
      if (copied === undefined) {
        return undefined;
      }
      output[entry.key] = copied;
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copySource(input: unknown): CanonicalEventSourceV1 | undefined {
  const union = readClosed(
    input,
    ["kind", "ref"],
    [
      "commandId",
      "commandFingerprint",
      "mutationId",
      "mutationFingerprint",
      "transitionId",
      "transitionFingerprint",
      "operationFact",
    ],
  );
  if (!union) {
    return undefined;
  }
  const kind = value(union, "kind");
  if (kind === "operation-command-fact") {
    const source = readClosed(input, ["kind", "ref", "commandId", "commandFingerprint"]);
    const refVerdict = source
      ? decodeCanonicalEventRefV1(value(source, "ref"), "operation")
      : invalid<ExactRef<"operation">>();
    const ref = refVerdict.ok ? refVerdict.value : undefined;
    const commandId = source && value(source, "commandId");
    const commandFingerprint = source && value(source, "commandFingerprint");
    return source && ref && isDigest(commandId) && isDigest(commandFingerprint)
      ? Object.freeze({ kind, ref, commandId, commandFingerprint })
      : undefined;
  }
  if (kind === "board-mutation-fact") {
    const source = readClosed(input, ["kind", "ref", "mutationId", "mutationFingerprint"]);
    const refVerdict = source
      ? decodeCanonicalEventRefV1(value(source, "ref"), "task-board")
      : invalid<ExactRef<"task-board">>();
    const ref = refVerdict.ok ? refVerdict.value : undefined;
    const mutationId = source && value(source, "mutationId");
    const mutationFingerprint = source && value(source, "mutationFingerprint");
    return source && ref && isDigest(mutationId) && isDigest(mutationFingerprint)
      ? Object.freeze({ kind, ref, mutationId, mutationFingerprint })
      : undefined;
  }
  if (kind !== "agent-run-transition-fact") {
    return undefined;
  }
  const source = readClosed(
    input,
    ["kind", "ref", "transitionId", "transitionFingerprint", "operationFact"],
  );
  const refVerdict = source
    ? decodeCanonicalEventRefV1(value(source, "ref"), "agent-run")
    : invalid<ExactRef<"agent-run">>();
  const ref = refVerdict.ok ? refVerdict.value : undefined;
  const transitionId = source && value(source, "transitionId");
  const transitionFingerprint = source && value(source, "transitionFingerprint");
  const fact = source && readClosed(
    value(source, "operationFact"),
    ["ref", "commandId", "commandFingerprint"],
  );
  const operationRefVerdict = fact
    ? decodeCanonicalEventRefV1(value(fact, "ref"), "operation")
    : invalid<ExactRef<"operation">>();
  const operationRef = operationRefVerdict.ok ? operationRefVerdict.value : undefined;
  const commandId = fact && value(fact, "commandId");
  const commandFingerprint = fact && value(fact, "commandFingerprint");
  return source && ref && isDigest(transitionId) && isDigest(transitionFingerprint) &&
    fact && operationRef && isDigest(commandId) && isDigest(commandFingerprint)
    ? Object.freeze({
        kind,
        ref,
        transitionId,
        transitionFingerprint,
        operationFact: Object.freeze({ ref: operationRef, commandId, commandFingerprint }),
      })
    : undefined;
}

function copyIntent(input: unknown): CanonicalEventIntentV1 | undefined {
  const snapshot = readClosed(
    input,
    ["schemaVersion", "eventId", "streamRef", "occurredAtMs", "kind", "safePayload", "payloadSchemaVersion", "source"],
    ["operationRef", "attemptRef"],
  );
  if (!snapshot || value(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const eventId = value(snapshot, "eventId");
  const streamRefVerdict = decodeCanonicalEventRefV1(value(snapshot, "streamRef"), "event-stream");
  const streamRef = streamRefVerdict.ok ? streamRefVerdict.value : undefined;
  const occurredAtMs = value(snapshot, "occurredAtMs");
  const kind = value(snapshot, "kind");
  const payloadSchemaVersion = value(snapshot, "payloadSchemaVersion");
  const operationRef = has(snapshot, "operationRef")
    ? (() => {
        const verdict = decodeCanonicalEventRefV1(value(snapshot, "operationRef"), "operation");
        return verdict.ok ? verdict.value : undefined;
      })()
    : undefined;
  const attemptRef = has(snapshot, "attemptRef")
    ? (() => {
        const verdict = decodeCanonicalEventRefV1(value(snapshot, "attemptRef"), "attempt");
        return verdict.ok ? verdict.value : undefined;
      })()
    : undefined;
  const safePayload = copySafeValue(value(snapshot, "safePayload"), 0, { value: 0 });
  const source = copySource(value(snapshot, "source"));
  if (
    !isEventId(eventId) ||
    !streamRef ||
    !isTime(occurredAtMs) ||
    !isKind(kind) ||
    !isVersion(payloadSchemaVersion) ||
    safePayload === undefined ||
    !source ||
    (has(snapshot, "operationRef") && !operationRef) ||
    (has(snapshot, "attemptRef") && !attemptRef)
  ) {
    return undefined;
  }
  if (source.kind === "operation-command-fact") {
    if (!operationRef || !sameRef(source.ref, operationRef)) {
      return undefined;
    }
  } else if (source.kind === "board-mutation-fact") {
    if (operationRef || attemptRef || has(snapshot, "operationRef") || has(snapshot, "attemptRef") ||
      eventId !== `evt_board_${source.mutationId.slice("sha256:".length)}`) {
      return undefined;
    }
  } else if (!operationRef || attemptRef || has(snapshot, "attemptRef") ||
    !sameRef(source.operationFact.ref, operationRef) ||
    eventId !== `evt_run_${source.transitionId.slice("sha256:".length)}`) {
    return undefined;
  }
  const copied: CanonicalEventIntentV1 = {
    schemaVersion: 1,
    eventId,
    streamRef,
    occurredAtMs,
    kind,
    ...(operationRef ? { operationRef } : {}),
    ...(attemptRef ? { attemptRef } : {}),
    safePayload,
    payloadSchemaVersion,
    source,
  };
  const encodedPayload = TEXT_ENCODER.encode(JSON.stringify(safePayload));
  return encodedPayload.byteLength <= MAX_FRAME_BYTES ? Object.freeze(copied) : undefined;
}

function eventPreimageJson(input: Omit<CanonicalEventRecordV1, "digest">): string {
  return JSON.stringify({
    schemaVersion: input.schemaVersion,
    eventId: input.eventId,
    streamRef: input.streamRef,
    sequence: input.sequence.toString(10),
    occurredAtMs: input.occurredAtMs,
    kind: input.kind,
    ...(input.operationRef ? { operationRef: input.operationRef } : {}),
    ...(input.attemptRef ? { attemptRef: input.attemptRef } : {}),
    safePayload: input.safePayload,
    payloadSchemaVersion: input.payloadSchemaVersion,
    prevDigest: input.prevDigest,
  });
}

export function validateCanonicalEventIntent(
  input: unknown,
): EventValidationVerdict<CanonicalEventIntentV1> {
  const copied = copyIntent(input);
  return copied ? valid(copied) : invalid();
}

export function measureCanonicalSafeEventPayloadBytes(event: CanonicalEvent): number {
  const snapshot = readClosed(
    event,
    ["schemaVersion", "eventId", "streamRef", "sequence", "occurredAtMs", "kind", "safePayload", "payloadSchemaVersion", "prevDigest", "digest", "cursor"],
    ["operationRef", "attemptRef"],
  );
  const safePayload = snapshot ? copySafeValue(value(snapshot, "safePayload"), 0, { value: 0 }) : undefined;
  if (safePayload === undefined) {
    throw new TypeError("EVENT_INVALID");
  }
  return TEXT_ENCODER.encode(JSON.stringify(safePayload)).byteLength;
}

export function materializeCanonicalEvent(input: Readonly<{
  intent: CanonicalEventIntentV1;
  sequence: bigint;
  prevDigest: EventDigest | null;
}>): EventValidationVerdict<CanonicalEventRecordV1> {
  const snapshot = readClosed(input, ["intent", "sequence", "prevDigest"]);
  if (!snapshot) {
    return invalid();
  }
  const intent = copyIntent(value(snapshot, "intent"));
  const sequence = value(snapshot, "sequence");
  const prevDigest = value(snapshot, "prevDigest");
  if (
    !intent ||
    typeof sequence !== "bigint" ||
    sequence < 1n ||
    sequence > MAX_SEQUENCE ||
    (prevDigest !== null && !isDigest(prevDigest)) ||
    (sequence === 1n) !== (prevDigest === null)
  ) {
    return invalid();
  }
  const base = Object.freeze({
    schemaVersion: 1 as const,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    sequence,
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    ...(intent.operationRef ? { operationRef: intent.operationRef } : {}),
    ...(intent.attemptRef ? { attemptRef: intent.attemptRef } : {}),
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    prevDigest,
  });
  const digest = sha256Digest(TEXT_ENCODER.encode(
    `prologue.canonical-event.v1\0${eventPreimageJson(base)}`,
  ));
  const event = Object.freeze({ ...base, digest });
  try {
    return encodeCanonicalEvent(event).byteLength <= MAX_FRAME_BYTES ? valid(event) : invalid();
  } catch {
    return invalid();
  }
}

function copyRecord(input: unknown): CanonicalEventRecordV1 | undefined {
  const snapshot = readClosed(
    input,
    ["schemaVersion", "eventId", "streamRef", "sequence", "occurredAtMs", "kind", "safePayload", "payloadSchemaVersion", "prevDigest", "digest"],
    ["operationRef", "attemptRef"],
  );
  if (!snapshot || value(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const sequenceRaw = value(snapshot, "sequence");
  let sequence: bigint;
  try {
    sequence = typeof sequenceRaw === "bigint"
      ? sequenceRaw
      : typeof sequenceRaw === "string" && /^[1-9][0-9]*$/.test(sequenceRaw)
        ? BigInt(sequenceRaw)
        : 0n;
  } catch {
    return undefined;
  }
  const eventId = value(snapshot, "eventId");
  const streamRefVerdict = decodeCanonicalEventRefV1(value(snapshot, "streamRef"), "event-stream");
  const streamRef = streamRefVerdict.ok ? streamRefVerdict.value : undefined;
  const occurredAtMs = value(snapshot, "occurredAtMs");
  const kind = value(snapshot, "kind");
  const operationRef = has(snapshot, "operationRef")
    ? (() => {
        const verdict = decodeCanonicalEventRefV1(value(snapshot, "operationRef"), "operation");
        return verdict.ok ? verdict.value : undefined;
      })()
    : undefined;
  const attemptRef = has(snapshot, "attemptRef")
    ? (() => {
        const verdict = decodeCanonicalEventRefV1(value(snapshot, "attemptRef"), "attempt");
        return verdict.ok ? verdict.value : undefined;
      })()
    : undefined;
  const safePayload = copySafeValue(value(snapshot, "safePayload"), 0, { value: 0 });
  const encodedPayloadBytes = safePayload === undefined
    ? undefined
    : TEXT_ENCODER.encode(JSON.stringify(safePayload)).byteLength;
  const payloadSchemaVersion = value(snapshot, "payloadSchemaVersion");
  const prevDigest = value(snapshot, "prevDigest");
  const digest = value(snapshot, "digest");
  if (!isEventId(eventId) || !streamRef || !isTime(occurredAtMs) || !isKind(kind) ||
    (has(snapshot, "operationRef") && !operationRef) ||
    (has(snapshot, "attemptRef") && !attemptRef) || (attemptRef && !operationRef) ||
    safePayload === undefined || encodedPayloadBytes === undefined || encodedPayloadBytes > MAX_FRAME_BYTES ||
    !isVersion(payloadSchemaVersion) ||
    sequence < 1n || sequence > MAX_SEQUENCE ||
    (prevDigest !== null && !isDigest(prevDigest)) || !isDigest(digest) ||
    (sequence === 1n) !== (prevDigest === null)) {
    return undefined;
  }
  const base = Object.freeze({
    schemaVersion: 1 as const,
    eventId,
    streamRef,
    sequence,
    occurredAtMs,
    kind,
    ...(operationRef ? { operationRef } : {}),
    ...(attemptRef ? { attemptRef } : {}),
    safePayload,
    payloadSchemaVersion,
    prevDigest,
  });
  const expected = sha256Digest(TEXT_ENCODER.encode(
    `prologue.canonical-event.v1\0${eventPreimageJson(base)}`,
  ));
  return digest === expected ? Object.freeze({ ...base, digest }) : undefined;
}

export function encodeCanonicalEvent(event: CanonicalEventRecordV1): Uint8Array {
  const copied = copyRecord(event);
  if (!copied) {
    throw new TypeError("EVENT_INVALID");
  }
  const bytes = TEXT_ENCODER.encode(JSON.stringify({
    schemaVersion: copied.schemaVersion,
    eventId: copied.eventId,
    streamRef: copied.streamRef,
    sequence: copied.sequence.toString(10),
    occurredAtMs: copied.occurredAtMs,
    kind: copied.kind,
    ...(copied.operationRef ? { operationRef: copied.operationRef } : {}),
    ...(copied.attemptRef ? { attemptRef: copied.attemptRef } : {}),
    safePayload: copied.safePayload,
    payloadSchemaVersion: copied.payloadSchemaVersion,
    prevDigest: copied.prevDigest,
    digest: copied.digest,
  }));
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_FRAME_BYTES) {
    throw new TypeError("EVENT_INVALID");
  }
  return bytes;
}

export function decodeCanonicalEvent(
  bytes: Uint8Array,
): EventValidationVerdict<CanonicalEventRecordV1> {
  try {
    if (!(bytes instanceof Uint8Array) || Object.getPrototypeOf(bytes) !== Uint8Array.prototype ||
      bytes.byteLength < 1 || bytes.byteLength > MAX_FRAME_BYTES) {
      return invalid();
    }
    const text = TEXT_DECODER.decode(bytes);
    const parsed: unknown = JSON.parse(text);
    const copied = copyRecord(parsed);
    if (!copied || TEXT_DECODER.decode(encodeCanonicalEvent(copied)) !== text) {
      return invalid();
    }
    return valid(copied);
  } catch {
    return invalid();
  }
}

export function attachCanonicalEventCursor(input: Readonly<{
  event: CanonicalEventRecordV1;
  cursor: EventCursor;
}>): CanonicalEvent {
  const snapshot = readClosed(input, ["event", "cursor"]);
  const event = snapshot ? copyRecord(value(snapshot, "event")) : undefined;
  const cursor = snapshot && value(snapshot, "cursor");
  if (!event || typeof cursor !== "string" || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new TypeError("EVENT_INVALID");
  }
  return Object.freeze({ ...event, cursor: cursor as EventCursor });
}
