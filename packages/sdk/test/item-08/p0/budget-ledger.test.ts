import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  persistAgentBudgetV1,
  type PersistAgentBudgetResultV1,
} from "../../../src/agent/core/application/budget-ledger.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Remaining = Readonly<{
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  wallTimeMs: number;
  costMicrounits?: number;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  accounting?: string;
  remaining?: Remaining;
  openCount?: number;
  storeRevision?: number;
  commitCalls?: number;
  getCalls?: number;
  replay?: boolean;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId: string;
  key: string;
  command: Record<string, unknown>;
  facts: Record<string, unknown>;
  ledger?: "full" | "exhausted";
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "budget-ledger";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-003";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/budget-ledger.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/budget-ledger.ts", import.meta.url),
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

const REQUIRED_IDS = Object.freeze([
  "reserve-initial",
  "reserve-exhausted",
  "commit-known-refund",
  "commit-unknown-full",
  "release-unused",
  "replay-same",
  "conflict-different-command",
  "missing-run",
  "extra-key",
  "initial-ledger-when-present",
]);

const SEED_RESERVE = Object.freeze({
  kind: "reserve",
  reservationId: "res.1",
  sliceKind: "model-turn",
  slice: Object.freeze({
    iterations: 1,
    inputTokens: 100,
    outputTokens: 50,
    wallTimeMs: 5000,
    costMicrounits: 1000,
  }),
});

function fullRemaining(): Remaining {
  return {
    iterations: 8,
    inputTokens: 1000,
    outputTokens: 1000,
    wallTimeMs: 60000,
    costMicrounits: 10000,
  };
}

function exhaustedRemaining(): Remaining {
  return {
    iterations: 0,
    inputTokens: 1000,
    outputTokens: 1000,
    wallTimeMs: 60000,
    costMicrounits: 10000,
  };
}

function ceiling(): Record<string, number> {
  return {
    maxIterations: 8,
    maxInputTokens: 1000,
    maxOutputTokens: 1000,
    wallTimeMs: 60000,
    maxCostMicrounits: 10000,
  };
}

