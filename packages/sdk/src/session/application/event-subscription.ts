import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import {
  encodeCanonicalEvent,
  measureCanonicalSafeEventPayloadBytes,
  type CanonicalEvent,
  type EventCursor,
} from "../domain/event.js";
import type {
  CanonicalEventPage,
  CanonicalEventPageReader,
  ReadCanonicalEventsInput,
} from "./event-journal.js";
import type { EventJournalWakePort } from "../ports/event-subscription-wake.js";

export const DEFAULT_EVENT_SUBSCRIPTION_BUFFER_LIMIT = 64;
export const MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT = 256;
export const MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES = 1_048_576;
export const MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME = 64;
export const MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM = 16;

export interface SubscribeCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly bufferLimit: number;
  readonly signal?: AbortSignal;
}

export interface CanonicalEventSubscription extends AsyncIterableIterator<CanonicalEvent> {
  next(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  return(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  [Symbol.asyncIterator](): CanonicalEventSubscription;
}

export interface CanonicalEventSubscriber {
  subscribe(input: SubscribeCanonicalEventsInput): CanonicalEventSubscription;
}

export interface CanonicalEventReader extends CanonicalEventPageReader, CanonicalEventSubscriber {}

type SubscriptionErrorCode =
  | "SUBSCRIPTION_INVALID"
  | "SUBSCRIPTION_LIMIT_EXCEEDED"
  | "SUBSCRIPTION_CONCURRENT_NEXT"
  | "CURSOR_INVALID"
  | "EVENT_GAP"
  | "SUBSCRIPTION_UNAVAILABLE"
  | "SUBSCRIPTION_OVERFLOW"
  | "SUBSCRIPTION_CANCELLED";

type NormalizedInput = Readonly<{
  streamRef: ExactRef<"event-stream">;
  operationRef?: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
  after?: EventCursor;
  bufferLimit: number;
  signal?: CapturedSignal;
}>;

type CapturedSignal = Readonly<{
  raw: AbortSignal;
  add: AbortSignal["addEventListener"];
  remove: AbortSignal["removeEventListener"];
}>;

type PendingNext = Readonly<{
  resolve(value: IteratorResult<CanonicalEvent, undefined>): void;
  reject(error: Error): void;
}>;

type QueuedEvent = Readonly<{ event: CanonicalEvent; payloadBytes: number }>;

const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

class EventSubscriptionError extends Error {
  declare readonly code: SubscriptionErrorCode;
  declare readonly retry: "never" | "same_input";
  declare readonly recovery: "fix_input" | "refresh_ref" | "retry_as_new" | "repair_storage";
  declare readonly streamRef?: ExactRef<"event-stream">;
  declare readonly lastDeliveredCursor?: EventCursor;

  constructor(
    code: SubscriptionErrorCode,
    context: Readonly<{ streamRef?: ExactRef<"event-stream">; lastDeliveredCursor?: EventCursor }> = {},
  ) {
    super(code);
    const retry = code === "SUBSCRIPTION_OVERFLOW" || code === "SUBSCRIPTION_UNAVAILABLE" ||
      code === "SUBSCRIPTION_LIMIT_EXCEEDED" ? "same_input" : "never";
    const recovery = code === "EVENT_GAP" ? "repair_storage" : code === "CURSOR_INVALID"
      ? "refresh_ref" : code === "SUBSCRIPTION_OVERFLOW" || code === "SUBSCRIPTION_UNAVAILABLE" ||
        code === "SUBSCRIPTION_LIMIT_EXCEEDED" || code === "SUBSCRIPTION_CANCELLED"
        ? "retry_as_new" : "fix_input";
    const descriptors: PropertyDescriptorMap = {
      name: { configurable: false, enumerable: false, value: "EventSubscriptionError", writable: false },
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      code: { configurable: false, enumerable: true, value: code, writable: false },
      retry: { configurable: false, enumerable: true, value: retry, writable: false },
      recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
    };
    const includesStream = code === "SUBSCRIPTION_LIMIT_EXCEEDED" || code === "CURSOR_INVALID" ||
      code === "SUBSCRIPTION_UNAVAILABLE" || code === "SUBSCRIPTION_OVERFLOW";
    const includesCursor = code === "EVENT_GAP" || code === "SUBSCRIPTION_UNAVAILABLE" ||
      code === "SUBSCRIPTION_OVERFLOW" || code === "SUBSCRIPTION_CANCELLED";
    if (includesStream && context.streamRef) {
      descriptors.streamRef = {
        configurable: false,
        enumerable: true,
        value: Object.freeze({ ...context.streamRef }),
        writable: false,
      };
    }
    if (includesCursor && context.lastDeliveredCursor) {
      descriptors.lastDeliveredCursor = {
        configurable: false,
        enumerable: true,
        value: context.lastDeliveredCursor,
        writable: false,
      };
    }
    Object.defineProperties(this, descriptors);
    Object.freeze(this);
  }
}

function acceptedReadErrorCode(error: unknown): "CURSOR_INVALID" | "EVENT_GAP" | undefined {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return undefined;
  try {
    if (!(error instanceof Error) || !Object.isFrozen(error)) return undefined;
    const prototype = Object.getPrototypeOf(error);
    if (prototype === null || Object.getPrototypeOf(prototype) !== Error.prototype) return undefined;
    const prototypeKeys = Reflect.ownKeys(prototype);
    const constructorDescriptor = Object.getOwnPropertyDescriptor(prototype, "constructor");
    if (prototypeKeys.length !== 1 || prototypeKeys[0] !== "constructor" || !constructorDescriptor ||
      !("value" in constructorDescriptor) || typeof constructorDescriptor.value !== "function" ||
      constructorDescriptor.enumerable !== false) return undefined;
    for (const key in error) {
      if (!Object.prototype.hasOwnProperty.call(error, key)) return undefined;
    }
    const keys = Reflect.ownKeys(error);
    if (keys.length !== 5 || !["stack", "message", "code", "retry", "recovery"].every((key) => keys.includes(key))) {
      return undefined;
    }
    const data = (key: string, enumerable: boolean): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return descriptor && "value" in descriptor && descriptor.enumerable === enumerable &&
        descriptor.configurable === false && descriptor.writable === false ? descriptor.value : undefined;
    };
    const code = data("code", true);
    const recovery = data("recovery", true);
    return (code === "CURSOR_INVALID" || code === "EVENT_GAP") && data("message", false) === code &&
      data("stack", false) === undefined && data("retry", true) === "never" &&
      recovery === (code === "CURSOR_INVALID" ? "fix_input" : "repair_storage") ? code : undefined;
  } catch {
    return undefined;
  }
}

function safeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID_PATTERN.test(value) && new TextEncoder().encode(value).byteLength <= 256;
}

