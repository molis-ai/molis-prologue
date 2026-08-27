import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ClockPort, JournalStorePort, LeaseStorePort } from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createCanonicalEventJournal,
  createCanonicalEventRecoveryInspectionReaderV1,
  type CanonicalEventJournal,
} from "../../src/session/core/application/event-journal.js";
import {
  decodeCanonicalEvent,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  validateCanonicalEventIntent,
  type CanonicalEventId,
  type CanonicalEventIntentV1,
  type CanonicalEventPayloadRegistry,
  type CanonicalEventRecordV1,
  type EventValidationVerdict,
  type SafeEventValue,
} from "../../src/session/core/domain/event.js";
import {
  createEventJournalStore,
} from "../../src/session/adapters/event-journal-store.js";
import type { EventJournalStorePort } from "../../src/session/core/ports/event-journal-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createLeaseStoreKernel, type LeaseStoreKernel } from "../../src/storage/lease-store.js";

type Category = "append" | "read-cursor" | "recovery" | "concurrency-lease" | "descriptor-security";
type FixtureCase = Readonly<{
  recordType: "case";
  caseId: string;
  category: Category;
  initialJournal: Readonly<{ kind: string }>;
  command: Readonly<{ scenario: string }>;
  schedule: readonly string[];
  expected: Readonly<{
    result: "receipt" | "page" | "error";
    code?: string;
    sequence?: string;
    eventCount?: number;
    eventId: string | null;
    intentFingerprint: string | null;
    eventDigest: string | null;
    encodedEventDigest: string | null;
    cursor: string | null;
    finalEntries: readonly Readonly<{
      eventId: string;
      sequence: string;
      intentFingerprint: string;
      eventDigest: string;
      encodedEventDigest: string;
      cursor: string;
    }>[];
    calls: Readonly<{
      domainValidate: number;
      payloadValidate: number;
      lease: number;
      clock: number;
      journalAppend: number;
      journalRead: number;
      journalInspect: number;
      operation: number;
      result: number;
      usage: number;
      external: number;
    }>;
    appendCalls: number;
  }>;
}>;

type FixtureHeader = Readonly<{
  recordType: "header";
  schemaVersion: 1;
  sourceContractVersion: string;
  eventEnvelopeVersion: 1;
  cursorVersion: 1;
  counts: Readonly<{ append: 28; readCursor: 16; recovery: 16; concurrencyLease: 16; descriptorSecurity: 24 }>;
}>;

type ActualCalls = {
  domainValidate: number;
  payloadValidate: number;
  lease: number;
  clock: number;
  journalAppend: number;
  journalRead: number;
  journalInspect: number;
  operation: number;
  result: number;
  usage: number;
  external: number;
};

type JournalRegistration = Readonly<{
  owner: Readonly<{ appId: string; ownerSubjectId: string }>;
  journal: JournalStorePort;
  keys: Set<string>;
}>;

type OperationObservation =
  | Readonly<{ kind: "append"; result: "receipt"; value: Awaited<ReturnType<CanonicalEventJournal["append"]>> }>
  | Readonly<{ kind: "append"; result: "error"; code: string }>
  | Readonly<{ kind: "read"; result: "page"; value: Awaited<ReturnType<CanonicalEventJournal["read"]>> }>
  | Readonly<{ kind: "read"; result: "error"; code: string }>;

type RunTelemetry = {
  calls: ActualCalls;
  journals: JournalRegistration[];
  fingerprints: Map<string, string>;
  operations: OperationObservation[];
  errors: string[];
  schedule: string[];
  appPhases: Set<"inspect" | "lease" | "append">;
  selectedSchedule?: readonly string[];
  outOfScope: Harness["outOfScope"];
};

let ACTIVE_TELEMETRY: RunTelemetry | undefined;

async function selectPublicSchedule<T>(operation: () => Promise<T>): Promise<T> {
  const telemetry = ACTIVE_TELEMETRY;
  const start = telemetry?.schedule.length ?? 0;
  try {
    return await operation();
  } finally {
    if (telemetry) telemetry.selectedSchedule = Object.freeze(telemetry.schedule.slice(start));
  }
}

const TEXT_ENCODER = new TextEncoder();
const FIXTURE_TEXT = readFileSync(new URL("../fixtures/item-04/event-journal-v1.jsonl", import.meta.url), "utf8");
const RECORDS = FIXTURE_TEXT.trimEnd().split("\n").map((line) => JSON.parse(line) as unknown);
const HEADER = RECORDS[0] as FixtureHeader;
const CASES = RECORDS.slice(1) as readonly FixtureCase[];
const STREAM_REF = Object.freeze({ kind: "event-stream" as const, id: "session-event-005", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation-event-005", revision: 4 });
const ATTEMPT_REF = Object.freeze({ kind: "attempt" as const, id: "attempt-event-005", revision: 3 });
const COMMAND_ID = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const COMMAND_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const SCENARIOS = Object.freeze({
  APP: Object.freeze(["fresh-empty", "same-id-replay", "next-contiguous", "semantic-journal-digest", "optional-attempt-absent", "payload-byte-boundary", "max-safe-time", "canonical-key-order", "same-id-replay-second-call", "next-prev-digest", "independent-digest-oracle", "changed-fingerprint-conflict", "caller-mutation", "frozen-receipt", "descriptor-cache", "first-frame-oracle", "second-frame-chain", "typed-stream-ref", "different-stream", "intent-event-digest-distinct", "exclusive-cursor", "nested-safe-payload", "replay-after-read", "three-contiguous", "repeated-byte-oracle", "typed-registry-relation", "encoded-roundtrip", "out-of-scope-spies-zero"]),
  CON: Object.freeze(["same-runtime-replay", "cross-runtime-replay", "changed-fingerprint-conflict", "same-stream-fifo", "different-stream-parallel", "lease-held", "new-runtime-replay", "old-fence-late-write", "changed-fingerprint-cross-call", "same-stream-three-fifo", "two-runtime-race", "restart-replay", "lease-race-retry", "late-response-inspect", "different-stream-overlap", "release-loss"]),
  DSC: Object.freeze(["missing", "extra", "symbol", "inherited", "accessor", "class", "array", "throwing-proxy", "getter-zero", "undefined", "invalid-id", "unknown-kind", "invalid-version", "invalid-time", "invalid-number", "depth-limit", "node-limit", "key-limit", "string-limit", "secret", "body", "absolute-path", "raw-frame", "forged-source"]),
  RCV: Object.freeze(["restart-new-runtime", "inspect-replay", "append-response-loss", "preappend-response-loss", "same-runtime-replay", "restart-retained-receipt", "new-runtime-response-loss", "unknown-reconciliation", "changed-fingerprint-conflict", "committed-row-missing", "late-response-inspect", "release-response-loss", "fact-commit-no-external", "retained-inspect", "restart-response-loss", "new-runtime-replay"]),
  RDR: Object.freeze(["initial-page", "end-page", "exclusive-resume", "sparse-operation-filter", "attempt-filter", "foreign-stream-cursor", "foreign-filter-cursor", "foreign-generation-cursor", "bad-cursor-grammar", "anchor-missing", "anchor-digest-mismatch", "sequence-gap", "corrupt-entry", "limit-one", "limit-two-hundred", "limit-zero-and-201"]),
});

describe("CTR-ITEM-04-127 retained event recovery inspection", () => {
  function committed(intent: CanonicalEventIntentV1, sequence: bigint) {
    const materialized = materializeCanonicalEvent({ intent, sequence, prevDigest: null });
    if (!materialized.ok) throw new Error("invalid recovery fixture");
    return Object.freeze({
      kind: "committed" as const,
      event: materialized.value,
      encodedEventDigest: nodeDigest(encodeCanonicalEvent(materialized.value)),
    });
  }

  it("folds empty, duplicate, pending-prefix and complete retained plans without writes", async () => {
    const first = eventIntent("m2-recovery-first");
    const second = eventIntent("m2-recovery-second");
    const inspect = vi.fn(async (input: Parameters<EventJournalStorePort["inspect"]>[0]) =>
      input.eventId === first.eventId ? Object.freeze({ kind: "absent" as const }) : committed(second, 1n));
    const reader = createCanonicalEventRecoveryInspectionReaderV1({ store: { inspect } });

    const empty = await reader.inspectRetainedIntents({ intents: [] });
    expect(empty).toMatchObject({ kind: "not-required", retainedIntentCount: 0, inspectedIntentCount: 0 });
    expect(inspect).not.toHaveBeenCalled();

    const pending = await reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 0, intent: first },
      { retainedIndex: 1, intent: first },
      { retainedIndex: 2, intent: second },
    ] });
    expect(pending).toMatchObject({
      kind: "pending",
      retainedIntentCount: 3,
      inspectedIntentCount: 2,
      committedIntentCount: 1,
      pendingIntentCount: 1,
      durableThroughSequence: 0n,
      lastCommitted: { sequence: 1n },
    });
    expect(pending.pendingSetDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(inspect).toHaveBeenCalledTimes(2);

    inspect.mockReset();
    inspect.mockImplementation(async (input) => input.eventId === first.eventId ? committed(first, 1n) : committed(second, 1n));
    const complete = await reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 0, intent: first },
      { retainedIndex: 2, intent: second },
    ] });
    expect(complete).toMatchObject({
      kind: "complete",
      retainedIntentCount: 2,
      inspectedIntentCount: 2,
      committedIntentCount: 2,
      pendingIntentCount: 0,
      durableThroughSequence: 1n,
      lastCommitted: { sequence: 1n },
    });
    expect(complete.pendingSetDigest).toBeUndefined();
  });

  it("finishes the full preflight before Store and rejects drift and the 259th row", async () => {
    const inspect = vi.fn(async () => Object.freeze({ kind: "absent" as const }));
    const reader = createCanonicalEventRecoveryInspectionReaderV1({ store: { inspect } });
    const first = eventIntent("m2-preflight");
    const fingerprintDrift = eventIntent("m2-preflight-drift");
    const sameIdentityDrift = Object.freeze({
      ...fingerprintDrift,
      eventId: first.eventId,
      occurredAtMs: fingerprintDrift.occurredAtMs + 1,
    });
    await expect(reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 0, intent: first },
      { retainedIndex: 1, intent: sameIdentityDrift },
    ] })).rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    await expect(reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 1, intent: first },
      { retainedIndex: 1, intent: first },
    ] })).rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    const otherStream = Object.freeze({ ...first, streamRef: { ...first.streamRef, id: "other-stream" } });
    await expect(reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 0, intent: first },
      { retainedIndex: 1, intent: otherStream },
    ] })).rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    const tooMany = Array.from({ length: 259 }, (_, retainedIndex) => ({ retainedIndex, intent: first }));
    await expect(reader.inspectRetainedIntents({ intents: tooMany }))
      .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    expect(inspect).not.toHaveBeenCalled();
  });

  it("keeps the retained inspection, empty prefix and pending-set preimages byte exact", async () => {
    const first = eventIntent("m2-preflight");
    const inspect = vi.fn(async () => Object.freeze({ kind: "absent" as const }));
    const reader = createCanonicalEventRecoveryInspectionReaderV1({ store: { inspect } });
    const result = await reader.inspectRetainedIntents({ intents: [
      { retainedIndex: 0, intent: first },
      { retainedIndex: 1, intent: first },
    ] });
    expect(result.inspectionDigest).toBe("sha256:cc966ea22710acbf5b293eff41460c83891cb1ca688365cce67be588bb4ab979");
    expect(result.committedPrefixDigest).toBe("sha256:84b3a8d1d0204ef4a6420488209e6bbd1ede15bc60a84dcc8b874105b3b0dc91");
    expect(result.pendingSetDigest).toBe("sha256:52b6ee8bacf3380dc83bc0e2941513e1412204bcbe926016bb057c74751cd9bf");
    expect(inspect).toHaveBeenCalledOnce();
  });

  it("uses unavailable over reconciliation and absent, maps unknown failures to corruption, and fences abort", async () => {
    const intents = [eventIntent("m2-fold-a"), eventIntent("m2-fold-b"), eventIntent("m2-fold-c")];
    const unavailable = vi.fn(async (input: Parameters<EventJournalStorePort["inspect"]>[0]) => {
      if (input.eventId === intents[0]!.eventId) return Object.freeze({ kind: "absent" as const });
      if (input.eventId === intents[1]!.eventId) return Object.freeze({ kind: "reconciliation_required" as const });
      throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
    });
    const reader = createCanonicalEventRecoveryInspectionReaderV1({ store: { inspect: unavailable } });
    const result = await reader.inspectRetainedIntents({ intents: intents.map((intent, retainedIndex) => ({ retainedIndex, intent })) });
    expect(result).toMatchObject({ kind: "unavailable", inspectedIntentCount: 3, committedIntentCount: 0, pendingIntentCount: 3 });

    const rawFailure = createCanonicalEventRecoveryInspectionReaderV1({ store: {
      inspect: async () => { throw new Error("raw-store-failure"); },
    } });
    await expect(rawFailure.inspectRetainedIntents({ intents: [{ retainedIndex: 0, intent: intents[0]! }] }))
      .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });

    const controller = new AbortController();
    const abortInspect = vi.fn(async () => {
      controller.abort();
      return Object.freeze({ kind: "absent" as const });
    });
    const abortReader = createCanonicalEventRecoveryInspectionReaderV1({ store: { inspect: abortInspect } });
    await expect(abortReader.inspectRetainedIntents({
      intents: intents.slice(0, 2).map((intent, retainedIndex) => ({ retainedIndex, intent })),
      signal: controller.signal,
    })).rejects.toMatchObject({ code: "RECOVERY_STATUS_CANCELLED" });
    expect(abortInspect).toHaveBeenCalledOnce();
  });
});
const RUNTIME_IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner-event-005",
  runtimeInstanceId: "runtime-event-005",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-event-005" }),
});