function initialLedger(kind: "full" | "exhausted"): Record<string, unknown> {
  return {
    schemaVersion: 1,
    ceiling: ceiling(),
    remaining: kind === "exhausted" ? exhaustedRemaining() : fullRemaining(),
    openReservations: [],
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

async function plantRun(
  store: ReturnType<typeof createAtomicStoreKernel>,
  runId: string,
): Promise<void> {
  const created = createAgentRunV1({
    runId,
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    resolutionReceiptRef: RECEIPT_REF,
    mode: "build",
    nowMs: 1,
    resolutionCommitted: true,
    turnId: "turn-1",
  });
  if (created.status !== "ok") throw new Error("expected prepared run");
  const value = { schemaVersion: 1 as const, run: created.value };
  const commitInput = {
    owner: OWNER,
    kind: "agent-run",
    id: runId,
    expectedRevision: 0,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  };
  await store.commit({
    ...commitInput,
    idempotencyKey: `plant-${runId}`,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  });
}

function persistEnvelope(
  store: unknown,
  input: CaseInput,
  extras: Readonly<{
    key?: string;
    command?: Record<string, unknown>;
    facts?: Record<string, unknown>;
    initial?: boolean;
    extra?: boolean;
  }> = {},
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    owner: OWNER,
    runRef: { kind: "agent-run", id: input.runId, revision: 1 },
    command: extras.command ?? input.command,
    facts: extras.facts ?? input.facts,
    idempotencyKey: extras.key ?? input.key,
  };
  if (extras.initial === true) {
    envelope.initialLedger = initialLedger(input.ledger ?? "full");
  }
  if (extras.extra === true || input.extra === true) envelope.extra = true;
  return envelope;
}

async function persist(
  store: unknown,
  input: CaseInput,
  extras: Readonly<{
    key?: string;
    command?: Record<string, unknown>;
    facts?: Record<string, unknown>;
    initial?: boolean;
    extra?: boolean;
  }> = {},
): Promise<PersistAgentBudgetResultV1> {
  return persistAgentBudgetV1(persistEnvelope(store, input, extras));
}

async function seedReserve(
  store: ReturnType<typeof createAtomicStoreKernel>,
  input: CaseInput,
  key: string,
): Promise<void> {
  const result = await persist(store, input, {
    key,
    command: SEED_RESERVE,
    facts: {},
    initial: true,
  });
  if (result.status !== "ok") throw new Error("expected seed reserve");
}

async function runCase(input: CaseInput): Promise<{
  result: PersistAgentBudgetResultV1;
  counts: { commit: number; get: number };
  first?: PersistAgentBudgetResultV1;
  store: ReturnType<typeof createAtomicStoreKernel>;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  if (input.variant !== "missing-run" && input.variant !== "extra-key") {
    await plantRun(store, input.runId);
  }
  if (input.variant === "after-reserve" || input.variant === "conflict" || input.variant === "reinit") {
    await seedReserve(store, input, input.variant === "conflict" || input.variant === "reinit" ? input.key : "seed-reserve-key");
  }
  if (input.variant === "replay") {
    const first = await persist(store, input, { initial: true });
    if (first.status !== "ok") throw new Error("expected first reserve");
    const counts = { commit: 0, get: 0 };
    const result = await persist(wrapStore(store, counts), input);
    return { result, counts, first, store };
  }
  const counts = { commit: 0, get: 0 };
  const result = await persist(wrapStore(store, counts), input, {
    initial: input.variant === "create" || input.variant === "missing-run" || input.variant === "reinit",
    extra: input.variant === "extra-key",
  });
  return { result, counts, store };
}

describe("WO-ITEM-08-006-B persistAgentBudgetV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-003");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("budget-ledger");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const { result, counts, first, store } = await runCase(row.input);
    if (row.expected.commitCalls !== undefined) {
      expect(counts.commit).toBe(row.expected.commitCalls);
    }
    if (row.expected.getCalls !== undefined) {
      expect(counts.get).toBe(row.expected.getCalls);
    }
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      expect(Object.isFrozen(result)).toBe(true);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ledger", "accounting", "runRef", "storeRevision"]);
    expect(result.value.accounting).toBe(row.expected.accounting);
    expect(result.value.ledger.remaining).toEqual(row.expected.remaining);
    expect(result.value.ledger.openReservations).toHaveLength(row.expected.openCount ?? 0);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.runRef).toEqual({
      kind: "agent-run",
      id: row.input.runId,
      revision: 1,
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.ledger)).toBe(true);
    const runRow = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: row.input.runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(runRow).not.toBeNull();
    expect(JSON.stringify(runRow?.value)).not.toContain("budgetReceiptRef");
    if (row.expected.replay) {
      expect(first?.status).toBe("ok");
      if (first?.status === "ok") {
        expect(result.value.ledger.remaining).toEqual(first.value.ledger.remaining);
        expect(result.value.storeRevision).toBe(first.value.storeRevision);
      }
    }
  });

  it("missing initial ledger is invalid and writes 0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.no-initial");
    const counts = { commit: 0, get: 0 };
    const result = await persistAgentBudgetV1({
      store: wrapStore(store, counts),
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.no-initial", revision: 1 },
      command: SEED_RESERVE,
      facts: {},
      idempotencyKey: "budget-no-initial-key",
    });
    expect(result).toEqual({ status: "error", code: "BUDGET_INVALID" });
    expect(counts.commit).toBe(0);
  });

  it("replays unknown commit with accounting uncertain and writes 0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const input: CaseInput = {
      variant: "after-reserve",
      runId: "run.unknown-replay",
      key: "budget-unknown-replay-key",
      command: { kind: "commit", reservationId: "res.1" },
      facts: { usage: { status: "unknown" } },
      ledger: "full",
    };
    await plantRun(store, input.runId);
    await seedReserve(store, input, "seed-unknown-replay");
    const first = await persist(store, input);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.value.accounting).toBe("uncertain");
    const counts = { commit: 0, get: 0 };
    const replayed = await persist(wrapStore(store, counts), input);
    expect(replayed.status).toBe("ok");
    if (replayed.status !== "ok") return;
    expect(replayed.value.accounting).toBe("uncertain");
    expect(replayed.value.storeRevision).toBe(first.value.storeRevision);
    expect(counts.commit).toBe(0);
  });

  it("CAS loser that is not replay is RUN_REVISION_CONFLICT", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.cas");
    const competing = {
      variant: "create",
      runId: "run.cas",
      key: "budget-cas-winner-key",
      ledger: "full" as const,
      command: SEED_RESERVE,
      facts: {},
    };
    let planted = false;
    const racing = {
      list: store.list.bind(store),
      get: store.get.bind(store),
      async commit(request: Parameters<typeof store.commit>[0]) {
        if (!planted && request.kind === "agent-budget") {
          planted = true;
          const winner = await persist(store, competing, { initial: true });
          if (winner.status !== "ok") throw new Error("expected competing winner");
        }
        return store.commit(request);
      },
    };
    const result = await persistAgentBudgetV1({
      store: racing,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.cas", revision: 1 },
      command: {
        kind: "reserve",
        reservationId: "res.2",
        sliceKind: "model-turn",
        slice: {
          iterations: 1,
          inputTokens: 100,
          outputTokens: 50,
          wallTimeMs: 5000,
          costMicrounits: 1000,
        },
      },
      facts: {},
      idempotencyKey: "budget-cas-loser-key",
      initialLedger: initialLedger("full"),
    });
    expect(result).toEqual({ status: "error", code: "RUN_REVISION_CONFLICT" });
  });

  it("source stays persist-only and does not invent a digest", () => {
    expect(SOURCE).toContain("persistAgentBudgetV1");
    expect(SOURCE).toContain("transitionAgentBudgetV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("agent-budget-v1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("ClockPort");
    expect(SOURCE).not.toContain("budgetReceiptRef");
    expect(SOURCE).not.toContain("controlAgentRunV1");
    expect(SOURCE).not.toContain("startAgentRunV1");
    expect(SOURCE).not.toContain("prologue-agent-budget");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("function/");
  });
});
