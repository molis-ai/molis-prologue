import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelCallV1 } from "../../src/model/application/call-model.js";

type Calls = Readonly<{
  prepare: number;
  prepareAttempt: number;
  markDispatched: number;
  execute: number;
  create: number;
  settleAttempt: number;
  markAttemptUnknown: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "start" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt" | "joined" | "held" | "unknown" | "not-dispatched";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-055" | "FX-ITEM-03-056" | "FX-ITEM-03-057" | "FX-ITEM-03-059" | "FX-ITEM-03-060" | "FX-ITEM-03-061" | "FX-ITEM-03-064";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-dispatch.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SETTLE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-settle.v1.json", import.meta.url), "utf8"),
) as Fixture;
const FINALIZE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-finalize.v1.json", import.meta.url), "utf8"),
) as Fixture;
const USAGE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-usage.v1.json", import.meta.url), "utf8"),
) as Fixture;
const USAGE_REFS = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-usage-refs.v1.json", import.meta.url), "utf8"),
) as Fixture;
const USAGE_DIGESTS = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-usage-digests.v1.json", import.meta.url), "utf8"),
) as Fixture;
const OUTPUT = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-output.v1.json", import.meta.url), "utf8"),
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
const SETTLE_IDS = [
  "settle-ok",
  "unknown-no-create",
  "not-dispatched-no-create",
  "factory-missing-resources",
] as const;
const FINALIZE_IDS = [
  "finalize-ok",
  "frames-consume",
  "unknown-no-finalize",
  "not-dispatched-no-finalize",
  "factory-missing-adapter",
  "extra-finalize-blob",
] as const;
const USAGE_IDS = [
  "usage-commit-once",
  "unknown-no-commit",
  "not-dispatched-no-commit",
  "factory-missing-usage",
  "usage-commit-throw",
] as const;
const USAGE_REF_IDS = [
  "usage-refs-once",
  "unknown-no-refs",
  "not-dispatched-empty-refs",
  "commit-missing-ref",
] as const;
const USAGE_DIGEST_IDS = [
  "usage-digests-once",
  "unknown-no-digests",
  "not-dispatched-no-digests",
  "commit-missing-digest",
] as const;
const OUTPUT_IDS = [
  "output-finalize-once",
  "unknown-no-output",
  "not-dispatched-no-output",
  "factory-missing-structured-output",
  "output-finalize-throw",
] as const;
const STATE = Object.freeze({ phase: "awaiting_response" as const });
const FINALIZED = Object.freeze({ schemaVersion: 1 as const, resourceId: "res-item03" });
const FRAME_ONE = Object.freeze({ sequence: 0, kind: "response_start" as const, status: 200 });
const FRAME_TWO = Object.freeze({ sequence: 1, kind: "response_end" as const });

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SESSION = Object.freeze({ kind: "session" as const, id: "session:item03-call", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "op:item03-call", revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "matt:item03-call", revision: 1 });
const RESOURCE = Object.freeze({
  kind: "result-resource" as const,
  id: "res:item03-call",
  revision: 1,
});
const USAGE_REF = Object.freeze({
  kind: "usage-receipt" as const,
  id: "usage:item03-call",
  revision: 1,
});
const OPEN = Object.freeze({
  schemaVersion: 1 as const,
  status: "dispatched" as const,
});
const ZERO_CALLS = Object.freeze({
  prepare: 0,
  prepareAttempt: 0,
  markDispatched: 0,
  execute: 0,
  create: 0,
  settleAttempt: 0,
  markAttemptUnknown: 0,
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
    state: STATE,
    terminalFingerprint: DIGEST,
    ...overrides,
  };
}