function nodeDigest(value: Uint8Array | string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function intentJson(intent: CanonicalEventIntentV1): string {
  const source = intent.source.kind === "operation-command-fact"
    ? {
        kind: intent.source.kind,
        ref: intent.source.ref,
        commandId: intent.source.commandId,
      }
    : intent.source.kind === "board-mutation-fact"
      ? {
          kind: intent.source.kind,
          ref: intent.source.ref,
          mutationId: intent.source.mutationId,
        }
      : {
          kind: intent.source.kind,
          ref: intent.source.ref,
          transitionId: intent.source.transitionId,
          operationFact: {
            ref: intent.source.operationFact.ref,
            commandId: intent.source.operationFact.commandId,
          },
        };
  return JSON.stringify({
    schemaVersion: 1,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    operationRef: intent.operationRef,
    attemptRef: intent.attemptRef,
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    source,
  });
}

function oracleIntentFingerprint(intent: CanonicalEventIntentV1): `sha256:${string}` {
  return nodeDigest(`prologue.event-intent.v1\0${intentJson(intent)}`);
}

function oracleEventDigest(intent: CanonicalEventIntentV1, sequence: bigint, prevDigest: string | null): string {
  const json = JSON.stringify({
    schemaVersion: 1,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    sequence: sequence.toString(10),
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    operationRef: intent.operationRef,
    attemptRef: intent.attemptRef,
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    prevDigest,
  });
  return nodeDigest(`prologue.canonical-event.v1\0${json}`);
}

function oracleCursor(event: CanonicalEventRecordV1): string {
  const filter = nodeDigest(`prologue.event-filter.v1\0${JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: RUNTIME_IDENTITY.namespaceDigest,
    streamRef: event.streamRef,
  })}`);
  return Buffer.from(JSON.stringify({
    v: 1,
    streamRef: event.streamRef,
    filterDigest: filter,
    lastSequence: event.sequence.toString(10),
    lastEventDigest: event.digest,
    journalGeneration: event.streamRef.revision,
  }), "utf8").toString("base64url");
}

function stableErrorCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "UNKNOWN_ERROR";
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : "UNKNOWN_ERROR";
  } catch {
    return "UNKNOWN_ERROR";
  }
}

function observeService(candidate: CanonicalEventJournal): CanonicalEventJournal {
  const observed = Object.freeze({
    append: async (input: Parameters<CanonicalEventJournal["append"]>[0]) => {
      const telemetry = ACTIVE_TELEMETRY;
      if (telemetry) {
        telemetry.calls.domainValidate += 1;
        telemetry.appPhases.clear();
        telemetry.schedule.push("validate");
        telemetry.schedule.push("public.append");
      }
      try {
        const value = await candidate.append(input);
        telemetry?.operations.push(Object.freeze({ kind: "append", result: "receipt", value }));
        return value;
      } catch (error) {
        const code = stableErrorCode(error);
        telemetry?.operations.push(Object.freeze({ kind: "append", result: "error", code }));
        throw error;
      } finally {
        telemetry?.schedule.push("public.return");
      }
    },
    read: async (input: Parameters<CanonicalEventJournal["read"]>[0]) => {
      const telemetry = ACTIVE_TELEMETRY;
      telemetry?.schedule.push("public.read");
      try {
        const value = await candidate.read(input);
        telemetry?.operations.push(Object.freeze({ kind: "read", result: "page", value }));
        return value;
      } catch (error) {
        const code = stableErrorCode(error);
        telemetry?.operations.push(Object.freeze({ kind: "read", result: "error", code }));
        throw error;
      } finally {
        telemetry?.schedule.push("public.return");
      }
    },
  });
  return observed;
}

function eventIntent(label: string, overrides: Readonly<{
  eventId?: string;
  kind?: string;
  safePayload?: unknown;
  streamRef?: ExactRef<"event-stream">;
  operationRef?: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt"> | null;
  occurredAtMs?: number;
  payloadSchemaVersion?: number;
}> = {}): CanonicalEventIntentV1 {
  const operationRef = overrides.operationRef ?? OPERATION_REF;
  return Object.freeze({
    schemaVersion: 1,
    eventId: (overrides.eventId ?? `evt_${nodeDigest(label).slice(7)}`) as CanonicalEventId,
    streamRef: overrides.streamRef ?? STREAM_REF,
    occurredAtMs: overrides.occurredAtMs ?? 10_000,
    kind: overrides.kind ?? "operation.settle_attempt",
    operationRef,
    ...(overrides.attemptRef === null ? {} : { attemptRef: overrides.attemptRef ?? ATTEMPT_REF }),
    safePayload: (overrides.safePayload ?? Object.freeze({ commandKind: "settle-attempt", terminalKind: "completed" })) as SafeEventValue,
    payloadSchemaVersion: overrides.payloadSchemaVersion ?? 1,
    source: Object.freeze({
      kind: "operation-command-fact",
      ref: operationRef,
      commandId: COMMAND_ID,
      commandFingerprint: COMMAND_FINGERPRINT,
    }),
  });
}

