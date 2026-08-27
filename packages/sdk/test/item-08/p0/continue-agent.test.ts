import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeAgentContinueCommandFingerprint,
  continueAgentRunV1,
  type AgentContinueHandleV1,
  type AgentContinueResultV1,
} from "../../../src/agent/core/application/continue-agent.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { computeAtomicCommitFingerprint } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: "continued" | "rejected";
  runRef?: Readonly<{ kind: string; revision: number }>;
  turnRef?: Readonly<{ kind: string; id: string }>;
  state?: string;
  revision?: number;
  hasActiveTurnRef?: boolean;
  mergeCalls?: number;
  commitCalls?: number;
  clockCalls?: number;
  getCalls?: number;
  replay?: boolean;
  code?: string;
  reasonCode?: string;
  field?: string;
  secretAbsent?: boolean;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId?: string;
  key?: string;
  expectedRunRevision?: number;
  expectedRevision?: number;
  aborted?: boolean;
  expandSkills?: boolean;
  overrides?: Readonly<{ skillRefs: readonly Readonly<{ kind: string; id: string; revision: number }>[] }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "continue-agent";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/continue-agent.v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation.example", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "agent-resolution-receipt" as const,
  id: "receipt.example",
  revision: 1,
});
const SECRET = "SECRET_PROMPT_BODY_TOKEN";
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const TOOL_B = Object.freeze({ kind: "tool" as const, id: "tool.b", revision: 1 });
const OBS_REF = Object.freeze({ kind: "tool-observation" as const, id: "obs.1", revision: 1 });
const RESPONSE_REF = Object.freeze({ kind: "response-receipt" as const, id: "response.1", revision: 1 });
const BUDGET = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const CEILING = Object.freeze({
  skillRefs: [SKILL_A, SKILL_B],
  toolRefs: [TOOL_A, TOOL_B],
  mcpServerRefs: [],
  contextSourceRefs: [],
  mode: "build",
});
const NARROW_CEILING = Object.freeze({
  skillRefs: [SKILL_A],
  toolRefs: [TOOL_A, TOOL_B],
  mcpServerRefs: [],
  contextSourceRefs: [],
  mode: "build",
});

const REQUIRED_IDS = Object.freeze([
  "prepared-not-continuable",
  "min-continue",
  "replay-same",
  "conflict-different-overrides",
  "turn-already-active",
  "waiting-plain-continue",
  "pending-observations",
  "pending-resolved-input",
  "pending-uncommitted",
  "pending-user-message",
  "merge-override-denied",
  "retry-boundary-denied",
  "missing-run",
  "pre-abort",
  "decode-invalid",
  "prompt-not-in-error",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function prefixedHash(prefix: string, bytes: Uint8Array): `sha256:${string}` {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected encode");
  return encoded.bytes;
}

function independentFingerprint(facts: object): `sha256:${string}` {
  return prefixedHash("prologue-agent-continue-v1\0", encodeFacts(facts));
}

function turnRecord(input: Readonly<{
  id: string;
  revision: number;
  ordinal: number;
  state: string;
}>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: input.id,
    revision: input.revision,
    ordinal: input.ordinal,
    state: input.state,
    resolutionCommitted: true,
    createdAtMs: 1,
    updatedAtMs: 1,
  };
}

function runRecord(input: Readonly<{
  id: string;
  revision: number;
  state: string;
  turns: readonly Record<string, unknown>[];
  activeTurnId?: string;
  waitingInputKey?: string;
}>): Record<string, unknown> {
  const record: Record<string, unknown> = {
    schemaVersion: 1,
    ref: { kind: "agent-run", id: input.id, revision: input.revision },
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    resolutionReceiptRef: RECEIPT_REF,
    mode: "build",
    state: input.state,
    revision: input.revision,
    turns: input.turns,
    createdAtMs: 1,
    updatedAtMs: 1,
  };
  if (input.activeTurnId !== undefined) record.activeTurnId = input.activeTurnId;
  if (input.waitingInputKey !== undefined) record.waitingInputKey = input.waitingInputKey;
  return record;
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

function createClock(counts: { clock: number }) {
  const inner = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1000,
    monotonicMs: 1000,
  });
  return {
    now() {
      counts.clock += 1;
      return inner.now();
    },
  };
}