function copyRef<K extends "event-stream" | "operation" | "attempt">(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 3 || !["kind", "id", "revision"].every((key) => keys.includes(key))) return undefined;
    const read = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      return descriptor && descriptor.enumerable && "value" in descriptor ? descriptor.value : undefined;
    };
    const actualKind = read("kind");
    const id = read("id");
    const revision = read("revision");
    return actualKind === kind && safeId(id) && typeof revision === "number" && Number.isInteger(revision) &&
      !Object.is(revision, -0) && revision >= 1 && revision <= 2_147_483_647
      ? Object.freeze({ kind, id, revision }) : undefined;
  } catch {
    return undefined;
  }
}

function copyCursor(input: unknown): EventCursor | undefined {
  return typeof input === "string" && input.length >= 1 && input.length <= 16_384 && CURSOR_PATTERN.test(input)
    ? input as EventCursor : undefined;
}

function copySignal(input: unknown): CapturedSignal | undefined {
  try {
    if (typeof input !== "object" || input === null) return undefined;
    const signal = input as AbortSignal;
    if (readSignalAborted(signal) === undefined) return undefined;
    const add = signal.addEventListener;
    const remove = signal.removeEventListener;
    return typeof add === "function" && typeof remove === "function"
      ? Object.freeze({ raw: signal, add, remove }) : undefined;
  } catch {
    return undefined;
  }
}

