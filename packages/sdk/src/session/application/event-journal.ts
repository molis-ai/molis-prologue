import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import {
  attachCanonicalEventCursor,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  validateCanonicalEventIntent,
  type CanonicalEvent,
  type CanonicalEventId,
  type CanonicalEventIntentV1,
  type CanonicalEventPayloadDescriptor,
  type CanonicalEventPayloadRegistry,
  type CanonicalEventRecordV1,
  type EventCursor,
  type EventDigest,
  type SafeEventValue,
} from "../domain/event.js";

interface EventStoreBoundary {
  append(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
    intent: CanonicalEventIntentV1;
  }>): Promise<Readonly<{
    event: CanonicalEventRecordV1;
    encodedEventDigest: EventDigest;
    replayed: boolean;
  }>>;
  read(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    afterSequence?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      event: CanonicalEventRecordV1;
      encodedEventDigest: EventDigest;
    }>[];
    end: boolean;
  }>>;
}

export interface AppendCanonicalEventInput {
  readonly intent: CanonicalEventIntentV1;
}

export interface CanonicalEventReceipt {
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly eventId: CanonicalEventId;
  readonly digest: EventDigest;
  readonly cursor: EventCursor;
}

export interface ReadCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly limit: number;
}

export interface CanonicalEventPage {
  readonly events: readonly CanonicalEvent[];
  readonly nextCursor?: EventCursor;
  readonly end: boolean;
}

export interface CanonicalEventJournalWriter {
  append(input: AppendCanonicalEventInput): Promise<CanonicalEventReceipt>;
}

export interface CanonicalEventPageReader {
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
}

export interface CanonicalEventJournal extends CanonicalEventJournalWriter, CanonicalEventPageReader {}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;
const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

type CursorBody = Readonly<{
  v: 1;
  streamRef: ExactRef<"event-stream">;
  filterDigest: EventDigest;
  lastSequence: string;
  lastEventDigest: EventDigest;
  journalGeneration: number;
}>;

class EventJournalError extends Error {
  readonly code: "EVENT_INVALID" | "CURSOR_INVALID" | "EVENT_GAP" | "EVENT_SEQUENCE_CONFLICT" |
    "RECONCILIATION_REQUIRED";
  readonly retry: "never" | "after_reconcile";
  readonly recovery: "fix_input" | "repair_storage" | "reconcile";

  constructor(code: EventJournalError["code"]) {
    super(code);
    this.code = code;
    this.retry = code === "RECONCILIATION_REQUIRED" ? "after_reconcile" : "never";
    this.recovery = code === "RECONCILIATION_REQUIRED"
      ? "reconcile"
      : code === "EVENT_GAP"
        ? "repair_storage"
        : "fix_input";
    Object.defineProperty(this, "stack", { value: undefined, enumerable: false });
    Object.freeze(this);
  }
}

function fail(code: EventJournalError["code"]): never {
  throw new EventJournalError(code);
}

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function ownMethod<T>(input: unknown, key: string): T | undefined {
  const method = ownData(input, key);
  return typeof method === "function" ? method as T : undefined;
}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []):
  ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > allowed.size ||
      keys.some((key) => typeof key !== "string" || !allowed.has(key))) return undefined;
    const output = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      output.set(key, descriptor.value);
    }
    return required.every((key) => output.has(key)) ? output : undefined;
  } catch {
    return undefined;
  }
}

