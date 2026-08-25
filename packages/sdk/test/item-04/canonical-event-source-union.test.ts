import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AtomicStorePort, JournalStorePort } from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { createCanonicalEventJournal } from "../../src/session/core/application/event-journal.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import {
  decodeCanonicalEvent,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  validateCanonicalEventIntent,
  type CanonicalEventIntentV1,
  type CanonicalEventId,
  type CanonicalEventPayloadRegistry,
  type EventDigest,
  type SafeEventValue,
} from "../../src/session/core/domain/event.js";
import { createEventJournalStore } from "../../src/session/adapters/event-journal-store.js";
import type { EventJournalStorePort } from "../../src/session/core/ports/event-journal-store.js";
import {
  createOperationRepository,
  encodeOperationStoredRecordV1,
} from "../../src/session/adapters/atomic-operation-repository.js";
import type { OperationStoredRecordV1 } from "../../src/session/core/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Category = "positive" | "negative" | "compatibility" | "fingerprint" | "codec-materialize" | "recovery";
type Mutation = Readonly<{ path: string; value: unknown }>;
type FixtureCase = Readonly<{
  caseId: string;
  category: Category;
  proof?: "operation-event-id-owner" | "operation-intent-fingerprint" | "operation-command-fact-wire";
  intent: unknown;
  primaryMutation?: Mutation;
  producerMutation?: Mutation;
  secondaryProducerMutation?: Mutation;
  conflictMutation?: Mutation;
  expected: Readonly<{
    validation: "valid" | "EVENT_INVALID";
    sourceKind?: string;
    operationRef?: "present" | "absent";
    attemptRef?: "present" | "absent";
    repositoryRelation?: "STORAGE_CORRUPT";
    intentFingerprint?: EventDigest;
    recordSource?: "absent";
    replayed?: true;
    conflict?: "IDEMPOTENCY_CONFLICT";
    appendCount?: 1;
    commandId?: EventDigest;
    commandFingerprint?: EventDigest;
    storedValueDigest?: EventDigest;
  }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-123";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type OracleSource =
  | Readonly<{ kind: "operation-command-fact"; ref: unknown; commandId: EventDigest; commandFingerprint: EventDigest }>
  | Readonly<{ kind: "board-mutation-fact"; ref: unknown; mutationId: EventDigest; mutationFingerprint: EventDigest }>
  | Readonly<{
      kind: "agent-run-transition-fact";
      ref: unknown;
      transitionId: EventDigest;
      transitionFingerprint: EventDigest;
      operationFact: Readonly<{ ref: unknown; commandId: EventDigest; commandFingerprint: EventDigest }>;
    }>;
type OracleIntent = Readonly<{
  schemaVersion: 1;
  eventId: string;
  streamRef: unknown;
  occurredAtMs: number;
  kind: string;
  operationRef?: unknown;
  attemptRef?: unknown;
  safePayload: unknown;
  payloadSchemaVersion: number;
  source: OracleSource;
}>;

const FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-04/canonical-event-source-union-v1.json", import.meta.url),
  "utf8",
)) as Fixture;
function digest(value: string | Uint8Array): EventDigest {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function sourcePreimage(source: OracleSource): unknown {
  if (source.kind === "operation-command-fact") {
    return { kind: source.kind, ref: source.ref, commandId: source.commandId };
  }
  if (source.kind === "board-mutation-fact") {
    return { kind: source.kind, ref: source.ref, mutationId: source.mutationId };
  }
  return {
    kind: source.kind,
    ref: source.ref,
    transitionId: source.transitionId,
    operationFact: { ref: source.operationFact.ref, commandId: source.operationFact.commandId },
  };
}

function oracleIntentJson(raw: unknown): string {
  const intent = raw as OracleIntent;
  return JSON.stringify({
    schemaVersion: intent.schemaVersion,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    ...(Object.hasOwn(intent, "operationRef") ? { operationRef: intent.operationRef } : {}),
    ...(Object.hasOwn(intent, "attemptRef") ? { attemptRef: intent.attemptRef } : {}),
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    source: sourcePreimage(intent.source),
  });
}

function oracleIntentFingerprint(raw: unknown): EventDigest {
  return digest(`prologue.event-intent.v1\0${oracleIntentJson(raw)}`);
}

function oracleEventDigest(intent: CanonicalEventIntentV1, sequence: bigint, prevDigest: EventDigest | null): EventDigest {
  return digest(`prologue.canonical-event.v1\0${JSON.stringify({
    schemaVersion: 1,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    sequence: sequence.toString(10),
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    ...(intent.operationRef ? { operationRef: intent.operationRef } : {}),
    ...(intent.attemptRef ? { attemptRef: intent.attemptRef } : {}),
    safePayload: intent.safePayload,
    payloadSchemaVersion: intent.payloadSchemaVersion,
    prevDigest,
  })}`);
}

function stableCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "UNKNOWN";
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  return descriptor && "value" in descriptor && typeof descriptor.value === "string"
    ? descriptor.value
    : "UNKNOWN";
}

