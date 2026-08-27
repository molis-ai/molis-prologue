import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  AGENT_STEER_STORE_CODEC,
  persistAgentSteerV1,
  type PersistAgentSteerResultV1,
} from "../../../src/agent/core/application/steer-agent.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  ordinal?: number;
  receiptState?: string;
  itemCount?: number;
  remainingOrdinal?: number;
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
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "steer-ledger";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/steer-ledger.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/steer-agent.ts", import.meta.url),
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
const FP = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const REQUIRED_IDS = Object.freeze([
  "enqueue-initial",
  "consume-lowest",
  "replay-same",
  "conflict-different-command",
  "missing-run",
  "extra-key",
  "initial-queue-when-present",
  "forbidden-message",
  "enqueue-too-large",
  "run-not-running",
]);

const SEED_A = Object.freeze({
  kind: "enqueue",
  idempotencyKey: "steer.a",
  size: 12,
  fingerprint: FP,
});
const SEED_B = Object.freeze({
  kind: "enqueue",
  idempotencyKey: "steer.b",
  size: 12,
  fingerprint: FP,
});
const ELIGIBLE_FACTS = Object.freeze({ runState: "running", turnState: "receiving" });
const EMPTY_QUEUE = Object.freeze({ schemaVersion: 1, items: Object.freeze([]) });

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
    envelope.initialQueue = EMPTY_QUEUE;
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
): Promise<PersistAgentSteerResultV1> {
  return persistAgentSteerV1(persistEnvelope(store, input, extras));
}

async function seedEnqueue(
  store: ReturnType<typeof createAtomicStoreKernel>,
  input: CaseInput,
  key: string,
  command: Record<string, unknown>,
  initial: boolean,
): Promise<void> {
  const result = await persist(store, input, {
    key,
    command,
    facts: ELIGIBLE_FACTS,
    initial,
  });
  if (result.status !== "ok") throw new Error("expected seed enqueue");
}

async function loadSteerRow(
  store: ReturnType<typeof createAtomicStoreKernel>,
  runId: string,
) {
  return store.get({
    owner: OWNER,
    kind: "agent-steer",
    id: runId,
    codec: AGENT_STEER_STORE_CODEC,
  });
}