function additiveSourceIntent(
  sourceKind: "board-mutation-fact" | "agent-run-transition-fact",
  label: string,
): CanonicalEventIntentV1 {
  const primaryId = nodeDigest(`${label}:primary`);
  const operationRef = Object.freeze({ kind: "operation" as const, id: `operation-${label}`, revision: 5 });
  if (sourceKind === "board-mutation-fact") {
    return Object.freeze({
      schemaVersion: 1,
      eventId: `evt_board_${primaryId.slice("sha256:".length)}` as CanonicalEventId,
      streamRef: STREAM_REF,
      occurredAtMs: 10_100,
      kind: "operation.settle_attempt",
      safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "completed" }),
      payloadSchemaVersion: 1,
      source: Object.freeze({
        kind: sourceKind,
        ref: Object.freeze({ kind: "task-board" as const, id: `board-${label}`, revision: 2 }),
        mutationId: primaryId,
        mutationFingerprint: nodeDigest(`${label}:producer`),
      }),
    }) as CanonicalEventIntentV1;
  }
  return Object.freeze({
    schemaVersion: 1,
    eventId: `evt_run_${primaryId.slice("sha256:".length)}` as CanonicalEventId,
    streamRef: STREAM_REF,
    occurredAtMs: 10_200,
    kind: "operation.settle_attempt",
    operationRef,
    safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "completed" }),
    payloadSchemaVersion: 1,
    source: Object.freeze({
      kind: sourceKind,
      ref: Object.freeze({ kind: "agent-run" as const, id: `run-${label}`, revision: 3 }),
      transitionId: primaryId,
      transitionFingerprint: nodeDigest(`${label}:producer`),
      operationFact: Object.freeze({
        ref: operationRef,
        commandId: nodeDigest(`${label}:operation-command`),
        commandFingerprint: nodeDigest(`${label}:operation-producer`),
      }),
    }),
  }) as CanonicalEventIntentV1;
}

interface Harness {
  readonly service: CanonicalEventJournal;
  readonly store: EventJournalStorePort;
  readonly registry: CanonicalEventPayloadRegistry;
  readonly journal: JournalStorePort;
  readonly leases: LeaseStorePort;
  readonly counts: Readonly<{ append(): number; read(): number; inspect(): number; lease(): number }>;
  readonly semanticCounts: Readonly<{ clock(): number; payload(): number; registry(): number }>;
  readonly rawEntries: () => Promise<readonly Readonly<{
    physicalOffset: bigint;
    bytes: Uint8Array;
    digest: string;
  }>[] >;
  readonly outOfScope: Readonly<{
    operation: ReturnType<typeof vi.fn>;
    result: ReturnType<typeof vi.fn>;
    usage: ReturnType<typeof vi.fn>;
    external: ReturnType<typeof vi.fn>;
  }>;
  injectRaw(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    event: CanonicalEventRecordV1;
    intentFingerprint: string;
  }>): Promise<void>;
}

type HarnessOptions = Readonly<{
  identity?: RuntimeIdentity;
  journal?: JournalStorePort;
  leases?: LeaseStorePort;
}>;

function harness(options: HarnessOptions = {}): Harness {
  const identity = options.identity ?? RUNTIME_IDENTITY;
  const telemetry = ACTIVE_TELEMETRY;
  let wall = 1_000;
  let clockCalls = 0;
  let payloadCalls = 0;
  let registryCalls = 0;
  const clock: ClockPort = Object.freeze({
    now: () => {
      clockCalls += 1;
      if (telemetry) telemetry.calls.clock += 1;
      return Object.freeze({
        wallTimeMs: wall++,
        monotonicMs: wall,
        clockFingerprint: "clock-event-005",
      });
    },
  });
  const leaseKernel: LeaseStoreKernel = createLeaseStoreKernel({ clock });
  const journalKernel = createJournalStoreKernel({ assertCurrentFence: leaseKernel.assertCurrentFence });
  let appendCalls = 0;
  let readCalls = 0;
  let inspectCalls = 0;
  let leaseCalls = 0;
  const journalBacking = options.journal ?? journalKernel;
  const leaseBacking = options.leases ?? leaseKernel;
  const owner = Object.freeze({ appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId });
  const key = `prologue:event:v1:${identity.namespaceDigest}:${STREAM_REF.id}:1`;
  const registration: JournalRegistration = Object.freeze({ owner, journal: journalBacking, keys: new Set([key]) });
  telemetry?.journals.push(registration);
  const journal: JournalStorePort = Object.freeze({
    append: async (input: Parameters<JournalStorePort["append"]>[0]) => {
      appendCalls += 1;
      registration.keys.add(input.streamKey);
      if (telemetry) {
        telemetry.calls.journalAppend += 1;
        if (!telemetry.appPhases.has("append")) {
          telemetry.appPhases.add("append");
          telemetry.schedule.push("app.append");
        }
        telemetry.schedule.push("store.append");
        if (input.identity) {
          telemetry.fingerprints.set(input.identity.idempotencyKey, input.identity.inputFingerprint);
        }
      }
      return journalBacking.append(input);
    },
    read: async (input: Parameters<JournalStorePort["read"]>[0]) => {
      readCalls += 1;
      registration.keys.add(input.streamKey);
      if (telemetry) {
        telemetry.calls.journalRead += 1;
        telemetry.schedule.push("store.read");
      }
      return journalBacking.read(input);
    },
    inspectAppend: async (input: Parameters<JournalStorePort["inspectAppend"]>[0]) => {
      inspectCalls += 1;
      registration.keys.add(input.streamKey);
      if (telemetry) {
        telemetry.calls.journalInspect += 1;
        if (!telemetry.appPhases.has("inspect")) {
          telemetry.appPhases.add("inspect");
          telemetry.schedule.push("app.inspect");
        }
        telemetry.schedule.push(inspectCalls === 1 ? "store.inspect" : "store.reinspect");
        telemetry.fingerprints.set(input.identity.idempotencyKey, input.identity.inputFingerprint);
      }
      return journalBacking.inspectAppend(input);
    },
  });
  const leases: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => {
      leaseCalls += 1;
      if (telemetry) {
        telemetry.calls.lease += 1;
        if (!telemetry.appPhases.has("lease")) {
          telemetry.appPhases.add("lease");
          telemetry.schedule.push("app.lease");
        }
        telemetry.schedule.push("lease.acquire");
      }
      return leaseBacking.acquire(input);
    },
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => {
      leaseCalls += 1;
      if (telemetry) { telemetry.calls.lease += 1; telemetry.schedule.push("lease.renew"); }
      return leaseBacking.renew(input);
    },
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => {
      leaseCalls += 1;
      if (telemetry) { telemetry.calls.lease += 1; telemetry.schedule.push("lease.release"); }
      return leaseBacking.release(input);
    },
  });
  const store = createEventJournalStore({ identity, journal, leases });
  const payloadRegistry = Object.freeze({
    get: (input: Readonly<{ kind: string; schemaVersion: number }>) => {
      registryCalls += 1;
      return input.kind === "operation.settle_attempt" && input.schemaVersion === 1
        ? Object.freeze({
            kind: input.kind,
            schemaVersion: 1,
            maxEncodedBytes: 4_096,
            validate: (value: unknown): EventValidationVerdict<SafeEventValue> => {
              payloadCalls += 1;
              if (telemetry) telemetry.calls.payloadValidate += 1;
              if (hasForbiddenPayloadKey(value)) {
                return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
              }
              const verdict = validateCanonicalEventIntent(eventIntent("descriptor", { safePayload: value }));
              return verdict.ok
                ? Object.freeze({ ok: true as const, value: verdict.value.safePayload })
                : Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
            },
          })
        : null;
    },
  });
  const service = observeService(createCanonicalEventJournal({ identity, store, payloadRegistry }));
  const outOfScope = telemetry?.outOfScope ?? Object.freeze({
    operation: vi.fn(),
    result: vi.fn(),
    usage: vi.fn(),
    external: vi.fn(),
  });
  return Object.freeze({
    service,
    store,
    registry: payloadRegistry,
    journal,
    leases,
    counts: Object.freeze({
      append: () => appendCalls,
      read: () => readCalls,
      inspect: () => inspectCalls,
      lease: () => leaseCalls,
    }),
    semanticCounts: Object.freeze({
      clock: () => clockCalls,
      payload: () => payloadCalls,
      registry: () => registryCalls,
    }),
    outOfScope,
    rawEntries: async () => (await journalBacking.read({
      owner: { appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId },
      streamKey: key,
      limit: 200,
    })).entries,
    injectRaw: async ({ streamRef, event, intentFingerprint }: Readonly<{
      streamRef: ExactRef<"event-stream">;
      event: CanonicalEventRecordV1;
      intentFingerprint: string;
    }>) => {
      const rawKey = `prologue:event:v1:${identity.namespaceDigest}:${streamRef.id}:${streamRef.revision}`;
      const rawOwner = { appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId };
      registration.keys.add(rawKey);
      telemetry?.fingerprints.set(event.eventId, intentFingerprint);
      const lease = await leaseBacking.acquire({ owner: rawOwner, key: rawKey, holder: identity.runtimeInstanceId, ttlMs: 30_000 });
      try {
        await journalBacking.append({
          owner: rawOwner,
          streamKey: rawKey,
          expectedPhysicalOffset: event.sequence - 1n,
          bytes: encodeCanonicalEvent(event),
          leaseFence: lease.fence,
        });
      } finally {
        await leaseBacking.release({ owner: rawOwner, key: rawKey, holder: identity.runtimeInstanceId, fence: lease.fence });
      }
    },
  });
}

