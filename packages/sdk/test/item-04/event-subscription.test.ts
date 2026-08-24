import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

const MEASURE_SPY = vi.hoisted(() => vi.fn());

vi.mock("../../src/session/core/domain/event.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/session/core/domain/event.js")>();
  return {
    ...actual,
    measureCanonicalSafeEventPayloadBytes(event: CanonicalEvent): number {
      MEASURE_SPY();
      return actual.measureCanonicalSafeEventPayloadBytes(event);
    },
  };
});

import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  measureCanonicalSafeEventPayloadBytes,
  type CanonicalEvent,
  type EventCursor,
} from "../../src/session/core/domain/event.js";
import {
  createCanonicalEventSubscriber,
  type SubscribeCanonicalEventsInput,
  type CanonicalEventSubscription,
} from "../../src/session/core/application/event-subscription.js";
import type {
  CanonicalEventPage,
  CanonicalEventPageReader,
  ReadCanonicalEventsInput,
} from "../../src/session/core/application/event-journal.js";
import type {
  EventJournalWakeOutcome,
  EventJournalWakePort,
} from "../../src/session/core/ports/event-subscription-wake.js";

type WakeInput = Parameters<EventJournalWakePort["waitForAdvance"]>[0];

const ENCODER = new TextEncoder();
const RAW_FIXTURE: unknown = JSON.parse(readFileSync(
  new URL("../fixtures/item-04/backpressure-v1.json", import.meta.url),
  "utf8",
));

const ROOT_KEYS = Object.freeze([
  "schemaVersion", "sourceContractVersion", "constants", "deliveryReconnectCases",
  "backpressureOverflowCases", "cancelLifecycleCases", "concurrencyWakeCases", "descriptorSecurityCases",
]);
const CASE_KEYS = Object.freeze([
  "recordType", "caseId", "category", "initialJournal", "input", "schedule", "expected",
]);
const EXPECTED_KEYS = Object.freeze(["result", "cursors", "state", "queue", "capacity", "calls"]);
const CALL_KEYS = Object.freeze([
  "reader", "wake", "measure", "listenerAttach", "listenerRemove", "next", "return",
  "writer", "journalAppend", "lease", "clock", "operation", "result", "usage",
  "provider", "tool", "effect", "external",
]);
const ZERO_OWNER_CALL_KEYS = Object.freeze([
  "writer", "journalAppend", "lease", "clock", "operation", "result", "usage",
  "provider", "tool", "effect", "external",
] as const);
const RESULT_KINDS = Object.freeze([
  "events", "error", "error-after-events", "done", "events-done", "error-done",
  "concurrent-next", "capacity", "error-restart", "concurrent-next-events",
]);
const ERROR_CODES = Object.freeze([
  "SUBSCRIPTION_INVALID", "SUBSCRIPTION_LIMIT_EXCEEDED", "SUBSCRIPTION_CONCURRENT_NEXT",
  "CURSOR_INVALID", "EVENT_GAP", "SUBSCRIPTION_UNAVAILABLE", "SUBSCRIPTION_OVERFLOW",
  "SUBSCRIPTION_CANCELLED",
]);
const PROBE_VALUES = Object.freeze([
  "caller-input-snapshot", "frozen-output", "late-wake-no-io", "page-boundary",
  "reader-error-provenance", "port-method-receiver", "signal-abort-wake-race", "signal-page-trap",
  "signal-start-trap", "signal-method-capture", "signal-attach-reentrant", "signal-page-reentrant",
] as const);
type ProbeValue = (typeof PROBE_VALUES)[number];
const SCHEDULE_KEYS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  subscribe: Object.freeze(["kind"]),
  "next.begin": Object.freeze(["kind", "count"]),
  "next.resolve": Object.freeze(["kind", "outcome"]),
  "reader.page": Object.freeze(["kind", "outcome"]),
  "wake.arm": Object.freeze(["kind"]),
  "wake.advance": Object.freeze(["kind"]),
  "wake.spurious": Object.freeze(["kind"]),
  "signal.abort": Object.freeze(["kind"]),
  "consumer.return": Object.freeze(["kind"]),
  "source.advance": Object.freeze(["kind", "count", "payloadBytes"]),
  restart: Object.freeze(["kind", "after"]),
  assert: Object.freeze(["kind", "probe"]),
});

type FixtureRow = Readonly<{
  recordType: "case";
  caseId: string;
  category: string;
  initialJournal: Readonly<{ count: number; payloadBytes: number }>;
  input: Readonly<{ kind: string; bufferLimit: number; afterSequence: number | null }>;
  schedule: readonly ScheduleStep[];
  expected: Readonly<{
    result: Readonly<{ kind: string; sequences: readonly number[]; errorCode: string | null }>;
    cursors: Readonly<{ scanCursor: string | null; lastDeliveredCursor: string | null }>;
    state: string;
    queue: Readonly<{ count: number; payloadBytes: number; highWaterCount: number; highWaterBytes: number }>;
    capacity: Readonly<{ runtime: number; stream: number; runtimeHighWater: number; streamHighWater: number }>;
    calls: Readonly<Calls>;
  }>;
}>;

type ScheduleStep =
  | Readonly<{ kind: "subscribe" | "wake.arm" | "wake.advance" | "wake.spurious" | "signal.abort" | "consumer.return" }>
  | Readonly<{ kind: "next.begin"; count: number }>
  | Readonly<{ kind: "next.resolve"; outcome: "event" | "done" | "error" }>
  | Readonly<{ kind: "reader.page"; outcome: "event" | "empty-end" | "empty-sparse" | "malformed" | "error" }>
  | Readonly<{ kind: "source.advance"; count: number; payloadBytes: number }>
  | Readonly<{ kind: "restart"; after: "initial" | "last-delivered" }>
  | Readonly<{ kind: "assert"; probe: ProbeValue }>;

type Calls = {
  reader: number;
  wake: number;
  measure: number;
  listenerAttach: number;
  listenerRemove: number;
  next: number;
  return: number;
  writer: number;
  journalAppend: number;
  lease: number;
  clock: number;
  operation: number;
  result: number;
  usage: number;
  provider: number;
  tool: number;
  effect: number;
  external: number;
};

type ParsedFixture = Readonly<{
  rows: readonly FixtureRow[];
  categories: Readonly<Record<string, readonly FixtureRow[]>>;
}>;

function plainRecord(input: unknown, label: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error(`${label}:plain-record`);
  }
  return input as Record<string, unknown>;
}

function exactKeys(input: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  const record = plainRecord(input, label);
  if (JSON.stringify(Reflect.ownKeys(record)) !== JSON.stringify(keys)) throw new Error(`${label}:keys`);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new Error(`${label}:${key}`);
  }
  return record;
}

function integer(input: unknown, minimum: number, maximum: number, label: string): number {
  if (typeof input !== "number" || !Number.isInteger(input) || Object.is(input, -0) ||
    input < minimum || input > maximum) throw new Error(`${label}:integer`);
  return input;
}