function isDigest(input: unknown): input is EventDigest {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isSafeId(input: unknown): input is string {
  return typeof input === "string" && TEXT_ENCODER.encode(input).byteLength <= 256 &&
    SAFE_ID_PATTERN.test(input);
}

function copyIdentity(input: unknown): RuntimeIdentity | undefined {
  const snapshot = readClosed(input, ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]);
  if (!snapshot) return undefined;
  try {
    const app = validateAppIdentity(snapshot.get("app"));
    const ownerSubjectId = snapshot.get("ownerSubjectId");
    const runtimeInstanceId = snapshot.get("runtimeInstanceId");
    const namespaceDigest = snapshot.get("namespaceDigest");
    if (!isSafeId(ownerSubjectId) || !isSafeId(runtimeInstanceId) || !isDigest(namespaceDigest) ||
      namespaceDigest !== deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId })) return undefined;
    return Object.freeze({ app: Object.freeze({ ...app }), ownerSubjectId, runtimeInstanceId, namespaceDigest });
  } catch {
    return undefined;
  }
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const snapshot = readClosed(input, ["kind", "id", "revision"]);
  const id = snapshot?.get("id");
  const revision = snapshot?.get("revision");
  if (snapshot?.get("kind") !== kind || !isSafeId(id) || typeof revision !== "number" ||
    !Number.isInteger(revision) || Object.is(revision, -0) || revision < 1 || revision > 2_147_483_647) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function normalizeFailure(error: unknown, reading: boolean): Error {
  const code = ownData(error, "code");
  if (code === "EVENT_INVALID" || code === "CURSOR_INVALID" || code === "EVENT_GAP" ||
    code === "EVENT_SEQUENCE_CONFLICT" || code === "RECONCILIATION_REQUIRED") {
    return new EventJournalError(code);
  }
  if (reading && code === "STORAGE_CORRUPT") return new EventJournalError("EVENT_GAP");
  if (code === "IDEMPOTENCY_CONFLICT" || code === "LEASE_HELD" || code === "LEASE_LOST" ||
    code === "CLOCK_UNSAFE" || code === "STORAGE_CORRUPT" || code === "STORAGE_UNAVAILABLE") {
    return createRuntimeHostError(code);
  }
  return createRuntimeHostError("STORAGE_UNAVAILABLE");
}

function base64UrlEncode(bytes: Uint8Array): EventCursor {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64URL_ALPHABET[first >> 2];
    output += BASE64URL_ALPHABET[((first & 3) << 4) | ((second ?? 0) >> 4)];
    if (second !== undefined) {
      output += BASE64URL_ALPHABET[((second & 15) << 2) | ((third ?? 0) >> 6)];
    }
    if (third !== undefined) {
      output += BASE64URL_ALPHABET[third & 63];
    }
  }
  return output as EventCursor;
}

function base64UrlDecode(input: string): Uint8Array | undefined {
  if (input.length % 4 === 1) return undefined;
  const output: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const a = BASE64URL_ALPHABET.indexOf(input[index] ?? "");
    const b = BASE64URL_ALPHABET.indexOf(input[index + 1] ?? "");
    const c = index + 2 < input.length ? BASE64URL_ALPHABET.indexOf(input[index + 2] ?? "") : -1;
    const d = index + 3 < input.length ? BASE64URL_ALPHABET.indexOf(input[index + 3] ?? "") : -1;
    if (a < 0 || b < 0 || (index + 2 < input.length && c < 0) ||
      (index + 3 < input.length && d < 0)) return undefined;
    output.push((a << 2) | (b >> 4));
    if (c >= 0) output.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) output.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(output);
}

function encodeCursor(body: CursorBody): EventCursor {
  return base64UrlEncode(TEXT_ENCODER.encode(JSON.stringify(body)));
}

function decodeCursor(input: unknown): CursorBody {
  try {
    if (typeof input !== "string" || !CURSOR_PATTERN.test(input)) return fail("CURSOR_INVALID");
    const bytes = base64UrlDecode(input);
    if (!bytes) return fail("CURSOR_INVALID");
    if (base64UrlEncode(bytes) !== input) return fail("CURSOR_INVALID");
    const text = TEXT_DECODER.decode(bytes);
    const parsed: unknown = JSON.parse(text);
    const snapshot = readClosed(parsed, [
      "v", "streamRef", "filterDigest", "lastSequence", "lastEventDigest", "journalGeneration",
    ]);
    const streamRef = copyRef(snapshot?.get("streamRef"), "event-stream");
    const filterDigest = snapshot?.get("filterDigest");
    const lastSequence = snapshot?.get("lastSequence");
    const lastEventDigest = snapshot?.get("lastEventDigest");
    const journalGeneration = snapshot?.get("journalGeneration");
    if (snapshot?.get("v") !== 1 || !streamRef || !isDigest(filterDigest) ||
      typeof lastSequence !== "string" || !/^[1-9][0-9]*$/.test(lastSequence) ||
      BigInt(lastSequence) > 9_223_372_036_854_775_807n || !isDigest(lastEventDigest) ||
      journalGeneration !== streamRef.revision) return fail("CURSOR_INVALID");
    const copied: CursorBody = Object.freeze({
      v: 1, streamRef, filterDigest, lastSequence, lastEventDigest, journalGeneration,
    });
    return encodeCursor(copied) === input ? copied : fail("CURSOR_INVALID");
  } catch (error) {
    if (ownData(error, "code") === "CURSOR_INVALID") throw error;
    return fail("CURSOR_INVALID");
  }
}