function readSignalAborted(signal: AbortSignal): boolean | undefined {
  try {
    const aborted = signal.aborted;
    return typeof aborted === "boolean" ? aborted : undefined;
  } catch {
    return undefined;
  }
}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []): Map<string, unknown> | undefined {
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > allowed.size) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function normalizeInput(input: unknown): NormalizedInput | undefined {
  const values = readClosed(input, ["streamRef", "bufferLimit"], ["operationRef", "attemptRef", "after", "signal"]);
  if (!values) return undefined;
  const streamRef = copyRef(values.get("streamRef"), "event-stream");
  const bufferLimit = values.get("bufferLimit");
  if (!streamRef || typeof bufferLimit !== "number" || !Number.isInteger(bufferLimit) || Object.is(bufferLimit, -0) ||
    bufferLimit < 1 || bufferLimit > MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT) return undefined;
  const output: {
    streamRef: ExactRef<"event-stream">;
    operationRef?: ExactRef<"operation">;
    attemptRef?: ExactRef<"attempt">;
    after?: EventCursor;
    bufferLimit: number;
    signal?: CapturedSignal;
  } = { streamRef, bufferLimit };
  if (values.has("operationRef")) {
    const ref = copyRef(values.get("operationRef"), "operation");
    if (!ref) return undefined;
    output.operationRef = ref;
  }
  if (values.has("attemptRef")) {
    const ref = copyRef(values.get("attemptRef"), "attempt");
    if (!ref) return undefined;
    output.attemptRef = ref;
  }
  if (values.has("after")) {
    const cursor = copyCursor(values.get("after"));
    if (!cursor) return undefined;
    output.after = cursor;
  }
  if (values.has("signal")) {
    const signal = copySignal(values.get("signal"));
    if (!signal) return undefined;
    output.signal = signal;
  }
  return Object.freeze(output);
}

function validIdentity(input: unknown): input is RuntimeIdentity {
  const values = readClosed(input, ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]);
  if (!values) return false;
  try {
    const app = validateAppIdentity(values.get("app"));
    const ownerSubjectId = values.get("ownerSubjectId");
    const runtimeInstanceId = values.get("runtimeInstanceId");
    return safeId(ownerSubjectId) && safeId(runtimeInstanceId) && values.get("namespaceDigest") ===
      deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId });
  } catch {
    return false;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function isRecursivelyFrozen(input: unknown, depth: number, count: { value: number }): boolean {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) return true;
  count.value += 1;
  if (depth > 10 || count.value > 600 || !Object.isFrozen(input)) return false;
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !isRecursivelyFrozen(descriptor.value, depth + 1, count)) {
      return false;
    }
  }
  return true;
}

type ValidatedPage = Readonly<{
  page: CanonicalEventPage;
  eventPayloadBytes?: number;
}>;

function validatePage(
  page: unknown,
  input: NormalizedInput,
  currentScanCursor?: EventCursor,
): ValidatedPage | undefined {
  try {
    const values = readClosed(page, ["events", "end"], ["nextCursor"]);
    const events = values?.get("events");
    const end = values?.get("end");
    if (!Array.isArray(events) || events.length > 1 || typeof end !== "boolean") return undefined;
    const nextCursor = values?.has("nextCursor") ? copyCursor(values.get("nextCursor")) : undefined;
    if (values?.has("nextCursor") && !nextCursor) return undefined;
    let eventPayloadBytes: number | undefined;
    if (events.length === 1) {
      const eventValues = readClosed(
        events[0],
        ["schemaVersion", "eventId", "streamRef", "sequence", "occurredAtMs", "kind", "safePayload", "payloadSchemaVersion", "prevDigest", "digest", "cursor"],
        ["operationRef", "attemptRef"],
      );
      const eventStreamRef = copyRef(eventValues?.get("streamRef"), "event-stream");
      const operationRef = eventValues?.has("operationRef")
        ? copyRef(eventValues.get("operationRef"), "operation") : undefined;
      const attemptRef = eventValues?.has("attemptRef")
        ? copyRef(eventValues.get("attemptRef"), "attempt") : undefined;
      const eventCursor = copyCursor(eventValues?.get("cursor"));
      const sequence = eventValues?.get("sequence");
      const occurredAtMs = eventValues?.get("occurredAtMs");
      const payloadSchemaVersion = eventValues?.get("payloadSchemaVersion");
      const digest = eventValues?.get("digest");
      const prevDigest = eventValues?.get("prevDigest");
      const event = events[0] as CanonicalEvent;
      const canonicalRecord = Object.freeze({
        schemaVersion: 1 as const,
        eventId: eventValues?.get("eventId") as CanonicalEvent["eventId"],
        streamRef: eventStreamRef as ExactRef<"event-stream">,
        sequence: sequence as bigint,
        occurredAtMs: occurredAtMs as number,
        kind: eventValues?.get("kind") as string,
        ...(operationRef ? { operationRef } : {}),
        ...(attemptRef ? { attemptRef } : {}),
        safePayload: eventValues?.get("safePayload") as CanonicalEvent["safePayload"],
        payloadSchemaVersion: payloadSchemaVersion as number,
        prevDigest: prevDigest as CanonicalEvent["prevDigest"],
        digest: digest as CanonicalEvent["digest"],
      });
      if (!isRecursivelyFrozen(event, 0, { value: 0 }) ||
        eventValues?.get("schemaVersion") !== 1 || !safeId(eventValues?.get("eventId")) ||
        !eventStreamRef || !sameRef(eventStreamRef, input.streamRef) ||
        eventValues?.has("operationRef") && !operationRef ||
        eventValues?.has("attemptRef") && !attemptRef ||
        typeof sequence !== "bigint" || sequence < 1n ||
        typeof occurredAtMs !== "number" || !Number.isSafeInteger(occurredAtMs) || occurredAtMs < 0 ||
        typeof eventValues?.get("kind") !== "string" || !safeId(eventValues.get("kind")) ||
        typeof payloadSchemaVersion !== "number" || !Number.isInteger(payloadSchemaVersion) || payloadSchemaVersion < 1 ||
        typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest) ||
        !(prevDigest === null || typeof prevDigest === "string" && /^sha256:[a-f0-9]{64}$/.test(prevDigest)) ||
        !eventCursor || nextCursor !== eventCursor ||
        input.operationRef && (!operationRef || !sameRef(operationRef, input.operationRef)) ||
        input.attemptRef && (!attemptRef || !sameRef(attemptRef, input.attemptRef)) ||
        encodeCanonicalEvent(canonicalRecord).byteLength < 1 ||
        (eventPayloadBytes = measureCanonicalSafeEventPayloadBytes(event)) < 1) return undefined;
    } else if (!end && (!nextCursor || nextCursor === currentScanCursor)) {
      return undefined;
    }
    return Object.freeze({
      page: page as CanonicalEventPage,
      ...(eventPayloadBytes === undefined ? {} : { eventPayloadBytes }),
    });
  } catch {
    return undefined;
  }
}

