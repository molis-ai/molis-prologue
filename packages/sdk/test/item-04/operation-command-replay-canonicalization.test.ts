import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseStorePort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type OperationApplicationService,
  type OperationMutationReceipt,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import type {
  OperationCommandFactV1,
  OperationRepository,
} from "../../src/session/core/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const DOMAIN_CALLS = vi.hoisted(() => ({ transitions: 0 }));

vi.mock("../../src/session/core/domain/operation-aggregate.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/session/core/domain/operation-aggregate.js")>();
  return {
    ...actual,
    transitionOperation: (input: unknown) => {
      DOMAIN_CALLS.transitions += 1;
      return actual.transitionOperation(input);
    },
  };
});

type Command = "mark-receiving" | "settle-attempt" | "mark-unknown" | "reconcile-attempt" | "cancel-operation";
type Payload = Readonly<Record<string, unknown>>;
type PositiveCase = Readonly<{
  command: Command;
  payload: string;
  expectedPreimageBytes: number;
  expectedFingerprint: `sha256:${string}`;
  schedule: readonly ["first", "read", "replay"];
}>;
type DriftCase = Readonly<{ command: Command; base: string; changed: string; field: string }>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-125";
  contractVersion: 1;
  refs: Readonly<Record<string, ExactRef<"result-resource" | "usage-receipt">>>;
  payloads: Readonly<Record<Command, Readonly<Record<string, Payload>>>>;
  positiveCases: readonly PositiveCase[];
  driftCases: readonly DriftCase[];
  recoveryCases: readonly Readonly<{ command: "settle-attempt"; payload: string; mode: "response-loss" | "restart" }>[];
  controls: readonly Readonly<{ command: "settle-attempt" | "fail-validation" | "cancel-operation"; kind: "binding-mismatch" | "no-attempt-replay" }>[];
}>;

const FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-04/operation-command-replay-canonicalization-v1.json", import.meta.url),
  "utf8",
)) as Fixture;
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-replay-125", revision: 1 });
const TEXT_ENCODER = new TextEncoder();

function digest(value: string | Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

type Counts = Readonly<{ clock: number; domain: number; commits: number; usageGets: number }>;
type Harness = Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: OperationRepository;
  service: OperationApplicationService;
  freshService(): OperationApplicationService;
  counts(): Counts;
  reset(): void;
  loseNextCommit(): void;
  seedUsage(payload: Payload): void;
}>;

function makeHarness(): Harness {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-replay-125",
    runtimeInstanceId: "runtime-replay-125",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-replay-125" }),
  });
  let leaseTime = 1_000;
  let operationTime = 2_000;
  let clock = 0;
  let commits = 0;
  let usageGets = 0;
  let domainBaseline = DOMAIN_CALLS.transitions;
  let loseCommit = false;
  const usageDigests = new Map<string, string>();
  const leaseKernel = createLeaseStoreKernel({ clock: Object.freeze({ now: () => Object.freeze({
    wallTimeMs: ++leaseTime,
    monotonicMs: leaseTime,
    clockFingerprint: "clock-lease-replay-125",
  }) }) });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-replay-125"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => atomicKernel.get(input),
    list: <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      commits += 1;
      const receipt = await atomicKernel.commit(input);
      if (loseCommit) {
        loseCommit = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return receipt;
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: (input) => leaseKernel.acquire(input),
    renew: (input) => leaseKernel.renew(input),
    release: (input) => leaseKernel.release(input),
  });
  const effects = Object.freeze({ sampleClock: () => {
    clock += 1;
    operationTime += 1;
    return Object.freeze({
      wallTimeMs: operationTime,
      monotonicMs: operationTime,
      clockFingerprint: "clock-operation-replay-125",
    });
  } });
  const usageReceipts = Object.freeze({ get: async (input: unknown) => {
    usageGets += 1;
    const ref = (input as Readonly<{ ref?: ExactRef<"usage-receipt"> }>).ref;
    const receiptDigest = ref && usageDigests.get(`${ref.id}:${ref.revision}`);
    return receiptDigest ? Object.freeze({ receiptDigest }) : null;
  } });
  const makeService = (runtimeInstanceId: string): OperationApplicationService => {
    const identity = Object.freeze({ ...runtimeIdentity, runtimeInstanceId });
    const repository = createOperationRepository({ runtimeIdentity: identity, atomicStore, leaseStore });
    return createOperationApplicationService({ runtimeIdentity: identity, repository, effects, usageReceipts });
  };
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const service = createOperationApplicationService({ runtimeIdentity, repository, effects, usageReceipts });
  return Object.freeze({
    runtimeIdentity,
    repository,
    service,
    freshService: () => makeService(`runtime-replay-125-restart-${operationTime}`),
    counts: () => Object.freeze({
      clock,
      domain: DOMAIN_CALLS.transitions - domainBaseline,
      commits,
      usageGets,
    }),
    reset: () => {
      clock = 0;
      commits = 0;
      usageGets = 0;
      domainBaseline = DOMAIN_CALLS.transitions;
    },
    loseNextCommit: () => { loseCommit = true; },
    seedUsage: (payload) => {
      usageDigests.clear();
      const refs = payload.usageReceiptRefs;
      const digests = payload.usageReceiptDigests;
      if (!Array.isArray(refs) || !Array.isArray(digests)) return;
      for (let index = 0; index < refs.length; index += 1) {
        const ref = refs[index] as ExactRef<"usage-receipt"> | undefined;
        const value = digests[index];
        if (ref && typeof value === "string") usageDigests.set(`${ref.id}:${ref.revision}`, value);
      }
    },
  });
}

