import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getAgentBudgetV1 } from "../../../src/agent/core/application/get-budget.js";
import { persistAgentBudgetV1 } from "../../../src/agent/core/application/budget-ledger.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  accounting?: string;
  storeRevision?: number;
  getCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "reserve" | "none";
  runId: string;
  key?: string;
  runRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-budget";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/get-budget.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-budget.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-after-reserve",
  "missing",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation.example", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "agent-resolution-receipt" as const,
  id: "receipt.example",
  revision: 1,
});
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { get: number; commit: number },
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

function initialLedger(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    ceiling: {
      maxIterations: 8,
      maxInputTokens: 1000,
      maxOutputTokens: 1000,
      wallTimeMs: 60000,
      maxCostMicrounits: 10000,
    },
    remaining: {
      iterations: 8,
      inputTokens: 1000,
      outputTokens: 1000,
      wallTimeMs: 60000,
      costMicrounits: 10000,
    },
    openReservations: [],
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
  await store.commit(Object.freeze({
    ...commitInput,
    idempotencyKey: `plant:${runId}`,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  }));
}

describe("WO-ITEM-08-006-C getAgentBudgetV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-budget");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    let seededRunRef: { kind: "agent-run"; id: string; revision: number } | undefined;
    if (row.input.seed === "reserve") {
      await plantRun(store, row.input.runId);
      const persisted = await persistAgentBudgetV1({
        store: wrapped,
        owner: OWNER,
        runRef: { kind: "agent-run", id: row.input.runId, revision: 1 },
        command: {
          kind: "reserve",
          reservationId: "res.1",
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
        initialLedger: initialLedger(),
        idempotencyKey: row.input.key,
      });
      expect(persisted.status).toBe("ok");
      if (persisted.status !== "ok") return;
      seededRunRef = persisted.value.runRef;
    }
    const getCountAfterSeed = counts.get;
    const payload: Record<string, unknown> = {
      store: wrapped,
      owner: OWNER,
      runRef: row.input.runRef ?? seededRunRef ?? { kind: "agent-run", id: row.input.runId, revision: 1 },
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await getAgentBudgetV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.getCalls !== undefined) {
        expect(counts.get - getCountAfterSeed).toBe(row.expected.getCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.accounting).toBe(row.expected.accounting);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.runRef.id).toBe(row.input.runId);
    expect(Object.keys(result.value)).toEqual(["ledger", "accounting", "runRef", "storeRevision"]);
  });

  it("wrong run revision is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    await plantRun(store, "run.b.rev");
    const persisted = await persistAgentBudgetV1({
      store: wrapped,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.b.rev", revision: 1 },
      command: {
        kind: "reserve",
        reservationId: "res.1",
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
      initialLedger: initialLedger(),
      idempotencyKey: "budget:rev",
    });
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    expect(
      await getAgentBudgetV1({
        store: wrapped,
        owner: OWNER,
        runRef: { kind: "agent-run", id: "run.b.rev", revision: 2 },
      }),
    ).toEqual({ status: "error", code: "BUDGET_NOT_FOUND" });
    const current = await getAgentBudgetV1({
      store: wrapped,
      owner: OWNER,
      runRef: persisted.value.runRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.ledger).toEqual(persisted.value.ledger);
    expect(current.value.accounting).toBe(persisted.value.accounting);
  });

  it("source stays in agent/application and kernel", () => {
    expect(SOURCE).toContain("getAgentBudgetV1");
    expect(SOURCE).toContain("AGENT_BUDGET_STORE_CODEC");
    expect(SOURCE).not.toContain("persistAgentBudgetV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date");
  });
});
