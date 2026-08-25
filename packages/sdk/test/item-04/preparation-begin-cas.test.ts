import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseStorePort,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type BeginProductFunctionPreparationInput,
  type OperationApplicationService,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Expected = Readonly<{
  result: "ok" | "error";
  disposition?: "applied" | "replayed";
  commandKind?: string;
  operationState?: string;
  attemptState?: string;
  attemptOrdinal?: number;
  operationRevision?: number;
  aggregateRevision?: number;
  factCount?: number;
  factKinds?: readonly string[];
  clockCalls?: number;
  commitCalls?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-begin-cas" | "preparation-begin-total";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-038";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type Counts = Readonly<{
  atomicCalls: number;
  clockCalls: number;
  leaseCalls: number;
  commitCalls: number;
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-begin-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
type TotalFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-060";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const TOTAL = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-begin-total.v1.json", import.meta.url), "utf8"),
) as TotalFixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const REPOSITORY_SOURCE = readFileSync(
  new URL("../../src/session/adapters/atomic-operation-repository.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["legal-begin", "extra-key", "same-key-replay"]);
const TEXT_ENCODER = new TextEncoder();
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-f",
    runtimeInstanceId: "runtime-004-f",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-f",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let atomicCalls = 0;
  let commitCalls = 0;
  let clockCalls = 0;
  let leaseCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-f",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-f"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      atomicCalls += 1;
      return atomicKernel.get(input);
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => {
      atomicCalls += 1;
      return atomicKernel.list(input);
    },
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      atomicCalls += 1;
      commitCalls += 1;
      return atomicKernel.commit(input);
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => {
      leaseCalls += 1;
      return leaseKernel.acquire(input);
    },
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => {
      leaseCalls += 1;
      return leaseKernel.release(input);
    },
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({
    sampleClock: () => {
      clockCalls += 1;
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: "clock-operation-004-f",
      });
    },
  });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects,
  });
  return Object.freeze({
    service,
    repository,
    runtimeIdentity,
    counts: (): Counts => Object.freeze({ atomicCalls, clockCalls, leaseCalls, commitCalls }),
    resetCounts: () => {
      atomicCalls = 0;
      commitCalls = 0;
      clockCalls = 0;
      leaseCalls = 0;
    },
  });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

async function assertOk(
  row: FixtureCase,
  harness: ReturnType<typeof makeHarness>,
  result: Awaited<ReturnType<OperationApplicationService["beginProductFunctionPreparation"]>>,
): Promise<void> {
  const stored = await harness.repository.get(LEGAL.operationId);
  expect(result.disposition).toBe(row.expected.disposition);
  expect(result.commandKind).toBe(row.expected.commandKind);
  expect(result.operation.state).toBe(row.expected.operationState);
  expect(result.operation.ref.revision).toBe(row.expected.operationRevision);
  expect(result.committedOperationRef).toEqual({
    kind: "operation",
    id: LEGAL.operationId,
    revision: row.expected.operationRevision,
  });
  expect(result.changedAttemptRef).toEqual({
    kind: "attempt",
    id: LEGAL.attemptId,
    revision: 1,
  });
  expect(stored?.record.operation.state).toBe(row.expected.operationState);
  expect(stored?.record.operation.ref.revision).toBe(row.expected.operationRevision);
  expect(stored?.ref.revision).toBe(row.expected.aggregateRevision);
  expect(stored?.record.commandFacts.map((fact) => fact.kind)).toEqual(row.expected.factKinds);
  expect(stored?.record.commandFacts).toHaveLength(row.expected.factCount ?? -1);
  expect(stored?.record.operation.attempts[0]?.state).toBe(row.expected.attemptState);
  expect(stored?.record.operation.attempts[0]?.ordinal).toBe(row.expected.attemptOrdinal);
  expect(harness.counts().clockCalls).toBe(row.expected.clockCalls);
  expect(harness.counts().commitCalls).toBe(row.expected.commitCalls);
  expect(Object.isFrozen(result)).toBe(true);
}