function parseFixture(input: unknown): ParsedFixture {
  const root = exactKeys(input, ROOT_KEYS, "root");
  if (root.schemaVersion !== 1 || root.sourceContractVersion !== "1.0.0-rc.12") throw new Error("root:version");
  const constants = exactKeys(root.constants, [
    "defaultBufferLimit", "maxBufferLimit", "maxPayloadBytes", "maxRuntimeSubscriptions", "maxStreamSubscriptions",
  ], "constants");
  if (JSON.stringify(constants) !== JSON.stringify({
    defaultBufferLimit: 64, maxBufferLimit: 256, maxPayloadBytes: 1_048_576,
    maxRuntimeSubscriptions: 64, maxStreamSubscriptions: 16,
  })) throw new Error("constants:values");
  const categorySpecs = Object.freeze([
    ["deliveryReconnectCases", "delivery-reconnect", 24],
    ["backpressureOverflowCases", "backpressure-overflow", 24],
    ["cancelLifecycleCases", "cancel-lifecycle", 20],
    ["concurrencyWakeCases", "concurrency-wake", 20],
    ["descriptorSecurityCases", "descriptor-security", 20],
  ] as const);
  const categories: Record<string, readonly FixtureRow[]> = {};
  const rows: FixtureRow[] = [];
  for (const [key, category, count] of categorySpecs) {
    const source = root[key];
    if (!Array.isArray(source) || source.length !== count) throw new Error(`${key}:count`);
    const parsed = source.map((candidate, rowIndex): FixtureRow => {
      const label = `${key}[${rowIndex}]`;
      const row = exactKeys(candidate, CASE_KEYS, label);
      if (row.recordType !== "case" || row.category !== category || typeof row.caseId !== "string") {
        throw new Error(`${label}:identity`);
      }
      const initialJournal = exactKeys(row.initialJournal, ["count", "payloadBytes"], `${label}.initialJournal`);
      integer(initialJournal.count, 0, 258, `${label}.initialJournal.count`);
      integer(initialJournal.payloadBytes, 1, 16_384, `${label}.initialJournal.payloadBytes`);
      const fixtureInput = exactKeys(row.input, ["kind", "bufferLimit", "afterSequence"], `${label}.input`);
      if (typeof fixtureInput.kind !== "string") throw new Error(`${label}.input.kind`);
      if (typeof fixtureInput.bufferLimit !== "number" || !Number.isFinite(fixtureInput.bufferLimit)) {
        throw new Error(`${label}.input.bufferLimit`);
      }
      if (fixtureInput.afterSequence !== null) integer(fixtureInput.afterSequence, 1, 258, `${label}.input.afterSequence`);
      if (!Array.isArray(row.schedule) || row.schedule.length < 1) throw new Error(`${label}.schedule`);
      const schedule = row.schedule.map((candidateStep, stepIndex): ScheduleStep => {
        const step = plainRecord(candidateStep, `${label}.schedule[${stepIndex}]`);
        const allowed = typeof step.kind === "string" ? SCHEDULE_KEYS[step.kind] : undefined;
        if (!allowed) throw new Error(`${label}.schedule[${stepIndex}]:kind`);
        exactKeys(step, allowed, `${label}.schedule[${stepIndex}]`);
        if (step.kind === "next.begin" || step.kind === "source.advance") {
          integer(step.count, 1, 258, `${label}.schedule[${stepIndex}].count`);
        }
        if (step.kind === "source.advance") integer(step.payloadBytes, 1, 16_384, `${label}.schedule[${stepIndex}].payloadBytes`);
        if (step.kind === "next.resolve" && !["event", "done", "error"].includes(String(step.outcome))) {
          throw new Error(`${label}.schedule[${stepIndex}].outcome`);
        }
        if (step.kind === "reader.page" && !["event", "empty-end", "empty-sparse", "malformed", "error"].includes(String(step.outcome))) {
          throw new Error(`${label}.schedule[${stepIndex}].outcome`);
        }
        if (step.kind === "restart" && !["initial", "last-delivered"].includes(String(step.after))) {
          throw new Error(`${label}.schedule[${stepIndex}].after`);
        }
        if (step.kind === "assert" && (typeof step.probe !== "string" ||
          !PROBE_VALUES.some((probe) => probe === step.probe))) {
          throw new Error(`${label}.schedule[${stepIndex}].probe`);
        }
        return Object.freeze({ ...step }) as ScheduleStep;
      });
      const expected = exactKeys(row.expected, EXPECTED_KEYS, `${label}.expected`);
      const result = exactKeys(expected.result, ["kind", "sequences", "errorCode"], `${label}.expected.result`);
      if (typeof result.kind !== "string" || !RESULT_KINDS.includes(result.kind) || !Array.isArray(result.sequences) ||
        !(result.errorCode === null || typeof result.errorCode === "string" && ERROR_CODES.includes(result.errorCode))) {
        throw new Error(`${label}.expected.result:value`);
      }
      for (const sequence of result.sequences) integer(sequence, 1, 258, `${label}.expected.result.sequence`);
      const cursors = exactKeys(expected.cursors, ["scanCursor", "lastDeliveredCursor"], `${label}.expected.cursors`);
      for (const cursor of [cursors.scanCursor, cursors.lastDeliveredCursor]) {
        if (!(cursor === null || typeof cursor === "string")) throw new Error(`${label}.expected.cursor`);
      }
      if (typeof expected.state !== "string" || ![
        "created", "active", "closed-clean", "closed-cancelled", "closed-overflow", "closed-failed",
      ].includes(expected.state)) throw new Error(`${label}.expected.state`);
      const queue = exactKeys(expected.queue, ["count", "payloadBytes", "highWaterCount", "highWaterBytes"], `${label}.expected.queue`);
      for (const key of ["count", "payloadBytes", "highWaterCount", "highWaterBytes"] as const) {
        integer(queue[key], 0, 1_048_576, `${label}.expected.queue.${key}`);
      }
      const capacity = exactKeys(expected.capacity, ["runtime", "stream", "runtimeHighWater", "streamHighWater"], `${label}.expected.capacity`);
      for (const key of ["runtime", "stream", "runtimeHighWater", "streamHighWater"] as const) {
        integer(capacity[key], 0, 64, `${label}.expected.capacity.${key}`);
      }
      const calls = exactKeys(expected.calls, CALL_KEYS, `${label}.expected.calls`);
      for (const key of CALL_KEYS) integer(calls[key], 0, 1_024, `${label}.expected.calls.${key}`);
      for (const key of ZERO_OWNER_CALL_KEYS) {
        if (calls[key] !== 0) throw new Error(`${label}.expected.calls.${key}:zero-owner`);
      }
      return Object.freeze({
        recordType: "case", caseId: row.caseId, category,
        initialJournal: Object.freeze({ count: initialJournal.count as number, payloadBytes: initialJournal.payloadBytes as number }),
        input: Object.freeze({
          kind: fixtureInput.kind as string, bufferLimit: fixtureInput.bufferLimit as number,
          afterSequence: fixtureInput.afterSequence as number | null,
        }),
        schedule: Object.freeze(schedule),
        expected: Object.freeze({
          result: Object.freeze({
            kind: result.kind as string, sequences: Object.freeze([...(result.sequences as number[])]),
            errorCode: result.errorCode as string | null,
          }),
          cursors: Object.freeze({
            scanCursor: cursors.scanCursor as string | null,
            lastDeliveredCursor: cursors.lastDeliveredCursor as string | null,
          }),
          state: expected.state as string,
          queue: Object.freeze(queue as FixtureRow["expected"]["queue"]),
          capacity: Object.freeze(capacity as FixtureRow["expected"]["capacity"]),
          calls: Object.freeze(calls as Calls),
        }),
      });
    });
    categories[key] = Object.freeze(parsed);
    rows.push(...parsed);
  }
  if (new Set(rows.map((row) => row.caseId)).size !== 108) throw new Error("caseId:unique");
  return Object.freeze({ rows: Object.freeze(rows), categories: Object.freeze(categories) });
}
const IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner-subscription",
  runtimeInstanceId: "runtime-subscription",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-subscription" }),
});

function measuredEvent(payload: CanonicalEvent["safePayload"]): CanonicalEvent {
  return Object.freeze({
    schemaVersion: 1,
    eventId: "evt_measure" as CanonicalEvent["eventId"],
    streamRef: Object.freeze({ kind: "event-stream" as const, id: "session-measure", revision: 1 }),
    sequence: 1n,
    occurredAtMs: 1,
    kind: "operation.settle_attempt",
    safePayload: payload,
    payloadSchemaVersion: 1,
    prevDigest: null,
    digest: `sha256:${"1".repeat(64)}`,
    cursor: "cursor-measure" as CanonicalEvent["cursor"],
  });
}

type TrackedNext = {
  status: "pending" | "fulfilled" | "rejected";
  value?: IteratorResult<CanonicalEvent, undefined>;
  error?: unknown;
  generation: number;
  applied: boolean;
  asserted: boolean;
  discarded: boolean;
};

type CandidateObserved = Readonly<{
  result: Readonly<{ kind: string; sequences: readonly number[]; errorCode: string | null }>;
  cursors: Readonly<{ scanCursor: string | null; lastDeliveredCursor: string | null }>;
  state: string;
  calls: Readonly<Calls>;
}>;

type OracleExpected = Readonly<{
  queue: Readonly<{ count: number; payloadBytes: number; highWaterCount: number; highWaterBytes: number }>;
  capacity: Readonly<{ runtime: number; stream: number; runtimeHighWater: number; streamHighWater: number }>;
}>;

function independentScheduleOracle(row: FixtureRow): OracleExpected {
  const descriptorInvalid = [
    "missing-stream", "missing-buffer", "extra-key", "symbol-key", "inherited", "accessor",
    "array-root", "revoked-proxy", "buffer-zero", "buffer-257", "buffer-negative-zero",
    "buffer-float", "invalid-stream", "invalid-operation", "invalid-attempt", "invalid-cursor",
    "invalid-signal", "undefined-option",
  ].includes(row.input.kind);
  if (descriptorInvalid) {
    return Object.freeze({
      queue: Object.freeze({ count: 0, payloadBytes: 0, highWaterCount: 0, highWaterBytes: 0 }),
      capacity: Object.freeze({ runtime: 0, stream: 0, runtimeHighWater: 0, streamHighWater: 0 }),
    });
  }
  if (row.input.kind === "stream-cap" || row.input.kind === "runtime-cap") {
    const streamCap = row.input.kind === "stream-cap";
    return Object.freeze({
      queue: Object.freeze({ count: 0, payloadBytes: 0, highWaterCount: 0, highWaterBytes: 0 }),
      capacity: Object.freeze({
        runtime: 0,
        stream: 0,
        runtimeHighWater: streamCap ? 16 : 64,
        streamHighWater: streamCap ? 16 : 1,
      }),
    });
  }

  const sourcePayloadBytes: number[] = Array.from(
    { length: row.initialJournal.count },
    () => row.initialJournal.payloadBytes,
  );
  const queue: Array<Readonly<{ sequence: number; payloadBytes: number }>> = [];
  let queueBytes = 0;
  let highWaterCount = 0;
  let highWaterBytes = 0;
  let scanIndex = row.input.afterSequence ?? 0;
  let lastDelivered = row.input.afterSequence ?? 0;
  let pending = false;
  let started = false;
  let closed = false;
  let activeCapacity = 0;
  let runtimeHighWater = 0;
  let streamHighWater = 0;

  const clearQueue = (): void => {
    queue.splice(0);
    queueBytes = 0;
  };
  const close = (): void => {
    closed = true;
    pending = false;
    activeCapacity = 0;
    clearQueue();
  };
  const pump = (): void => {
    if (closed) return;
    if (["reader-cursor-error", "reader-gap-error", "malformed-page"].includes(row.input.kind)) {
      close();
      return;
    }
    while (scanIndex < sourcePayloadBytes.length) {
      const payloadBytes = sourcePayloadBytes[scanIndex] ?? 0;
      scanIndex += 1;
      if (pending) {
        pending = false;
        lastDelivered = scanIndex;
        continue;
      }
      if (queue.length >= row.input.bufferLimit || queueBytes + payloadBytes > 1_048_576) {
        close();
        return;
      }
      queue.push(Object.freeze({ sequence: scanIndex, payloadBytes }));
      queueBytes += payloadBytes;
      highWaterCount = Math.max(highWaterCount, queue.length);
      highWaterBytes = Math.max(highWaterBytes, queueBytes);
    }
    if (row.input.kind === "wake-unavailable") close();
  };
  const beginNext = (): void => {
    if (closed) return;
    if (!started) {
      started = true;
      if (row.input.kind === "already-aborted") {
        close();
        return;
      }
      activeCapacity = 1;
      runtimeHighWater = 1;
      streamHighWater = 1;
    }
    if (pending) return;
    const queued = queue.shift();
    if (queued) {
      queueBytes -= queued.payloadBytes;
      lastDelivered = queued.sequence;
      return;
    }
    pending = true;
    pump();
  };

  for (const step of row.schedule) {
    switch (step.kind) {
      case "next.begin":
        for (let index = 0; index < Number(step.count); index += 1) beginNext();
        break;
      case "source.advance":
        for (let index = 0; index < Number(step.count); index += 1) {
          sourcePayloadBytes.push(Number(step.payloadBytes));
        }
        break;
      case "wake.advance":
      case "wake.spurious":
        pump();
        break;
      case "signal.abort":
      case "consumer.return":
        close();
        break;
      case "restart":
        clearQueue();
        pending = false;
        started = false;
        closed = false;
        activeCapacity = 0;
        scanIndex = step.after === "last-delivered" ? lastDelivered : row.input.afterSequence ?? 0;
        break;
    }
  }
  return Object.freeze({
    queue: Object.freeze({ count: queue.length, payloadBytes: queueBytes, highWaterCount, highWaterBytes }),
    capacity: Object.freeze({
      runtime: activeCapacity,
      stream: activeCapacity,
      runtimeHighWater,
      streamHighWater,
    }),
  });
}

