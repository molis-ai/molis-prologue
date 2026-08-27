import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  verifyAgentAtBoundaryV1,
  type VerifyAgentAtBoundaryResultV1,
} from "../../../src/agent/core/application/verify-agent-boundary.js";
import { AGENT_VERIFICATION_STORE_CODEC } from "../../../src/agent/core/application/verification-ledger.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  mode?: string;
  commitCalls?: number;
  verifyCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  kind: string;
  runId: string;
  key: string;
  budgetReservable?: boolean;
  origin?: boolean;
  message?: boolean;
  throws?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "verify-agent-boundary";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/verify-agent-boundary.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/verify-agent-boundary.ts", import.meta.url),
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
  "skip-off-ok",
  "pass-ok",
  "fail-repair",
  "fail-terminal",
  "exhaust-ok",
  "prepared-no-active",
  "missing-run",
  "origin-forbidden",
  "message-forbidden",
  "verifier-throws",
]);

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      if (request.kind === "agent-verification") counts.commit += 1;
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
  return runRecord({
    id: input.runId,
    state: "running",
    turnState: "receiving",
  });
}

function createVerifier(
  input: CaseInput,
  counts: { verify: number },
): Readonly<{ verify: (raw: unknown) => unknown }> {
  return {
    verify(_raw: unknown) {
      counts.verify += 1;
      if (input.throws === true) throw new Error("verify-failed");
      if (input.kind === "fail") {
        return Object.freeze({
          kind: "fail",
          budgetReservable: input.budgetReservable === true,
        });
      }
      const result: Record<string, unknown> = { kind: input.kind };
      if (input.message === true) result.message = "raw";
      return Object.freeze(result);
    },
  };
}

async function runCase(input: CaseInput): Promise<{
  result: VerifyAgentAtBoundaryResultV1;
  counts: { commit: number; verify: number };
  state?: string;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const counts = { commit: 0, verify: 0 };
  const wrapped = wrapStore(store, counts);
  const planted = seedRecord(input);
  if (planted !== null) await plantRun(store, planted);
  const envelope: Record<string, unknown> = {
    store: wrapped,
    owner: OWNER,
    runRef: { kind: "agent-run", id: input.runId, revision: 2 },
    verifier: createVerifier(input, counts),
    idempotencyKey: input.key,
  };
  if (input.origin) envelope.origin = "https://example.invalid";
  const result = await verifyAgentAtBoundaryV1(envelope);
  if (result.status !== "ok") return { result, counts };
  const row = await store.get({
    owner: OWNER,
    kind: "agent-verification",
    id: input.runId,
    codec: AGENT_VERIFICATION_STORE_CODEC,
  });
  if (row === null) return { result, counts };
  return { result, counts, state: row.value.record.state };
}

describe("WO-ITEM-08-010 leftover verify at Run boundary", () => {
  it("loads closed FX-ITEM-08-027", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps Host verifier and public path off the production path", () => {
    expect(SOURCE).toContain("verifyAgentAtBoundaryV1");
    expect(SOURCE).toContain("persistAgentVerificationV1");
    expect(SOURCE).toContain("AGENT_RUN_STORE_CODEC");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("FX-ITEM-08-002");
    expect(SOURCE).not.toContain("FX-ITEM-08-006");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("model/");
    expect(SOURCE).not.toContain("function/");
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const { result, counts, state } = await runCase(row.input);
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      if (row.expected.verifyCalls !== undefined) {
        expect(counts.verify).toBe(row.expected.verifyCalls);
      }
      expect(result.status).toBe(row.expected.status);
      if (row.expected.status === "error") {
        if (result.status !== "error") return;
        expect(result.code).toBe(row.expected.code);
        return;
      }
      if (result.status !== "ok") return;
      expect(result.value.record.state).toBe(row.expected.state);
      expect(result.value.record.mode).toBe(row.expected.mode);
      expect(state).toBe(row.expected.state);
      expect(Object.isFrozen(result)).toBe(true);
    });
  }
});