function filterDigest(
  namespaceDigest: EventDigest,
  streamRef: ExactRef<"event-stream">,
  operationRef?: ExactRef<"operation">,
  attemptRef?: ExactRef<"attempt">,
): EventDigest {
  return sha256Digest(TEXT_ENCODER.encode(`prologue.event-filter.v1\0${JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: namespaceDigest,
    streamRef,
    ...(operationRef ? { operationRef } : {}),
    ...(attemptRef ? { attemptRef } : {}),
  })}`));
}

function intentFingerprint(intent: CanonicalEventIntentV1): EventDigest {
  const source = intent.source.kind === "operation-command-fact"
    ? { kind: intent.source.kind, ref: intent.source.ref, commandId: intent.source.commandId }
    : intent.source.kind === "board-mutation-fact"
      ? { kind: intent.source.kind, ref: intent.source.ref, mutationId: intent.source.mutationId }
      : {
          kind: intent.source.kind,
          ref: intent.source.ref,
          transitionId: intent.source.transitionId,
          operationFact: {
            ref: intent.source.operationFact.ref,
            commandId: intent.source.operationFact.commandId,
          },
        };
  return sha256Digest(TEXT_ENCODER.encode(`prologue.event-intent.v1\0${JSON.stringify({
    schemaVersion: intent.schemaVersion,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    ...(intent.operationRef ? { operationRef: intent.operationRef } : {}),
    ...(intent.attemptRef ? { attemptRef: intent.attemptRef } : {}),
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    source,
  })}`));
}

function cursorFor(event: Readonly<{
  streamRef: ExactRef<"event-stream">;
  sequence: bigint;
  digest: EventDigest;
}>, digest: EventDigest): EventCursor {
  return encodeCursor(Object.freeze({
    v: 1,
    streamRef: event.streamRef,
    filterDigest: digest,
    lastSequence: event.sequence.toString(10),
    lastEventDigest: event.digest,
    journalGeneration: event.streamRef.revision,
  }));
}

function hasStoredIntentRelation(
  intent: CanonicalEventIntentV1,
  event: CanonicalEventRecordV1,
  encodedEventDigest: unknown,
): encodedEventDigest is EventDigest {
  const materialized = materializeCanonicalEvent({
    intent,
    sequence: event.sequence,
    prevDigest: event.prevDigest,
  });
  if (!materialized.ok || !isDigest(encodedEventDigest)) return false;
  try {
    const expectedBytes = encodeCanonicalEvent(materialized.value);
    const actualBytes = encodeCanonicalEvent(event);
    return expectedBytes.byteLength === actualBytes.byteLength &&
      expectedBytes.every((byte, index) => byte === actualBytes[index]) &&
      sha256Digest(expectedBytes) === encodedEventDigest;
  } catch {
    return false;
  }
}

