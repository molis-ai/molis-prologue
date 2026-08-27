import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  consumeAgentSteerAtBoundaryV1,
  type ConsumeAgentSteerAtBoundaryResultV1,
} from "../../../src/agent/core/application/consume-agent-steer.js";
import {
  AGENT_STEER_STORE_CODEC,
  persistAgentSteerV1,
} from "../../../src/agent/core/application/steer-agent.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  receiptState?: string;
  itemCount?: number;
  commitCalls?: number;
  steerGets?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId: string;
  key: string;
  seed?: boolean;
  origin?: boolean;
  message?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "consume-steer-boundary";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/consume-agent-steer.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/consume-agent-steer.ts", import.meta.url),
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
  "receiving-consume-ok",
  "awaiting-tools-consume-ok",
  "prepared-no-active",
  "missing-run",
  "paused-running-denied",
  "empty-queue",
  "origin-forbidden",
  "message-forbidden",
]);

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number; steerGets: number },
) {
  return {
    list: store.list.bind(store),
    async get(request: Parameters<typeof store.get>[0]) {
      if (request.kind === "agent-steer") counts.steerGets += 1;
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

function turnRecord(input: Readonly<{
  id: string;
  revision: number;
  state: string;
}>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: input.id,
    revision: input.revision,
    ordinal: 1,
    state: input.state,
    resolutionCommitted: true,
    createdAtMs: 1,
    updatedAtMs: 1,
  };
}

function runRecord(input: Readonly<{
  id: string;
  state: string;
  turnState: string;
  active?: boolean;
}>): Record<string, unknown> {
  const record: Record<string, unknown> = {
    schemaVersion: 1,
    ref: { kind: "agent-run", id: input.id, revision: 2 },
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    resolutionReceiptRef: RECEIPT_REF,
    mode: "build",
    state: input.state,
    revision: 2,
    turns: [turnRecord({ id: "turn-1", revision: 2, state: input.turnState })],
    createdAtMs: 1,
    updatedAtMs: 1,
  };
  if (input.active !== false) record.activeTurnId = "turn-1";
  return record;
}

function seedRecord(input: CaseInput): Record<string, unknown> | null {
  if (input.variant === "missing-run") return null;
  if (input.variant === "prepared") {
    const created = createAgentRunV1({
      runId: input.runId,
      sessionRef: SESSION_REF,
      operationRef: OPERATION_REF,
      resolutionReceiptRef: RECEIPT_REF,
      mode: "build",
      nowMs: 1,
      resolutionCommitted: true,
      turnId: "turn-1",
    });
    if (created.status !== "ok") throw new Error("expected prepared run");
    return created.value as unknown as Record<string, unknown>;
  }
  if (input.variant === "paused") {
    return runRecord({
      id: input.runId,
      state: "paused",
      turnState: "receiving",
    });
  }
  if (input.variant === "awaiting-tools") {
    return runRecord({
      id: input.runId,
      state: "running",
      turnState: "awaiting-tools",
    });
  }
  return runRecord({
    id: input.runId,
    state: "running",
    turnState: "receiving",
  });
}

async function seedEnqueue(
  store: ReturnType<typeof createAtomicStoreKernel>,
  runId: string,
): Promise<void> {
  const result = await persistAgentSteerV1({
    store,
    owner: OWNER,
    runRef: { kind: "agent-run", id: runId, revision: 1 },
    command: {
      kind: "enqueue",
      idempotencyKey: `seed-${runId}`,
      size: 12,
      fingerprint: FP,
    },
    facts: { runState: "running", turnState: "receiving" },
    idempotencyKey: `seed-${runId}`,
    initialQueue: { schemaVersion: 1, items: [] },
  });
  if (result.status !== "ok") throw new Error("expected seed enqueue");
}

async function runCase(input: CaseInput): Promise<{
  result: ConsumeAgentSteerAtBoundaryResultV1;
  counts: { commit: number; steerGets: number };
  itemCount?: number;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const seeded = seedRecord(input);
  if (seeded && !input.origin && !input.message) {
    await plantRun(store, seeded);
  }
  if (input.seed && seeded && !input.origin && !input.message) {
    await seedEnqueue(store, input.runId);
  }
  const counts = { commit: 0, steerGets: 0 };
  const envelope: Record<string, unknown> = {
    store: wrapStore(store, counts),
    owner: OWNER,
    runRef: { kind: "agent-run", id: input.runId, revision: 2 },
    idempotencyKey: input.key,
  };
  if (input.origin) envelope.origin = "https://example.invalid";
  if (input.message) envelope.message = "raw";
  const result = await consumeAgentSteerAtBoundaryV1(envelope);
  const row = await store.get({
    owner: OWNER,
    kind: "agent-steer",
    id: input.runId,
    codec: AGENT_STEER_STORE_CODEC,
  });
  if (!row) return { result, counts };
  return { result, counts, itemCount: row.value.queue.items.length };
}

describe("WO-ITEM-08-009 leftover consume at Run boundary", () => {
  it("loads closed FX-ITEM-08-026", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps public steer/Host/loop off the production path", () => {
    expect(SOURCE).toContain("consumeAgentSteerAtBoundaryV1");
    expect(SOURCE).toContain("persistAgentSteerV1");
    expect(SOURCE).toContain("AGENT_RUN_STORE_CODEC");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("FX-ITEM-08-002");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("model/");
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const { result, counts, itemCount } = await runCase(row.input);
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      if (row.expected.steerGets !== undefined) {
        expect(counts.steerGets).toBe(row.expected.steerGets);
      }
      expect(result.status).toBe(row.expected.status);
      if (row.expected.status === "error") {
        if (result.status !== "error") return;
        expect(result.code).toBe(row.expected.code);
        if (row.expected.itemCount !== undefined) {
          expect(itemCount).toBe(row.expected.itemCount);
        }
        return;
      }
      if (result.status !== "ok") return;
      expect(result.value.receipt.state).toBe(row.expected.receiptState);
      expect(result.value.queue.items).toHaveLength(row.expected.itemCount ?? 0);
      expect(Object.isFrozen(result)).toBe(true);
    });
  }
});