async function plant(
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

function seedRecord(input: CaseInput): Record<string, unknown> | null {
  const runId = input.runId ?? "run.unknown";
  if (input.variant === "prepared" || input.variant === "retry-boundary") {
    return preparedRecord(runId);
  }
  if (input.variant === "continuable") {
    return runRecord({
      id: runId,
      revision: 2,
      state: "running",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "completed" })],
    });
  }
  if (input.variant === "active") {
    return runRecord({
      id: runId,
      revision: 2,
      state: "running",
      activeTurnId: "turn-1",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "prepared" })],
    });
  }
  if (
    input.variant === "waiting" ||
    input.variant === "pending-observations" ||
    input.variant === "pending-resolved" ||
    input.variant === "pending-uncommitted" ||
    input.variant === "pending-user-message"
  ) {
    return runRecord({
      id: runId,
      revision: 2,
      state: "waiting-input",
      activeTurnId: "turn-1",
      waitingInputKey: "wait.1",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "receiving" })],
    });
  }
  return null;
}

function prompt(text: string): Record<string, unknown> {
  return { kind: "text", text };
}

function continueCommand(input: CaseInput): Record<string, unknown> {
  const runId = input.runId ?? "run.unknown";
  const revision = input.expectedRunRevision ?? 1;
  if (input.variant === "pending-observations" || input.variant === "pending-uncommitted") {
    return {
      kind: "continue-pending",
      runRef: { kind: "agent-run", id: runId, revision },
      expectedRevision: input.expectedRevision ?? 2,
      idempotencyKey: input.key,
      pendingKind: "committed-observations",
      observationRefs: [OBS_REF],
    };
  }
  if (input.variant === "pending-resolved") {
    return {
      kind: "continue-pending",
      runRef: { kind: "agent-run", id: runId, revision },
      expectedRevision: input.expectedRevision ?? 2,
      idempotencyKey: input.key,
      pendingKind: "resolved-input",
      responseReceiptRef: RESPONSE_REF,
    };
  }
  if (input.variant === "pending-user-message") {
    return {
      kind: "continue-pending",
      runRef: { kind: "agent-run", id: runId, revision },
      expectedRevision: input.expectedRevision ?? 2,
      idempotencyKey: input.key,
      pendingKind: "committed-observations",
      observationRefs: [OBS_REF],
      prompt: SECRET,
    };
  }
  const continuation = input.variant === "retry-boundary"
    ? { kind: "retry-boundary", failedTurnRef: { kind: "agent-turn", id: "turn-1", revision: 1 } }
    : { kind: "user-input", prompt: prompt(input.variant === "secret-prompt" ? SECRET : "ok") };
  const command: Record<string, unknown> = {
    kind: "continue",
    schemaVersion: 1,
    runRef: { kind: "agent-run", id: runId, revision },
    sessionRef: SESSION_REF,
    expectedRunRevision: revision,
    turnIdempotencyKey: input.key,
    continuation,
  };
  if (input.variant === "secret-prompt") {
    command.prompt = SECRET;
  }
  if (input.expandSkills) {
    command.overrides = { skillRefs: [SKILL_B] };
  }
  if (input.overrides) {
    command.overrides = input.overrides;
  }
  return command;
}

function factsFor(input: CaseInput): Record<string, unknown> | undefined {
  if (input.variant === "pending-observations") {
    return { externalOutcome: "none", observationsCommitted: true };
  }
  if (input.variant === "pending-resolved") {
    return { externalOutcome: "none", openRequestMatched: true };
  }
  if (input.variant === "pending-uncommitted" || input.variant === "pending-user-message") {
    return { externalOutcome: "none", observationsCommitted: false };
  }
  return { externalOutcome: "none" };
}

function isPending(input: CaseInput): boolean {
  return input.variant.startsWith("pending-");
}

type Shared = {
  store: ReturnType<typeof createAtomicStoreKernel>;
  firstHandle?: AgentContinueHandleV1;
};

async function runCase(
  input: CaseInput,
  shared?: Shared,
): Promise<{
  result: AgentContinueResultV1;
  counts: { commit: number; clock: number; get: number };
}> {
  const counts = { commit: 0, clock: 0, get: 0 };
  const store = shared?.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  if (!shared || shared.store === store) {
    const seeded = seedRecord(input);
    if (seeded && !shared) {
      await plant(store, seeded);
    }
    if (seeded && shared && input.variant === "continuable" && input.runId === "run.min" && !shared.firstHandle) {
      const existing = await store.get({
        owner: OWNER,
        kind: "agent-run",
        id: "run.min",
        codec: AGENT_RUN_STORE_CODEC,
      });
      if (existing === null) {
        await plant(store, seeded);
      }
    }
  }
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    runtime: { schemaVersion: 1, owner: OWNER },
    store: wrapStore(store, counts),
    clock: createClock(counts),
  };
  if (input.variant !== "decode-invalid") {
    envelope.command = continueCommand(input);
    const facts = factsFor(input);
    if (facts) envelope.facts = facts;
    if (!isPending(input)) {
      envelope.ceiling = input.expandSkills ? NARROW_CEILING : CEILING;
      envelope.remainingBudget = BUDGET;
    }
  }
  if (input.aborted) {
    envelope.signal = AbortSignal.abort();
  }
  const result = await continueAgentRunV1(envelope);
  return { result, counts };
}