function createScripted(options: {
  prepareDisposition?: "applied" | "replayed" | "no_change";
  markDisposition?: "applied" | "replayed" | "no_change";
  openStatus?: "dispatched" | "unknown" | "known_not_dispatched";
  frames?: readonly unknown[];
  commitThrows?: boolean;
  missingRef?: boolean;
  missingDigest?: boolean;
  outputThrows?: boolean;
} = {}): {
  operations: {
    prepare(input: unknown): Promise<unknown>;
    prepareAttempt(input: unknown): Promise<unknown>;
    markDispatched(input: unknown): Promise<unknown>;
    settleAttempt(input: unknown): Promise<unknown>;
    markAttemptUnknown(input: unknown): Promise<unknown>;
  };
  modelNetwork: { execute(input: unknown): Promise<unknown> };
  resources: { create(input: unknown): Promise<unknown> };
  adapter: {
    consume(frame: unknown, state: unknown): unknown;
    finalize(state: unknown): unknown;
  };
  usage: { commit(input: unknown): Promise<unknown> };
  structuredOutput: { finalize(input: unknown): Promise<unknown> };
  snapshot: () => Calls;
  adapterSnapshot: () => Readonly<{ consume: number; finalize: number; created: unknown }>;
  usageSnapshot: () => Readonly<{ commit: number; committed: unknown; settled: unknown }>;
  outputSnapshot: () => Readonly<{ finalize: number; finalized: unknown }>;
} {
  const counts = {
    prepare: 0,
    prepareAttempt: 0,
    markDispatched: 0,
    execute: 0,
    create: 0,
    settleAttempt: 0,
    markAttemptUnknown: 0,
  };
  const adapterCounts = { consume: 0, finalize: 0 };
  const usageCounts = { commit: 0 };
  const outputCounts = { finalize: 0 };
  let created: unknown;
  let committed: unknown;
  let settled: unknown;
  let outputFinalized: unknown;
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
    async settleAttempt(input: unknown) {
      counts.settleAttempt += 1;
      settled = input;
      return Object.freeze({
        disposition: "applied" as const,
        committedOperationRef: OPERATION,
      });
    },
    async markAttemptUnknown() {
      counts.markAttemptUnknown += 1;
      return Object.freeze({
        disposition: "applied" as const,
        committedOperationRef: OPERATION,
      });
    },
  };
  const modelNetwork = {
    async execute() {
      counts.execute += 1;
      if (options.frames !== undefined) {
        return Object.freeze({
          schemaVersion: 1 as const,
          status: "dispatched" as const,
          frames: options.frames,
        });
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        status: options.openStatus ?? "dispatched",
      });
    },
  };
  const resources = {
    async create(input: unknown) {
      counts.create += 1;
      created = input;
      return Object.freeze({ ref: RESOURCE });
    },
  };
  const adapter = {
    consume(frame: unknown, state: unknown) {
      adapterCounts.consume += 1;
      return Object.freeze({ state, frame });
    },
    finalize(state: unknown) {
      adapterCounts.finalize += 1;
      return Object.freeze({ ...FINALIZED, state });
    },
  };
  const usage = {
    async commit(input: unknown) {
      usageCounts.commit += 1;
      committed = input;
      if (options.commitThrows) throw new Error("usage");
      if (options.missingRef) return Object.freeze({ schemaVersion: 1 as const });
      if (options.missingDigest) return Object.freeze({ ref: USAGE_REF });
      return Object.freeze({ ref: USAGE_REF, receiptDigest: DIGEST });
    },
  };
  const structuredOutput = {
    async finalize(input: unknown) {
      outputCounts.finalize += 1;
      outputFinalized = input;
      if (options.outputThrows) throw new Error("structured-output");
      return Object.freeze({ schemaVersion: 1 as const, status: "valid" as const });
    },
  };
  return {
    operations,
    modelNetwork,
    resources,
    adapter,
    usage,
    structuredOutput,
    snapshot: () => ({ ...counts }),
    adapterSnapshot: () => Object.freeze({
      consume: adapterCounts.consume,
      finalize: adapterCounts.finalize,
      created,
    }),
    usageSnapshot: () => Object.freeze({
      commit: usageCounts.commit,
      committed,
      settled,
    }),
    outputSnapshot: () => Object.freeze({
      finalize: outputCounts.finalize,
      finalized: outputFinalized,
    }),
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
    return Object.freeze({
      operations: scripted.operations,
      resources: scripted.resources,
    });
  }
  if (row.input.missingResources === true) {
    return Object.freeze({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
      adapter: scripted.adapter,
    });
  }
  if (row.input.missingAdapter === true) {
    return Object.freeze({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
      resources: scripted.resources,
    });
  }
  if (row.input.missingUsage === true) {
    return Object.freeze({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
      resources: scripted.resources,
      adapter: scripted.adapter,
    });
  }
  if (row.input.missingStructuredOutput === true) {
    return Object.freeze({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
      resources: scripted.resources,
      adapter: scripted.adapter,
      usage: scripted.usage,
    });
  }
  return Object.freeze({
    operations: scripted.operations,
    modelNetwork: scripted.modelNetwork,
    resources: scripted.resources,
    adapter: scripted.adapter,
    usage: scripted.usage,
    structuredOutput: scripted.structuredOutput,
  });
}

