import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelCallV1 } from "../../src/model/application/call-model.js";

type Calls = Readonly<{
  prepare: number;
  prepareAttempt: number;
  markDispatched: number;
  execute: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "start" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt" | "joined" | "held";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-055";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-dispatch.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/application/call-model.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = [
  "start-ok",
  "extra-origin",
  "extra-fetch",
  "extra-sink",
  "prepare-replayed",
  "mark-not-applied",
  "factory-missing-operations",
  "factory-missing-execute",
] as const;

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SESSION = Object.freeze({ kind: "session" as const, id: "session:item03-call", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "op:item03-call", revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "matt:item03-call", revision: 1 });
const OPEN = Object.freeze({
  schemaVersion: 1 as const,
  status: "dispatched" as const,
});

function legalStart(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    sessionRef: SESSION,
    operationId: "mcall_item03",
    attemptId: "matt_item03",
    inputFingerprint: DIGEST,
    idempotencyKey: "call-item03",
    dispatchFingerprint: DIGEST,
    execute: Object.freeze({ schemaVersion: 1, attemptRef: ATTEMPT }),
    ...overrides,
  };
}

function createScripted(options: {
  prepareDisposition?: "applied" | "replayed" | "no_change";
  markDisposition?: "applied" | "replayed" | "no_change";
} = {}): {
  operations: {
    prepare(input: unknown): Promise<unknown>;
    prepareAttempt(input: unknown): Promise<unknown>;
    markDispatched(input: unknown): Promise<unknown>;
  };
  modelNetwork: { execute(input: unknown): Promise<unknown> };
  snapshot: () => Calls;
} {
  const counts = { prepare: 0, prepareAttempt: 0, markDispatched: 0, execute: 0 };
  const operations = {
    async prepare() {
      counts.prepare += 1;
      return Object.freeze({
        disposition: options.prepareDisposition ?? "applied",
        committedOperationRef: OPERATION,
      });
    },
    async prepareAttempt() {
      counts.prepareAttempt += 1;
      return Object.freeze({
        disposition: "applied" as const,
        changedAttemptRef: ATTEMPT,
      });
    },
    async markDispatched() {
      counts.markDispatched += 1;
      return Object.freeze({
        disposition: options.markDisposition ?? "applied",
        committedOperationRef: OPERATION,
      });
    },
  };
  const modelNetwork = {
    async execute() {
      counts.execute += 1;
      return OPEN;
    },
  };
  return {
    operations,
    modelNetwork,
    snapshot: () => ({ ...counts }),
  };
}

function factoryInput(
  row: FixtureCase,
  scripted: ReturnType<typeof createScripted>,
): unknown {
  if (row.input.missingOperations === true) {
    return Object.freeze({ modelNetwork: scripted.modelNetwork });
  }
  if (row.input.missingExecute === true) {
    return Object.freeze({ operations: scripted.operations });
  }
  return Object.freeze({
    operations: scripted.operations,
    modelNetwork: scripted.modelNetwork,
  });
}

function startInput(row: FixtureCase): unknown {
  const envelope = legalStart();
  if (row.input.origin === true) envelope.origin = true;
  if (row.input.fetch === true) envelope.fetch = true;
  if (row.input.sink === true) envelope.sink = true;
  return envelope;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
}> {
  const scriptOptions: {
    prepareDisposition?: "applied" | "replayed" | "no_change";
    markDisposition?: "applied" | "replayed" | "no_change";
  } = {};
  if (row.input.prepareDisposition === "applied" || row.input.prepareDisposition === "replayed" || row.input.prepareDisposition === "no_change") {
    scriptOptions.prepareDisposition = row.input.prepareDisposition;
  }
  if (row.input.markDisposition === "applied" || row.input.markDisposition === "replayed" || row.input.markDisposition === "no_change") {
    scriptOptions.markDisposition = row.input.markDisposition;
  }
  const scripted = createScripted(scriptOptions);
  try {
    if (row.operation === "factory") {
      createModelCallV1(factoryInput(row, scripted));
      return { calls: scripted.snapshot() };
    }
    const call = createModelCallV1({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
    });
    const result = await call.start(startInput(row));
    return { result, calls: scripted.snapshot() };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: scripted.snapshot() };
  }
}

describe("FX-ITEM-03-055 ModelCall prepare markDispatched execute", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-055");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.result).toBeUndefined();
      return;
    }
    expect(observed.error).toBeUndefined();
    expect(Object.isFrozen(observed.result)).toBe(true);
    const result = observed.result as {
      schemaVersion: 1;
      operationRef: typeof OPERATION;
      attemptRef?: typeof ATTEMPT;
      open?: typeof OPEN;
    };
    expect(result.schemaVersion).toBe(1);
    expect(result.operationRef).toEqual(OPERATION);
    if (row.expected.kind === "receipt") {
      expect(result.attemptRef).toEqual(ATTEMPT);
      expect(result.open).toEqual(OPEN);
    }
    if (row.expected.kind === "joined") {
      expect(result.attemptRef).toBeUndefined();
      expect(result.open).toBeUndefined();
    }
    if (row.expected.kind === "held") {
      expect(result.attemptRef).toEqual(ATTEMPT);
      expect(result.open).toBeUndefined();
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("callback");
    expect(encoded).not.toContain("authorization");
  });

  it("source stays a ModelCall dispatch adapter", () => {
    expect(SOURCE).toContain("createModelCallV1");
    expect(SOURCE).toContain("model_call");
    expect(SOURCE).toContain("markDispatched");
    expect(SOURCE).toContain("prepareAttempt");
    expect(SOURCE).not.toContain("ResultResource");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("FX-ITEM-03-022");
    expect(SOURCE).not.toContain("010-H");
    expect(SOURCE).not.toContain("010-L");
  });
});