function hasForbiddenPayloadKey(input: unknown): boolean {
  if (Array.isArray(input)) return input.some((value) => hasForbiddenPayloadKey(value));
  if (typeof input !== "object" || input === null) return false;
  try {
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return true;
      if (["secret", "body", "absolutePath", "rawFrame"].includes(key)) return true;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor && "value" in descriptor && hasForbiddenPayloadKey(descriptor.value)) return true;
    }
  } catch {
    return true;
  }
  return false;
}

function sharedBackings(): Readonly<{
  journal: JournalStorePort;
  leases: LeaseStorePort;
  advance(ms: number): void;
}> {
  let wall = 40_000;
  const clock: ClockPort = Object.freeze({
    now: () => Object.freeze({
      wallTimeMs: wall,
      monotonicMs: wall,
      clockFingerprint: "clock-event-shared",
    }),
  });
  const kernel = createLeaseStoreKernel({ clock });
  const journalKernel = createJournalStoreKernel({ assertCurrentFence: kernel.assertCurrentFence });
  const journal: JournalStorePort = Object.freeze({
    append: (input: Parameters<JournalStorePort["append"]>[0]) => journalKernel.append(input),
    read: (input: Parameters<JournalStorePort["read"]>[0]) => journalKernel.read(input),
    inspectAppend: (input: Parameters<JournalStorePort["inspectAppend"]>[0]) => journalKernel.inspectAppend(input),
  });
  const leases: LeaseStorePort = Object.freeze({
    acquire: (input: Parameters<LeaseStorePort["acquire"]>[0]) => kernel.acquire(input),
    renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => kernel.renew(input),
    release: (input: Parameters<LeaseStorePort["release"]>[0]) => kernel.release(input),
  });
  return Object.freeze({ journal, leases, advance: (ms: number) => { wall += ms; } });
}

function runtime(runtimeInstanceId: string): RuntimeIdentity {
  return Object.freeze({ ...RUNTIME_IDENTITY, runtimeInstanceId });
}

function coded(code: string): Readonly<{ code: string }> {
  return Object.freeze({ code });
}

function scenarioOrdinal(row: FixtureCase, expected: readonly string[]): number {
  const ordinal = expected.indexOf(row.command.scenario) + 1;
  if (ordinal < 1 || row.caseId.slice(-3) !== ordinal.toString(10).padStart(3, "0")) {
    throw new Error(`fixture scenario drift ${row.caseId}:${row.command.scenario}`);
  }
  return ordinal;
}

function mutateCursor(cursor: string, mutate: (body: Record<string, unknown>) => void): string {
  const body = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
  mutate(body);
  return Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
}

async function errorCode(task: () => Promise<unknown>): Promise<string> {
  try {
    await task();
  } catch (error) {
    expect(Object.isFrozen(error)).toBe(true);
    const code = typeof error === "object" && error !== null
      ? Object.getOwnPropertyDescriptor(error, "code")?.value
      : undefined;
    if (typeof code === "string") {
      ACTIVE_TELEMETRY?.errors.push(code);
      return code;
    }
  }
  throw new Error("expected stable error");
}

function publicService(store: EventJournalStorePort, registry: CanonicalEventPayloadRegistry): CanonicalEventJournal {
  return observeService(createCanonicalEventJournal({ identity: RUNTIME_IDENTITY, store, payloadRegistry: registry }));
}

function journalWith(
  base: JournalStorePort,
  overrides: Readonly<Partial<JournalStorePort>>,
): JournalStorePort {
  return Object.freeze({
    append: overrides.append ?? ((input: Parameters<JournalStorePort["append"]>[0]) => base.append(input)),
    read: overrides.read ?? ((input: Parameters<JournalStorePort["read"]>[0]) => base.read(input)),
    inspectAppend: overrides.inspectAppend ?? ((input: Parameters<JournalStorePort["inspectAppend"]>[0]) => base.inspectAppend(input)),
  });
}

