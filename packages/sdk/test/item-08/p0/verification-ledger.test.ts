import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistAgentVerificationV1 } from "../../../src/agent/core/application/verification-ledger.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { transitionVerificationV1 } from "../../../src/agent/core/domain/verification.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  mode?: string;
  revision?: number;
  storeRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  runId: string;
  key: string;
  command: Record<string, unknown>;
  facts: Record<string, unknown>;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "verification-ledger";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/verification-ledger.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/verification-ledger.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "begin-off",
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
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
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

describe("WO-ITEM-08-010-B persistAgentVerificationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("verification-ledger");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    await plantRun(store, row.input.runId);
    const payload: Record<string, unknown> = {
      store: wrapped,
      owner: OWNER,
      runRef: { kind: "agent-run", id: row.input.runId, revision: 1 },
      command: row.input.command,
      facts: row.input.facts,
      idempotencyKey: row.input.key,
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistAgentVerificationV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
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

  it("begin-on then pass, replay writes zero, missing run, and terminal pass is stale", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    await plantRun(store, "run.v.pass");
    const begin = {
      store: wrapped,
      owner: OWNER,
      runRef: { kind: "agent-run" as const, id: "run.v.pass", revision: 1 },
      command: { kind: "begin-verify", mode: "on" },
      facts: {},
      idempotencyKey: "ver:on",
    };
    const started = await persistAgentVerificationV1(begin);
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.value.record.state).toBe("verifying");
    const passed = await persistAgentVerificationV1({
      ...begin,
      command: { kind: "mark-pass" },
      idempotencyKey: "ver:pass",
    });
    expect(passed.status).toBe("ok");
    if (passed.status !== "ok") return;
    expect(passed.value.record.state).toBe("passed");
    expect(passed.value.record.revision).toBe(2);
    const commitsAfterPass = counts.commit;
    const replay = await persistAgentVerificationV1({
      ...begin,
      command: { kind: "mark-pass" },
      idempotencyKey: "ver:pass",
    });
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterPass);
    expect(replay.value.record).toEqual(passed.value.record);
    expect(
      await persistAgentVerificationV1({
        ...begin,
        runRef: { kind: "agent-run", id: "run.missing", revision: 1 },
        idempotencyKey: "ver:miss",
      }),
    ).toEqual({ status: "error", code: "VERIFICATION_INPUT_INVALID" });
    expect(
      await persistAgentVerificationV1({
        ...begin,
        command: { kind: "mark-pass" },
        idempotencyKey: "ver:again",
      }),
    ).toEqual({ status: "error", code: "VERIFICATION_INVALID_TRANSITION" });
    expect(
      transitionVerificationV1({
        record: null,
        command: { kind: "begin-verify", mode: "off" },
        facts: {},
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/application and kernel", () => {
    expect(SOURCE).toContain("persistAgentVerificationV1");
    expect(SOURCE).toContain("transitionVerificationV1");
    expect(SOURCE).toContain("agent-verification-v1");
    expect(SOURCE).not.toContain("persistAgentBudgetV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
  });
});
