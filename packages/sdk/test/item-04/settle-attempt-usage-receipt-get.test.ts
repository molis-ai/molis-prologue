import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
  type SettleAttemptInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  disposition?: "applied";
  code?: string;
  clockCalls?: number;
  commitCalls?: number;
  getCalls?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "settle-attempt-usage-receipt-get" | "create-operation-service";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-112";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type UsageReceiptGet = (input: unknown) => Promise<unknown>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/settle-attempt-usage-receipt-get.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const BINDING_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const ATTEMPT_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "unbound-one-pair",
  "bound-empty-get-zero",
  "bound-one-match",
  "bound-miss",
  "bound-mismatch",
  "bound-throw-other",
  "bound-second-mismatch",
  "bind-capture",
  "factory-extra-key",
]);
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-004-at", revision: 1 });
const USAGE_ONE = Object.freeze({ kind: "usage-receipt" as const, id: "receipt1", revision: 1 });
const USAGE_TWO = Object.freeze({ kind: "usage-receipt" as const, id: "receipt2", revision: 1 });
const DIGEST_A = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeParts() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-at",
    runtimeInstanceId: "runtime-004-at",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-at",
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
          clockFingerprint: "clock-lease-004-at",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-at"),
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
        clockFingerprint: "clock-operation-004-at",
      });
    },
  });
  return Object.freeze({
    runtimeIdentity,
    repository,
    effects,
    counts: (): Readonly<{
      atomicCalls: number;
      clockCalls: number;
      leaseCalls: number;
      commitCalls: number;
    }> => Object.freeze({ atomicCalls, clockCalls, leaseCalls, commitCalls }),
    resetCounts: () => {
      atomicCalls = 0;
      commitCalls = 0;
      clockCalls = 0;
      leaseCalls = 0;
    },
  });
}

function makeService(
  parts: ReturnType<typeof makeParts>,
  usageReceipts?: Readonly<{ get: UsageReceiptGet }>,
) {
  return createOperationApplicationService({
    runtimeIdentity: parts.runtimeIdentity,
    repository: parts.repository,
    effects: parts.effects,
    ...(usageReceipts ? { usageReceipts } : {}),
  });
}

function createFakeGet(row: FixtureCase, getCalls: unknown[]): UsageReceiptGet {
  return async (input: unknown) => {
    getCalls.push(input);
    if (row.input.fake === "throw-unavailable") {
      throw Object.freeze({ code: "USAGE_UNAVAILABLE" });
    }
    if (row.input.fake === "throw-other") {
      throw new Error("usage get failed");
    }
    const storedDigests = row.input.storedDigests;
    const stored = Array.isArray(storedDigests) ? storedDigests[getCalls.length - 1] : undefined;
    if (typeof stored !== "string") {
      return null;
    }
    return Object.freeze({ receiptDigest: stored });
  };
}

function settleInput(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  row: FixtureCase,
  label: string,
): SettleAttemptInput {
  const input: Record<string, unknown> = {
    operationRef,
    attemptRef,
    outcome: row.input.outcome,
    usageReceiptRefs: row.input.usageReceiptRefs,
    resultResourceRefs: row.input.resultResourceRefs,
    terminalFingerprint: digest(`${label}:terminal`),
    idempotencyKey: `${label}:settle`,
  };
  if (Object.hasOwn(row.input, "usageReceiptDigests")) {
    input.usageReceiptDigests = row.input.usageReceiptDigests;
  }
  return Object.freeze(input) as unknown as SettleAttemptInput;
}

