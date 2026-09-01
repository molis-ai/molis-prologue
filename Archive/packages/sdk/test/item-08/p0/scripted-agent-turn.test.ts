import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import {
  driveScriptedAgentTurnV1,
  type ScriptedAgentTurnResultV1,
} from "../../../src/agent/core/application/scripted-agent-turn.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";
import { dispatchToolWaveV1 } from "../../../src/tool/core/application/tool-wave.js";

type Expected = Readonly<{
  status: "terminal" | "wait-input" | "reconcile" | "rejected";
  state?: string;
  activeTurn?: boolean;
  completeCalls?: number;
  commitCalls?: number;
  dispatchCalls?: number;
  invokeCount?: number;
  appendCount?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  kind: string;
  runId: string;
  key: string;
  extra?: boolean;
  origin?: boolean;
  message?: boolean;
  throws?: boolean;
  dispatchRejected?: boolean;
  wireWave?: boolean;
  appendThrows?: boolean;
  missingJournal?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "drive-scripted-agent-turn";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/scripted-agent-turn.v1.json", import.meta.url), "utf8"),
) as Fixture;

const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/scripted-agent-turn.ts", import.meta.url),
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
const SNAP_A = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.a", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;

const REQUIRED_IDS = Object.freeze([
  "text-terminal",
  "tools-wait-input",
  "fail-reconcile",
  "missing-binding",
  "extra-key",
  "origin-forbidden",
  "complete-message-forbidden",
  "model-throws",
]);

function binding(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    currentRef: SNAP_A,
    relationRevision: 1,
    lastCommand: {
      kind: "attach",
      idempotencyKey: "attach-key",
      commandFingerprint: `sha256:${"aa".repeat(32)}`,
      compositionRef: RECEIPT_REF,
      candidateRef: SNAP_A,
    },
  };
}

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

function createClock() {
  const inner = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1000,
    monotonicMs: 1000,
  });
  return {
    now() {
      return inner.now();
    },
  };
}

async function plant(
  store: ReturnType<typeof createAtomicStoreKernel>,
  record: Record<string, unknown>,
  attached: boolean,
): Promise<void> {
  const value = attached
    ? { schemaVersion: 1 as const, run: record as never, currentBinding: binding() as never }
    : { schemaVersion: 1 as const, run: record as never };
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

function preparedRecord(runId: string): Record<string, unknown> {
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
  return created.value as unknown as Record<string, unknown>;
}

const READ_CALL = Object.freeze({
  logicalIndex: 1,
  concurrency: Object.freeze({ kind: "parallel" as const }),
  lockKeys: Object.freeze(["file:a"]),
  ref: "read-a",
  builtinId: "read-file",
});

function createModel(input: CaseInput, counts: { complete: number }) {
  return {
    async complete() {
      counts.complete += 1;
      if (input.throws) throw new Error("provider");
      const value: Record<string, unknown> = { kind: input.kind };
      if (input.kind === "tools") {
        value.calls = [READ_CALL];
        value.siblingFailurePolicy = "continue";
      }
      if (input.message) value.message = "raw";
      return Object.freeze(value);
    },
  };
}

function createTools(
  input: CaseInput,
  counts: { dispatch: number; invoke: number },
) {
  return {
    async dispatch(raw: unknown) {
      counts.dispatch += 1;
      if (input.dispatchRejected) {
        return Object.freeze({
          status: "rejected" as const,
          error: Object.freeze({
            name: "ToolWaveError" as const,
            code: "TOOL_DISPATCH_UNAVAILABLE" as const,
            category: "unavailable" as const,
            retryable: false as const,
            recovery: "none" as const,
          }),
        });
      }
      if (input.wireWave) {
        return dispatchToolWaveV1(raw);
      }
      return Object.freeze({
        status: "dispatched" as const,
        waves: Object.freeze([Object.freeze({ ordinal: 1, refs: Object.freeze(["read-a"]) })]),
        dispatchRefs: Object.freeze(["read-a"]),
        cancelRefs: Object.freeze([] as const),
        commitRefs: Object.freeze(["read-a"]),
      });
    },
    async invoke() {
      counts.invoke += 1;
      return Object.freeze({ status: "succeeded" as const, occurredAtMs: 1 });
    },
  };
}

async function runCase(input: CaseInput): Promise<{
  result: ScriptedAgentTurnResultV1;
  completeCalls: number;
  commitCalls: number;
  dispatchCalls: number;
  invokeCount: number;
  appendCount: number;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const attached = input.variant === "prepared-bound";
  if (!input.extra && !input.origin) {
    await plant(store, preparedRecord(input.runId), attached);
  }
  const completeCounts = { complete: 0 };
  const commitCounts = { commit: 0 };
  const toolCounts = { dispatch: 0, invoke: 0 };
  const appendCounts = { append: 0 };
  const envelope: Record<string, unknown> = {
    store: wrapStore(store, commitCounts),
    clock: createClock(),
    owner: OWNER,
    model: createModel(input, completeCounts),
    tools: createTools(input, toolCounts),
    command: {
      runRef: { kind: "agent-run", id: input.runId, revision: 1 },
      idempotencyKey: input.key,
    },
  };
  if (!input.missingJournal) {
    envelope.journal = Object.freeze({
      async append() {
        appendCounts.append += 1;
        if (input.appendThrows) throw new Error("journal");
        return Object.freeze({ sequence: 1 });
      },
    });
  }
  if (input.extra) envelope.extra = true;
  if (input.origin) envelope.origin = "https://example.invalid";
  const result = await driveScriptedAgentTurnV1(envelope);
  return {
    result,
    completeCalls: completeCounts.complete,
    commitCalls: commitCounts.commit,
    dispatchCalls: toolCounts.dispatch,
    invokeCount: toolCounts.invoke,
    appendCount: appendCounts.append,
  };
}

describe("WO-ITEM-08-008 scripted single-turn driver", () => {
  it("loads closed FX-ITEM-08-024", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-024");
    expect(FIXTURE.cases.map((item) => item.id)).toEqual([...REQUIRED_IDS]);
  });

  it("calls shipped activate-turn and keeps Host/14/model execute off", () => {
    expect(SOURCE).toContain("activateAgentTurnV1");
    expect(SOURCE).toContain("transitionAgentV1");
    expect(SOURCE).toContain("tools");
    expect(SOURCE).toContain("dispatch");
    expect(SOURCE).toContain("journal");
    expect(SOURCE).toContain("append");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("from \"../../model");
    expect(SOURCE).not.toContain("from \"../../function");
    expect(SOURCE).not.toContain("tool/application");
    expect(SOURCE).not.toContain("tool-wave");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("dispatchToolWaveV1");
    expect(SOURCE).not.toContain("event-journal");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("CanonicalEventJournal");
  });

  for (const fixtureCase of FIXTURE.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.completeCalls).toBe(fixtureCase.expected.completeCalls ?? 0);
      expect(ran.commitCalls).toBe(fixtureCase.expected.commitCalls ?? 0);
      if (fixtureCase.input.kind === "tools" && fixtureCase.expected.status === "wait-input") {
        expect(ran.dispatchCalls).toBe(1);
      }
      if (fixtureCase.input.kind === "text" || fixtureCase.input.kind === "fail") {
        expect(ran.dispatchCalls).toBe(0);
      }
      if (ran.result.status !== "rejected") {
        expect(ran.result.handle.state).toBe(fixtureCase.expected.state);
        expect(ran.result.handle.activeTurnRef !== undefined).toBe(fixtureCase.expected.activeTurn);
      }
      if (ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
      }
    });
  }
});