function isRecursivelyFrozen(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null || seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  return Reflect.ownKeys(value).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && "value" in descriptor && isRecursivelyFrozen(descriptor.value, seen);
  });
}

function mutatePath(raw: unknown, mutation: Mutation): unknown {
  const cloned = structuredClone(raw) as object;
  const parts = mutation.path.split(".");
  let cursor: object = cloned;
  for (const part of parts.slice(0, -1)) {
    const descriptor = Object.getOwnPropertyDescriptor(cursor, part);
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "object" || descriptor.value === null) {
      throw new Error(`invalid fixture mutation path ${mutation.path}`);
    }
    cursor = descriptor.value as object;
  }
  const last = parts.at(-1);
  if (!last || !Object.hasOwn(cursor, last)) throw new Error(`invalid fixture mutation path ${mutation.path}`);
  Object.defineProperty(cursor, last, { value: mutation.value, writable: true, enumerable: true, configurable: true });
  return cloned;
}

const RUNTIME_IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner-source-union",
  runtimeInstanceId: "runtime-source-union-a",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-source-union" }),
});

function payloadRegistry(): CanonicalEventPayloadRegistry {
  return Object.freeze({
    get: ({ kind, schemaVersion }: Readonly<{ kind: string; schemaVersion: number }>) => Object.freeze({
      kind,
      schemaVersion,
      maxEncodedBytes: 16_384,
      validate: (value: unknown) => Object.freeze({ ok: true as const, value: value as SafeEventValue }),
    }),
  });
}

async function candidateIntentFingerprint(intent: CanonicalEventIntentV1): Promise<EventDigest> {
  let captured: EventDigest | undefined;
  const store: EventJournalStorePort = Object.freeze({
    append: async (input: Parameters<EventJournalStorePort["append"]>[0]) => {
      captured = input.intentFingerprint;
      const event = materializeCanonicalEvent({ intent: input.intent, sequence: 1n, prevDigest: null });
      if (!event.ok) throw new Error("fixture materialization failed");
      return Object.freeze({
        event: event.value,
        encodedEventDigest: digest(encodeCanonicalEvent(event.value)),
        replayed: false,
      });
    },
    read: async () => Object.freeze({ entries: Object.freeze([]), end: true }),
    inspect: async () => Object.freeze({ kind: "absent" as const }),
  });
  await createCanonicalEventJournal({ identity: RUNTIME_IDENTITY, store, payloadRegistry: payloadRegistry() })
    .append({ intent });
  if (!captured) throw new Error("candidate did not send an intent fingerprint");
  return captured;
}

async function assertInvalidBeforeStore(raw: unknown): Promise<void> {
  let appendCalls = 0;
  const store: EventJournalStorePort = Object.freeze({
    append: async () => {
      appendCalls += 1;
      throw new Error("unexpected append");
    },
    read: async () => Object.freeze({ entries: Object.freeze([]), end: true }),
    inspect: async () => Object.freeze({ kind: "absent" as const }),
  });
  try {
    await createCanonicalEventJournal({ identity: RUNTIME_IDENTITY, store, payloadRegistry: payloadRegistry() })
      .append({ intent: raw as CanonicalEventIntentV1 });
    throw new Error("expected EVENT_INVALID");
  } catch (error) {
    expect(stableCode(error)).toBe("EVENT_INVALID");
  }
  expect(appendCalls).toBe(0);
}