export function createCanonicalEventSubscriber(input: Readonly<{
  identity: RuntimeIdentity;
  reader: CanonicalEventPageReader;
  wake: EventJournalWakePort;
}>): CanonicalEventSubscriber {
  const factory = readClosed(input, ["identity", "reader", "wake"]);
  const identity = factory?.get("identity");
  const reader = factory?.get("reader");
  const wake = factory?.get("wake");
  const captureMethod = (owner: unknown, key: string): ((...args: readonly unknown[]) => unknown) | undefined => {
    if ((typeof owner !== "object" && typeof owner !== "function") || owner === null) return undefined;
    try {
      let current: object | null = owner;
      const seen = new Set<object>();
      for (let depth = 0; depth < 16 && current !== null && current !== Object.prototype; depth += 1) {
        if (seen.has(current)) return undefined;
        seen.add(current);
        const descriptor = Object.getOwnPropertyDescriptor(current, key);
        if (descriptor) {
          return "value" in descriptor && typeof descriptor.value === "function"
            ? descriptor.value as (...args: readonly unknown[]) => unknown : undefined;
        }
        current = Object.getPrototypeOf(current);
      }
      return undefined;
    } catch {
      return undefined;
    }
  };
  const read = captureMethod(reader, "read");
  const waitForAdvance = captureMethod(wake, "waitForAdvance");
  if (!validIdentity(identity) || typeof read !== "function" || typeof waitForAdvance !== "function") {
    throw new EventSubscriptionError("SUBSCRIPTION_INVALID");
  }
  let activeCount = 0;
  const streamCounts = new Map<string, number>();

  const subscribe = (raw: SubscribeCanonicalEventsInput): CanonicalEventSubscription => {
    const normalized = normalizeInput(raw);
    if (!normalized) throw new EventSubscriptionError("SUBSCRIPTION_INVALID");
    let state: "created" | "active" | "closed" = "created";
    let scanCursor = normalized.after;
    let lastDeliveredCursor = normalized.after;
    let queuedPayloadBytes = 0;
    const queue: QueuedEvent[] = [];
    let pending: PendingNext | undefined;
    let terminalError: Error | undefined;
    let capacityReserved = false;
    let listenerAttached = false;
    let pumpGeneration = 0;
    let wakeAbort: AbortController | undefined;
    const isClosed = (): boolean => state === "closed";

    const capacityScopeId = `${normalized.streamRef.id}:${normalized.streamRef.revision}`;
    const context = (): Readonly<{ streamRef: ExactRef<"event-stream">; lastDeliveredCursor?: EventCursor }> =>
      Object.freeze({ streamRef: normalized.streamRef, ...(lastDeliveredCursor ? { lastDeliveredCursor } : {}) });

    const release = (): void => {
      if (!capacityReserved) return;
      capacityReserved = false;
      activeCount -= 1;
      const count = streamCounts.get(capacityScopeId) ?? 0;
      if (count <= 1) streamCounts.delete(capacityScopeId); else streamCounts.set(capacityScopeId, count - 1);
    };

    const detach = (): void => {
      if (listenerAttached && normalized.signal) {
        try {
          Reflect.apply(normalized.signal.remove, normalized.signal.raw, ["abort", onAbort]);
        } catch { /* safe close */ }
        listenerAttached = false;
      }
    };

    const close = (error?: Error): void => {
      if (state === "closed") return;
      state = "closed";
      pumpGeneration += 1;
      wakeAbort?.abort();
      wakeAbort = undefined;
      queue.splice(0);
      queuedPayloadBytes = 0;
      detach();
      release();
      const current = pending;
      pending = undefined;
      if (current) {
        if (error) current.reject(error); else current.resolve(Object.freeze({ done: true, value: undefined }));
      } else if (error) {
        terminalError = error;
      }
    };

    const onAbort = (): void => close(new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context()));

    const reserve = (): boolean => {
      if (activeCount >= MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME ||
        (streamCounts.get(capacityScopeId) ?? 0) >= MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM) return false;
      activeCount += 1;
      streamCounts.set(capacityScopeId, (streamCounts.get(capacityScopeId) ?? 0) + 1);
      capacityReserved = true;
      return true;
    };

    const deliver = (event: CanonicalEvent): void => {
      lastDeliveredCursor = event.cursor;
      const current = pending;
      pending = undefined;
      current?.resolve(Object.freeze({ done: false, value: event }));
    };

    const mapReadFailure = (error: unknown): EventSubscriptionError => {
      const code = acceptedReadErrorCode(error);
      return new EventSubscriptionError(code === "CURSOR_INVALID" ? "CURSOR_INVALID" :
        code === "EVENT_GAP" ? "EVENT_GAP" : "SUBSCRIPTION_UNAVAILABLE", context());
    };

    const pump = async (generation: number): Promise<void> => {
      while (state === "active" && generation === pumpGeneration) {
        let rawPage: unknown;
        try {
          const readInput: ReadCanonicalEventsInput = Object.freeze({
            streamRef: normalized.streamRef,
            ...(normalized.operationRef ? { operationRef: normalized.operationRef } : {}),
            ...(normalized.attemptRef ? { attemptRef: normalized.attemptRef } : {}),
            ...(scanCursor ? { after: scanCursor } : {}),
            limit: 1,
          });
          rawPage = await Reflect.apply(read, reader, [readInput]);
        } catch (error) {
          close(mapReadFailure(error));
          return;
        }
        if (state !== "active" || generation !== pumpGeneration) return;
        const validated = validatePage(rawPage, normalized, scanCursor);
        if (!validated) {
          close(new EventSubscriptionError("EVENT_GAP", context()));
          return;
        }
        const { page, eventPayloadBytes } = validated;
        const pageSignalAborted = normalized.signal ? readSignalAborted(normalized.signal.raw) : false;
        if (state !== "active" || generation !== pumpGeneration) return;
        if (pageSignalAborted === undefined) {
          close(new EventSubscriptionError("SUBSCRIPTION_INVALID"));
          return;
        }
        if (pageSignalAborted) {
          close(new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context()));
          return;
        }
        if (page.nextCursor) scanCursor = page.nextCursor;
        const event = page.events[0];
        if (event) {
          if (pending) {
            deliver(event);
          } else {
            const payloadBytes = eventPayloadBytes;
            if (payloadBytes === undefined) {
              close(new EventSubscriptionError("EVENT_GAP", context()));
              return;
            }
            if (queue.length >= normalized.bufferLimit ||
              queuedPayloadBytes + payloadBytes > MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES) {
              close(new EventSubscriptionError("SUBSCRIPTION_OVERFLOW", context()));
              return;
            }
            queue.push(Object.freeze({ event, payloadBytes }));
            queuedPayloadBytes += payloadBytes;
          }
          continue;
        }
        if (!page.end) continue;
        wakeAbort = new AbortController();
        try {
          const outcome = await Reflect.apply(waitForAdvance, wake, [Object.freeze({
            streamRef: normalized.streamRef,
            ...(scanCursor ? { after: scanCursor } : {}),
            signal: wakeAbort.signal,
          })]);
          wakeAbort = undefined;
          if (state !== "active" || generation !== pumpGeneration) return;
          const wakeValues = readClosed(outcome, ["kind"]);
          const kind = wakeValues?.get("kind");
          if (kind === "advanced") continue;
          const wakeSignalAborted = normalized.signal ? readSignalAborted(normalized.signal.raw) : false;
          if (state !== "active" || generation !== pumpGeneration) return;
          if (wakeSignalAborted === undefined) {
            close(new EventSubscriptionError("SUBSCRIPTION_INVALID"));
          } else if (kind === "cancelled" && wakeSignalAborted) {
            close(new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context()));
          } else {
            close(new EventSubscriptionError("SUBSCRIPTION_UNAVAILABLE", context()));
          }
          return;
        } catch {
          wakeAbort = undefined;
          if (state === "active" && generation === pumpGeneration) {
            const wakeSignalAborted = normalized.signal ? readSignalAborted(normalized.signal.raw) : false;
            if (state !== "active" || generation !== pumpGeneration) return;
            close(wakeSignalAborted === undefined
              ? new EventSubscriptionError("SUBSCRIPTION_INVALID")
              : wakeSignalAborted
                ? new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context())
                : new EventSubscriptionError("SUBSCRIPTION_UNAVAILABLE", context()));
          }
          return;
        }
      }
    };

    const start = (): Error | undefined => {
      const initialSignalAborted = normalized.signal ? readSignalAborted(normalized.signal.raw) : false;
      if (initialSignalAborted === undefined) return new EventSubscriptionError("SUBSCRIPTION_INVALID");
      if (initialSignalAborted) return new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context());
      if (!reserve()) return new EventSubscriptionError("SUBSCRIPTION_LIMIT_EXCEEDED", context());
      if (normalized.signal) {
        try {
          listenerAttached = true;
          Reflect.apply(normalized.signal.add, normalized.signal.raw, ["abort", onAbort, { once: true }]);
        } catch {
          detach();
          release();
          return new EventSubscriptionError("SUBSCRIPTION_INVALID");
        }
        if (isClosed()) return terminalError ?? new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context());
        const attachedSignalAborted = readSignalAborted(normalized.signal.raw);
        if (isClosed()) return terminalError ?? new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context());
        if (attachedSignalAborted === undefined) return new EventSubscriptionError("SUBSCRIPTION_INVALID");
        if (attachedSignalAborted) return new EventSubscriptionError("SUBSCRIPTION_CANCELLED", context());
      }
      state = "active";
      pumpGeneration += 1;
      void pump(pumpGeneration);
      return undefined;
    };

    const iterator: CanonicalEventSubscription = Object.freeze({
      next: (): Promise<IteratorResult<CanonicalEvent, undefined>> => {
        if (state === "closed") {
          const error = terminalError;
          terminalError = undefined;
          return error ? Promise.reject(error) : Promise.resolve(Object.freeze({ done: true, value: undefined }));
        }
        if (pending) return Promise.reject(new EventSubscriptionError("SUBSCRIPTION_CONCURRENT_NEXT"));
        if (state === "created") {
          const failure = start();
          if (failure) {
            close(failure);
            const error = terminalError;
            terminalError = undefined;
            return Promise.reject(error ?? failure);
          }
        }
        const queued = queue.shift();
        if (queued) {
          queuedPayloadBytes -= queued.payloadBytes;
          lastDeliveredCursor = queued.event.cursor;
          return Promise.resolve(Object.freeze({ done: false, value: queued.event }));
        }
        return new Promise((resolve, reject) => {
          pending = Object.freeze({ resolve, reject });
        });
      },
      return: (): Promise<IteratorResult<CanonicalEvent, undefined>> => {
        close();
        return Promise.resolve(Object.freeze({ done: true, value: undefined }));
      },
      [Symbol.asyncIterator](): CanonicalEventSubscription { return iterator; },
    });
    return iterator;
  };

  return Object.freeze({ subscribe });
}