function copyDescriptor(input: CanonicalEventPayloadDescriptor | null): CanonicalEventPayloadDescriptor | null {
  if (input === null) return null;
  const snapshot = readClosed(input, ["kind", "schemaVersion", "maxEncodedBytes", "validate"]);
  const kind = snapshot?.get("kind");
  const schemaVersion = snapshot?.get("schemaVersion");
  const maxEncodedBytes = snapshot?.get("maxEncodedBytes");
  const validate = snapshot?.get("validate");
  if (typeof kind !== "string" || typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion) ||
    schemaVersion < 1 || typeof maxEncodedBytes !== "number" || !Number.isInteger(maxEncodedBytes) ||
    maxEncodedBytes < 1 || maxEncodedBytes > 16_384 || typeof validate !== "function") return fail("EVENT_INVALID");
  return Object.freeze({ kind, schemaVersion, maxEncodedBytes, validate: validate as CanonicalEventPayloadDescriptor["validate"] });
}

export function createCanonicalEventJournal(input: Readonly<{
  identity: RuntimeIdentity;
  store: EventStoreBoundary;
  payloadRegistry: CanonicalEventPayloadRegistry;
}>): CanonicalEventJournal {
  const factory = readClosed(input, ["identity", "store", "payloadRegistry"]);
  const identity = copyIdentity(factory?.get("identity"));
  const store = factory?.get("store");
  const registry = factory?.get("payloadRegistry");
  const storeAppend = ownMethod<EventStoreBoundary["append"]>(store, "append");
  const storeRead = ownMethod<EventStoreBoundary["read"]>(store, "read");
  const registryGet = ownMethod<CanonicalEventPayloadRegistry["get"]>(registry, "get");
  if (!identity || !storeAppend || !storeRead || !registryGet) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const tails = new Map<string, Promise<void>>();
  const descriptors = new Map<string, CanonicalEventPayloadDescriptor | null>();

  const serial = async <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    tails.set(key, current);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (tails.get(key) === current) tails.delete(key);
    }
  };

  const append = async (raw: AppendCanonicalEventInput): Promise<CanonicalEventReceipt> => {
    const snapshot = readClosed(raw, ["intent"]);
    const intentVerdict = validateCanonicalEventIntent(snapshot?.get("intent"));
    if (!intentVerdict.ok) return fail("EVENT_INVALID");
    const intent = intentVerdict.value;
    let descriptor: CanonicalEventPayloadDescriptor | null;
    try {
      const descriptorKey = `${intent.kind}:${intent.payloadSchemaVersion}`;
      if (descriptors.has(descriptorKey)) {
        descriptor = descriptors.get(descriptorKey) ?? null;
      } else {
        descriptor = copyDescriptor(registryGet.call(registry, Object.freeze({
          kind: intent.kind,
          schemaVersion: intent.payloadSchemaVersion,
        })));
        descriptors.set(descriptorKey, descriptor);
      }
    } catch (error) {
      throw normalizeFailure(error, false);
    }
    if (!descriptor || descriptor.kind !== intent.kind || descriptor.schemaVersion !== intent.payloadSchemaVersion) {
      return fail("EVENT_INVALID");
    }
    let payloadVerdict: Readonly<{ ok: true; value: SafeEventValue }> | Readonly<{ ok: false; code: "EVENT_INVALID" }>;
    try {
      payloadVerdict = descriptor.validate.call(descriptor, intent.safePayload);
    } catch {
      return fail("EVENT_INVALID");
    }
    const payloadSnapshot = readClosed(payloadVerdict, ["ok"], ["value", "code"]);
    const payloadValue = payloadSnapshot?.get("value");
    if (payloadSnapshot?.get("ok") !== true || !payloadSnapshot.has("value") || payloadSnapshot.has("code") ||
      TEXT_ENCODER.encode(JSON.stringify(payloadValue)).byteLength > descriptor.maxEncodedBytes ||
      JSON.stringify(payloadValue) !== JSON.stringify(intent.safePayload)) {
      return fail("EVENT_INVALID");
    }
    const intentFingerprintValue = intentFingerprint(intent);
    return serial(`${intent.streamRef.id}:${intent.streamRef.revision}`, async () => {
      try {
        const stored = await storeAppend.call(store, Object.freeze({
          streamRef: intent.streamRef,
          eventId: intent.eventId,
          intentFingerprint: intentFingerprintValue,
          intent,
        }));
        if (!hasStoredIntentRelation(intent, stored.event, stored.encodedEventDigest)) {
          throw createRuntimeHostError("STORAGE_CORRUPT");
        }
        const digest = filterDigest(identity.namespaceDigest, intent.streamRef);
        const cursor = cursorFor(stored.event, digest);
        return Object.freeze({
          streamRef: stored.event.streamRef,
          sequence: stored.event.sequence,
          eventId: stored.event.eventId,
          digest: stored.event.digest,
          cursor,
        });
      } catch (error) {
        throw normalizeFailure(error, false);
      }
    });
  };

  const read = async (raw: ReadCanonicalEventsInput): Promise<CanonicalEventPage> => {
    const snapshot = readClosed(raw, ["streamRef", "limit"], ["operationRef", "attemptRef", "after"]);
    const streamRef = copyRef(snapshot?.get("streamRef"), "event-stream");
    const operationRef = snapshot?.has("operationRef")
      ? copyRef(snapshot.get("operationRef"), "operation")
      : undefined;
    const attemptRef = snapshot?.has("attemptRef") ? copyRef(snapshot.get("attemptRef"), "attempt") : undefined;
    const limit = snapshot?.get("limit");
    if (!snapshot || !streamRef || (snapshot.has("operationRef") && !operationRef) ||
      (snapshot.has("attemptRef") && !attemptRef) || typeof limit !== "number" || !Number.isInteger(limit) ||
      limit < 1 || limit > 200) return fail("EVENT_INVALID");
    const expectedFilter = filterDigest(identity.namespaceDigest, streamRef, operationRef, attemptRef);
    const cursor = snapshot.has("after") ? decodeCursor(snapshot.get("after")) : undefined;
    if (cursor && (!sameRef(cursor.streamRef, streamRef) || cursor.filterDigest !== expectedFilter ||
      cursor.journalGeneration !== streamRef.revision)) return fail("CURSOR_INVALID");
    try {
      let anchor: typeof cursor extends undefined ? never : Awaited<ReturnType<EventStoreBoundary["read"]>>["entries"][number] | undefined;
      if (cursor) {
        const anchorPage = await storeRead.call(store, Object.freeze({
          streamRef,
          ...(BigInt(cursor.lastSequence) > 1n ? { afterSequence: BigInt(cursor.lastSequence) - 1n } : {}),
          limit: 1,
        }));
        anchor = anchorPage.entries[0];
        if (anchorPage.entries.length !== 1 || anchor?.event.sequence !== BigInt(cursor.lastSequence) ||
          anchor.event.digest !== cursor.lastEventDigest) return fail("EVENT_GAP");
      }
      const page = await storeRead.call(store, Object.freeze({
        streamRef,
        ...(cursor ? { afterSequence: BigInt(cursor.lastSequence) } : {}),
        limit,
      }));
      const events: CanonicalEvent[] = [];
      let previousDigest = cursor ? anchor?.event.digest ?? null : null;
      let expectedSequence = cursor ? BigInt(cursor.lastSequence) + 1n : 1n;
      let lastScanned: typeof page.entries[number] | undefined;
      for (const entry of page.entries) {
        if (entry.event.sequence !== expectedSequence || entry.event.prevDigest !== previousDigest) {
          return fail("EVENT_GAP");
        }
        const eventCursor = cursorFor(entry.event, expectedFilter);
        if ((!operationRef || (entry.event.operationRef && sameRef(entry.event.operationRef, operationRef))) &&
          (!attemptRef || (entry.event.attemptRef && sameRef(entry.event.attemptRef, attemptRef)))) {
          events.push(attachCanonicalEventCursor({ event: entry.event, cursor: eventCursor }));
        }
        previousDigest = entry.event.digest;
        expectedSequence += 1n;
        lastScanned = entry;
      }
      const nextCursor = lastScanned ? cursorFor(lastScanned.event, expectedFilter) : undefined;
      return Object.freeze({
        events: Object.freeze(events),
        ...(nextCursor ? { nextCursor } : {}),
        end: page.end,
      });
    } catch (error) {
      throw normalizeFailure(error, true);
    }
  };

  return Object.freeze({ append, read });
}
