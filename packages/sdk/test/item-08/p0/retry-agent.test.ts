import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeAgentControlCommandFingerprint,
  controlAgentRunV1,
  type AgentControlReceiptV1,
  type AgentControlResultV1,
} from "../../../src/agent/core/application/control-agent.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { decodeAgentRunRecordV1 } from "../../../src/agent/core/domain/run.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: "applied" | "rejected";
  previousState?: string;
  state?: string;
  runRevision?: number;
  commitCalls?: number;
  clockCalls?: number;
  getCalls?: number;
  turnCount?: number;
  replay?: boolean;
  code?: string;
  reasonCode?: string;
  field?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId: string;
  key: string;
  retryable?: boolean;
  omitFacts?: boolean;
  origin?: boolean;
  overrides?: boolean;
  replay?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "retry-agent";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/retry-agent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/control-agent.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation.example", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "agent-resolution-receipt" as const,
  id: "receipt.example",
  revision: 1,
});
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;
const UTF8 = new TextEncoder();

const REQUIRED_IDS = Object.freeze([
  "failed-retry-ok",
  "unsafe-facts",
  "retry-eligible-false",
  "reconciliation-denied",
  "running-invalid",
  "missing-facts",
  "origin-forbidden",
  "narrower-overrides-forbidden",
  "replay-same",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function prefixedHash(prefix: string, bytes: Uint8Array): `sha256:${string}` {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected encode");
  return encoded.bytes;
}

function independentFingerprint(facts: object): `sha256:${string}` {
  return prefixedHash("prologue-agent-control-v1\0", encodeFacts(facts));
}

function turnRecord(input: Readonly<{
  id: string;
  revision: number;
  ordinal: number;
  state: string;
  retryEligible?: boolean;
}>): Record<string, unknown> {
  const turn: Record<string, unknown> = {
    schemaVersion: 1,
    id: input.id,
    revision: input.revision,
    ordinal: input.ordinal,
    state: input.state,
    resolutionCommitted: true,
    createdAtMs: 1,
    updatedAtMs: 1,
  };
  if (input.retryEligible !== undefined) turn.retryEligible = input.retryEligible;
  return turn;
}

function runRecord(input: Readonly<{
  id: string;
  revision: number;
  state: string;
  turns: readonly Record<string, unknown>[];
}>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    ref: { kind: "agent-run", id: input.id, revision: input.revision },
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    resolutionReceiptRef: RECEIPT_REF,
    mode: "build",
    state: input.state,
    revision: input.revision,
    turns: input.turns,
    createdAtMs: 1,
    updatedAtMs: 1,
  };
}

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number; get: number },
) {
  return {
    list: store.list.bind(store),
    async get(request: Parameters<typeof store.get>[0]) {
      counts.get += 1;
      return store.get(request);
    },
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

function createClock(counts: { clock: number }) {
  const inner = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1000,
    monotonicMs: 1000,
  });
  return {
    now() {
      counts.clock += 1;
      return inner.now();
    },
  };
}

async function plant(
  store: ReturnType<typeof createAtomicStoreKernel>,
  record: Record<string, unknown>,
): Promise<void> {
  const value = { schemaVersion: 1 as const, run: record as never };
  const commitInput = {
    owner: OWNER,
    kind: "agent-run",
    id: (record.ref as { id: string }).id,
    expectedRevision: 0,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  };
  await store.commit({
    ...commitInput,
    idempotencyKey: `plant-${(record.ref as { id: string }).id}`,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  });
}

function seedRecord(input: CaseInput): Record<string, unknown> {
  if (input.variant === "running") {
    return runRecord({
      id: input.runId,
      revision: 2,
      state: "running",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "completed" })],
    });
  }
  if (input.variant === "reconciliation") {
    return runRecord({
      id: input.runId,
      revision: 2,
      state: "reconciliation-required",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "failed", retryEligible: true })],
    });
  }
  if (input.variant === "failed-ineligible") {
    return runRecord({
      id: input.runId,
      revision: 2,
      state: "failed",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "failed", retryEligible: false })],
    });
  }
  return runRecord({
    id: input.runId,
    revision: 2,
    state: "failed",
    turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "failed", retryEligible: true })],
  });
}

function retryCommand(input: CaseInput): Record<string, unknown> {
  const command: Record<string, unknown> = {
    kind: "retry",
    runRef: { kind: "agent-run", id: input.runId, revision: 2 },
    idempotencyKey: input.key,
    failedTurnRef: { kind: "agent-turn", id: "turn-1", revision: 2 },
    turnId: "turn-2",
  };
  if (input.overrides) command.narrowerOverrides = { mode: "plan" };
  return command;
}

function retryFacts(input: CaseInput): Record<string, unknown> {
  return {
    retryable: input.retryable !== false,
    allEffectsKnownTerminal: true,
    budgetReservable: true,
  };
}