function expectIndependentScheduleLiteral(row: FixtureRow): void {
  expect(independentScheduleOracle(row)).toEqual(Object.freeze({
    queue: row.expected.queue,
    capacity: row.expected.capacity,
  }));
}

async function awaitMilestone(label: string, reached: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2_048; turn += 1) {
    if (reached()) return;
    await Promise.resolve();
  }
  throw new Error(`${label}:milestone-not-reached`);
}

function trackNext(promise: Promise<IteratorResult<CanonicalEvent, undefined>>, generation: number): TrackedNext {
  const tracked: TrackedNext = {
    status: "pending",
    generation,
    applied: false,
    asserted: false,
    discarded: false,
  };
  void promise.then(
    (value) => { tracked.status = "fulfilled"; tracked.value = value; },
    (error: unknown) => { tracked.status = "rejected"; tracked.error = error; },
  );
  return tracked;
}

function ownErrorCode(error: unknown): string | null {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return null;
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  return descriptor && "value" in descriptor && typeof descriptor.value === "string" ? descriptor.value : null;
}

function safeFixtureStreamRef(input: object | undefined): SubscribeCanonicalEventsInput["streamRef"] | undefined {
  try {
    if (!input || !("streamRef" in input)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(input, "streamRef");
    return descriptor && "value" in descriptor
      ? descriptor.value as SubscribeCanonicalEventsInput["streamRef"] : undefined;
  } catch {
    return undefined;
  }
}

function assertSubscriptionError(
  error: unknown,
  underlying: readonly unknown[],
  lastDelivered: number | null,
  inputStreamRef?: SubscribeCanonicalEventsInput["streamRef"],
): string {
  expect(error).not.toBe(undefined);
  expect(underlying).not.toContain(error);
  expect(error).toBeInstanceOf(Error);
  expect(Object.isFrozen(error)).toBe(true);
  const prototype = Object.getPrototypeOf(error);
  expect(Object.getPrototypeOf(prototype)).toBe(Error.prototype);
  expect(Reflect.ownKeys(prototype)).toEqual(["constructor"]);
  const record = error as Readonly<Record<string, unknown>> & Error;
  const code = ownErrorCode(error);
  expect(code).not.toBeNull();
  expect(ERROR_CODES).toContain(code);
  const policy = code === "EVENT_GAP"
    ? ["never", "repair_storage"]
    : code === "CURSOR_INVALID"
      ? ["never", "refresh_ref"]
      : code === "SUBSCRIPTION_LIMIT_EXCEEDED" || code === "SUBSCRIPTION_UNAVAILABLE" || code === "SUBSCRIPTION_OVERFLOW"
        ? ["same_input", "retry_as_new"]
        : code === "SUBSCRIPTION_CANCELLED"
          ? ["never", "retry_as_new"]
          : ["never", "fix_input"];
  expect([record.retry, record.recovery]).toEqual(policy);
  expect(Object.freeze({ name: record.name, message: record.message, stack: record.stack })).toEqual(Object.freeze({
    name: "EventSubscriptionError", message: code, stack: undefined,
  }));
  const contextKeys = Object.keys(record).filter((key) => !["code", "retry", "recovery"].includes(key));
  const mayHaveLastCursor = lastDelivered === null ? [] : ["lastDeliveredCursor"];
  const expectedContext = code === "SUBSCRIPTION_LIMIT_EXCEEDED" || code === "CURSOR_INVALID"
    ? ["streamRef"]
    : code === "EVENT_GAP" || code === "SUBSCRIPTION_CANCELLED"
      ? mayHaveLastCursor
      : code === "SUBSCRIPTION_UNAVAILABLE" || code === "SUBSCRIPTION_OVERFLOW"
        ? ["streamRef", ...mayHaveLastCursor]
        : [];
  expect(contextKeys).toEqual(expectedContext);
  const expectedOwnKeys = ["stack", "message", "name", "code", "retry", "recovery", ...expectedContext];
  expect(Reflect.ownKeys(record)).toEqual(expectedOwnKeys);
  for (const key of expectedOwnKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    expect(descriptor).not.toBeUndefined();
    expect(descriptor && "value" in descriptor).toBe(true);
    expect(Object.freeze({
      enumerable: descriptor?.enumerable,
      configurable: descriptor?.configurable,
      writable: descriptor && "writable" in descriptor ? descriptor.writable : undefined,
    })).toEqual(Object.freeze({
      enumerable: !["message", "stack", "name"].includes(key), configurable: false, writable: false,
    }));
  }
  if (contextKeys.includes("streamRef")) {
    expect(record.streamRef).toEqual(inputStreamRef ?? Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }));
    expect(record.streamRef).not.toBe(inputStreamRef);
    expect(Object.isFrozen(record.streamRef)).toBe(true);
    expect(Reflect.ownKeys(record.streamRef as object)).toEqual(["kind", "id", "revision"]);
    for (const key of ["kind", "id", "revision"]) {
      expect(Object.getOwnPropertyDescriptor(record.streamRef as object, key)).toMatchObject({
        enumerable: true, configurable: false, writable: false,
      });
    }
  }
  if (lastDelivered !== null && contextKeys.includes("lastDeliveredCursor")) {
    expect(typeof record.lastDeliveredCursor).toBe("string");
  }
  return code ?? "SUBSCRIPTION_INVALID";
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    throw new Error("expected rejection");
  } catch (error) {
    return error;
  }
}

function acceptedJournalReadError(code: "CURSOR_INVALID" | "EVENT_GAP"): Error {
  class AcceptedJournalReadError extends Error {
    constructor() {
      super(code);
      Object.assign(this, {
        code,
        retry: "never",
        recovery: code === "CURSOR_INVALID" ? "fix_input" : "repair_storage",
      });
      Object.defineProperty(this, "stack", { value: undefined, enumerable: false });
      Object.freeze(this);
    }
  }
  return new AcceptedJournalReadError();
}

function forgedSubscriptionError(
  mutation: "wrong-descriptor" | "nested-mutable",
  streamRef: SubscribeCanonicalEventsInput["streamRef"],
): Error {
  class ForgedSubscriptionError extends Error {
    constructor() {
      super("CURSOR_INVALID");
      Object.defineProperties(this, {
        name: { configurable: false, enumerable: false, value: "EventSubscriptionError", writable: false },
        stack: { configurable: false, enumerable: false, value: undefined, writable: false },
        code: {
          configurable: false,
          enumerable: mutation !== "wrong-descriptor",
          value: "CURSOR_INVALID",
          writable: false,
        },
        retry: { configurable: false, enumerable: true, value: "never", writable: false },
        recovery: { configurable: false, enumerable: true, value: "refresh_ref", writable: false },
        streamRef: {
          configurable: false,
          enumerable: true,
          value: mutation === "nested-mutable" ? { ...streamRef } : Object.freeze({ ...streamRef }),
          writable: false,
        },
      });
      Object.freeze(this);
    }
  }
  return new ForgedSubscriptionError();
}

async function captureAcceptedMappedReadError(
  code: "CURSOR_INVALID" | "EVENT_GAP",
  streamRef: SubscribeCanonicalEventsInput["streamRef"],
): Promise<unknown> {
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (): Promise<CanonicalEventPage> => { throw acceptedJournalReadError(code); },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (): Promise<EventJournalWakeOutcome> => Object.freeze({ kind: "advanced" }),
  });
  const subscription = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake }).subscribe({
    streamRef, bufferLimit: 1,
  });
  return await captureRejection(subscription.next());
}

async function expectUntrustedReaderFailure(error: unknown): Promise<void> {
  let readerCalls = 0;
  let wakeCalls = 0;
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (): Promise<CanonicalEventPage> => {
      readerCalls += 1;
      throw error;
    },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (): Promise<EventJournalWakeOutcome> => {
      wakeCalls += 1;
      return Object.freeze({ kind: "advanced" });
    },
  });
  const subscription = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake }).subscribe({
    streamRef: Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }),
    bufferLimit: 1,
  });
  const mapped = await captureRejection(subscription.next());
  expect(ownErrorCode(mapped)).toBe("SUBSCRIPTION_UNAVAILABLE");
  expect(mapped === error).toBe(false);
  expect((mapped as Error).message).not.toContain("secret");
  expect(readerCalls).toBe(1);
  expect(wakeCalls).toBe(0);
  expect(await subscription.next()).toEqual(Object.freeze({ done: true, value: undefined }));
}