function startInput(row: FixtureCase): unknown {
  const envelope = legalStart();
  if (row.input.origin === true) envelope.origin = true;
  if (row.input.fetch === true) envelope.fetch = true;
  if (row.input.sink === true) envelope.sink = true;
  if (row.input.finalize === true) envelope.finalize = true;
  return envelope;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
  adapter: Readonly<{ consume: number; finalize: number; created: unknown }>;
  usage: Readonly<{ commit: number; committed: unknown; settled: unknown }>;
  output: Readonly<{ finalize: number; finalized: unknown }>;
}> {
  const scriptOptions: {
    prepareDisposition?: "applied" | "replayed" | "no_change";
    markDisposition?: "applied" | "replayed" | "no_change";
    openStatus?: "dispatched" | "unknown" | "known_not_dispatched";
    frames?: readonly unknown[];
    commitThrows?: boolean;
    missingRef?: boolean;
    missingDigest?: boolean;
    outputThrows?: boolean;
  } = {};
  if (row.input.prepareDisposition === "applied" || row.input.prepareDisposition === "replayed" || row.input.prepareDisposition === "no_change") {
    scriptOptions.prepareDisposition = row.input.prepareDisposition;
  }
  if (row.input.markDisposition === "applied" || row.input.markDisposition === "replayed" || row.input.markDisposition === "no_change") {
    scriptOptions.markDisposition = row.input.markDisposition;
  }
  if (row.input.openStatus === "unknown" || row.input.openStatus === "known_not_dispatched") {
    scriptOptions.openStatus = row.input.openStatus;
  }
  if (row.input.frames === true) {
    scriptOptions.frames = Object.freeze([FRAME_ONE, FRAME_TWO]);
  }
  if (row.input.commitThrows === true) {
    scriptOptions.commitThrows = true;
  }
  if (row.input.missingRef === true) {
    scriptOptions.missingRef = true;
  }
  if (row.input.missingDigest === true) {
    scriptOptions.missingDigest = true;
  }
  if (row.input.outputThrows === true) {
    scriptOptions.outputThrows = true;
  }
  const scripted = createScripted(scriptOptions);
  try {
    if (row.operation === "factory") {
      createModelCallV1(factoryInput(row, scripted));
      return {
        calls: scripted.snapshot(),
        adapter: scripted.adapterSnapshot(),
        usage: scripted.usageSnapshot(),
        output: scripted.outputSnapshot(),
      };
    }
    const call = createModelCallV1({
      operations: scripted.operations,
      modelNetwork: scripted.modelNetwork,
      resources: scripted.resources,
      adapter: scripted.adapter,
      usage: scripted.usage,
      structuredOutput: scripted.structuredOutput,
    });
    const result = await call.start(startInput(row));
    return {
      result,
      calls: scripted.snapshot(),
      adapter: scripted.adapterSnapshot(),
      usage: scripted.usageSnapshot(),
      output: scripted.outputSnapshot(),
    };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return {
      error: { code },
      calls: scripted.snapshot(),
      adapter: scripted.adapterSnapshot(),
      usage: scripted.usageSnapshot(),
      output: scripted.outputSnapshot(),
    };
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
      expect((result as { resultRef?: typeof RESOURCE }).resultRef).toEqual(RESOURCE);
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
    expect(SOURCE).toContain("settleAttempt");
    expect(SOURCE).toContain("markAttemptUnknown");
    expect(SOURCE).toContain("finalize");
    expect(SOURCE).toContain("usage");
    expect(SOURCE).toContain("commit");
    expect(SOURCE).toContain("usageReceiptRefs");
    expect(SOURCE).toContain("usageReceiptDigests");
    expect(SOURCE).toContain("structuredOutput");
    expect(SOURCE).not.toContain("ResultResourceApi");
    expect(SOURCE).not.toContain("structured-output-service");
    expect(SOURCE).not.toContain("commit-usage");
    expect(SOURCE).not.toContain("bindUsageReceiptCommitV1");
    expect(SOURCE).not.toContain("prepareUsageReceiptV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("FX-ITEM-03-022");
    expect(SOURCE).not.toContain("010-H");
    expect(SOURCE).not.toContain("010-L");
    expect(SOURCE).not.toContain("session/application/resource-service");
  });
});