async function recoveryProof(
  intent: CanonicalEventIntentV1,
  changedIntent: CanonicalEventIntentV1,
): Promise<Readonly<{ sameReceipt: boolean; conflict: string; appendCount: number }>> {
  let now = 4_000;
  const leases = createLeaseStoreKernel({ clock: Object.freeze({ now: () => Object.freeze({
    wallTimeMs: now++, monotonicMs: now, clockFingerprint: "clock-source-union",
  }) }) });
  const backing = createJournalStoreKernel({ assertCurrentFence: leases.assertCurrentFence });
  let appendCount = 0;
  let loseResponse = true;
  const lossy: JournalStorePort = Object.freeze({
    read: (input: Parameters<JournalStorePort["read"]>[0]) => backing.read(input),
    inspectAppend: (input: Parameters<JournalStorePort["inspectAppend"]>[0]) => backing.inspectAppend(input),
    append: async (input: Parameters<JournalStorePort["append"]>[0]) => {
      appendCount += 1;
      const receipt = await backing.append(input);
      if (loseResponse) {
        loseResponse = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return receipt;
    },
  });
  const firstStore = createEventJournalStore({ identity: RUNTIME_IDENTITY, journal: lossy, leases });
  const firstJournal = createCanonicalEventJournal({
    identity: RUNTIME_IDENTITY,
    store: firstStore,
    payloadRegistry: payloadRegistry(),
  });
  const first = await firstJournal.append({ intent });
  const reopenedIdentity: RuntimeIdentity = Object.freeze({ ...RUNTIME_IDENTITY, runtimeInstanceId: "runtime-source-union-b" });
  const reopenedStore = createEventJournalStore({ identity: reopenedIdentity, journal: backing, leases });
  const reopened = createCanonicalEventJournal({
    identity: reopenedIdentity,
    store: reopenedStore,
    payloadRegistry: payloadRegistry(),
  });
  const replay = await reopened.append({ intent });
  let conflict = "NONE";
  try {
    await reopened.append({ intent: changedIntent });
  } catch (error) {
    conflict = stableCode(error);
  }
  return Object.freeze({
    sameReceipt: first.streamRef.kind === replay.streamRef.kind &&
      first.streamRef.id === replay.streamRef.id &&
      first.streamRef.revision === replay.streamRef.revision &&
      first.sequence === replay.sequence &&
      first.eventId === replay.eventId &&
      first.digest === replay.digest &&
      first.cursor === replay.cursor,
    conflict,
    appendCount,
  });
}

function operationHarness(): Readonly<{
  service: ReturnType<typeof createOperationApplicationService>;
  repository: ReturnType<typeof createOperationRepository>;
}> {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004",
    runtimeInstanceId: "runtime-004",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-004" }),
  });
  let leaseTime = 1_000;
  let operationTime = 2_000;
  const leaseKernel = createLeaseStoreKernel({ clock: Object.freeze({ now: () => Object.freeze({
    wallTimeMs: ++leaseTime,
    monotonicMs: leaseTime,
    clockFingerprint: "clock-lease-004",
  }) }) });
  const atomicStore: AtomicStorePort = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore: leaseKernel });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({ sampleClock: () => Object.freeze({
      wallTimeMs: ++operationTime,
      monotonicMs: operationTime,
      clockFingerprint: "clock-operation-004",
    }) }),
  });
  return Object.freeze({ service, repository });
}

async function prepareAcceptedCommandFact(): Promise<Awaited<ReturnType<ReturnType<typeof createOperationRepository>["get"]>>> {
  const harness = operationHarness();
  await harness.service.prepare({
    kind: "model_call",
    sessionRef: Object.freeze({ kind: "session", id: "session-004", revision: 1 }),
    operationId: "operation-cmd-01-prepare",
    inputFingerprint: digest("CMD-01-PREPARE:input"),
    idempotencyKey: "CMD-01-PREPARE:prepare",
  });
  return harness.repository.get("operation-cmd-01-prepare");
}