async function runCase(input: CaseInput): Promise<{
  result: PersistAgentSteerResultV1;
  counts: { commit: number; get: number };
  first?: PersistAgentSteerResultV1;
  store: ReturnType<typeof createAtomicStoreKernel>;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  if (input.variant !== "missing-run" && input.variant !== "extra-key" && input.variant !== "forbidden") {
    await plantRun(store, input.runId);
  }
  if (input.variant === "after-two") {
    await seedEnqueue(store, input, "seed-enqueue-a", SEED_A, true);
    await seedEnqueue(store, input, "seed-enqueue-b", SEED_B, false);
  }
  if (input.variant === "conflict" || input.variant === "reinit") {
    await seedEnqueue(store, input, input.key, SEED_A, true);
  }
  if (input.variant === "replay") {
    const first = await persist(store, input, { initial: true });
    if (first.status !== "ok") throw new Error("expected first enqueue");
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

describe("WO-ITEM-08-009-B persistAgentSteerV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("steer-ledger");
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
    expect(Object.keys(result.value)).toEqual(["queue", "receipt", "runRef", "storeRevision"]);
    expect(result.value.receipt.ordinal).toBe(row.expected.ordinal);
    expect(result.value.receipt.state).toBe(row.expected.receiptState);
    expect(result.value.queue.items).toHaveLength(row.expected.itemCount ?? 0);
    if (row.expected.remainingOrdinal !== undefined) {
      expect(result.value.queue.items[0]?.ordinal).toBe(row.expected.remainingOrdinal);
    }
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.runRef).toEqual({
      kind: "agent-run",
      id: row.input.runId,
      revision: 1,
    });
    expect("message" in result.value.receipt).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.queue)).toBe(true);
    const runRow = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: row.input.runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(runRow).not.toBeNull();
    expect(runRow?.ref.revision).toBe(1);
    expect(JSON.stringify(runRow?.value)).not.toContain("steerReceiptRef");
    const steerRow = await loadSteerRow(store, row.input.runId);
    expect(steerRow).not.toBeNull();
    expect(steerRow?.value.lastCommand.receipt).toEqual(result.value.receipt);
    expect(steerRow?.value.lastCommand.idempotencyKey).toBe(row.input.key);
    if (row.expected.replay) {
      expect(first?.status).toBe("ok");
      if (first?.status === "ok") {
        expect(result.value.receipt).toEqual(first.value.receipt);
        expect(result.value.queue.items).toEqual(first.value.queue.items);
        expect(result.value.storeRevision).toBe(first.value.storeRevision);
        expect(steerRow?.value.lastCommand.receipt).toEqual(first.value.receipt);
      }
    }
  });

  it("missing initial queue is invalid and writes 0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.no-initial");
    const counts = { commit: 0, get: 0 };
    const result = await persistAgentSteerV1({
      store: wrapStore(store, counts),
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.no-initial", revision: 1 },
      command: SEED_A,
      facts: ELIGIBLE_FACTS,
      idempotencyKey: "steer-no-initial-key",
    });
    expect(result).toEqual({ status: "error", code: "STEER_INPUT_INVALID" });
    expect(counts.commit).toBe(0);
    expect(await loadSteerRow(store, "run.no-initial")).toBeNull();
  });

  it("replays lastCommand receipt as-is and writes 0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.receipt-replay");
    const first = await persistAgentSteerV1({
      store,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.receipt-replay", revision: 1 },
      command: SEED_A,
      facts: ELIGIBLE_FACTS,
      idempotencyKey: "steer-receipt-replay-key",
      initialQueue: EMPTY_QUEUE,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const stored = await loadSteerRow(store, "run.receipt-replay");
    expect(stored?.value.lastCommand.receipt).toEqual({ ordinal: 1, state: "queued" });
    const counts = { commit: 0, get: 0 };
    const replayed = await persistAgentSteerV1({
      store: wrapStore(store, counts),
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.receipt-replay", revision: 1 },
      command: SEED_A,
      facts: { runState: "paused", turnState: "prepared" },
      idempotencyKey: "steer-receipt-replay-key",
    });
    expect(replayed.status).toBe("ok");
    if (replayed.status !== "ok") return;
    expect(replayed.value.receipt).toEqual({ ordinal: 1, state: "queued" });
    expect(replayed.value.storeRevision).toBe(first.value.storeRevision);
    expect(counts.commit).toBe(0);
  });

  it("scripted facts do not read planted Run state", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.prepared-only");
    const runRow = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: "run.prepared-only",
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(runRow?.value.run.state).toBe("prepared");
    const result = await persistAgentSteerV1({
      store,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.prepared-only", revision: 1 },
      command: SEED_A,
      facts: ELIGIBLE_FACTS,
      idempotencyKey: "steer-prepared-facts-key",
      initialQueue: EMPTY_QUEUE,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.receipt).toEqual({ ordinal: 1, state: "queued" });
    const after = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: "run.prepared-only",
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(after?.value.run.state).toBe("prepared");
    expect(after?.ref.revision).toBe(1);
  });

  it("consume on empty queue and inactive turn fail closed with write 0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.empty-consume");
    const emptyCounts = { commit: 0, get: 0 };
    expect(await persistAgentSteerV1({
      store: wrapStore(store, emptyCounts),
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.empty-consume", revision: 1 },
      command: { kind: "consume" },
      facts: ELIGIBLE_FACTS,
      idempotencyKey: "steer-empty-consume-key",
      initialQueue: EMPTY_QUEUE,
    })).toEqual({ status: "error", code: "STEER_QUEUE_EMPTY" });
    expect(emptyCounts.commit).toBe(0);
    expect(await loadSteerRow(store, "run.empty-consume")).toBeNull();

    const turnCounts = { commit: 0, get: 0 };
    expect(await persistAgentSteerV1({
      store: wrapStore(store, turnCounts),
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.empty-consume", revision: 1 },
      command: SEED_A,
      facts: { runState: "running", turnState: "prepared" },
      idempotencyKey: "steer-inactive-turn-key",
      initialQueue: EMPTY_QUEUE,
    })).toEqual({ status: "error", code: "TURN_NOT_ACTIVE" });
    expect(turnCounts.commit).toBe(0);
  });

  it("CAS loser that is not replay is RUN_REVISION_CONFLICT", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plantRun(store, "run.cas");
    const competing = {
      variant: "create",
      runId: "run.cas",
      key: "steer-cas-winner-key",
      command: { ...SEED_A },
      facts: { ...ELIGIBLE_FACTS },
    };
    let planted = false;
    const racing = {
      list: store.list.bind(store),
      get: store.get.bind(store),
      async commit(request: Parameters<typeof store.commit>[0]) {
        if (!planted && request.kind === "agent-steer") {
          planted = true;
          const winner = await persist(store, competing, { initial: true });
          if (winner.status !== "ok") throw new Error("expected competing winner");
        }
        return store.commit(request);
      },
    };
    const result = await persistAgentSteerV1({
      store: racing,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.cas", revision: 1 },
      command: SEED_B,
      facts: ELIGIBLE_FACTS,
      idempotencyKey: "steer-cas-loser-key",
      initialQueue: EMPTY_QUEUE,
    });
    expect(result).toEqual({ status: "error", code: "RUN_REVISION_CONFLICT" });
  });

  it("source stays persist-only and does not invent a digest", () => {
    expect(SOURCE).toContain("persistAgentSteerV1");
    expect(SOURCE).toContain("transitionSteerQueueV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("agent-steer-v1");
    expect(SOURCE).toContain("lastCommand");
    expect(SOURCE).toContain("receipt");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("ClockPort");
    expect(SOURCE).not.toContain("steerReceiptRef");
    expect(SOURCE).not.toContain("controlAgentRunV1");
    expect(SOURCE).not.toContain("startAgentRunV1");
    expect(SOURCE).not.toContain("prologue-agent-steer");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("function/");
  });
});