describe("WO-ITEM-04-004-F beginProductFunctionPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-038");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-begin-cas");
    }
  });

  it("legal-begin commits 004-D after-record in one CAS", async () => {
    const row = FIXTURE.cases[0];
    if (!row) throw new Error("legal-begin");
    const harness = makeHarness();
    const result = await harness.service.beginProductFunctionPreparation(
      row.input as unknown as BeginProductFunctionPreparationInput,
    );
    await assertOk(row, harness, result);
    const stored = await harness.repository.get(LEGAL.operationId);
    expect(stored?.record.commandFacts[0]?.committedOperationRef.revision).toBe(1);
    expect(stored?.record.commandFacts[1]?.committedOperationRef.revision).toBe(2);
    expect(stored?.record.commandFacts[0]?.commandId).not.toBe(
      stored?.record.commandFacts[1]?.commandId,
    );
    expect(stored?.record.lastAcceptedClock).toEqual(stored?.record.commandFacts[1]?.acceptedClock);
    expect(stored?.record.commandFacts[0]?.acceptedClock).toEqual(
      stored?.record.commandFacts[1]?.acceptedClock,
    );
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const row = FIXTURE.cases[1];
    if (!row) throw new Error("extra-key");
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.beginProductFunctionPreparation(row.input as unknown as BeginProductFunctionPreparationInput),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
    expect(await harness.repository.get(LEGAL.operationId)).toBeNull();
  });

  it("same-key replay returns the 004-D record with zero Clock and commit", async () => {
    const applyRow = FIXTURE.cases[0];
    const replayRow = FIXTURE.cases[2];
    if (!applyRow || !replayRow) throw new Error("same-key-replay");
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(
      applyRow.input as unknown as BeginProductFunctionPreparationInput,
    );
    harness.resetCounts();
    const result = await harness.service.beginProductFunctionPreparation(
      replayRow.input as unknown as BeginProductFunctionPreparationInput,
    );
    await assertOk(replayRow, harness, result);
  });

  it("rejects invalid total, different key, and generic prepare occupancy", async () => {
    const harness = makeHarness();
    const invalidTotal = await captureError(() =>
      harness.service.beginProductFunctionPreparation({
        ...LEGAL,
        operationTotalMs: 0,
      }),
    );
    expect(invalidTotal).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);

    const first = makeHarness();
    await first.service.beginProductFunctionPreparation(LEGAL);
    const conflict = await captureError(() =>
      first.service.beginProductFunctionPreparation({
        ...LEGAL,
        idempotencyKey: "pfp:operation:other-key-000000000000000000000000000000000000000000000000000000000000",
      }),
    );
    expect(conflict).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });

    const occupied = makeHarness();
    await occupied.service.prepare({
      kind: "product_function",
      sessionRef: LEGAL.sessionRef,
      operationId: LEGAL.operationId,
      inputFingerprint: LEGAL.inputValueFingerprint,
      idempotencyKey: LEGAL.idempotencyKey,
    });
    const occupiedError = await captureError(() =>
      occupied.service.beginProductFunctionPreparation(LEGAL),
    );
    expect(occupiedError).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  });

  it("later markDispatched still applies after envelope and domain diverge", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL);
    const dispatched = await harness.service.markDispatched({
      operationRef: begun.committedOperationRef,
      attemptRef: begun.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digest("begin-cas-dispatch"),
      idempotencyKey: "pfp:dispatch:begin-cas",
    });
    expect(dispatched.disposition).toBe("applied");
    expect(dispatched.operation.state).toBe("running");
    expect(dispatched.operation.ref.revision).toBe(3);
    const stored = await harness.repository.get(LEGAL.operationId);
    expect(stored?.ref.revision).toBe(2);
    expect(stored?.record.operation.ref.revision).toBe(3);
    expect(stored?.record.commandFacts).toHaveLength(3);
    expect(stored?.record.operation.attempts[0]?.state).toBe("dispatched");
  });

  it("source stays a single-CAS begin without Date or second writer", () => {
    expect(SERVICE_SOURCE).toContain("beginProductFunctionPreparation");
    expect(SERVICE_SOURCE).toContain("proposeProductFunctionPreparationBeginV1");
    expect(SERVICE_SOURCE).toContain("compileProductFunctionPreparationBeginIntentV1");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("adapters/");
    expect(REPOSITORY_SOURCE).toContain("previous.length === 0");
    expect(REPOSITORY_SOURCE).toContain("next.length === 2");
    expect(TEXT_ENCODER.encode("ok").byteLength).toBe(2);
  });
});

describe("WO-ITEM-04-004-W begin persist operationTotalMs", () => {
  it("total fixture root and closed case order", () => {
    expect(Object.keys(TOTAL)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(TOTAL.schemaVersion).toBe(1);
    expect(TOTAL.fixtureId).toBe("FX-ITEM-04-060");
    expect(TOTAL.contractVersion).toBe(1);
    expect(TOTAL.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("total extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.beginProductFunctionPreparation(
        TOTAL.cases[0]?.input as unknown as BeginProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("persists operationTotalMs on prepare-operation and not on prepare-attempt", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL);
    const stored = await harness.repository.get(LEGAL.operationId);
    expect(stored?.record.commandFacts[0]?.kind).toBe("prepare-operation");
    expect(stored?.record.commandFacts[0]?.payload).toEqual({
      operationTotalMs: LEGAL.operationTotalMs,
    });
    expect(stored?.record.commandFacts[1]?.kind).toBe("prepare-attempt");
    expect(stored?.record.commandFacts[1]?.payload).toBeUndefined();
    expect(Object.isFrozen(stored?.record.commandFacts[0]?.payload)).toBe(true);
  });

  it("same-key replay keeps the stored total", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL);
    harness.resetCounts();
    const replayed = await harness.service.beginProductFunctionPreparation(LEGAL);
    const stored = await harness.repository.get(LEGAL.operationId);
    expect(replayed.disposition).toBe("replayed");
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
    expect(stored?.record.commandFacts[0]?.payload).toEqual({
      operationTotalMs: LEGAL.operationTotalMs,
    });
  });

  it("source writes total on the fact and keeps fingerprint payload closed", () => {
    expect(SERVICE_SOURCE).toContain("operationTotalMs: intent.operationTotalMs");
    expect(SERVICE_SOURCE).toContain("inputFingerprint: intent.inputValueFingerprint");
    expect(SERVICE_SOURCE).toContain("kind: \"product_function\"");
    expect(REPOSITORY_SOURCE).toContain("copyBeginTotalPayload");
    expect(REPOSITORY_SOURCE).toContain("copyFinalizeBindingPayload");
    expect(REPOSITORY_SOURCE).toContain("copyStagePayload");
    expect(SERVICE_SOURCE).not.toContain("digestProductFunctionPrepareDeadlineV1");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("10_000");
    expect(SERVICE_SOURCE).not.toContain("1_000");
  });
});