async function prepareEventCommandFact(): Promise<NonNullable<Awaited<ReturnType<ReturnType<typeof createOperationRepository>["get"]>>>> {
  const harness = operationHarness();
  const prepared = await harness.service.prepare({
    kind: "model_call",
    sessionRef: Object.freeze({ kind: "session", id: "session-source-union", revision: 1 }),
    operationId: "operation-source-union-relation",
    inputFingerprint: digest("source-union:input"),
    idempotencyKey: "source-union:prepare",
  });
  const attempted = await harness.service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: "attempt-source-union-relation",
    idempotencyKey: "source-union:attempt",
  });
  const dispatched = await harness.service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
    dispatchFingerprint: digest("source-union:dispatch"),
    idempotencyKey: "source-union:dispatch",
  });
  await harness.service.settleAttempt({
    operationRef: dispatched.committedOperationRef,
    attemptRef: dispatched.changedAttemptRef as ExactRef<"attempt">,
    outcome: Object.freeze({ kind: "completed" }),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
    resultResourceRefs: Object.freeze([]),
    terminalFingerprint: digest("source-union:terminal"),
    idempotencyKey: "source-union:settle",
  });
  const stored = await harness.repository.get("operation-source-union-relation");
  if (!stored) throw new Error("missing event command fact");
  return stored;
}