type Seeded = Readonly<{
  operationRef: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
}>;

async function seed(
  service: OperationApplicationService,
  command: Command,
  label: string,
  seedPayload?: Payload,
): Promise<Seeded> {
  const prepared = await service.prepare({
    kind: "model_call",
    sessionRef: SESSION_REF,
    operationId: `operation-replay-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  if (command === "cancel-operation") {
    const attempted = await service.prepareAttempt({
      operationRef: prepared.committedOperationRef,
      attemptId: `attempt-replay-${label}`,
      idempotencyKey: `${label}:attempt`,
    });
    return Object.freeze({ operationRef: attempted.committedOperationRef, attemptRef: attempted.changedAttemptRef });
  }
  const attempted = await service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-replay-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
  const dispatched = await service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef!,
    dispatchFingerprint: digest(`${label}:dispatch`),
    idempotencyKey: `${label}:dispatch`,
  });
  if (command !== "reconcile-attempt") {
    return Object.freeze({ operationRef: dispatched.committedOperationRef, attemptRef: dispatched.changedAttemptRef });
  }
  const unknown = await service.markAttemptUnknown({
    operationRef: dispatched.committedOperationRef,
    attemptRef: dispatched.changedAttemptRef!,
    evidenceDigest: seedPayload?.evidenceDigest as `sha256:${string}` ?? digest(`${label}:seed-unknown`),
    reasonCode: "seed-unknown",
    idempotencyKey: `${label}:seed-unknown`,
  });
  return Object.freeze({ operationRef: unknown.committedOperationRef, attemptRef: unknown.changedAttemptRef });
}

function payload(command: Command, name: string): Payload {
  const value = FIXTURE.payloads[command][name];
  if (!value) throw new Error(`missing payload ${command}:${name}`);
  return value;
}

function commandInput(command: Command, seeded: Seeded, value: Payload, key: string): Readonly<Record<string, unknown>> {
  return Object.freeze({
    operationRef: seeded.operationRef,
    ...(seeded.attemptRef ? { attemptRef: seeded.attemptRef } : {}),
    ...value,
    idempotencyKey: key,
  });
}

async function execute(
  service: OperationApplicationService,
  command: Command,
  input: Readonly<Record<string, unknown>>,
): Promise<OperationMutationReceipt> {
  if (command === "mark-receiving") {
    return service.markReceiving(input as unknown as Parameters<OperationApplicationService["markReceiving"]>[0]);
  }
  if (command === "settle-attempt") {
    return service.settleAttempt(input as unknown as Parameters<OperationApplicationService["settleAttempt"]>[0]);
  }
  if (command === "mark-unknown") {
    return service.markAttemptUnknown(input as unknown as Parameters<OperationApplicationService["markAttemptUnknown"]>[0]);
  }
  if (command === "reconcile-attempt") {
    return service.reconcileAttempt(input as unknown as Parameters<OperationApplicationService["reconcileAttempt"]>[0]);
  }
  return service.cancel(input as unknown as Parameters<OperationApplicationService["cancel"]>[0]);
}

function normalizedBindingPayload(command: Command, value: Payload): Payload {
  if (command === "mark-receiving") return Object.freeze({ acceptedEventDigest: value.acceptedEventDigest });
  if (command === "settle-attempt") return Object.freeze({
    outcome: value.outcome,
    resultResourceRefs: value.resultResourceRefs,
    terminalFingerprint: value.terminalFingerprint,
    usageReceiptRefs: value.usageReceiptRefs,
    usageReceiptDigests: value.usageReceiptDigests,
  });
  if (command === "mark-unknown") return Object.freeze({
    evidenceDigest: value.evidenceDigest,
    reasonCode: value.reasonCode,
  });
  if (command === "reconcile-attempt") return Object.freeze({
    evidenceDigest: value.evidenceDigest,
    outcome: value.outcome,
    terminalFingerprint: value.terminalFingerprint,
  });
  return Object.freeze({
    ...(Object.hasOwn(value, "reasonCode") ? { reasonCode: value.reasonCode } : {}),
    terminalFingerprint: value.terminalFingerprint,
  });
}

function eventProjection(fact: OperationCommandFactV1): Readonly<Record<string, unknown>> {
  const intent = fact.eventIntent;
  if (!intent || intent.source.kind !== "operation-command-fact" ||
    typeof intent.safePayload !== "object" || intent.safePayload === null || Array.isArray(intent.safePayload)) {
    throw new Error("missing operation event intent");
  }
  const safe = intent.safePayload as Readonly<Record<string, unknown>>;
  return Object.freeze({
    schemaVersion: intent.schemaVersion,
    eventId: intent.eventId,
    streamRef: intent.streamRef,
    occurredAtMs: intent.occurredAtMs,
    kind: intent.kind,
    ...(intent.operationRef ? { operationRef: intent.operationRef } : {}),
    ...(intent.attemptRef ? { attemptRef: intent.attemptRef } : {}),
    safePayload: Object.freeze({
      commandKind: safe.commandKind,
      commandPayloadDigest: safe.commandPayloadDigest,
      operationKind: safe.operationKind,
      operationRevision: safe.operationRevision,
      operationState: safe.operationState,
      ...(Object.hasOwn(safe, "attemptRevision") ? { attemptRevision: safe.attemptRevision } : {}),
    }),
    payloadSchemaVersion: intent.payloadSchemaVersion,
    source: Object.freeze({
      kind: intent.source.kind,
      ref: intent.source.ref,
      commandId: intent.source.commandId,
    }),
  });
}

function expectedFingerprint(
  namespaceDigest: `sha256:${string}`,
  command: Command,
  seeded: Seeded,
  value: Payload,
  fact: OperationCommandFactV1,
): Readonly<{ bytes: Uint8Array; fingerprint: `sha256:${string}` }> {
  const canonicalJson = JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: namespaceDigest,
    commandKind: command,
    operationId: seeded.operationRef.id,
    operationRevision: seeded.operationRef.revision,
    targetOperationId: null,
    attemptId: seeded.attemptRef?.id ?? null,
    attemptRevision: seeded.attemptRef?.revision ?? null,
    payload: normalizedBindingPayload(command, value),
    eventIntent: eventProjection(fact),
  });
  const bytes = TEXT_ENCODER.encode(`prologue-operation-command-v1\0${canonicalJson}`);
  return Object.freeze({ bytes, fingerprint: digest(bytes) });
}

async function retainedFact(harness: Harness, operationId: string, key: string): Promise<OperationCommandFactV1> {
  const stored = await harness.repository.get(operationId);
  const commandId = digest(`prologue-operation-command-id-v1\0${harness.runtimeIdentity.namespaceDigest}\0${key}`);
  const fact = stored?.record.commandFacts.find((candidate) => candidate.commandId === commandId);
  if (!fact) throw new Error("missing retained fact");
  return fact;
}

async function capture(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-04-026 Operation command replay canonicalization", () => {
  it("locks the hand-authored fixture shape and complete valid-payload matrix", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion", "fixtureId", "contractVersion", "refs", "payloads",
      "positiveCases", "driftCases", "recoveryCases", "controls",
    ]);
    expect(FIXTURE).toMatchObject({ schemaVersion: 1, fixtureId: "FX-ITEM-04-125", contractVersion: 1 });
    expect(FIXTURE.positiveCases.map((row) => row.command)).toEqual([
      "mark-receiving", "settle-attempt", "mark-unknown", "reconcile-attempt", "cancel-operation",
    ]);
    expect(new Set(FIXTURE.driftCases.map((row) => `${row.command}:${row.field}`)).size)
      .toBe(FIXTURE.driftCases.length);
    expect(FIXTURE.driftCases).toHaveLength(36);
    expect(FIXTURE.recoveryCases.map((row) => row.mode)).toEqual(["response-loss", "restart"]);
  });

  it.each(FIXTURE.positiveCases)("$command first/read/replay share exact bytes", async (row) => {
    const harness = makeHarness();
    const value = payload(row.command, row.payload);
    const seeded = await seed(harness.service, row.command, `positive-${row.command}`, value);
    harness.seedUsage(value);
    const key = `positive:${row.command}`;
    const input = commandInput(row.command, seeded, value, key);
    harness.reset();
    const first = await execute(harness.service, row.command, input);
    expect(first.disposition).toBe("applied");
    expect(harness.counts()).toMatchObject({ clock: 1, domain: 1, commits: 1 });
    const fact = await retainedFact(harness, seeded.operationRef.id, key);
    const oracle = expectedFingerprint(harness.runtimeIdentity.namespaceDigest, row.command, seeded, value, fact);
    expect(first.commandFingerprint).toBe(oracle.fingerprint);
    expect(first.commandFingerprint).toBe(row.expectedFingerprint);
    expect(oracle.bytes.byteLength).toBe(row.expectedPreimageBytes);
    expect(Object.keys((eventProjection(fact).safePayload as object))).toEqual([
      "commandKind", "commandPayloadDigest", "operationKind", "operationRevision", "operationState", "attemptRevision",
    ]);
    harness.reset();
    const replayed = await execute(harness.service, row.command, input);
    expect(replayed).toMatchObject({
      disposition: "replayed",
      commandFingerprint: first.commandFingerprint,
      committedOperationRef: first.committedOperationRef,
      changedAttemptRef: first.changedAttemptRef,
    });
    expect(harness.counts()).toMatchObject({ clock: 0, domain: 0, commits: 0 });
  });

  it.each(FIXTURE.driftCases)("$command valid drift $field conflicts before side effects", async (row) => {
    const harness = makeHarness();
    const base = payload(row.command, row.base);
    const changed = payload(row.command, row.changed);
    const seeded = await seed(harness.service, row.command, `drift-${row.command}-${row.field}`, base);
    const key = `drift:${row.command}:${row.field}`;
    harness.seedUsage(base);
    const first = await execute(harness.service, row.command, commandInput(row.command, seeded, base, key));
    expect(first.disposition).toBe("applied");
    harness.seedUsage(changed);
    harness.reset();
    const error = await capture(() => execute(
      harness.service,
      row.command,
      commandInput(row.command, seeded, changed, key),
    ));
    expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(harness.counts()).toMatchObject({ clock: 0, domain: 0, commits: 0 });
    if (row.command === "settle-attempt") {
      expect(harness.counts().usageGets).toBe((changed.usageReceiptRefs as readonly unknown[]).length);
    }
  });

  it.each(FIXTURE.recoveryCases)("settle $mode replays retained fact", async (row) => {
    const harness = makeHarness();
    const value = payload(row.command, row.payload);
    const seeded = await seed(harness.service, row.command, `recovery-${row.mode}`, value);
    const key = `recovery:${row.mode}`;
    const input = commandInput(row.command, seeded, value, key);
    harness.seedUsage(value);
    harness.reset();
    let first: OperationMutationReceipt | undefined;
    if (row.mode === "response-loss") {
      harness.loseNextCommit();
      await expect(execute(harness.service, row.command, input)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    } else {
      first = await execute(harness.service, row.command, input);
      expect(first.disposition).toBe("applied");
    }
    expect(harness.counts()).toMatchObject({ clock: 1, domain: 1, commits: 1 });
    const fact = await retainedFact(harness, seeded.operationRef.id, key);
    harness.reset();
    const replayed = await execute(
      row.mode === "restart" ? harness.freshService() : harness.service,
      row.command,
      input,
    );
    expect(replayed).toMatchObject({
      disposition: "replayed",
      commandFingerprint: fact.commandFingerprint,
      committedOperationRef: fact.committedOperationRef,
      changedAttemptRef: fact.changedAttemptRef,
    });
    if (first) expect(replayed.commandFingerprint).toBe(first.commandFingerprint);
    expect(harness.counts()).toMatchObject({ clock: 0, domain: 0, commits: 0 });
  });

  it("keeps existing binding mismatch as idempotency conflict with settle get first", async () => {
    const row = FIXTURE.controls.find((candidate) => candidate.kind === "binding-mismatch");
    expect(row).toEqual({ command: "settle-attempt", kind: "binding-mismatch" });
    const harness = makeHarness();
    const seeded = await seed(harness.service, "settle-attempt", "control-binding");
    const value = payload("settle-attempt", "usage-one-a");
    const key = "control:binding";
    harness.seedUsage(value);
    await execute(harness.service, "settle-attempt", commandInput("settle-attempt", seeded, value, key));
    const mismatched = Object.freeze({
      ...seeded,
      attemptRef: Object.freeze({ ...seeded.attemptRef!, revision: seeded.attemptRef!.revision + 1 }),
    });
    harness.reset();
    await expect(execute(
      harness.service,
      "settle-attempt",
      commandInput("settle-attempt", mismatched, value, key),
    )).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(harness.counts()).toEqual({ clock: 0, domain: 0, commits: 0, usageGets: 1 });
  });

  it("keeps fail-validation and no-Attempt cancel byte-compatible replay controls", async () => {
    const controls = FIXTURE.controls.filter((row) => row.kind === "no-attempt-replay");
    expect(controls.map((row) => row.command)).toEqual(["fail-validation", "cancel-operation"]);
    for (const { command } of controls) {
      const harness = makeHarness();
      const prepared = await harness.service.prepare({
        kind: "model_call",
        sessionRef: SESSION_REF,
        operationId: `operation-control-${command}`,
        inputFingerprint: digest(`control:${command}:input`),
        idempotencyKey: `control:${command}:prepare`,
      });
      const input = command === "fail-validation"
        ? Object.freeze({ operationRef: prepared.committedOperationRef, terminalFingerprint: digest("control-terminal"),
            errorCode: "VALIDATION_FAILED", idempotencyKey: `control:${command}` })
        : Object.freeze({ operationRef: prepared.committedOperationRef, terminalFingerprint: digest("control-terminal"),
            idempotencyKey: `control:${command}` });
      const first = command === "fail-validation"
        ? await harness.service.failValidation(input)
        : await harness.service.cancel(input);
      harness.reset();
      const replayed = command === "fail-validation"
        ? await harness.service.failValidation(input)
        : await harness.service.cancel(input);
      expect(first.disposition).toBe("applied");
      expect(replayed).toMatchObject({ disposition: "replayed", commandFingerprint: first.commandFingerprint });
      expect(replayed.changedAttemptRef).toBeUndefined();
      expect(harness.counts()).toEqual({ clock: 0, domain: 0, commits: 0, usageGets: 0 });
    }
  });
});