describe("FX-ITEM-03-056 ModelCall settle leftover", () => {
  it("fixture header and closed case order", () => {
    expect(SETTLE.schemaVersion).toBe(1);
    expect(SETTLE.fixtureId).toBe("FX-ITEM-03-056");
    expect(SETTLE.cases.map((row) => row.id)).toEqual([...SETTLE_IDS]);
  });

  it.each(SETTLE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      return;
    }
    expect(observed.error).toBeUndefined();
    const result = observed.result as {
      resultRef?: typeof RESOURCE;
      open?: { status: string };
    };
    if (row.expected.kind === "receipt") {
      expect(result.resultRef).toEqual(RESOURCE);
      expect(result.open?.status).toBe("dispatched");
    }
    if (row.expected.kind === "unknown") {
      expect(result.resultRef).toBeUndefined();
      expect(result.open?.status).toBe("unknown");
    }
    if (row.expected.kind === "not-dispatched") {
      expect(result.resultRef).toBeUndefined();
      expect(result.open?.status).toBe("known_not_dispatched");
    }
  });
});

describe("FX-ITEM-03-057 ModelCall adapter.finalize leftover", () => {
  it("fixture header and closed case order", () => {
    expect(FINALIZE.schemaVersion).toBe(1);
    expect(FINALIZE.fixtureId).toBe("FX-ITEM-03-057");
    expect(FINALIZE.cases.map((row) => row.id)).toEqual([...FINALIZE_IDS]);
  });

  it.each(FINALIZE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.adapter.finalize).toBe(0);
      expect(observed.adapter.consume).toBe(0);
      return;
    }
    expect(observed.error).toBeUndefined();
    if (row.id === "finalize-ok") {
      expect(observed.adapter.finalize).toBe(1);
      expect(observed.adapter.consume).toBe(0);
      expect(observed.adapter.created).toEqual(Object.freeze({ ...FINALIZED, state: STATE }));
    }
    if (row.id === "frames-consume") {
      expect(observed.adapter.consume).toBe(2);
      expect(observed.adapter.finalize).toBe(1);
    }
    if (row.id === "unknown-no-finalize" || row.id === "not-dispatched-no-finalize") {
      expect(observed.adapter.finalize).toBe(0);
      expect(observed.adapter.consume).toBe(0);
      expect(observed.adapter.created).toBeUndefined();
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("frames");
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
  });
});

describe("FX-ITEM-03-059 ModelCall usage.commit leftover", () => {
  it("fixture header and closed case order", () => {
    expect(USAGE.schemaVersion).toBe(1);
    expect(USAGE.fixtureId).toBe("FX-ITEM-03-059");
    expect(USAGE.cases.map((row) => row.id)).toEqual([...USAGE_IDS]);
  });

  it.each(USAGE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      if (row.id === "factory-missing-usage") {
        expect(observed.usage.commit).toBe(0);
      }
      if (row.id === "usage-commit-throw") {
        expect(observed.usage.commit).toBe(1);
        expect(observed.usage.settled).toBeUndefined();
      }
      return;
    }
    expect(observed.error).toBeUndefined();
    if (row.id === "usage-commit-once") {
      expect(observed.usage.commit).toBe(1);
      expect(observed.usage.committed).toEqual(Object.freeze({
        schemaVersion: 1,
        kind: "usage-receipt",
        attemptRef: ATTEMPT,
      }));
      expect(observed.usage.settled).toMatchObject({
        usageReceiptRefs: [USAGE_REF],
        usageReceiptDigests: [DIGEST],
      });
    }
    if (row.id === "unknown-no-commit" || row.id === "not-dispatched-no-commit") {
      expect(observed.usage.commit).toBe(0);
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
  });
});