const DISPATCH = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/scripted-agent-turn-dispatch.v1.json", import.meta.url), "utf8"),
) as Omit<Fixture, "fixtureId"> & { fixtureId: "FX-ITEM-08-029" };

const DISPATCH_IDS = Object.freeze([
  "tools-dispatch-once",
  "text-no-dispatch",
  "tools-dispatch-rejected",
  "tools-wired-wave",
]);

describe("WO-ITEM-08-008 leftover tools.dispatch", () => {
  it("loads closed FX-ITEM-08-029", () => {
    expect(DISPATCH.schemaVersion).toBe(1);
    expect(DISPATCH.fixtureId).toBe("FX-ITEM-08-029");
    expect(DISPATCH.cases.map((item) => item.id)).toEqual([...DISPATCH_IDS]);
  });

  for (const fixtureCase of DISPATCH.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.completeCalls).toBe(fixtureCase.expected.completeCalls ?? 0);
      expect(ran.commitCalls).toBe(fixtureCase.expected.commitCalls ?? 0);
      expect(ran.dispatchCalls).toBe(fixtureCase.expected.dispatchCalls ?? 0);
      if (fixtureCase.expected.invokeCount !== undefined) {
        expect(ran.invokeCount).toBe(fixtureCase.expected.invokeCount);
      }
      if (ran.result.status !== "rejected") {
        expect(ran.result.handle.state).toBe(fixtureCase.expected.state);
        expect(ran.result.handle.activeTurnRef !== undefined).toBe(fixtureCase.expected.activeTurn);
      }
      if (ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
      }
    });
  }
});

const PERSIST = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/scripted-agent-turn-persist.v1.json", import.meta.url), "utf8"),
) as Omit<Fixture, "fixtureId"> & { fixtureId: "FX-ITEM-08-030" };

const PERSIST_IDS = Object.freeze([
  "tools-append-once",
  "text-no-append",
  "tools-append-throw",
  "missing-journal",
]);

describe("WO-ITEM-08-008 leftover observation persist", () => {
  it("loads closed FX-ITEM-08-030", () => {
    expect(PERSIST.schemaVersion).toBe(1);
    expect(PERSIST.fixtureId).toBe("FX-ITEM-08-030");
    expect(PERSIST.cases.map((item) => item.id)).toEqual([...PERSIST_IDS]);
  });

  for (const fixtureCase of PERSIST.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.dispatchCalls).toBe(fixtureCase.expected.dispatchCalls ?? 0);
      expect(ran.appendCount).toBe(fixtureCase.expected.appendCount ?? 0);
      expect(ran.commitCalls).toBe(fixtureCase.expected.commitCalls ?? 0);
      if (ran.result.status !== "rejected") {
        expect(ran.result.handle.state).toBe(fixtureCase.expected.state);
        expect(ran.result.handle.activeTurnRef !== undefined).toBe(fixtureCase.expected.activeTurn);
      }
      if (ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
      }
    });
  }
});