const sharedContinueStore: Shared = {
  store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
};

function fingerprintFacts(input: CaseInput): Record<string, unknown> {
  const pending = isPending(input);
  const facts: Record<string, unknown> = {
    schemaVersion: 1,
    op: pending ? "continue-pending" : "continue",
    runId: input.runId,
    expectedRunRevision: pending ? input.expectedRevision : input.expectedRunRevision,
    continuationKind: input.variant === "pending-resolved"
      ? "resolved-input"
      : input.variant === "pending-observations" || input.variant === "pending-uncommitted"
        ? "committed-observations"
        : "user-input",
  };
  if (input.variant === "pending-observations" || input.variant === "pending-uncommitted") {
    facts.observationRefs = [OBS_REF];
  }
  if (input.variant === "pending-resolved") {
    facts.responseReceiptRef = RESPONSE_REF;
  }
  if (!pending) {
    facts.ceilingMode = "build";
    facts.remainingBudget = BUDGET;
  }
  if (input.overrides) {
    facts.overrides = {
      skillRefs: [...input.overrides.skillRefs].sort((left, right) => {
        if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1;
        if (left.id !== right.id) return left.id < right.id ? -1 : 1;
        return left.revision - right.revision;
      }),
    };
  }
  if (input.expandSkills) {
    facts.overrides = { skillRefs: [SKILL_B] };
  }
  return facts;
}