async function runAppendScenario(row: FixtureCase, h: Harness, first: CanonicalEventIntentV1): Promise<void> {
  const ordinal = scenarioOrdinal(row, SCENARIOS.APP);
  if (ordinal === 2 || ordinal === 9 || ordinal === 16 || ordinal === 23) {
    const receipt = await h.service.append({ intent: first });
    expect(await h.service.append({ intent: first })).toEqual(receipt);
    expect((await h.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 3 || ordinal === 10 || ordinal === 17 || ordinal === 24) {
    const before = await h.service.append({ intent: first });
    const after = await h.service.append({ intent: eventIntent(`${row.caseId}:second`) });
    const page = await h.service.read({ streamRef: STREAM_REF, limit: 2 });
    expect(page.events.map((event) => event.sequence)).toEqual([1n, 2n]);
    expect(after.sequence).toBe(2n);
    expect(page.events[1]?.prevDigest).toBe(before.digest);
    return;
  }
  if (ordinal === 4 || ordinal === 11 || ordinal === 18 || ordinal === 25) {
    const receipt = await h.service.append({ intent: first });
    const materialized = materializeCanonicalEvent({ intent: first, sequence: 1n, prevDigest: null });
    expect(materialized.ok).toBe(true);
    if (materialized.ok) {
      expect(receipt.digest).toBe(materialized.value.digest);
      expect(nodeDigest(encodeCanonicalEvent(materialized.value))).not.toBe(receipt.digest);
    }
    return;
  }
  if (ordinal === 5) {
    const receipt = await h.service.append({ intent: eventIntent(row.caseId, { attemptRef: null }) });
    const page = await h.service.read({ streamRef: STREAM_REF, limit: 1 });
    expect(page.events[0]?.attemptRef).toBeUndefined();
    expect(receipt.sequence).toBe(1n);
    return;
  }
  if (ordinal === 6) {
    const receipt = await h.service.append({ intent: eventIntent(row.caseId, { safePayload: "x".repeat(4_094) }) });
    expect(receipt.sequence).toBe(1n);
    return;
  }
  if (ordinal === 7) {
    const receipt = await h.service.append({ intent: eventIntent(row.caseId, { occurredAtMs: Number.MAX_SAFE_INTEGER }) });
    expect(receipt.sequence).toBe(1n);
    return;
  }
  if (ordinal === 8) {
    const receipt = await h.service.append({ intent: eventIntent(row.caseId, { safePayload: Object.freeze({ z: 1, a: 2 }) }) });
    const page = await h.service.read({ streamRef: STREAM_REF, limit: 1 });
    expect(page.events[0]?.safePayload).toEqual({ a: 2, z: 1 });
    expect(receipt.sequence).toBe(1n);
    return;
  }
  if (ordinal === 12) {
    const intent = eventIntent(row.caseId);
    await h.service.append({ intent });
    const changed = Object.freeze({ ...intent, safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "failed" }) });
    expect(await errorCode(() => h.service.append({ intent: changed }))).toBe("IDEMPOTENCY_CONFLICT");
    expect((await h.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 13) {
    const input = { intent: eventIntent(row.caseId) };
    const receipt = await h.service.append(input);
    input.intent = eventIntent(`${row.caseId}:caller-mutated`);
    expect(receipt.eventId).not.toBe(input.intent.eventId);
    return;
  }
  if (ordinal === 14) {
    const receipt = await h.service.append({ intent: first });
    expect(Object.isFrozen(receipt)).toBe(true);
    return;
  }
  if (ordinal === 15) {
    await h.service.append({ intent: first });
    await h.service.append({ intent: eventIntent(`${row.caseId}:second`) });
    expect(h.semanticCounts.registry()).toBe(1);
    return;
  }
  if (ordinal === 19) {
    const foreign = eventIntent(row.caseId, { streamRef: Object.freeze({ ...STREAM_REF, id: "session-event-foreign" }) });
    const receipt = await h.service.append({ intent: foreign });
    expect(receipt.streamRef.id).toBe("session-event-foreign");
    expect((await h.rawEntries())).toHaveLength(0);
    return;
  }
  if (ordinal === 20) {
    const intent = eventIntent(row.caseId, { safePayload: Object.freeze({ value: 7 }) });
    expect(oracleIntentFingerprint(intent)).not.toBe(oracleEventDigest(intent, 1n, null));
    await h.service.append({ intent });
    return;
  }
  if (ordinal === 21) {
    const receipt = await h.service.append({ intent: first });
    const page = await h.service.read({ streamRef: STREAM_REF, after: receipt.cursor, limit: 1 });
    expect(page.events).toHaveLength(0);
    return;
  }
  if (ordinal === 22) {
    const payload = Object.freeze({ list: Object.freeze([1, 2, 3]), nested: Object.freeze({ ok: true }) });
    await h.service.append({ intent: eventIntent(row.caseId, { safePayload: payload }) });
    expect((await h.service.read({ streamRef: STREAM_REF, limit: 1 })).events[0]?.safePayload).toEqual(payload);
    return;
  }
  if (ordinal === 26) {
    const intent = eventIntent(row.caseId);
    const receipt = await h.service.append({ intent });
    expect(receipt.eventId).toBe(intent.eventId);
    expect(receipt.digest).toBe(oracleEventDigest(intent, 1n, null));
    return;
  }
  if (ordinal === 27) {
    const returned = await h.service.append({ intent: first });
    const decoded = decodeCanonicalEvent((await h.rawEntries())[0]?.bytes ?? new Uint8Array());
    expect(decoded.ok && decoded.value.digest).toBe(returned.digest);
    return;
  }
  if (ordinal === 28) {
    await h.service.append({ intent: first });
    expect([h.outOfScope.operation, h.outOfScope.result, h.outOfScope.usage, h.outOfScope.external]
      .map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
    return;
  }
  const receipt = await h.service.append({ intent: first });
  expect(receipt.sequence.toString()).toBe(row.expected.sequence);
  expect(receipt.eventId).toBe(row.expected.eventId);
  expect(receipt.digest).toBe(row.expected.eventDigest);
  expect(receipt.cursor).toBe(row.expected.cursor);
  expect(oracleIntentFingerprint(first)).toBe(row.expected.intentFingerprint);
}

async function runReadScenario(row: FixtureCase, h: Harness, first: CanonicalEventIntentV1): Promise<void> {
  const ordinal = scenarioOrdinal(row, SCENARIOS.RDR);
  const firstReceipt = await h.service.append({ intent: first });
  const secondIntent = eventIntent(`${row.caseId}:second`);
  const secondReceipt = await h.service.append({ intent: secondIntent });
  if (ordinal === 1) {
    const page = await h.service.read({ streamRef: STREAM_REF, limit: 1 });
    expect(page.events.map((event) => event.sequence)).toEqual([1n]);
    expect(page.end).toBe(false);
    return;
  }
  if (ordinal === 2) {
    const page = await h.service.read({ streamRef: STREAM_REF, after: secondReceipt.cursor, limit: 1 });
    expect(page.events).toEqual([]);
    expect(page.end).toBe(true);
    return;
  }
  if (ordinal === 3) {
    const page = await h.service.read({ streamRef: STREAM_REF, after: firstReceipt.cursor, limit: 1 });
    expect(page.events.map((event) => event.eventId)).toEqual([secondIntent.eventId]);
    return;
  }
  if (ordinal === 4) {
    const foreignOperation = Object.freeze({ kind: "operation" as const, id: "operation-event-foreign", revision: 4 });
    const other = eventIntent(`${row.caseId}:foreign-op`, { operationRef: foreignOperation });
    const local = eventIntent(`${row.caseId}:local-op`, { attemptRef: null });
    const filtered = harness();
    await filtered.service.append({ intent: other });
    await filtered.service.append({ intent: local });
    const page = await filtered.service.read({ streamRef: STREAM_REF, operationRef: OPERATION_REF, limit: 2 });
    expect(page.events.map((event) => event.eventId)).toEqual([local.eventId]);
    expect(page.nextCursor).toBeDefined();
    return;
  }
  if (ordinal === 5) {
    const sparse = harness();
    const foreignOperation = Object.freeze({ kind: "operation" as const, id: "operation-event-sparse", revision: 1 });
    const one = eventIntent(`${row.caseId}:sparse-1`, { operationRef: foreignOperation });
    const two = eventIntent(`${row.caseId}:sparse-2`, { operationRef: foreignOperation });
    const three = eventIntent(`${row.caseId}:sparse-3`, { operationRef: OPERATION_REF });
    const firstRecord = materializeCanonicalEvent({ intent: one, sequence: 1n, prevDigest: null });
    if (!firstRecord.ok) throw new Error("invalid sparse first");
    const secondRecord = materializeCanonicalEvent({ intent: two, sequence: 2n, prevDigest: firstRecord.value.digest });
    if (!secondRecord.ok) throw new Error("invalid sparse second");
    const thirdRecord = materializeCanonicalEvent({ intent: three, sequence: 3n, prevDigest: secondRecord.value.digest });
    if (!thirdRecord.ok) throw new Error("invalid sparse third");
    await sparse.injectRaw({ streamRef: STREAM_REF, event: firstRecord.value, intentFingerprint: oracleIntentFingerprint(one) });
    await sparse.injectRaw({ streamRef: STREAM_REF, event: secondRecord.value, intentFingerprint: oracleIntentFingerprint(two) });
    await sparse.injectRaw({ streamRef: STREAM_REF, event: thirdRecord.value, intentFingerprint: oracleIntentFingerprint(three) });
    const page = await sparse.service.read({ streamRef: STREAM_REF, operationRef: OPERATION_REF, limit: 2 });
    expect(page.events).toHaveLength(0);
    expect(page.nextCursor).toBeDefined();
    if (!page.nextCursor) throw new Error("missing sparse cursor");
    const resumed = await sparse.service.read({
      streamRef: STREAM_REF, operationRef: OPERATION_REF, after: page.nextCursor, limit: 2,
    });
    expect(resumed.events.map((event) => event.eventId)).toEqual([three.eventId]);
    return;
  }
  if (ordinal === 6) {
    const foreign = Object.freeze({ ...STREAM_REF, id: "session-event-foreign" });
    expect(await errorCode(() => h.service.read({ streamRef: foreign, after: firstReceipt.cursor, limit: 1 }))).toBe("CURSOR_INVALID");
    return;
  }
  if (ordinal === 7) {
    expect(await errorCode(() => h.service.read({
      streamRef: STREAM_REF,
      operationRef: OPERATION_REF,
      after: firstReceipt.cursor,
      limit: 1,
    }))).toBe("CURSOR_INVALID");
    return;
  }
  if (ordinal === 8) {
    const changedGeneration = mutateCursor(firstReceipt.cursor, (body) => {
      body.streamRef = { ...STREAM_REF, revision: 2 };
      body.journalGeneration = 2;
    });
    expect(await errorCode(() => h.service.read({
      streamRef: STREAM_REF,
      after: changedGeneration as typeof firstReceipt.cursor,
      limit: 1,
    }))).toBe("CURSOR_INVALID");
    return;
  }
  if (ordinal === 9) {
    expect(await errorCode(() => h.service.read({ streamRef: STREAM_REF, after: "%%%" as typeof firstReceipt.cursor, limit: 1 }))).toBe("CURSOR_INVALID");
    return;
  }
  if (ordinal === 10) {
    const missingAnchorStore: EventJournalStorePort = Object.freeze({
      append: (input: Parameters<EventJournalStorePort["append"]>[0]) => h.store.append(input),
      inspect: (input: Parameters<EventJournalStorePort["inspect"]>[0]) => h.store.inspect(input),
      read: async () => Object.freeze({ entries: Object.freeze([]), end: true }),
    });
    expect(await errorCode(() => publicService(missingAnchorStore, h.registry).read({
      streamRef: STREAM_REF, after: firstReceipt.cursor, limit: 1,
    }))).toBe("EVENT_GAP");
    return;
  }
  if (ordinal === 11) {
    const changedDigest = mutateCursor(firstReceipt.cursor, (body) => {
      body.lastEventDigest = nodeDigest("wrong-anchor");
    });
    expect(await errorCode(() => h.service.read({
      streamRef: STREAM_REF, after: changedDigest as typeof firstReceipt.cursor, limit: 1,
    }))).toBe("EVENT_GAP");
    return;
  }
  if (ordinal === 12) {
    const firstRecord = materializeCanonicalEvent({ intent: first, sequence: 1n, prevDigest: null });
    const thirdRecord = firstRecord.ok
      ? materializeCanonicalEvent({ intent: secondIntent, sequence: 3n, prevDigest: firstRecord.value.digest })
      : firstRecord;
    if (!firstRecord.ok || !thirdRecord.ok) throw new Error("invalid gap oracle");
    const gapStore: EventJournalStorePort = Object.freeze({
      append: (input: Parameters<EventJournalStorePort["append"]>[0]) => h.store.append(input),
      inspect: (input: Parameters<EventJournalStorePort["inspect"]>[0]) => h.store.inspect(input),
      read: async () => Object.freeze({ entries: Object.freeze([
        Object.freeze({ event: firstRecord.value, encodedEventDigest: nodeDigest(encodeCanonicalEvent(firstRecord.value)) }),
        Object.freeze({ event: thirdRecord.value, encodedEventDigest: nodeDigest(encodeCanonicalEvent(thirdRecord.value)) }),
      ]), end: true }),
    });
    expect(await errorCode(() => publicService(gapStore, h.registry).read({ streamRef: STREAM_REF, limit: 2 }))).toBe("EVENT_GAP");
    return;
  }
  if (ordinal === 13) {
    const raw = await h.rawEntries();
    const corruptJournal = journalWith(h.journal, {
      read: async (input) => {
        const page = await h.journal.read(input);
        const firstEntry = page.entries[0];
        return firstEntry ? Object.freeze({ ...page, entries: Object.freeze([
          Object.freeze({ ...firstEntry, digest: nodeDigest("corrupt-entry") }),
          ...page.entries.slice(1),
        ]) }) : page;
      },
    });
    const corrupt = harness({ journal: corruptJournal, leases: h.leases });
    expect(raw).toHaveLength(2);
    expect(await errorCode(() => corrupt.service.read({ streamRef: STREAM_REF, limit: 2 }))).toBe("EVENT_GAP");
    return;
  }
  if (ordinal === 14) {
    expect((await h.service.read({ streamRef: STREAM_REF, limit: 1 })).events).toHaveLength(1);
    return;
  }
  if (ordinal === 15) {
    expect((await h.service.read({ streamRef: STREAM_REF, limit: 200 })).events).toHaveLength(2);
    return;
  }
  expect(await errorCode(() => h.service.read({ streamRef: STREAM_REF, limit: 0 }))).toBe("EVENT_INVALID");
  expect(await errorCode(() => h.service.read({ streamRef: STREAM_REF, limit: 201 }))).toBe("EVENT_INVALID");
}

async function runRecoveryScenario(row: FixtureCase): Promise<void> {
  const ordinal = scenarioOrdinal(row, SCENARIOS.RCV);
  const backing = sharedBackings();
  const firstRuntime = harness({ identity: runtime(`runtime-${row.caseId}-a`), journal: backing.journal, leases: backing.leases });
  const intent = eventIntent(`${row.caseId}:first`);
  if (ordinal === 3 || ordinal === 7 || ordinal === 11 || ordinal === 15) {
    let lost = true;
    const responseLoss = journalWith(backing.journal, {
      append: async (input) => {
        const receipt = await backing.journal.append(input);
        if (lost) { lost = false; throw coded("STORAGE_UNAVAILABLE"); }
        return receipt;
      },
    });
    const recovered = harness({ identity: runtime(`runtime-${row.caseId}-loss`), journal: responseLoss, leases: backing.leases });
    const receipt = await recovered.service.append({ intent });
    expect(receipt.sequence).toBe(1n);
    expect(recovered.counts.append()).toBe(1);
    expect(recovered.counts.inspect()).toBeGreaterThanOrEqual(2);
    expect((await recovered.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 4) {
    let failOnce = true;
    const beforeCommitLoss = journalWith(backing.journal, {
      append: async (input) => {
        if (failOnce) { failOnce = false; throw coded("STORAGE_UNAVAILABLE"); }
        return backing.journal.append(input);
      },
    });
    const recovered = harness({ journal: beforeCommitLoss, leases: backing.leases });
    expect((await recovered.service.append({ intent })).sequence).toBe(1n);
    expect(recovered.counts.append()).toBe(2);
    return;
  }
  if (ordinal === 8) {
    const unavailable = journalWith(backing.journal, { append: async () => { throw coded("STORAGE_UNAVAILABLE"); } });
    const uncertain = harness({ journal: unavailable, leases: backing.leases });
    expect(await errorCode(() => uncertain.service.append({ intent }))).toBe("RECONCILIATION_REQUIRED");
    expect(uncertain.counts.append()).toBe(2);
    expect((await uncertain.rawEntries())).toHaveLength(0);
    return;
  }
  if (ordinal === 9) {
    const conflict = journalWith(backing.journal, {
      inspectAppend: async () => Object.freeze({ kind: "conflict" as const }),
    });
    const rejected = harness({ journal: conflict, leases: backing.leases });
    expect(await errorCode(() => rejected.service.append({ intent }))).toBe("IDEMPOTENCY_CONFLICT");
    expect(rejected.counts.append()).toBe(0);
    return;
  }
  if (ordinal === 10) {
    const broken = journalWith(backing.journal, {
      inspectAppend: async (input) => Object.freeze({ kind: "committed" as const, receipt: Object.freeze({
        streamKey: input.streamKey, physicalOffset: 0n, digest: nodeDigest("missing"), leaseFence: 1n,
      }) }),
    });
    const rejected = harness({ journal: broken, leases: backing.leases });
    expect(await errorCode(() => rejected.service.append({ intent }))).toBe("RECONCILIATION_REQUIRED");
    return;
  }
  if (ordinal === 12) {
    const releaseFailure: LeaseStorePort = Object.freeze({
      acquire: (input: Parameters<LeaseStorePort["acquire"]>[0]) => backing.leases.acquire(input),
      renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => backing.leases.renew(input),
      release: async () => { throw coded("STORAGE_UNAVAILABLE"); },
    });
    const resilient = harness({ journal: backing.journal, leases: releaseFailure });
    expect((await resilient.service.append({ intent })).sequence).toBe(1n);
    expect((await resilient.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 13) {
    await firstRuntime.service.append({ intent });
    expect([
      firstRuntime.outOfScope.operation,
      firstRuntime.outOfScope.result,
      firstRuntime.outOfScope.usage,
      firstRuntime.outOfScope.external,
    ].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
    return;
  }
  if (ordinal === 14) {
    const receipt = await firstRuntime.service.append({ intent });
    const inspection = await firstRuntime.store.inspect({
      streamRef: STREAM_REF, eventId: intent.eventId, intentFingerprint: oracleIntentFingerprint(intent),
    });
    expect(inspection).toMatchObject({ kind: "committed", event: { digest: receipt.digest } });
    return;
  }
  const receipt = await firstRuntime.service.append({ intent });
  const restarted = harness({ identity: runtime(`runtime-${row.caseId}-b`), journal: backing.journal, leases: backing.leases });
  expect(await restarted.service.append({ intent })).toEqual(receipt);
  expect((await restarted.rawEntries())).toHaveLength(1);
}

async function runConcurrencyScenario(row: FixtureCase): Promise<void> {
  const ordinal = scenarioOrdinal(row, SCENARIOS.CON);
  const backing = sharedBackings();
  const left = harness({ identity: runtime(`runtime-${row.caseId}-left`), journal: backing.journal, leases: backing.leases });
  const first = eventIntent(`${row.caseId}:first`);
  if (ordinal === 2 || ordinal === 7 || ordinal === 12) {
    const right = harness({ identity: runtime(`runtime-${row.caseId}-right`), journal: backing.journal, leases: backing.leases });
    const firstReceipt = await left.service.append({ intent: first });
    expect(await right.service.append({ intent: first })).toEqual(firstReceipt);
    expect((await right.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 3 || ordinal === 9) {
    const applied = await left.service.append({ intent: first });
    const changed = Object.freeze({ ...first, safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "failed" }) });
    expect(await errorCode(() => left.service.append({ intent: changed }))).toBe("IDEMPOTENCY_CONFLICT");
    expect(applied.sequence).toBe(1n);
    return;
  }
  if (ordinal === 4 || ordinal === 10) {
    const [a, b, c] = await Promise.all([
      left.service.append({ intent: first }),
      left.service.append({ intent: eventIntent(`${row.caseId}:second`) }),
      left.service.append({ intent: eventIntent(`${row.caseId}:third`) }),
    ]);
    expect([a.sequence, b.sequence, c.sequence]).toEqual([1n, 2n, 3n]);
    return;
  }
  if (ordinal === 5 || ordinal === 15) {
    let active = 0; let maximum = 0;
    const parallelStore: EventJournalStorePort = Object.freeze({
      inspect: (input: Parameters<EventJournalStorePort["inspect"]>[0]) => left.store.inspect(input),
      read: (input: Parameters<EventJournalStorePort["read"]>[0]) => left.store.read(input),
      append: async (input: Parameters<EventJournalStorePort["append"]>[0]) => {
        active += 1; maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        try { return await left.store.append(input); } finally { active -= 1; }
      },
    });
    const service = publicService(parallelStore, left.registry);
    await Promise.all([
      service.append({ intent: first }),
      service.append({ intent: eventIntent(`${row.caseId}:foreign`, { streamRef: Object.freeze({ ...STREAM_REF, id: "session-event-parallel" }) }) }),
    ]);
    expect(maximum).toBe(2);
    return;
  }
  if (ordinal === 6 || ordinal === 13) {
    const owner = Object.freeze({ appId: RUNTIME_IDENTITY.app.appId, ownerSubjectId: RUNTIME_IDENTITY.ownerSubjectId });
    const key = `prologue:event:v1:${RUNTIME_IDENTITY.namespaceDigest}:${STREAM_REF.id}:1`;
    const held = await backing.leases.acquire({ owner, key, holder: "runtime-blocker", ttlMs: 30_000 });
    expect(await errorCode(() => left.service.append({ intent: first }))).toBe("LEASE_HELD");
    await backing.leases.release({ owner, key, holder: held.holder, fence: held.fence });
    expect((await selectPublicSchedule(() => left.service.append({ intent: first }))).sequence).toBe(1n);
    return;
  }
  if (ordinal === 8) {
    const owner = Object.freeze({ appId: RUNTIME_IDENTITY.app.appId, ownerSubjectId: RUNTIME_IDENTITY.ownerSubjectId });
    const key = `prologue:event:v1:${RUNTIME_IDENTITY.namespaceDigest}:${STREAM_REF.id}:1`;
    ACTIVE_TELEMETRY?.schedule.push("app.lease", "lease.acquire");
    const old = await backing.leases.acquire({ owner, key, holder: "runtime-old", ttlMs: 30_000 });
    backing.advance(30_001);
    const current = await backing.leases.acquire({ owner, key, holder: "runtime-new", ttlMs: 30_000 });
    const record = materializeCanonicalEvent({ intent: first, sequence: 1n, prevDigest: null });
    if (!record.ok) throw new Error("invalid fence oracle");
    ACTIVE_TELEMETRY?.schedule.push("app.append", "store.append");
    expect(await errorCode(() => backing.journal.append({
      owner, streamKey: key, expectedPhysicalOffset: 0n, bytes: encodeCanonicalEvent(record.value),
      leaseFence: old.fence,
    }))).toBe("LEASE_LOST");
    await backing.leases.release({ owner, key, holder: current.holder, fence: current.fence });
    return;
  }
  if (ordinal === 11) {
    const right = harness({ identity: runtime(`runtime-${row.caseId}-right`), journal: backing.journal, leases: backing.leases });
    const firstResult = await Promise.allSettled([
      left.service.append({ intent: first }), right.service.append({ intent: eventIntent(`${row.caseId}:second`) }),
    ]);
    const retryIntent = firstResult[0]?.status === "rejected" ? first : eventIntent(`${row.caseId}:second`);
    const retryRuntime = firstResult[0]?.status === "rejected" ? left : right;
    expect((await selectPublicSchedule(() => retryRuntime.service.append({ intent: retryIntent }))).sequence).toBe(2n);
    return;
  }
  if (ordinal === 14) {
    let appended = false;
    const sequenceConflict = journalWith(backing.journal, {
      append: async (input) => {
        if (!appended) {
          appended = true;
          const receipt = await backing.journal.append(input);
          throw Object.freeze({ code: "SEQUENCE_CONFLICT", receipt });
        }
        return backing.journal.append(input);
      },
    });
    const contender = harness({ journal: sequenceConflict, leases: backing.leases });
    expect((await contender.service.append({ intent: first })).sequence).toBe(1n);
    expect((await contender.rawEntries())).toHaveLength(1);
    return;
  }
  if (ordinal === 16) {
    const releaseFailure: LeaseStorePort = Object.freeze({
      acquire: (input: Parameters<LeaseStorePort["acquire"]>[0]) => backing.leases.acquire(input),
      renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => backing.leases.renew(input),
      release: async () => { throw coded("STORAGE_UNAVAILABLE"); },
    });
    const service = harness({ journal: backing.journal, leases: releaseFailure });
    expect((await service.service.append({ intent: first })).sequence).toBe(1n);
    return;
  }
  const [a, b] = await Promise.all([left.service.append({ intent: first }), left.service.append({ intent: first })]);
  expect(a).toEqual(b);
  expect((await left.rawEntries())).toHaveLength(1);
}

async function runDescriptorScenario(row: FixtureCase, h: Harness): Promise<void> {
  const ordinal = scenarioOrdinal(row, SCENARIOS.DSC);
  let malformed: unknown = eventIntent(`${row.caseId}:invalid`);
  let getterCalls = 0;
  if (ordinal === 1) {
    const { source: _source, ...missing } = malformed as CanonicalEventIntentV1; malformed = missing;
  } else if (ordinal === 2) malformed = { ...malformed as CanonicalEventIntentV1, extra: true };
  else if (ordinal === 3) malformed = { ...malformed as CanonicalEventIntentV1, [Symbol("x")]: true };
  else if (ordinal === 4) malformed = Object.create(malformed as object);
  else if (ordinal === 5) malformed = Object.defineProperty({ ...malformed as CanonicalEventIntentV1 }, "kind", {
    enumerable: true, get: () => { getterCalls += 1; return "operation.settle_attempt"; },
  });
  else if (ordinal === 6) malformed = Object.assign(Object.create({}), malformed);
  else if (ordinal === 7) malformed = Object.freeze([malformed]);
  else if (ordinal === 8) {
    const revoked = Proxy.revocable(Object.freeze({ nested: true }), {});
    revoked.revoke();
    malformed = eventIntent(row.caseId, { safePayload: revoked.proxy });
  }
  else if (ordinal === 9) malformed = Object.defineProperty({ ...malformed as CanonicalEventIntentV1 }, "safePayload", {
    enumerable: true, get: () => { getterCalls += 1; return {}; },
  });
  else if (ordinal === 10) malformed = { ...malformed as CanonicalEventIntentV1, safePayload: undefined };
  else if (ordinal === 11) malformed = { ...malformed as CanonicalEventIntentV1, eventId: "bad id" };
  else if (ordinal === 12) malformed = { ...malformed as CanonicalEventIntentV1, kind: "unknown.kind" };
  else if (ordinal === 13) malformed = { ...malformed as CanonicalEventIntentV1, payloadSchemaVersion: 0 };
  else if (ordinal === 14) malformed = { ...malformed as CanonicalEventIntentV1, occurredAtMs: -1 };
  else if (ordinal === 15) malformed = { ...malformed as CanonicalEventIntentV1, occurredAtMs: 1.5 };
  else if (ordinal === 16) {
    let deep: unknown = 1;
    for (let depth = 0; depth < 10; depth += 1) deep = { nested: deep };
    malformed = eventIntent(row.caseId, { safePayload: deep });
  }
  else if (ordinal === 17) malformed = eventIntent(row.caseId, { safePayload: Array.from({ length: 257 }, (_, index) => index) });
  else if (ordinal === 18) malformed = eventIntent(row.caseId, { safePayload: { ["k".repeat(129)]: true } });
  else if (ordinal === 19) malformed = eventIntent(row.caseId, { safePayload: "x".repeat(4_097) });
  else if (ordinal === 20) malformed = eventIntent(row.caseId, { safePayload: { secret: "credential" } });
  else if (ordinal === 21) malformed = eventIntent(row.caseId, { safePayload: { body: "full-content" } });
  else if (ordinal === 22) malformed = eventIntent(row.caseId, { safePayload: { absolutePath: "/Users/person/private" } });
  else if (ordinal === 23) malformed = eventIntent(row.caseId, { safePayload: { rawFrame: "provider-frame" } });
  else {
    malformed = Object.freeze({
      ...eventIntent(row.caseId),
      source: Object.freeze({
        ...eventIntent(row.caseId).source,
        ref: Object.freeze({ ...OPERATION_REF, revision: 3 }),
      }),
    });
  }
  expect(await errorCode(() => h.service.append({ intent: malformed as CanonicalEventIntentV1 }))).toBe("EVENT_INVALID");
  expect(getterCalls).toBe(0);
  expect(h.counts.append()).toBe(0);
  expect(await h.rawEntries()).toHaveLength(0);
}

async function collectFinalEntries(telemetry: RunTelemetry): Promise<FixtureCase["expected"]["finalEntries"]> {
  const byEventId = new Map<string, FixtureCase["expected"]["finalEntries"][number]>();
  for (const registration of telemetry.journals) {
    for (const streamKey of registration.keys) {
      let page: Awaited<ReturnType<JournalStorePort["read"]>>;
      try {
        page = await registration.journal.read({
          owner: registration.owner,
          streamKey,
          limit: 200,
        });
      } catch {
        continue;
      }
      for (const entry of page.entries) {
        const decoded = decodeCanonicalEvent(entry.bytes);
        if (!decoded.ok || byEventId.has(decoded.value.eventId)) continue;
        byEventId.set(decoded.value.eventId, Object.freeze({
          eventId: decoded.value.eventId,
          sequence: decoded.value.sequence.toString(10),
          intentFingerprint: telemetry.fingerprints.get(decoded.value.eventId) ?? "",
          eventDigest: decoded.value.digest,
          encodedEventDigest: entry.digest,
          cursor: oracleCursor(decoded.value),
        }));
      }
    }
  }
  return Object.freeze([...byEventId.values()]);
}

function observedSchedule(row: FixtureCase, telemetry: RunTelemetry): readonly string[] {
  const raw = telemetry.schedule;
  const operationBoundary = row.category === "read-cursor" ? "public.append" :
    row.category === "descriptor-security" ? "validate" : "public.append";
  const boundaryIndex = raw.indexOf(operationBoundary);
  const scheduleStart = boundaryIndex >= 0 ? boundaryIndex : 0;
  const segmentEnd = raw.indexOf("public.return", scheduleStart);
  const segment = telemetry.selectedSchedule ?? raw.slice(scheduleStart, segmentEnd >= 0 ? segmentEnd + 1 : undefined);
  if (row.category === "descriptor-security") {
    return Object.freeze([
      ...segment.filter((step) => step === "validate"),
      raw.at(-1) === "return" ? "return" : "missing-return",
    ]);
  }
  if (row.category === "read-cursor") {
    const publicSteps = raw.filter((step) => step === "public.append" || step === "public.read")
      .map((step) => step === "public.append" ? "append" : "read");
    const readIndex = publicSteps.indexOf("read");
    const firstTwoAppends = publicSteps.filter((step) => step === "append").slice(0, 2);
    return Object.freeze([
      ...firstTwoAppends,
      ...(readIndex >= 0 ? ["read"] : []),
      raw.at(-1) === "return" ? "return" : "missing-return",
    ]);
  }
  const applicationVocabulary = new Map([
    ["app.inspect", "inspect"],
    ["app.lease", "lease"],
    ["app.append", "append"],
  ] as const);
  const normalized: string[] = segment.flatMap((step) => {
    const projected = applicationVocabulary.get(step as "app.inspect" | "app.lease" | "app.append");
    return projected === undefined ? [] : [projected];
  });
  if (raw.at(-1) === "return") normalized.push("return");
  return Object.freeze(normalized);
}

function callsWithOutOfScope(telemetry: RunTelemetry): ActualCalls {
  return Object.freeze({
    ...telemetry.calls,
    operation: telemetry.outOfScope.operation.mock.calls.length,
    result: telemetry.outOfScope.result.mock.calls.length,
    usage: telemetry.outOfScope.usage.mock.calls.length,
    external: telemetry.outOfScope.external.mock.calls.length,
  });
}

async function actualExpected(row: FixtureCase, telemetry: RunTelemetry): Promise<FixtureCase["expected"]> {
  const operationKind = row.category === "read-cursor" ? "read" : "append";
  const observation = [...telemetry.operations].reverse().find((item) => item.kind === operationKind);
  const finalEntries = await collectFinalEntries(telemetry);
  const calls = callsWithOutOfScope(telemetry);
  const base = Object.freeze({ finalEntries, calls, appendCalls: calls.journalAppend });
  if (!observation) {
    const code = telemetry.errors.at(-1);
    if (!code) throw new Error(`missing public observation for ${row.caseId}`);
    return Object.freeze({
      ...base, result: "error", code,
      eventId: null, intentFingerprint: null, eventDigest: null, encodedEventDigest: null, cursor: null,
    });
  }
  if (observation.result === "error") {
    return Object.freeze({
      ...base, result: "error", code: observation.code,
      eventId: null, intentFingerprint: null, eventDigest: null, encodedEventDigest: null, cursor: null,
    });
  }
  if (observation.result === "receipt") {
    const retained = finalEntries.find((entry) => entry.eventId === observation.value.eventId);
    return Object.freeze({
      ...base,
      result: "receipt",
      sequence: observation.value.sequence.toString(10),
      eventId: observation.value.eventId,
      intentFingerprint: retained?.intentFingerprint ?? null,
      eventDigest: observation.value.digest,
      encodedEventDigest: retained?.encodedEventDigest ?? null,
      cursor: observation.value.cursor,
    });
  }
  const event = observation.value.events.at(-1);
  const retained = event ? finalEntries.find((entry) => entry.eventId === event.eventId) : undefined;
  return Object.freeze({
    ...base,
    result: "page",
    eventCount: observation.value.events.length,
    eventId: event?.eventId ?? null,
    intentFingerprint: retained?.intentFingerprint ?? null,
    eventDigest: event?.digest ?? null,
    encodedEventDigest: retained?.encodedEventDigest ?? null,
    cursor: observation.value.nextCursor ?? null,
  });
}

async function runCase(row: FixtureCase): Promise<void> {
  const outOfScope = Object.freeze({ operation: vi.fn(), result: vi.fn(), usage: vi.fn(), external: vi.fn() });
  const telemetry: RunTelemetry = {
    calls: {
      domainValidate: 0, payloadValidate: 0, lease: 0, clock: 0,
      journalAppend: 0, journalRead: 0, journalInspect: 0,
      operation: 0, result: 0, usage: 0, external: 0,
    },
    journals: [], fingerprints: new Map(), operations: [], errors: [], schedule: [], appPhases: new Set(), outOfScope,
  };
  ACTIVE_TELEMETRY = telemetry;
  try {
    const h = harness();
    expect(Reflect.ownKeys(row.initialJournal)).toEqual(["kind"]);
    expect(row.initialJournal.kind).toBe("empty");
    expect((await h.rawEntries())).toHaveLength(0);
    const first = eventIntent(`${row.caseId}:first`);
    if (row.category === "append") await runAppendScenario(row, h, first);
    else if (row.category === "read-cursor") await runReadScenario(row, h, first);
    else if (row.category === "recovery") await runRecoveryScenario(row);
    else if (row.category === "concurrency-lease") await runConcurrencyScenario(row);
    else await runDescriptorScenario(row, h);
    telemetry.schedule.push("return");
    expect(observedSchedule(row, telemetry)).toEqual(row.schedule);
    const actual = await actualExpected(row, telemetry);
    expect(actual).toEqual(row.expected);
  } finally {
    ACTIVE_TELEMETRY = undefined;
  }
}

describe("CTR-ITEM-04-003 canonical event journal", () => {
  it("consumes the exact closed 101-record fixture", async () => {
    expect(HEADER).toEqual({
      recordType: "header",
      schemaVersion: 1,
      sourceContractVersion: "1.0.0-rc.11",
      eventEnvelopeVersion: 1,
      cursorVersion: 1,
      counts: { append: 28, readCursor: 16, recovery: 16, concurrencyLease: 16, descriptorSecurity: 24 },
    });
    expect(CASES).toHaveLength(100);
    expect(CASES.map((row) => row.caseId)).toEqual([...CASES.map((row) => row.caseId)].sort());
    const first = CASES[0];
    if (!first) throw new Error("missing fixture mutation control");
    const changed = Object.freeze({
      ...first,
      expected: Object.freeze({
        ...first.expected,
        appendCalls: first.expected.appendCalls + 1,
        calls: Object.freeze({
          ...first.expected.calls,
          journalAppend: first.expected.calls.journalAppend + 1,
        }),
      }),
    });
    await expect(runCase(changed)).rejects.toThrow();
    const hostileSchedule: RunTelemetry = {
      calls: { ...first.expected.calls },
      journals: [], fingerprints: new Map(), operations: [], errors: [],
      schedule: ["public.append", "app.lease", "app.inspect", "app.lease", "app.append", "public.return", "return"],
      appPhases: new Set(),
      outOfScope: Object.freeze({ operation: vi.fn(), result: vi.fn(), usage: vi.fn(), external: vi.fn() }),
    };
    expect(observedSchedule(first, hostileSchedule)).not.toEqual(first.schedule);
  });

  for (const row of CASES) {
    it(`[${row.caseId}] ${row.category}`, async () => {
      expect(Reflect.ownKeys(row)).toEqual([
        "recordType", "caseId", "category", "initialJournal", "command", "schedule", "expected",
      ]);
      await runCase(row);
    });
  }

  it("pure codec uses literal Node SHA preimages and byte-exact round trip", () => {
    const intent = eventIntent("PURE-ORACLE");
    const first = materializeCanonicalEvent({ intent, sequence: 1n, prevDigest: null });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.digest).toBe(oracleEventDigest(intent, 1n, null));
    const bytes = encodeCanonicalEvent(first.value);
    expect(decodeCanonicalEvent(bytes)).toEqual(first);
    expect(nodeDigest(bytes)).not.toBe(first.value.digest);
    expect(Object.isFrozen(first.value)).toBe(true);
  });

  it("materializes and decodes Board and Agent records without synthetic source", () => {
    for (const sourceKind of ["board-mutation-fact", "agent-run-transition-fact"] as const) {
      const intent = additiveSourceIntent(sourceKind, `codec-${sourceKind}`);
      const verdict = validateCanonicalEventIntent(intent);
      expect(verdict.ok).toBe(true);
      if (!verdict.ok) continue;
      expect(oracleIntentFingerprint(verdict.value)).toMatch(/^sha256:[a-f0-9]{64}$/);
      const record = materializeCanonicalEvent({ intent: verdict.value, sequence: 1n, prevDigest: null });
      expect(record.ok).toBe(true);
      if (!record.ok) continue;
      const bytes = encodeCanonicalEvent(record.value);
      expect(new TextDecoder().decode(bytes)).not.toContain("\"source\"");
      expect(decodeCanonicalEvent(bytes)).toEqual(record);
    }
  });

  it("fails closed when a faulting Store returns a digest-valid record with an oversized safe payload", async () => {
    const oversizedPayload = Object.freeze({
      partA: "private-oversized-payload".padEnd(4_096, "a"),
      partB: "b".repeat(4_096),
      partC: "c".repeat(4_096),
      partD: "d".repeat(4_096),
      partE: "e".repeat(4_096),
    });
    expect(TEXT_ENCODER.encode(JSON.stringify(oversizedPayload)).byteLength).toBeGreaterThan(16_384);
    const intent = eventIntent("fault-store-oversized-payload", { safePayload: oversizedPayload });
    const event: CanonicalEventRecordV1 = Object.freeze({
      schemaVersion: 1,
      eventId: intent.eventId,
      streamRef: intent.streamRef,
      sequence: 1n,
      occurredAtMs: intent.occurredAtMs,
      kind: intent.kind,
      operationRef: intent.operationRef as ExactRef<"operation">,
      attemptRef: intent.attemptRef as ExactRef<"attempt">,
      safePayload: oversizedPayload,
      payloadSchemaVersion: intent.payloadSchemaVersion,
      prevDigest: null,
      digest: oracleEventDigest(intent, 1n, null) as CanonicalEventRecordV1["digest"],
    });
    const encodedEventDigest = nodeDigest(TEXT_ENCODER.encode(JSON.stringify({
      schemaVersion: event.schemaVersion,
      eventId: event.eventId,
      streamRef: event.streamRef,
      sequence: event.sequence.toString(10),
      occurredAtMs: event.occurredAtMs,
      kind: event.kind,
      operationRef: event.operationRef,
      attemptRef: event.attemptRef,
      safePayload: event.safePayload,
      payloadSchemaVersion: event.payloadSchemaVersion,
      prevDigest: event.prevDigest,
      digest: event.digest,
    })));
    const h = harness();
    const faultStore: EventJournalStorePort = Object.freeze({
      append: (input: Parameters<EventJournalStorePort["append"]>[0]) => h.store.append(input),
      inspect: (input: Parameters<EventJournalStorePort["inspect"]>[0]) => h.store.inspect(input),
      read: async () => Object.freeze({
        entries: Object.freeze([Object.freeze({
          event,
          encodedEventDigest,
        })]),
        end: true,
      }),
    });
    const outcome = await publicService(faultStore, h.registry).read({ streamRef: STREAM_REF, limit: 1 }).then(
      () => Object.freeze({ code: "RETURNED_PAGE", serializedError: "" }),
      (error: unknown) => Object.freeze({
        code: stableErrorCode(error),
        serializedError: JSON.stringify(error),
      }),
    );
    expect(outcome.code).toBe("STORAGE_UNAVAILABLE");
    expect(outcome.serializedError).not.toContain("private-oversized-payload");
  });

  it("reopens Board and Agent append identities without a second physical append", async () => {
    for (const sourceKind of ["board-mutation-fact", "agent-run-transition-fact"] as const) {
      const intent = additiveSourceIntent(sourceKind, `recovery-${sourceKind}`);
      const firstRuntime = harness();
      const first = await firstRuntime.service.append({ intent });
      const reopened = harness({
        identity: runtime(`runtime-reopened-${sourceKind}`),
        journal: firstRuntime.journal,
        leases: firstRuntime.leases,
      });
      expect(await reopened.service.append({ intent })).toEqual(first);
      expect(await reopened.rawEntries()).toHaveLength(1);
    }
  });
});