async function seedDispatched(
  service: ReturnType<typeof createOperationApplicationService>,
  label: string,
) {
  const prepared = await service.prepare({
    kind: "model_call",
    sessionRef: SESSION_REF,
    operationId: `operation-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  const attempted = await service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
  return service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
    dispatchFingerprint: digest(`${label}:dispatch`),
    idempotencyKey: `${label}:dispatch`,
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

describe("WO-ITEM-04-004-AT settleAttempt usage receipt get", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-112");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
    expect(SERVICE_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(SERVICE_SOURCE).toContain("Function.prototype.bind");
    expect(SERVICE_SOURCE).not.toContain('from "../../model');
    expect(SERVICE_SOURCE).not.toContain("bindUsageReceiptStoreV1");
    expect(SERVICE_SOURCE).not.toContain("HMAC");
    expect(SERVICE_SOURCE).not.toContain("queryDigest");
    expect(SERVICE_SOURCE).not.toContain("new Date");
    expect(BINDING_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(ATTEMPT_SOURCE).toContain("usageReceiptDigests");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const parts = makeParts();
    if (row.operation === "create-operation-service") {
      const extra = Object.freeze({
        get: async (_input: unknown) => null,
        persist: async () => null,
      });
      const error = (() => {
        try {
          createOperationApplicationService({
            runtimeIdentity: parts.runtimeIdentity,
            repository: parts.repository,
            effects: parts.effects,
            usageReceipts: extra,
          } as unknown as Parameters<typeof createOperationApplicationService>[0]);
          return undefined;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toMatchObject({ code: row.expected.code });
      expect(parts.counts().clockCalls).toBe(0);
      expect(parts.counts().commitCalls).toBe(0);
      return;
    }

    const getCalls: unknown[] = [];
    const usageReceipts = row.input.bindGet === true
      ? { get: createFakeGet(row, getCalls) }
      : undefined;
    const service = makeService(parts, usageReceipts);
    if (row.input.replaceGet === true && usageReceipts) {
      usageReceipts.get = async () => {
        throw new Error("replaced");
      };
    }
    const seeded = await seedDispatched(service, row.id);
    parts.resetCounts();
    const input = settleInput(
      seeded.committedOperationRef,
      seeded.changedAttemptRef as ExactRef<"attempt">,
      row,
      row.id,
    );
    if (row.expected.status === "error") {
      const error = await captureError(() => service.settleAttempt(input));
      expect(error).toMatchObject({ code: row.expected.code });
      expect(error).not.toMatchObject({ code: "USAGE_UNAVAILABLE" });
      expect(error).not.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(parts.counts().clockCalls).toBe(row.expected.clockCalls);
      expect(parts.counts().commitCalls).toBe(row.expected.commitCalls);
      expect(getCalls.length).toBe(row.expected.getCalls);
      if (row.id === "bound-second-mismatch") {
        expect(getCalls[0]).toEqual({ schemaVersion: 1, ref: USAGE_ONE });
        expect(getCalls[1]).toEqual({ schemaVersion: 1, ref: USAGE_TWO });
      }
      return;
    }
    const result = await service.settleAttempt(input);
    expect(result.disposition).toBe(row.expected.disposition);
    expect(result.commandKind).toBe("settle-attempt");
    expect(Object.isFrozen(result)).toBe(true);
    if (row.input.bindGet === true) {
      expect(getCalls.length).toBe(row.expected.getCalls);
    } else {
      expect(usageReceipts).toBeUndefined();
      expect(Object.hasOwn(row.expected, "getCalls")).toBe(false);
    }
    if (row.id === "bound-one-match" || row.id === "bind-capture") {
      expect(getCalls).toHaveLength(1);
      const call = getCalls[0];
      expect(Object.isFrozen(call)).toBe(true);
      expect(Object.keys(call as object)).toEqual(["schemaVersion", "ref"]);
      expect(call).toEqual({ schemaVersion: 1, ref: USAGE_ONE });
    }
  });

  it("bound compile failure does not call get", async () => {
    const parts = makeParts();
    const getCalls: unknown[] = [];
    const service = makeService(parts, {
      get: async (input: unknown) => {
        getCalls.push(input);
        return Object.freeze({ receiptDigest: DIGEST_A });
      },
    });
    const seeded = await seedDispatched(service, "compile-fail");
    parts.resetCounts();
    const error = await captureError(() => service.settleAttempt({
      operationRef: seeded.committedOperationRef,
      attemptRef: seeded.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({ kind: "completed" }),
      usageReceiptRefs: [USAGE_ONE],
      resultResourceRefs: [],
      terminalFingerprint: digest("compile-fail:terminal"),
      idempotencyKey: "compile-fail:settle",
    }));
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(getCalls).toHaveLength(0);
    expect(parts.counts().clockCalls).toBe(0);
    expect(parts.counts().commitCalls).toBe(0);
  });

  it("bound miss null is OPERATION_INVALID", async () => {
    const parts = makeParts();
    const getCalls: unknown[] = [];
    const service = makeService(parts, {
      get: async (input: unknown) => {
        getCalls.push(input);
        return null;
      },
    });
    const seeded = await seedDispatched(service, "miss-null");
    parts.resetCounts();
    const error = await captureError(() => service.settleAttempt({
      operationRef: seeded.committedOperationRef,
      attemptRef: seeded.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({ kind: "completed" }),
      usageReceiptRefs: [USAGE_ONE],
      usageReceiptDigests: [DIGEST_A],
      resultResourceRefs: [],
      terminalFingerprint: digest("miss-null:terminal"),
      idempotencyKey: "miss-null:settle",
    }));
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(error).not.toMatchObject({ code: "USAGE_UNAVAILABLE" });
    expect(error).not.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(getCalls).toHaveLength(1);
    expect(parts.counts().clockCalls).toBe(0);
    expect(parts.counts().commitCalls).toBe(0);
  });

  it("explicit usageReceipts undefined is RUNTIME_OPTIONS_INVALID", () => {
    const parts = makeParts();
    const error = (() => {
      try {
        createOperationApplicationService({
          runtimeIdentity: parts.runtimeIdentity,
          repository: parts.repository,
          effects: parts.effects,
          usageReceipts: undefined,
        } as unknown as Parameters<typeof createOperationApplicationService>[0]);
        return undefined;
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });
});
