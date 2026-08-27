import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getAgentVerificationV1 } from "../../../src/agent/core/application/get-verification.js";
import { persistAgentVerificationV1 } from "../../../src/agent/core/application/verification-ledger.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  mode?: string;
  revision?: number;
  storeRevision?: number;
  getCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "begin-off" | "none";
  runId: string;
  key?: string;
  runRef?: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "get-verification";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/get-verification.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-verification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-after-begin-off",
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

describe("WO-ITEM-08-010-C getAgentVerificationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("get-verification");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    let seededRunRef: { kind: "agent-run"; id: string; revision: number } | undefined;
    if (row.input.seed === "begin-off") {
      await plantRun(store, row.input.runId);
      const persisted = await persistAgentVerificationV1({
        store: wrapped,
        owner: OWNER,
        runRef: { kind: "agent-run", id: row.input.runId, revision: 1 },
        command: { kind: "begin-verify", mode: "off" },
        facts: {},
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
    const result = await getAgentVerificationV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.getCalls !== undefined) {
        expect(counts.get - getCountAfterSeed).toBe(row.expected.getCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.mode).toBe(row.expected.mode);
    expect(result.value.record.revision).toBe(row.expected.revision);
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.runRef.id).toBe(row.input.runId);
  });

  it("wrong run revision is not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    await plantRun(store, "run.v.rev");
    const persisted = await persistAgentVerificationV1({
      store: wrapped,
      owner: OWNER,
      runRef: { kind: "agent-run", id: "run.v.rev", revision: 1 },
      command: { kind: "begin-verify", mode: "off" },
      facts: {},
      idempotencyKey: "ver:rev",
    });
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    expect(
      await getAgentVerificationV1({
        store: wrapped,
        owner: OWNER,
        runRef: { kind: "agent-run", id: "run.v.rev", revision: 2 },
      }),
    ).toEqual({ status: "error", code: "VERIFICATION_NOT_FOUND" });
    const current = await getAgentVerificationV1({
      store: wrapped,
      owner: OWNER,
      runRef: persisted.value.runRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.record).toEqual(persisted.value.record);
  });

  it("source stays in agent/application and kernel", () => {
    expect(SOURCE).toContain("getAgentVerificationV1");
    expect(SOURCE).toContain("AGENT_VERIFICATION_STORE_CODEC");
    expect(SOURCE).not.toContain("persistAgentVerificationV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date");
  });
});