function fingerprintFacts(input: CaseInput): Record<string, unknown> {
  return {
    schemaVersion: 1,
    op: "control",
    kind: "retry",
    runId: input.runId,
    idempotencyKey: input.key,
    failedTurnId: "turn-1",
    failedTurnRevision: 2,
    turnId: "turn-2",
  };
}

async function invoke(
  store: ReturnType<typeof createAtomicStoreKernel>,
  input: CaseInput,
  counts: { commit: number; clock: number; get: number },
): Promise<AgentControlResultV1> {
  const envelope: Record<string, unknown> = {
    store: wrapStore(store, counts),
    clock: createClock(counts),
    owner: OWNER,
    command: retryCommand(input),
  };
  if (!input.omitFacts) envelope.facts = retryFacts(input);
  if (input.origin) envelope.origin = "https://example.invalid";
  return controlAgentRunV1(envelope);
}

async function runCase(input: CaseInput): Promise<{
  result: AgentControlResultV1;
  counts: { commit: number; clock: number; get: number };
  firstReceipt?: AgentControlReceiptV1;
  turnCount?: number;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  if (!input.omitFacts && !input.origin && !input.overrides) {
    await plant(store, seedRecord(input));
  }
  if (input.replay) {
    const firstInput: CaseInput = {
      variant: input.variant,
      runId: input.runId,
      key: input.key,
    };
    const firstCounts = { commit: 0, clock: 0, get: 0 };
    const first = await invoke(store, firstInput, firstCounts);
    if (first.status !== "applied") throw new Error("expected first apply");
    const counts = { commit: 0, clock: 0, get: 0 };
    const result = await invoke(store, firstInput, counts);
    return { result, counts, firstReceipt: first.receipt };
  }
  const counts = { commit: 0, clock: 0, get: 0 };
  const result = await invoke(store, input, counts);
  if (result.status !== "applied") {
    return { result, counts };
  }
  const row = await store.get({
    owner: OWNER,
    kind: "agent-run",
    id: input.runId,
    codec: AGENT_RUN_STORE_CODEC,
  });
  const decoded = row ? decodeAgentRunRecordV1(row.value.run) : undefined;
  if (decoded?.status !== "ok") {
    return { result, counts };
  }
  return { result, counts, turnCount: decoded.value.turns.length };
}

describe("WO-ITEM-08-005 leftover retry persist", () => {
  it("loads closed FX-ITEM-08-025", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps loop/Host/public retry off the production path", () => {
    expect(SOURCE).toContain("controlAgentRunV1");
    expect(SOURCE).toContain("transitionAgentV1");
    expect(SOURCE).toContain("failedTurnRef");
    expect(SOURCE).toContain("RETRY_NOT_SAFE");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("narrowerOverrides");
    expect(SOURCE).not.toContain("FX-ITEM-08-002");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("host/");
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const { result, counts, firstReceipt, turnCount } = await runCase(row.input);
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      if (row.expected.clockCalls !== undefined) {
        expect(counts.clock).toBe(row.expected.clockCalls);
      }
      if (row.expected.getCalls !== undefined) {
        expect(counts.get).toBe(row.expected.getCalls);
      }
      if (row.expected.status === "rejected") {
        expect(result.status).toBe("rejected");
        if (result.status !== "rejected") return;
        expect(result.error.code).toBe(row.expected.code);
        expect(result.error.safeContext.reasonCode).toBe(row.expected.reasonCode);
        expect(result.error.safeContext.field).toBe(row.expected.field);
        expect(result.error.retryable).toBe(false);
        expect(result.error.recovery).toBe("none");
        expect(Object.keys(result.error)).toEqual([
          "name",
          "code",
          "category",
          "retryable",
          "recovery",
          "safeContext",
        ]);
        expect(Object.keys(result.error.safeContext)).toEqual(["field", "reasonCode"]);
        return;
      }
      expect(result.status).toBe("applied");
      if (result.status !== "applied") return;
      const receipt = result.receipt;
      expect(Object.keys(receipt)).toEqual(["previousState", "state", "runRevision"]);
      expect(receipt.previousState).toBe(row.expected.previousState);
      expect(receipt.state).toBe(row.expected.state);
      expect(receipt.runRevision).toBe(row.expected.runRevision);
      expect(Object.isFrozen(receipt)).toBe(true);
      if (row.expected.turnCount !== undefined) {
        expect(turnCount).toBe(row.expected.turnCount);
      }
      const facts = fingerprintFacts(row.input);
      expect(computeAgentControlCommandFingerprint(facts)).toBe(independentFingerprint(facts));
      if (row.expected.replay) {
        expect(firstReceipt).toBeDefined();
        expect(receipt.state).toBe(firstReceipt?.state);
        expect(receipt.runRevision).toBe(firstReceipt?.runRevision);
      }
    });
  }
});