describe("WO-ITEM-08-003 continueAgent", () => {
  it("fixture root and sorted ids", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-008");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect([...FIXTURE.cases.map((row) => row.id)].sort()).toEqual([...REQUIRED_IDS].sort());
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("continue-agent");
    }
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const shared = row.input.key === "continue-min-key" ? sharedContinueStore : undefined;
      const { result, counts } = await runCase(row.input, shared);
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      if (row.expected.clockCalls !== undefined) {
        expect(counts.clock).toBe(row.expected.clockCalls);
      }
      if (row.expected.getCalls !== undefined) {
        expect(counts.get).toBe(row.expected.getCalls);
      }
      if (row.expected.status === "rejected") {
        expect(result.status).toBe("rejected");
        if (result.status !== "rejected") return;
        expect(result.error.code).toBe(row.expected.code);
        expect(result.error.safeContext.reasonCode).toBe(row.expected.reasonCode);
        expect(result.error.safeContext.field).toBe(row.expected.field);
        expect(result.error.retryable).toBe(false);
        expect(result.error.recovery).toBe("none");
        expect(Object.keys(result.error)).toEqual([
          "name",
          "code",
          "category",
          "retryable",
          "recovery",
          "safeContext",
        ]);
        expect(Object.keys(result.error.safeContext)).toEqual(
          result.error.code === "RUN_REVISION_CONFLICT" ? ["field", "reasonCode", "currentRevision"] : ["field", "reasonCode"],
        );
        if (row.expected.secretAbsent) {
          expect(JSON.stringify(result.error)).not.toContain(SECRET);
        }
        return;
      }
      expect(result.status).toBe("continued");
      if (result.status !== "continued") return;
      const handle = result.handle;
      const facts = fingerprintFacts(row.input);
      expect(computeAgentContinueCommandFingerprint(facts)).toBe(independentFingerprint(facts));
      expect(handle.runRef.kind).toBe(row.expected.runRef?.kind);
      expect(handle.runRef.id).toBe(row.input.runId);
      expect(handle.runRef.revision).toBe(row.expected.runRef?.revision);
      expect(handle.turnRef.kind).toBe(row.expected.turnRef?.kind);
      expect(handle.turnRef.id).toBe(row.expected.turnRef?.id);
      expect(handle.state).toBe(row.expected.state);
      expect(handle.revision).toBe(row.expected.revision);
      expect("pendingRefs" in handle).toBe(false);
      expect("budgetReceiptRef" in handle).toBe(false);
      if (row.expected.hasActiveTurnRef) {
        expect(handle.activeTurnRef?.id).toBe(handle.turnRef.id);
        expect(Object.keys(handle)).toEqual([
          "runRef",
          "sessionRef",
          "operationRef",
          "state",
          "revision",
          "turnRef",
          "activeTurnRef",
        ]);
      } else {
        expect("activeTurnRef" in handle).toBe(false);
        expect(Object.keys(handle)).toEqual([
          "runRef",
          "sessionRef",
          "operationRef",
          "state",
          "revision",
          "turnRef",
        ]);
      }
      if (row.expected.replay) {
        expect(handle.runRef).toEqual(sharedContinueStore.firstHandle?.runRef);
        expect(handle.turnRef).toEqual(sharedContinueStore.firstHandle?.turnRef);
      } else if (shared) {
        shared.firstHandle = handle;
      }
    });
  }

  it("replay-after-commit-loss", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plant(inner, runRecord({
      id: "run.loss",
      revision: 2,
      state: "running",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "completed" })],
    }));
    let commits = 0;
    const store = {
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit(request: Parameters<typeof inner.commit>[0]) {
        const receipt = await inner.commit(request);
        commits += 1;
        if (commits === 1) {
          throw Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE" });
        }
        return receipt;
      },
    };
    const envelope = {
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store,
      clock: createClock({ clock: 0 }),
      command: continueCommand({
        variant: "continuable",
        runId: "run.loss",
        key: "loss-key",
        expectedRunRevision: 2,
      }),
      ceiling: CEILING,
      remainingBudget: BUDGET,
      facts: { externalOutcome: "none" },
    };
    const first = await continueAgentRunV1(envelope).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    const second = await continueAgentRunV1({
      ...envelope,
      clock: createClock({ clock: 0 }),
    });
    expect(second.status).toBe("continued");
    if (second.status !== "continued") return;
    expect(second.handle.turnRef.id).toBe("turn-2");
    expect(second.handle.revision).toBe(3);
    expect(commits).toBe(1);
  });

  it("concurrent-min-continue", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plant(inner, runRecord({
      id: "run.race",
      revision: 2,
      state: "running",
      turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "completed" })],
    }));
    let inflight: Promise<unknown> | undefined;
    const store = {
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit(request: Parameters<typeof inner.commit>[0]) {
        if (inflight) await inflight.catch(() => undefined);
        const pending = inner.commit(request);
        inflight = pending;
        return pending;
      },
    };
    const base = {
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store,
      command: continueCommand({
        variant: "continuable",
        runId: "run.race",
        key: "race-key",
        expectedRunRevision: 2,
      }),
      ceiling: CEILING,
      remainingBudget: BUDGET,
      facts: { externalOutcome: "none" },
    };
    const [left, right] = await Promise.all([
      continueAgentRunV1({ ...base, clock: createClock({ clock: 0 }) }),
      continueAgentRunV1({ ...base, clock: createClock({ clock: 0 }) }),
    ]);
    const continued = [left, right].filter((row) => row.status === "continued");
    expect(continued.length).toBeGreaterThanOrEqual(1);
    expect(left.status === "continued" || right.status === "continued").toBe(true);
    if (left.status === "continued" && right.status === "continued") {
      expect(left.handle.runRef).toEqual(right.handle.runRef);
      expect(left.handle.turnRef).toEqual(right.handle.turnRef);
    } else {
      const loser = left.status === "rejected" ? left : right;
      if (loser.status === "rejected") {
        expect(["IDEMPOTENCY_CONFLICT", "RUN_REVISION_CONFLICT"]).toContain(loser.error.code);
      }
    }
    expect(await inner.get({
      owner: OWNER,
      kind: "agent-run",
      id: "run.race",
      codec: AGENT_RUN_STORE_CODEC,
    })).not.toBeNull();
  });

  it("hostile getters are not invoked", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    await plant(store, preparedRecord("run.hostile"));
    let gets = 0;
    const hostile = {
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store,
      clock: createClock({ clock: 0 }),
      command: continueCommand({
        variant: "prepared",
        runId: "run.hostile",
        key: "hostile-key",
        expectedRunRevision: 1,
      }),
      ceiling: CEILING,
      remainingBudget: BUDGET,
      get trap() {
        gets += 1;
        return undefined;
      },
    };
    await continueAgentRunV1(hostile);
    expect(gets).toBe(0);
  });

  it("production source has no forbidden lifecycle strings", () => {
    const source = readFileSync(
      new URL("../../../src/agent/core/application/continue-agent.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain("activate-turn");
    expect(source).not.toContain("prepareAttempt");
    expect(source).not.toContain("leaseKey");
  });
});