describe("FX-ITEM-03-060 ModelCall leftover-pin usageReceiptRefs", () => {
  it("fixture header and closed case order", () => {
    expect(USAGE_REFS.schemaVersion).toBe(1);
    expect(USAGE_REFS.fixtureId).toBe("FX-ITEM-03-060");
    expect(USAGE_REFS.cases.map((row) => row.id)).toEqual([...USAGE_REF_IDS]);
  });

  it.each(USAGE_REFS.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.usage.settled).toBeUndefined();
      expect(observed.usage.commit).toBe(1);
      return;
    }
    expect(observed.error).toBeUndefined();
    if (row.id === "usage-refs-once") {
      expect(observed.usage.commit).toBe(1);
      expect(observed.usage.settled).toMatchObject({
        usageReceiptRefs: [USAGE_REF],
        usageReceiptDigests: [DIGEST],
      });
    }
    if (row.id === "unknown-no-refs") {
      expect(observed.usage.commit).toBe(0);
      expect(observed.usage.settled).toBeUndefined();
    }
    if (row.id === "not-dispatched-empty-refs") {
      expect(observed.usage.commit).toBe(0);
      expect(observed.usage.settled).toMatchObject({
        usageReceiptRefs: [],
      });
      expect(
        Object.prototype.hasOwnProperty.call(observed.usage.settled as object, "usageReceiptDigests"),
      ).toBe(false);
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
  });
});

describe("FX-ITEM-03-061 ModelCall leftover-pin usageReceiptDigests", () => {
  it("fixture header and closed case order", () => {
    expect(USAGE_DIGESTS.schemaVersion).toBe(1);
    expect(USAGE_DIGESTS.fixtureId).toBe("FX-ITEM-03-061");
    expect(USAGE_DIGESTS.cases.map((row) => row.id)).toEqual([...USAGE_DIGEST_IDS]);
  });

  it.each(USAGE_DIGESTS.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.usage.settled).toBeUndefined();
      expect(observed.usage.commit).toBe(1);
      return;
    }
    expect(observed.error).toBeUndefined();
    if (row.id === "usage-digests-once") {
      expect(observed.usage.commit).toBe(1);
      expect(observed.usage.settled).toMatchObject({
        usageReceiptRefs: [USAGE_REF],
        usageReceiptDigests: [DIGEST],
      });
    }
    if (row.id === "unknown-no-digests") {
      expect(observed.usage.commit).toBe(0);
      expect(observed.usage.settled).toBeUndefined();
    }
    if (row.id === "not-dispatched-no-digests") {
      expect(observed.usage.commit).toBe(0);
      expect(observed.usage.settled).toMatchObject({
        usageReceiptRefs: [],
      });
      expect(
        Object.prototype.hasOwnProperty.call(observed.usage.settled as object, "usageReceiptDigests"),
      ).toBe(false);
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
  });
});

describe("FX-ITEM-03-064 ModelCall leftover structuredOutput.finalize", () => {
  it("fixture header and closed case order", () => {
    expect(OUTPUT.schemaVersion).toBe(1);
    expect(OUTPUT.fixtureId).toBe("FX-ITEM-03-064");
    expect(OUTPUT.cases.map((row) => row.id)).toEqual([...OUTPUT_IDS]);
  });

  it.each(OUTPUT.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      if (row.id === "factory-missing-structured-output") {
        expect(observed.output.finalize).toBe(0);
      }
      if (row.id === "output-finalize-throw") {
        expect(observed.output.finalize).toBe(1);
        expect(observed.usage.commit).toBe(0);
        expect(observed.usage.settled).toBeUndefined();
      }
      return;
    }
    expect(observed.error).toBeUndefined();
    if (row.id === "output-finalize-once") {
      expect(observed.output.finalize).toBe(1);
      expect(observed.output.finalized).toEqual(Object.freeze({
        schemaVersion: 1,
        resultRef: RESOURCE,
      }));
      expect(observed.usage.commit).toBe(1);
    }
    if (row.id === "unknown-no-output" || row.id === "not-dispatched-no-output") {
      expect(observed.output.finalize).toBe(0);
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
  });
});