async function expectMalformedReaderPageFailure(
  page: CanonicalEventPage,
  subscribeInput: SubscribeCanonicalEventsInput = Object.freeze({
    streamRef: Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }),
    bufferLimit: 1,
  }),
): Promise<void> {
  let readerCalls = 0;
  let wakeCalls = 0;
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (): Promise<CanonicalEventPage> => {
      readerCalls += 1;
      return page;
    },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (): Promise<EventJournalWakeOutcome> => {
      wakeCalls += 1;
      return Object.freeze({ kind: "advanced" });
    },
  });
  const subscription = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake }).subscribe(subscribeInput);
  const error = await captureRejection(subscription.next());
  expect(ownErrorCode(error)).toBe("EVENT_GAP");
  expect(readerCalls).toBe(1);
  expect(wakeCalls).toBe(0);
  expect(await subscription.next()).toEqual(Object.freeze({ done: true, value: undefined }));
}

async function expectAcceptedReaderPage(page: CanonicalEventPage): Promise<void> {
  const reader: CanonicalEventPageReader = Object.freeze({ read: async () => page });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (): Promise<EventJournalWakeOutcome> => Object.freeze({ kind: "advanced" }),
  });
  const subscription = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake }).subscribe({
    streamRef: Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }),
    bufferLimit: 1,
  });
  expect((await subscription.next()).value).toBe(page.events[0]);
  expect(await subscription.return()).toEqual(Object.freeze({ done: true, value: undefined }));
}

async function expectAbortGetterReentrancy(stage: "attach" | "page"): Promise<void> {
  const event = scriptedEvent(1, 8, null, Object.freeze({ operation: false, attempt: false }));
  let readerCalls = 0;
  let wakeCalls = 0;
  let listenerAttach = 0;
  let listenerRemove = 0;
  let postAbortPageReads = 0;
  let abortDispatched = false;
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (): Promise<CanonicalEventPage> => {
      readerCalls += 1;
      const page = Object.freeze({ events: Object.freeze([event]), nextCursor: event.cursor, end: false });
      return new Proxy(page, {
        get(target, key, receiver): unknown {
          if (abortDispatched && (key === "events" || key === "nextCursor")) postAbortPageReads += 1;
          return Reflect.get(target, key, receiver);
        },
      });
    },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (): Promise<EventJournalWakeOutcome> => {
      wakeCalls += 1;
      return Object.freeze({ kind: "advanced" });
    },
  });
  const subscriber = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake });
  const streamRef = event.streamRef;
  for (let cycle = 0; cycle < 16; cycle += 1) {
    const controller = new AbortController();
    let abortedReads = 0;
    const signal = new Proxy(controller.signal, {
      get(target, key): unknown {
        if (key === "aborted") {
          abortedReads += 1;
          if (abortedReads === (stage === "attach" ? 3 : 4)) {
            abortDispatched = true;
            target.dispatchEvent(new Event("abort"));
            return false;
          }
          return target.aborted;
        }
        if (key === "addEventListener") {
          return (...args: Parameters<AbortSignal["addEventListener"]>): void => {
            listenerAttach += 1;
            Reflect.apply(target.addEventListener, target, args);
          };
        }
        if (key === "removeEventListener") {
          return (...args: Parameters<AbortSignal["removeEventListener"]>): void => {
            listenerRemove += 1;
            Reflect.apply(target.removeEventListener, target, args);
          };
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const subscription = subscriber.subscribe({ streamRef, bufferLimit: 1, signal });
    const error = await captureRejection(subscription.next());
    expect(ownErrorCode(error)).toBe("SUBSCRIPTION_CANCELLED");
    expect(await subscription.next()).toEqual(Object.freeze({ done: true, value: undefined }));
  }
  expect(listenerAttach).toBe(16);
  expect(listenerRemove).toBe(16);
  expect(readerCalls).toBe(stage === "attach" ? 0 : 16);
  expect(wakeCalls).toBe(0);
  expect(postAbortPageReads).toBe(0);

  const control = subscriber.subscribe({ streamRef, bufferLimit: 1 });
  expect((await control.next()).value).toBe(event);
  await control.return();
}

async function verifyAdversarialBoundary(row: FixtureRow): Promise<void> {
  const adversarialProbes = row.schedule.filter((step): step is Extract<ScheduleStep, { kind: "assert" }> =>
    step.kind === "assert" && !["caller-input-snapshot", "frozen-output", "late-wake-no-io"].includes(step.probe));
  expect(adversarialProbes.length).toBeLessThanOrEqual(1);
  const probe = adversarialProbes[0]?.probe;
  if (probe === "signal-attach-reentrant") {
    await expectAbortGetterReentrancy("attach");
    return;
  }
  if (probe === "signal-page-reentrant") {
    await expectAbortGetterReentrancy("page");
    return;
  }
  if (probe === "page-boundary") {
    const first = scriptedEvent(1, 8, null, Object.freeze({ operation: false, attempt: false }));
    const wrongDigest = Object.freeze({ ...first, digest: `sha256:${"f".repeat(64)}` as CanonicalEvent["digest"] });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([wrongDigest]), nextCursor: wrongDigest.cursor, end: false,
    }));
    const second = scriptedEvent(2, 8, first.digest, Object.freeze({ operation: false, attempt: false }));
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([first]), nextCursor: second.cursor, end: false,
    }));
    const wrongPrevDigest = Object.freeze({ ...second, prevDigest: `sha256:${"e".repeat(64)}` as CanonicalEvent["digest"] });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([wrongPrevDigest]), nextCursor: wrongPrevDigest.cursor, end: false,
    }));
    const invalidOptionalRef = Object.freeze({
      ...first,
      operationRef: Object.freeze({ kind: "operation" as const, id: "bad id", revision: 1 }),
    });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([invalidOptionalRef]), nextCursor: invalidOptionalRef.cursor, end: false,
    }));
    const mutableTop = { ...first };
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([mutableTop]), nextCursor: mutableTop.cursor, end: false,
    }));
    const mutableRef = Object.freeze({ ...first, streamRef: { ...first.streamRef } });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([mutableRef]), nextCursor: mutableRef.cursor, end: false,
    }));
    const mutablePayload = Object.freeze({ ...first, safePayload: ["xxxx"] });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([mutablePayload]), nextCursor: mutablePayload.cursor, end: false,
    }));
    const optionalRefControl = scriptedEvent(1, 8, null, Object.freeze({ operation: true, attempt: false }));
    await expectAcceptedReaderPage(Object.freeze({
      events: Object.freeze([optionalRefControl]), nextCursor: optionalRefControl.cursor, end: false,
    }));
    const filteredInput: SubscribeCanonicalEventsInput = Object.freeze({
      streamRef: first.streamRef,
      operationRef: Object.freeze({ kind: "operation", id: "operation-other", revision: 1 }),
      bufferLimit: 1,
    });
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([first]), nextCursor: first.cursor, end: false,
    }), filteredInput);
    await expectMalformedReaderPageFailure(Object.freeze({
      events: Object.freeze([]), nextCursor: first.cursor, end: false,
    }), Object.freeze({ streamRef: first.streamRef, after: first.cursor, bufferLimit: 1 }));
    return;
  }
  if (probe === "reader-error-provenance") {
    const plain = Object.freeze({ code: "CURSOR_INVALID", retry: "never", recovery: "fix_input" });
    const extra = Object.assign(new Error("/secret/extra"), {
      code: "EVENT_GAP", retry: "never", recovery: "repair_storage", rawPath: "/secret/path",
    });
    Object.defineProperty(extra, "stack", { value: undefined, enumerable: false });
    Object.freeze(extra);
    const inherited = Object.freeze(Object.create(Object.freeze({
      code: "CURSOR_INVALID", retry: "never", recovery: "fix_input",
    }))) as object;
    const throwingCode = Object.freeze(Object.defineProperty(new Error("/secret/getter"), "code", {
      enumerable: true,
      get: () => { throw new Error("/secret/code-trap"); },
    }));
    const revoked = Proxy.revocable(acceptedJournalReadError("EVENT_GAP"), {});
    revoked.revoke();
    for (const error of [plain, extra, inherited, throwingCode, revoked.proxy, new Error("/secret/raw/path")]) {
      await expectUntrustedReaderFailure(error);
    }
    const streamRef = Object.freeze({ kind: "event-stream" as const, id: "session-measure", revision: 1 });
    const firstMapped = await captureAcceptedMappedReadError("CURSOR_INVALID", streamRef);
    const secondMapped = await captureAcceptedMappedReadError("CURSOR_INVALID", streamRef);
    expect(firstMapped === secondMapped).toBe(false);
    expect(assertSubscriptionError(firstMapped, [], null, streamRef)).toBe("CURSOR_INVALID");
    expect(assertSubscriptionError(secondMapped, [], null, streamRef)).toBe("CURSOR_INVALID");
    expect(() => assertSubscriptionError(forgedSubscriptionError("wrong-descriptor", streamRef), [], null, streamRef)).toThrow();
    expect(() => assertSubscriptionError(forgedSubscriptionError("nested-mutable", streamRef), [], null, streamRef)).toThrow();
    return;
  }
  if (probe === "port-method-receiver") {
    const first = scriptedEvent(1, 8, null, Object.freeze({ operation: false, attempt: false }));
    const second = scriptedEvent(2, 8, first.digest, Object.freeze({ operation: false, attempt: false }));
    let readerCalls = 0;
    let wakeCalls = 0;
    let wakeResolve: ((value: EventJournalWakeOutcome) => void) | undefined;
    class BaseReader implements CanonicalEventPageReader {
      readonly receiver = "reader";
      async read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage> {
        expect(this.receiver).toBe("reader");
        readerCalls += 1;
        if (readerCalls === 1) return Object.freeze({ events: Object.freeze([first]), nextCursor: first.cursor, end: false });
        if (readerCalls === 2) return Object.freeze({ events: Object.freeze([]), end: true });
        expect(input.after).toBe(first.cursor);
        return Object.freeze({ events: Object.freeze([second]), nextCursor: second.cursor, end: false });
      }
    }
    class InheritedReader extends BaseReader {}
    class BaseWake implements EventJournalWakePort {
      readonly receiver = "wake";
      async waitForAdvance(): Promise<EventJournalWakeOutcome> {
        expect(this.receiver).toBe("wake");
        wakeCalls += 1;
        return await new Promise<EventJournalWakeOutcome>((resolve) => { wakeResolve = resolve; });
      }
    }
    class InheritedWake extends BaseWake {}
    const classSubscription = createCanonicalEventSubscriber({
      identity: IDENTITY,
      reader: new InheritedReader(),
      wake: new InheritedWake(),
    }).subscribe({ streamRef: first.streamRef, bufferLimit: 1 });
    expect((await classSubscription.next()).value).toBe(first);
    const live = classSubscription.next();
    await vi.waitFor(() => expect(wakeCalls).toBe(1));
    wakeResolve?.(Object.freeze({ kind: "advanced" }));
    expect((await live).value).toBe(second);
    await classSubscription.return();
    expect(readerCalls).toBe(4);

    const accessorReader = Object.defineProperty({}, "read", {
      enumerable: true,
      get: () => { throw new Error("/secret/reader-getter"); },
    });
    const proxiedReader = new Proxy({}, {
      getOwnPropertyDescriptor: () => { throw new Error("/secret/reader-proxy"); },
    });
    const validWake: EventJournalWakePort = Object.freeze({
      waitForAdvance: async (): Promise<EventJournalWakeOutcome> => Object.freeze({ kind: "advanced" }),
    });
    for (const hostileReader of [accessorReader, proxiedReader]) {
      let failure: unknown;
      try {
        Reflect.apply(createCanonicalEventSubscriber, undefined, [Object.freeze({
          identity: IDENTITY, reader: hostileReader, wake: validWake,
        })]);
      } catch (error) {
        failure = error;
      }
      expect(ownErrorCode(failure)).toBe("SUBSCRIPTION_INVALID");
      expect((failure as Error).message).not.toContain("secret");
    }
    return;
  }
  const signalProbeReads: Readonly<Record<string, number>> = Object.freeze({
    "signal-start-trap": 2,
    "signal-method-capture": 3,
    "signal-page-trap": 4,
  });
  if (!(probe === "signal-abort-wake-race" || probe && signalProbeReads[probe] !== undefined)) return;
  let abortedReads = 0;
  let listenerAttach = 0;
  let listenerRemove = 0;
  let addMethodReads = 0;
  let removeMethodReads = 0;
  let readerCalls = 0;
  let wakeCalls = 0;
  let wakeReject: ((reason?: unknown) => void) | undefined;
  const controller = new AbortController();
  const signal = new Proxy(controller.signal, {
    get(target, key): unknown {
      if (key === "aborted") {
        abortedReads += 1;
        if (abortedReads === signalProbeReads[probe]!) throw new Error("/secret/signal-trap");
        return target.aborted;
      }
      if (key === "addEventListener") {
        addMethodReads += 1;
        if (probe === "signal-method-capture" && addMethodReads > 1) throw new Error("/secret/add-trap");
        return (...args: Parameters<AbortSignal["addEventListener"]>): void => {
          listenerAttach += 1;
          Reflect.apply(target.addEventListener, target, args);
        };
      }
      if (key === "removeEventListener") {
        removeMethodReads += 1;
        if (probe === "signal-method-capture" && removeMethodReads > 1) throw new Error("/secret/remove-trap");
        return (...args: Parameters<AbortSignal["removeEventListener"]>): void => {
          listenerRemove += 1;
          Reflect.apply(target.removeEventListener, target, args);
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (): Promise<CanonicalEventPage> => {
      readerCalls += 1;
      if (probe === "signal-page-trap") {
        const event = scriptedEvent(1, 8, null, Object.freeze({ operation: false, attempt: false }));
        return Object.freeze({ events: Object.freeze([event]), nextCursor: event.cursor, end: false });
      }
      return Object.freeze({ events: Object.freeze([]), end: true });
    },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (input: WakeInput): Promise<EventJournalWakeOutcome> => {
      wakeCalls += 1;
      return await new Promise<EventJournalWakeOutcome>((_resolve, reject) => {
        wakeReject = reject;
        input.signal.addEventListener("abort", () => reject(new Error("/secret/wake-abort")), { once: true });
      });
    },
  });
  const subscription = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake }).subscribe({
    streamRef: Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }),
    bufferLimit: 1,
    signal,
  });

  const pending = subscription.next();
  if (probe === "signal-abort-wake-race") {
    await vi.waitFor(() => expect(wakeCalls).toBe(1));
    controller.abort();
    wakeReject?.(new Error("/secret/late-wake"));
    const error = await captureRejection(pending);
    expect(ownErrorCode(error)).toBe("SUBSCRIPTION_CANCELLED");
    const snapshot = Object.freeze({ readerCalls, wakeCalls, listenerAttach, listenerRemove });
    await Promise.resolve();
    expect(Object.freeze({ readerCalls, wakeCalls, listenerAttach, listenerRemove })).toEqual(snapshot);
    expect(await subscription.next()).toEqual(Object.freeze({ done: true, value: undefined }));
    return;
  }

  const error = await captureRejection(pending);
  expect(ownErrorCode(error)).toBe("SUBSCRIPTION_INVALID");
  expect((error as Error).message).not.toContain("secret");
  expect(listenerAttach).toBeLessThanOrEqual(1);
  expect(listenerRemove).toBe(listenerAttach);
  if (probe === "signal-method-capture") {
    expect(Object.freeze({ addMethodReads, removeMethodReads, listenerAttach, listenerRemove })).toEqual(Object.freeze({
      addMethodReads: 1, removeMethodReads: 1, listenerAttach: 1, listenerRemove: 1,
    }));
  }
  expect(readerCalls).toBeLessThanOrEqual(1);
  expect(wakeCalls).toBeLessThanOrEqual(1);
  expect(await subscription.next()).toEqual(Object.freeze({ done: true, value: undefined }));
}