describe("CTR-ITEM-04-003 additive canonical event source union", () => {
  it("consumes the exact 24-row fixture with the frozen category counts", () => {
    expect(Reflect.ownKeys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect({ schemaVersion: FIXTURE.schemaVersion, fixtureId: FIXTURE.fixtureId, contractVersion: FIXTURE.contractVersion })
      .toEqual({ schemaVersion: 1, fixtureId: "FX-ITEM-04-123", contractVersion: 1 });
    expect(FIXTURE.cases).toHaveLength(24);
    expect(FIXTURE.cases.reduce<Record<Category, number>>((counts, row) => {
      counts[row.category] += 1;
      return counts;
    }, { positive: 0, negative: 0, compatibility: 0, fingerprint: 0, "codec-materialize": 0, recovery: 0 }))
      .toEqual({ positive: 3, negative: 10, compatibility: 3, fingerprint: 3, "codec-materialize": 2, recovery: 3 });
  });

  for (const row of FIXTURE.cases) {
    it(`[${row.caseId}] ${row.category}`, async () => {
      const raw = structuredClone(row.intent);
      const verdict = validateCanonicalEventIntent(raw);
      if (row.expected.validation === "EVENT_INVALID") {
        expect(verdict).toEqual({ ok: false, code: "EVENT_INVALID" });
        await assertInvalidBeforeStore(raw);
        return;
      }
      expect(verdict.ok).toBe(true);
      if (!verdict.ok) return;
      expect(verdict.value).not.toBe(raw);
      expect(isRecursivelyFrozen(verdict.value)).toBe(true);
      expect(await candidateIntentFingerprint(verdict.value)).toBe(oracleIntentFingerprint(raw));

      if (row.category === "positive") {
        expect(verdict.value.source.kind).toBe(row.expected.sourceKind);
        expect(Object.hasOwn(verdict.value, "operationRef") ? "present" : "absent").toBe(row.expected.operationRef);
        expect(Object.hasOwn(verdict.value, "attemptRef") ? "present" : "absent").toBe(row.expected.attemptRef);
      }
      if (row.expected.intentFingerprint) {
        expect(oracleIntentFingerprint(raw)).toBe(row.expected.intentFingerprint);
      }
      if (row.category === "fingerprint") {
        if (!row.primaryMutation || !row.producerMutation) throw new Error("missing fingerprint mutations");
        const primary = validateCanonicalEventIntent(mutatePath(raw, row.primaryMutation));
        const producer = validateCanonicalEventIntent(mutatePath(raw, row.producerMutation));
        expect(primary.ok).toBe(true);
        expect(producer.ok).toBe(true);
        if (!primary.ok || !producer.ok) return;
        expect(await candidateIntentFingerprint(primary.value)).not.toBe(row.expected.intentFingerprint);
        expect(await candidateIntentFingerprint(producer.value)).toBe(row.expected.intentFingerprint);
        if (row.secondaryProducerMutation) {
          const secondary = validateCanonicalEventIntent(mutatePath(raw, row.secondaryProducerMutation));
          expect(secondary.ok).toBe(true);
          if (secondary.ok) {
            expect(await candidateIntentFingerprint(secondary.value)).toBe(row.expected.intentFingerprint);
          }
        }
      }
      if (row.category === "codec-materialize") {
        const materialized = materializeCanonicalEvent({ intent: verdict.value, sequence: 1n, prevDigest: null });
        expect(materialized.ok).toBe(true);
        if (!materialized.ok) return;
        expect(materialized.value.digest).toBe(oracleEventDigest(verdict.value, 1n, null));
        const bytes = encodeCanonicalEvent(materialized.value);
        expect(new TextDecoder().decode(bytes)).not.toContain("\"source\"");
        expect(decodeCanonicalEvent(bytes)).toEqual(materialized);
      }
      if (row.category === "recovery") {
        if (!row.conflictMutation) throw new Error("missing recovery conflict mutation");
        const changed = validateCanonicalEventIntent(mutatePath(raw, row.conflictMutation));
        expect(changed.ok).toBe(true);
        if (!changed.ok) return;
        const recovered = await recoveryProof(verdict.value, changed.value);
        expect(recovered).toEqual({
          sameReceipt: row.expected.replayed,
          conflict: row.expected.conflict,
          appendCount: row.expected.appendCount,
        });
      }
    });
  }

  it("rejects missing, extra, inherited, and accessor keys in every source branch without invoking getters", () => {
    const positives = FIXTURE.cases.filter((row) => row.category === "positive");
    for (const row of positives) {
      const raw = structuredClone(row.intent) as OracleIntent;
      const requiredField = raw.source.kind === "operation-command-fact"
        ? "commandFingerprint"
        : raw.source.kind === "board-mutation-fact"
          ? "mutationFingerprint"
          : "transitionFingerprint";
      const missing = Object.fromEntries(Object.entries(raw.source).filter(([key]) => key !== requiredField));
      expect(validateCanonicalEventIntent({ ...raw, source: missing })).toEqual({ ok: false, code: "EVENT_INVALID" });
      expect(validateCanonicalEventIntent({ ...raw, source: { ...raw.source, extra: true } })).toEqual({
        ok: false,
        code: "EVENT_INVALID",
      });
      expect(validateCanonicalEventIntent({ ...raw, source: Object.create(raw.source) })).toEqual({
        ok: false,
        code: "EVENT_INVALID",
      });
      let getterCalls = 0;
      const accessor = Object.fromEntries(Object.entries(raw.source));
      Object.defineProperty(accessor, "kind", {
        enumerable: true,
        get: () => {
          getterCalls += 1;
          return raw.source.kind;
        },
      });
      expect(validateCanonicalEventIntent({ ...raw, source: accessor })).toEqual({ ok: false, code: "EVENT_INVALID" });
      expect(getterCalls).toBe(0);
    }
  });

  it("keeps Operation event-id relation owned by the repository", async () => {
    const row = FIXTURE.cases.find((candidate) => candidate.proof === "operation-event-id-owner");
    if (!row) throw new Error("missing operation relation row");
    expect(validateCanonicalEventIntent(row.intent).ok).toBe(true);
    const stored = await prepareEventCommandFact();
    const last = stored.record.commandFacts.at(-1);
    if (!last?.eventIntent) throw new Error("missing retained event intent");
    const unrelatedEventId = (row.intent as OracleIntent).eventId as CanonicalEventId;
    const changedFact = Object.freeze({
      ...last,
      eventIntent: Object.freeze({ ...last.eventIntent, eventId: unrelatedEventId }),
    });
    const changed: OperationStoredRecordV1 = Object.freeze({
      ...stored.record,
      commandFacts: Object.freeze([...stored.record.commandFacts.slice(0, -1), changedFact]),
    });
    try {
      encodeOperationStoredRecordV1(changed);
      throw new Error("expected repository relation rejection");
    } catch (error) {
      expect(stableCode(error)).toBe(row.expected.repositoryRelation);
    }
  });

  it("keeps the accepted Operation command fact fingerprint and wire literals", async () => {
    const row = FIXTURE.cases.find((candidate) => candidate.proof === "operation-command-fact-wire");
    if (!row) throw new Error("missing operation command wire row");
    const stored = await prepareAcceptedCommandFact();
    if (!stored) throw new Error("missing accepted command fact");
    expect(stored.record.commandFacts[0]).toMatchObject({
      commandId: row.expected.commandId,
      commandFingerprint: row.expected.commandFingerprint,
    });
    expect(stored.valueDigest).toBe(row.expected.storedValueDigest);
    expect(digest(encodeOperationStoredRecordV1(stored.record))).toBe(row.expected.storedValueDigest);
  });
});