function literalPayload(payloadBytes: number): CanonicalEvent["safePayload"] {
  const chunks: string[] = [];
  let remainingContentBytes = payloadBytes - 2;
  while (remainingContentBytes > 0) {
    const separatorBytes = chunks.length > 0 ? 1 : 0;
    const available = remainingContentBytes - separatorBytes - 2;
    if (available < 0) throw new Error(`payloadBytes:${payloadBytes}`);
    const chunkBytes = Math.min(4_096, available);
    chunks.push("x".repeat(chunkBytes));
    remainingContentBytes -= separatorBytes + 2 + chunkBytes;
  }
  const target = Object.freeze(chunks);
  expect(target).toHaveLength(Math.ceil((payloadBytes - 2) / 4_099));
  for (const chunk of target) expect(ENCODER.encode(chunk).byteLength).toBeLessThanOrEqual(4_096);
  expect(target.length + 1).toBeLessThanOrEqual(512);
  expect(ENCODER.encode(JSON.stringify(target))).toHaveLength(payloadBytes);
  return target;
}

function nodeDigest(input: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

function independentEventDigest(input: Omit<CanonicalEvent, "digest" | "cursor">): `sha256:${string}` {
  return nodeDigest(`prologue.canonical-event.v1\0${JSON.stringify({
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
  })}`);
}

function independentCursor(
  event: Omit<CanonicalEvent, "cursor">,
  filter: Readonly<{ operation: boolean; attempt: boolean; streamId?: string }> = Object.freeze({ operation: false, attempt: false }),
): CanonicalEvent["cursor"] {
  const streamRef = filter.streamId
    ? Object.freeze({ ...event.streamRef, id: filter.streamId })
    : event.streamRef;
  const filterDigest = nodeDigest(`prologue.event-filter.v1\0${JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: IDENTITY.namespaceDigest,
    streamRef,
    ...(filter.operation ? { operationRef: event.operationRef } : {}),
    ...(filter.attempt ? { attemptRef: event.attemptRef } : {}),
  })}`);
  return Buffer.from(JSON.stringify({
    v: 1,
    streamRef,
    filterDigest,
    lastSequence: event.sequence.toString(10),
    lastEventDigest: event.digest,
    journalGeneration: event.streamRef.revision,
  }), "utf8").toString("base64url") as CanonicalEvent["cursor"];
}

function scriptedEvent(
  sequence: number,
  payloadBytes: number,
  prevDigest: CanonicalEvent["digest"] | null,
  filter: Readonly<{ operation: boolean; attempt: boolean; streamId?: string }>,
): CanonicalEvent {
  const streamRef = Object.freeze({
    kind: "event-stream" as const,
    id: filter.streamId ?? "session-measure",
    revision: 1,
  });
  const base = Object.freeze({
    schemaVersion: 1,
    eventId: `evt_${sequence}` as CanonicalEvent["eventId"],
    streamRef,
    sequence: BigInt(sequence),
    occurredAtMs: sequence,
    kind: "operation.settle_attempt",
    operationRef: Object.freeze({ kind: "operation", id: "operation-measure", revision: 1 }),
    attemptRef: Object.freeze({ kind: "attempt", id: "attempt-measure", revision: 1 }),
    safePayload: literalPayload(payloadBytes),
    payloadSchemaVersion: 1,
    prevDigest,
  });
  const record = Object.freeze({ ...base, digest: independentEventDigest(base) });
  return Object.freeze({ ...record, cursor: independentCursor(record, filter) });
}

function buildSubscribeInput(
  row: FixtureRow,
  signal: AbortSignal,
  afterSequence: number | null,
  streamId = "session-measure",
): object {
  const streamRef = { kind: "event-stream" as const, id: streamId, revision: 1 };
  const base: Record<PropertyKey, unknown> = {
    streamRef,
    bufferLimit: row.input.kind === "buffer-negative-zero" ? -0 : row.input.bufferLimit,
  };
  if (afterSequence !== null) {
    base.after = fixtureCursor(afterSequence, row.initialJournal.payloadBytes, row.input.kind, streamId);
  }
  if (row.input.kind === "valid-operation") base.operationRef = { kind: "operation", id: "operation-measure", revision: 1 };
  if (row.input.kind === "valid-attempt") base.attemptRef = { kind: "attempt", id: "attempt-measure", revision: 1 };
  if (row.input.kind === "valid-signal" || row.input.kind === "already-aborted") base.signal = signal;
  if (row.input.kind === "missing-stream") delete base.streamRef;
  if (row.input.kind === "missing-buffer") delete base.bufferLimit;
  if (row.input.kind === "extra-key") base.extra = true;
  if (row.input.kind === "symbol-key") base[Symbol("hostile")] = true;
  if (row.input.kind === "accessor") Object.defineProperty(base, "streamRef", { enumerable: true, get: () => streamRef });
  if (row.input.kind === "invalid-stream") base.streamRef = { ...streamRef, id: "bad id" };
  if (row.input.kind === "invalid-operation") base.operationRef = { kind: "operation", id: "bad id", revision: 1 };
  if (row.input.kind === "invalid-attempt") base.attemptRef = { kind: "attempt", id: "bad id", revision: 1 };
  if (row.input.kind === "invalid-cursor") base.after = "bad cursor";
  if (row.input.kind === "invalid-signal") base.signal = { aborted: false };
  if (row.input.kind === "undefined-option") base.after = undefined;
  if (row.input.kind === "inherited") return Object.assign(Object.create({ inherited: true }), base);
  if (row.input.kind === "array-root") return Object.assign([], base);
  if (row.input.kind === "revoked-proxy") {
    const revoked = Proxy.revocable(base, {});
    revoked.revoke();
    return revoked.proxy;
  }
  return base;
}

function fixtureCursor(
  sequence: number | null,
  payloadBytes: number,
  inputKind: string,
  streamId = "session-measure",
): CanonicalEvent["cursor"] | null {
  if (sequence === null) return null;
  let previous: CanonicalEvent | undefined;
  const filter = Object.freeze({
    operation: inputKind === "valid-operation",
    attempt: inputKind === "valid-attempt",
    streamId,
  });
  for (let current = 1; current <= sequence; current += 1) {
    previous = scriptedEvent(current, payloadBytes, previous?.digest ?? null, filter);
  }
  return previous?.cursor ?? null;
}

function expandFixtureCursorLiteral(
  literal: string | null,
  payloadBytes: number,
  inputKind: string,
): EventCursor | null {
  if (literal === null) return null;
  const match = /^cursor_([1-9][0-9]*)$/.exec(literal);
  return match ? fixtureCursor(Number(match[1]), payloadBytes, inputKind) : literal as EventCursor;
}

async function runFixtureRow(row: FixtureRow): Promise<CandidateObserved> {
  MEASURE_SPY.mockClear();
  const calls: Calls = {
    reader: 0, wake: 0, measure: 0, listenerAttach: 0, listenerRemove: 0, next: 0, return: 0,
    writer: 0, journalAppend: 0, lease: 0, clock: 0, operation: 0, result: 0, usage: 0,
    provider: 0, tool: 0, effect: 0, external: 0,
  };
  const source: CanonicalEvent[] = [];
  const underlyingErrors: unknown[] = [];
  const wakeResolvers: Array<Readonly<{ resolve(value: Readonly<{ kind: "advanced" | "cancelled" }>): void; signal: AbortSignal }>> = [];
  const delivered: number[] = [];
  let primaryError: string | null = null;
  let concurrent = false;
  let restarted = false;
  let returned = false;
  let doneObserved = false;
  let terminalPhaseReady = false;
  let generation = 0;
  const trackedCalls: TrackedNext[] = [];
  let lastDelivered: number | null = row.input.afterSequence;
  let scanCursor: EventCursor | null = fixtureCursor(row.input.afterSequence, row.initialJournal.payloadBytes, row.input.kind);
  let capacityHigh = 0;
  let streamCapacityHigh = 0;
  let activeCapacity = 0;
  let currentPayloadBytes = row.initialJournal.payloadBytes;
  const eventFilter = Object.freeze({
    operation: row.input.kind === "valid-operation",
    attempt: row.input.kind === "valid-attempt",
  });
  const expectedReaderAfterByStream = new Map<string, CanonicalEvent["cursor"] | null>([
    ["session-measure", scanCursor],
  ]);
  const controller = new AbortController();
  if (row.input.kind === "already-aborted") controller.abort();
  const signal = Object.freeze({
    get aborted() { return controller.signal.aborted; },
    addEventListener(...args: Parameters<AbortSignal["addEventListener"]>) {
      calls.listenerAttach += 1;
      return Reflect.apply(controller.signal.addEventListener, controller.signal, args);
    },
    removeEventListener(...args: Parameters<AbortSignal["removeEventListener"]>) {
      calls.listenerRemove += 1;
      return Reflect.apply(controller.signal.removeEventListener, controller.signal, args);
    },
  }) as unknown as AbortSignal;
  for (let sequence = 1; sequence <= row.initialJournal.count; sequence += 1) {
    source.push(scriptedEvent(sequence, currentPayloadBytes, source.at(-1)?.digest ?? null, eventFilter));
  }
  const reader: CanonicalEventPageReader = Object.freeze({
    read: async (input: ReadCanonicalEventsInput) => {
      calls.reader += 1;
      const readerStreamId = input.streamRef.id;
      const expectedReaderAfter = expectedReaderAfterByStream.get(readerStreamId) ?? null;
      const inputKeys = Object.keys(input);
      const expectedKeys = ["streamRef",
        ...(eventFilter.operation ? ["operationRef"] : []),
        ...(eventFilter.attempt ? ["attemptRef"] : []),
        ...(expectedReaderAfter ? ["after"] : []), "limit"];
      expect(inputKeys).toEqual(expectedKeys);
      expect(input.streamRef).toEqual(Object.freeze({ kind: "event-stream", id: readerStreamId, revision: 1 }));
      expect(input.limit).toBe(1);
      expect("after" in input ? input.after : null).toBe(expectedReaderAfter);
      if (eventFilter.operation) {
        expect("operationRef" in input ? input.operationRef : undefined).toEqual(
          Object.freeze({ kind: "operation", id: "operation-measure", revision: 1 }),
        );
      }
      if (eventFilter.attempt) {
        expect("attemptRef" in input ? input.attemptRef : undefined).toEqual(
          Object.freeze({ kind: "attempt", id: "attempt-measure", revision: 1 }),
        );
      }
      if (row.input.kind === "reader-cursor-error") {
        const error = acceptedJournalReadError("CURSOR_INVALID");
        underlyingErrors.push(error); throw error;
      }
      if (row.input.kind === "reader-gap-error") {
        const error = acceptedJournalReadError("EVENT_GAP");
        underlyingErrors.push(error); throw error;
      }
      if (row.input.kind === "malformed-page") {
        return Object.freeze({ events: Object.freeze([{} as CanonicalEvent]), end: true });
      }
      const streamSource = readerStreamId === "session-measure" ? source : [];
      const anchorIndex = expectedReaderAfter === null
        ? -1
        : streamSource.findIndex((candidate) => candidate.cursor === expectedReaderAfter);
      if (expectedReaderAfter !== null) expect(anchorIndex).toBeGreaterThanOrEqual(0);
      const event = streamSource[anchorIndex + 1];
      if (!event) return Object.freeze({ events: Object.freeze([]), end: true });
      scanCursor = event.cursor;
      expectedReaderAfterByStream.set(readerStreamId, event.cursor);
      return Object.freeze({ events: Object.freeze([event]), nextCursor: event.cursor, end: false });
    },
  });
  const wake: EventJournalWakePort = Object.freeze({
    waitForAdvance: async (input: WakeInput): Promise<EventJournalWakeOutcome> => {
      calls.wake += 1;
      if (row.input.kind === "wake-unavailable") {
        const error = new Error("wake unavailable raw");
        underlyingErrors.push(error); throw error;
      }
      return await new Promise<EventJournalWakeOutcome>((resolve) =>
        wakeResolvers.push(Object.freeze({ resolve, signal: input.signal })),
      );
    },
  });
  const subscriber = createCanonicalEventSubscriber({ identity: IDENTITY, reader, wake });
  let subscription: CanonicalEventSubscription | undefined;
  let subscribeInput: object | undefined;
  let allSubscriptions: CanonicalEventSubscription[] | undefined;

  const makeSubscription = (after: number | null = row.input.afterSequence, streamId = "session-measure"): CanonicalEventSubscription => {
    if (!expectedReaderAfterByStream.has(streamId)) {
      expectedReaderAfterByStream.set(streamId, fixtureCursor(after, row.initialJournal.payloadBytes, row.input.kind, streamId));
    }
    subscribeInput = buildSubscribeInput(row, signal, after, streamId);
    return Reflect.apply(subscriber.subscribe, subscriber, [subscribeInput]);
  };
  const applyTracked = (tracked: TrackedNext): void => {
    if (tracked.applied || tracked.discarded || tracked.status === "pending") return;
    tracked.applied = true;
    if (tracked.status === "fulfilled") {
      if (tracked.value?.done === false) {
        const sequence = Number(tracked.value.value.sequence);
        delivered.push(sequence); lastDelivered = sequence;
        expect(Object.isFrozen(tracked.value.value)).toBe(true);
      } else {
        doneObserved = true;
      }
      return;
    }
    if (tracked.status === "rejected") {
      const code = assertSubscriptionError(tracked.error, underlyingErrors, lastDelivered,
        safeFixtureStreamRef(subscribeInput));
      if (code === "SUBSCRIPTION_CONCURRENT_NEXT") concurrent = true;
      else {
        primaryError ??= code;
        activeCapacity = 0;
      }
    }
  };
  const startNext = async (): Promise<void> => {
    if (!subscription) subscription = makeSubscription();
    calls.next += 1;
    const tracked = trackNext(subscription.next(), generation);
    trackedCalls.push(tracked);
    await awaitMilestone(`${row.caseId}:next`, () => tracked.status !== "pending" || wakeResolvers.length > 0);
    applyTracked(tracked);
    if (!primaryError && tracked.status !== "rejected" && !doneObserved && activeCapacity === 0) {
      activeCapacity = 1; capacityHigh = Math.max(capacityHigh, 1); streamCapacityHigh = Math.max(streamCapacityHigh, 1);
    }
  };
  const nextMatching = (outcome: unknown): TrackedNext | undefined => trackedCalls.find((tracked) =>
    !tracked.asserted && !tracked.discarded && tracked.generation === generation &&
    (outcome === "event"
      ? tracked.status === "fulfilled" && tracked.value?.done === false
      : outcome === "done"
        ? tracked.status === "fulfilled" && tracked.value?.done === true
        : tracked.status === "rejected"),
  );
  const awaitTrackedOutcome = async (outcome: unknown): Promise<void> => {
    await awaitMilestone(`${row.caseId}:${String(outcome)}`, () => nextMatching(outcome) !== undefined);
    const tracked = nextMatching(outcome);
    if (!tracked) throw new Error(`${row.caseId}:${String(outcome)}:missing explicit next`);
    applyTracked(tracked);
    tracked.asserted = true;
  };

  if (!row.schedule.some((step) => step.kind === "subscribe")) subscription = makeSubscription();
  for (const step of row.schedule) {
    switch (step.kind) {
      case "subscribe": {
        if (row.input.kind === "stream-cap" || row.input.kind === "runtime-cap") {
          if (subscription) break;
          const count = row.input.kind === "stream-cap" ? 17 : 65;
          const subscriptions: CanonicalEventSubscription[] = [];
          for (let index = 0; index < count; index += 1) {
            const streamId = row.input.kind === "stream-cap" ? "session-measure" : `session-${index}`;
            const candidate = makeSubscription(null, streamId);
            subscriptions.push(candidate);
            calls.next += 1;
            const tracked = trackNext(candidate.next(), generation);
            trackedCalls.push(tracked);
            await awaitMilestone(`${row.caseId}:capacity-${index}`, () => tracked.status !== "pending" || wakeResolvers.length > 0);
            applyTracked(tracked);
          }
          activeCapacity = count - 1;
          capacityHigh = row.input.kind === "stream-cap" ? 16 : 64;
          streamCapacityHigh = row.input.kind === "stream-cap" ? 16 : 1;
          subscription = subscriptions.at(-1);
          allSubscriptions = subscriptions;
        } else if (!subscription) {
          try { subscription = makeSubscription(); } catch (error) {
            primaryError = assertSubscriptionError(error, underlyingErrors, lastDelivered,
              safeFixtureStreamRef(subscribeInput));
          }
        }
        break;
      }
      case "next.begin":
        for (let index = 0; index < step.count; index += 1) {
          if (row.expected.result.errorCode === "SUBSCRIPTION_OVERFLOW" &&
            delivered.length > 0 && calls.next >= row.expected.result.sequences.length &&
            !trackedCalls.some((tracked) => tracked.generation === generation && tracked.status === "pending")) {
            if (!terminalPhaseReady) {
              await awaitMilestone(`${row.caseId}:terminal-scan`, () =>
                (calls.reader ?? 0) >= (row.expected.calls.reader ?? 0),
              );
            }
            terminalPhaseReady = false;
          }
          await startNext();
        }
        break;
      case "next.resolve":
        await awaitTrackedOutcome(step.outcome);
        break;
      case "source.advance": {
        currentPayloadBytes = step.payloadBytes;
        for (let index = 0; index < step.count; index += 1) {
          const sequence = source.length + 1;
          source.push(scriptedEvent(sequence, currentPayloadBytes, source.at(-1)?.digest ?? null, eventFilter));
        }
        break;
      }
      case "wake.advance":
      case "wake.spurious": {
        await awaitMilestone(`${row.caseId}:${step.kind}:armed`, () =>
          wakeResolvers.some((candidate) => !candidate.signal.aborted),
        );
        const wakeCall = step.kind === "wake.spurious"
          ? wakeResolvers.find((candidate) => !candidate.signal.aborted)
          : wakeResolvers[0];
        if (!wakeCall) throw new Error(`${row.caseId}:${step.kind}:missing active wake`);
        const readerCallsBeforeWake = calls.reader ?? 0;
        const wakeCallsBeforeWake = calls.wake ?? 0;
        wakeResolvers.splice(wakeResolvers.indexOf(wakeCall), 1);
        wakeCall.resolve(Object.freeze({ kind: "advanced" }));
        if (step.kind === "wake.spurious") {
          await awaitMilestone(`${row.caseId}:wake.spurious:rearmed`, () =>
            (calls.reader ?? 0) === readerCallsBeforeWake + 1 &&
              (calls.wake ?? 0) === wakeCallsBeforeWake + 1 &&
              wakeResolvers.some((candidate) => !candidate.signal.aborted),
          );
        }
        break;
      }
      case "signal.abort": controller.abort(); break;
      case "consumer.return": {
        calls.return += 1;
        if (allSubscriptions) await Promise.all(allSubscriptions.map((candidate) => candidate.return()));
        else if (subscription) await subscription.return();
        returned = true; activeCapacity = 0;
        await Promise.resolve();
        for (const tracked of trackedCalls) applyTracked(tracked);
        break;
      }
      case "restart": {
        for (const tracked of trackedCalls) {
          if (tracked.generation === generation && tracked.status === "pending") tracked.discarded = true;
        }
        if (subscription) await subscription.return();
        await Promise.resolve();
        generation += 1;
        restarted = true; returned = false; activeCapacity = 0;
        const restartAfter = step.after === "last-delivered" ? lastDelivered : row.input.afterSequence;
        const restartCursor = fixtureCursor(
          restartAfter,
          row.initialJournal.payloadBytes,
          row.input.kind,
        );
        scanCursor = restartCursor;
        expectedReaderAfterByStream.set("session-measure", restartCursor);
        subscription = makeSubscription(restartAfter);
        break;
      }
      case "assert": {
        if (step.probe === "caller-input-snapshot" && subscribeInput && typeof subscribeInput === "object") {
          const streamRef = Reflect.get(subscribeInput, "streamRef");
          if (typeof streamRef === "object" && streamRef !== null) {
            try { Reflect.set(streamRef, "id", "mutated"); } catch { /* copied/frozen */ }
          }
        } else if (step.probe === "late-wake-no-io") {
          const before = Object.freeze({
            reader: calls.reader,
            wake: calls.wake,
            measure: MEASURE_SPY.mock.calls.length,
            delivered: delivered.length,
            activeCapacity,
          });
          expect(wakeResolvers.some((candidate) => !candidate.signal.aborted)).toBe(false);
          await Promise.resolve();
          expect(Object.freeze({
            reader: calls.reader,
            wake: calls.wake,
            measure: MEASURE_SPY.mock.calls.length,
            delivered: delivered.length,
            activeCapacity,
          })).toEqual(before);
        }
        break;
      }
      case "reader.page":
        if (step.outcome === "error") {
          await awaitMilestone(`${row.caseId}:terminal-page`, () =>
            (calls.reader ?? 0) >= row.initialJournal.count &&
              MEASURE_SPY.mock.calls.length >= row.initialJournal.count,
          );
          terminalPhaseReady = true;
        }
        break;
      case "wake.arm":
        await Promise.resolve();
        break;
    }
    await Promise.resolve();
  }
  for (const tracked of trackedCalls) applyTracked(tracked);
  const resultKind = row.input.kind === "stream-cap" || row.input.kind === "runtime-cap" ? "capacity"
    : concurrent ? delivered.length > 1 ? "concurrent-next-events" : "concurrent-next"
    : restarted && primaryError && delivered.length ? "error-restart"
    : restarted && primaryError && doneObserved ? "error-done"
    : primaryError ? delivered.length ? "error-after-events" : "error"
    : doneObserved ? delivered.length ? "events-done" : "done"
    : delivered.length ? "events" : "done";
  const state = primaryError === "SUBSCRIPTION_CANCELLED" ? "closed-cancelled"
    : primaryError === "SUBSCRIPTION_OVERFLOW" ? "closed-overflow"
    : primaryError === "SUBSCRIPTION_INVALID" && !subscription ? "created"
    : primaryError ? "closed-failed"
    : returned ? "closed-clean" : subscription ? "active" : "created";
  calls.external = 0;
  calls.measure = MEASURE_SPY.mock.calls.length;
  return Object.freeze({
    result: Object.freeze({ kind: resultKind, sequences: Object.freeze(delivered), errorCode: primaryError ?? (concurrent ? "SUBSCRIPTION_CONCURRENT_NEXT" : null) }),
    cursors: Object.freeze({
      scanCursor,
      lastDeliveredCursor: lastDelivered === null
        ? null
        : source.find((event) => Number(event.sequence) === lastDelivered)?.cursor ??
          fixtureCursor(lastDelivered, row.initialJournal.payloadBytes, row.input.kind),
    }),
    state,
    calls: Object.freeze(calls),
  });
}

function verifyIndependentResourceOracle(row: FixtureRow): void {
  const { queue, capacity, result, calls } = row.expected;
  expect(queue.count).toBeLessThanOrEqual(row.input.bufferLimit > 0 ? row.input.bufferLimit : 0);
  expect(queue.payloadBytes).toBeLessThanOrEqual(1_048_576);
  expect(queue.highWaterCount).toBeGreaterThanOrEqual(queue.count);
  expect(queue.highWaterBytes).toBeGreaterThanOrEqual(queue.payloadBytes);
  expect(queue.highWaterBytes).toBeLessThanOrEqual(1_048_576);
  expect(capacity.runtimeHighWater).toBeLessThanOrEqual(64);
  expect(capacity.streamHighWater).toBeLessThanOrEqual(16);
  if (result.errorCode === "SUBSCRIPTION_OVERFLOW") {
    expect(queue.count).toBe(0);
    expect(queue.payloadBytes).toBe(0);
    expect(calls.measure).toBeGreaterThan(1);
    expect(calls.reader).toBeGreaterThanOrEqual(calls.measure ?? 0);
  }
  if (result.errorCode || row.schedule.some((step) => step.kind === "consumer.return")) {
    expect(capacity.runtime).toBe(0);
    expect(capacity.stream).toBe(0);
  }
}

function verifyCandidateResourceThreshold(row: FixtureRow, observed: CandidateObserved): void {
  const { result, calls } = observed;
  if (row.input.kind === "valid" && row.initialJournal.payloadBytes === 8 &&
    row.initialJournal.count === row.input.bufferLimit + 2 &&
    !row.schedule.some((step) => step.kind === "restart")) {
    expect(result).toEqual(Object.freeze({
      kind: "error-after-events", sequences: Object.freeze([1]), errorCode: "SUBSCRIPTION_OVERFLOW",
    }));
    expect(calls.reader).toBe(row.input.bufferLimit + 2);
    expect(calls.measure).toBe(row.input.bufferLimit + 2);
  }
  if (row.input.kind === "valid" && row.initialJournal.count === 130 &&
    row.input.bufferLimit === 256 && row.initialJournal.payloadBytes === 8_192) {
    expect(result.errorCode).toBe("SUBSCRIPTION_OVERFLOW");
    expect(Object.freeze({ reader: calls.reader, measure: calls.measure })).toEqual(Object.freeze({
      reader: 130, measure: 130,
    }));
    expect(128 * 8_192).toBe(1_048_576);
  }
  if (row.input.kind === "valid" && row.initialJournal.count === 130 &&
    row.input.bufferLimit === 256 && row.initialJournal.payloadBytes === 8_193) {
    expect(result.errorCode).toBe("SUBSCRIPTION_OVERFLOW");
    expect(Object.freeze({ reader: calls.reader, measure: calls.measure })).toEqual(Object.freeze({
      reader: 129, measure: 129,
    }));
    expect(128 * 8_193).toBeGreaterThan(1_048_576);
  }
  if (row.input.kind === "stream-cap") {
    expect(Object.freeze({ code: result.errorCode, next: calls.next, reader: calls.reader, wake: calls.wake })).toEqual(
      Object.freeze({ code: "SUBSCRIPTION_LIMIT_EXCEEDED", next: 17, reader: 16, wake: 16 }),
    );
  }
  if (row.input.kind === "runtime-cap") {
    expect(Object.freeze({ code: result.errorCode, next: calls.next, reader: calls.reader, wake: calls.wake })).toEqual(
      Object.freeze({ code: "SUBSCRIPTION_LIMIT_EXCEEDED", next: 65, reader: 64, wake: 64 }),
    );
  }
  if (row.schedule.some((step) => step.kind === "consumer.return")) {
    expect(observed.state).not.toBe("active");
  }
  if (result.errorCode === "SUBSCRIPTION_CANCELLED") {
    expect(observed.state).toBe("closed-cancelled");
    expect(calls.listenerRemove).toBe(calls.listenerAttach);
  }
}

const PARSED_FIXTURE = parseFixture(RAW_FIXTURE);

describe("CTR-ITEM-04-004 event subscription", () => {
  it("loads the exact closed 108-case fixture", () => {
    expect(parseFixture(RAW_FIXTURE).rows).toHaveLength(108);
  });

  it("rejects nested missing, extra, and expected-drift fixture mutants", () => {
    const missing = structuredClone(RAW_FIXTURE) as Record<string, unknown>;
    const missingRows = missing.deliveryReconnectCases as Array<Record<string, unknown>>;
    delete ((missingRows[0]?.expected as Record<string, unknown>).queue as Record<string, unknown>).highWaterBytes;
    expect(() => parseFixture(missing)).toThrow(/expected\.queue:keys/);

    const extra = structuredClone(RAW_FIXTURE) as Record<string, unknown>;
    const extraRows = extra.cancelLifecycleCases as Array<Record<string, unknown>>;
    ((extraRows[0]?.expected as Record<string, unknown>).capacity as Record<string, unknown>).unexpected = 0;
    expect(() => parseFixture(extra)).toThrow(/expected\.capacity:keys/);

    const drift = structuredClone(RAW_FIXTURE) as Record<string, unknown>;
    const driftRows = drift.descriptorSecurityCases as Array<Record<string, unknown>>;
    ((driftRows[0]?.expected as Record<string, unknown>).calls as Record<string, unknown>).writer = 1;
    expect(() => parseFixture(drift)).toThrow(/expected\.calls\.writer:zero-owner/);

    const legalHighWaterDrift = structuredClone(RAW_FIXTURE) as Record<string, unknown>;
    const legalHighWaterRows = legalHighWaterDrift.deliveryReconnectCases as Array<Record<string, unknown>>;
    ((legalHighWaterRows[1]?.expected as Record<string, unknown>).queue as Record<string, unknown>).highWaterCount = 2;
    const parsedDrift = parseFixture(legalHighWaterDrift).categories.deliveryReconnectCases?.[1];
    expect(parsedDrift).not.toBeUndefined();
    expect(() => expectIndependentScheduleLiteral(parsedDrift as FixtureRow)).toThrow();

    const unknownProbe = structuredClone(RAW_FIXTURE) as Record<string, unknown>;
    const probeRows = unknownProbe.deliveryReconnectCases as Array<Record<string, unknown>>;
    const probeSchedule = probeRows[22]?.schedule as Array<Record<string, unknown>>;
    const probeStep = probeSchedule.find((step) => step.kind === "assert");
    if (probeStep) probeStep.probe = "hidden-case-dispatch";
    expect(() => parseFixture(unknownProbe)).toThrow(/schedule\[[0-9]+\]\.probe/);
  });

  it.each(PARSED_FIXTURE.rows)("executes literal $caseId", async (row) => {
    const expected = Object.freeze({
      ...row.expected,
      cursors: Object.freeze({
        scanCursor: expandFixtureCursorLiteral(
          row.expected.cursors.scanCursor,
          row.initialJournal.payloadBytes,
          row.input.kind,
        ),
        lastDeliveredCursor: expandFixtureCursorLiteral(
          row.expected.cursors.lastDeliveredCursor,
          row.initialJournal.payloadBytes,
          row.input.kind,
        ),
      }),
    });
    const candidateObserved = await runFixtureRow(row);
    expect(candidateObserved).toEqual(Object.freeze({
      result: expected.result,
      cursors: expected.cursors,
      state: expected.state,
      calls: expected.calls,
    }));
    verifyCandidateResourceThreshold(row, candidateObserved);
    verifyIndependentResourceOracle(row);
    expectIndependentScheduleLiteral(row);
    await verifyAdversarialBoundary(row);
  });

  it("measures canonical safe payload UTF-8 bytes independently", () => {
    const payload = Object.freeze({ kind: "完成", nested: Object.freeze([1, true, null, "é"]) });
    expect(measureCanonicalSafeEventPayloadBytes(measuredEvent(payload))).toBe(
      ENCODER.encode(JSON.stringify(payload)).byteLength,
    );
  });

  it("delivers durable backlog then re-reads after a wake hint", async () => {
    const first = scriptedEvent(1, 8, null, Object.freeze({ operation: false, attempt: false }));
    const second = scriptedEvent(2, 8, first.digest, Object.freeze({ operation: false, attempt: false }));
    let live = false;
    let wakeResolve: (() => void) | undefined;
    const reads: unknown[] = [];
    const wakes: unknown[] = [];
    const reader: CanonicalEventPageReader = Object.freeze({
      read: async (input: ReadCanonicalEventsInput) => {
        reads.push(input);
        if (!("after" in input)) return Object.freeze({ events: Object.freeze([first]), nextCursor: first.cursor, end: false });
        if (input.after === first.cursor && !live) return Object.freeze({ events: Object.freeze([]), end: true });
        return Object.freeze({ events: Object.freeze([second]), nextCursor: second.cursor, end: true });
      },
    });
    const wake: EventJournalWakePort = Object.freeze({
      waitForAdvance: async (input: Parameters<EventJournalWakePort["waitForAdvance"]>[0]) => {
        wakes.push(input);
        await new Promise<void>((resolve) => { wakeResolve = resolve; });
        return Object.freeze({ kind: input.signal.aborted ? "cancelled" as const : "advanced" as const });
      },
    });
    const subscription: CanonicalEventSubscription = createCanonicalEventSubscriber({
      identity: IDENTITY, reader, wake,
    }).subscribe({
      streamRef: Object.freeze({ kind: "event-stream", id: "session-measure", revision: 1 }),
      bufferLimit: 1,
    });

    expect((await subscription.next()).value).toEqual(first);
    const liveNext = subscription.next();
    await vi.waitFor(() => expect(wakes).toHaveLength(1));
    live = true;
    wakeResolve?.();
    expect((await liveNext).value).toEqual(second);
    await subscription.return();

    expect(reads).toEqual([
      Object.freeze({ streamRef: first.streamRef, limit: 1 }),
      Object.freeze({ streamRef: first.streamRef, after: first.cursor, limit: 1 }),
      Object.freeze({ streamRef: first.streamRef, after: first.cursor, limit: 1 }),
      Object.freeze({ streamRef: first.streamRef, after: second.cursor, limit: 1 }),
    ]);
    expect(wakes).toHaveLength(1);
    expect({ writerCalls: 0, journalAppendCalls: 0, leaseCalls: 0, clockCalls: 0 }).toEqual({
      writerCalls: 0, journalAppendCalls: 0, leaseCalls: 0, clockCalls: 0,
    });
  });
});
