import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  activateAgentTurnV1,
  computeAgentActivateTurnCommandFingerprint,
  type AgentActivateTurnHandleV1,
  type AgentActivateTurnResultV1,
} from "../../../src/agent/core/application/activate-agent-turn.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { readAttachedBindingV1 } from "../../../src/agent/core/domain/permission-current.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: "activated" | "rejected";
  state?: string;
  runRevision?: number;
  turnId?: string;
  relationRevision?: number;
  commitCalls?: number;
  clockCalls?: number;
  getCalls?: number;
  replay?: boolean;
  code?: string;
  reasonCode?: string;
  field?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId: string;
  key: string;
  extra?: boolean;
  origin?: boolean;
  replay?: boolean;
  relationRevision?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "activate-agent-turn";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/activate-agent-turn.v1.json", import.meta.url), "utf8"),
) as Fixture;

const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/activate-agent-turn.ts", import.meta.url),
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
const UTF8 = new TextEncoder();

const REQUIRED_IDS = Object.freeze([
  "prepared-bound-activate",
  "missing-binding",
  "extra-key",
  "origin-forbidden",
  "replay-same",
  "missing-run",
  "paused-activate",
  "preserve-relation-revision",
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
  return prefixedHash("prologue-agent-activate-turn-v1\0", encodeFacts(facts));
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

function binding(relationRevision: number): Record<string, unknown> {
  return {
    schemaVersion: 1,
    currentRef: SNAP_A,
    relationRevision,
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
  attached: boolean,
  relationRevision: number,
): Promise<void> {
  const value = attached
    ? { schemaVersion: 1 as const, run: record as never, currentBinding: binding(relationRevision) as never }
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

function pausedRecord(runId: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    ref: { kind: "agent-run", id: runId, revision: 2 },
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    resolutionReceiptRef: RECEIPT_REF,
    mode: "build",
    state: "paused",
    revision: 2,
    turns: [turnRecord({ id: "turn-1", revision: 2, ordinal: 1, state: "prepared" })],
    createdAtMs: 1,
    updatedAtMs: 1,
  };
}

function seedRecord(input: CaseInput): Record<string, unknown> | null {
  if (input.variant === "prepared-bound" || input.variant === "prepared-unbound") {
    return preparedRecord(input.runId);
  }
  if (input.variant === "paused-bound") {
    return pausedRecord(input.runId);
  }
  return null;
}

function commandFrom(input: CaseInput): Record<string, unknown> {
  const command: Record<string, unknown> = {
    runRef: { kind: "agent-run", id: input.runId, revision: 1 },
    idempotencyKey: input.key,
  };
  if (input.origin) command.origin = "https://example.invalid";
  return command;
}

function fingerprintFacts(input: CaseInput): Record<string, unknown> {
  return {
    schemaVersion: 1,
    op: "activate-turn",
    runId: input.runId,
    idempotencyKey: input.key,
  };
}

async function invoke(
  store: ReturnType<typeof createAtomicStoreKernel>,
  input: CaseInput,
  counts: { commit: number; clock: number; get: number },
): Promise<AgentActivateTurnResultV1> {
  const envelope: Record<string, unknown> = {
    store: wrapStore(store, counts),
    clock: createClock(counts),
    owner: OWNER,
    command: commandFrom(input),
  };
  if (input.extra) envelope.extra = true;
  return activateAgentTurnV1(envelope);
}

async function runCase(input: CaseInput): Promise<{
  result: AgentActivateTurnResultV1;
  counts: { commit: number; clock: number; get: number };
  firstHandle?: AgentActivateTurnHandleV1;
  relationRevision?: number | undefined;
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const seeded = seedRecord(input);
  const attached = input.variant === "prepared-bound" || input.variant === "paused-bound";
  const relationRevision = input.relationRevision ?? 1;
  if (seeded && !input.extra && !input.origin) {
    await plant(store, seeded, attached, relationRevision);
  }
  if (input.replay) {
    const firstInput: CaseInput = {
      variant: input.variant,
      runId: input.runId,
      key: input.key,
    };
    const firstCounts = { commit: 0, clock: 0, get: 0 };
    const first = await invoke(store, firstInput, firstCounts);
    if (first.status !== "activated") throw new Error("expected first activate");
    const counts = { commit: 0, clock: 0, get: 0 };
    const result = await invoke(store, firstInput, counts);
    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: input.runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
    return {
      result,
      counts,
      firstHandle: first.handle,
      relationRevision: row ? readAttachedBindingV1(row.value)?.relationRevision : undefined,
    };
  }
  const counts = { commit: 0, clock: 0, get: 0 };
  const result = await invoke(store, input, counts);
  let storedRevision: number | undefined;
  if (result.status === "activated") {
    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: input.runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
    storedRevision = row ? readAttachedBindingV1(row.value)?.relationRevision : undefined;
  }
  return { result, counts, relationRevision: storedRevision };
}

describe("WO-ITEM-08-004 activate-turn", () => {
  it("loads closed FX-ITEM-08-023", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((item) => item.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps activate-turn on Host/policy/tool/model zero", () => {
    expect(SOURCE).toContain("readAttachedBindingV1");
    expect(SOURCE).toContain("transitionAgentV1");
    expect(SOURCE).toContain("copyAgentRunStoreValueV1");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("model/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent-loop");
    expect(SOURCE).not.toContain("model-caller");
    expect(SOURCE).not.toContain("tool-broker");
  });

  for (const fixtureCase of FIXTURE.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.counts.commit).toBe(fixtureCase.expected.commitCalls ?? 0);
      expect(ran.counts.clock).toBe(fixtureCase.expected.clockCalls ?? 0);
      expect(ran.counts.get).toBe(fixtureCase.expected.getCalls ?? 0);
      if (fixtureCase.expected.status === "activated" && ran.result.status === "activated") {
        expect(ran.result.handle.state).toBe(fixtureCase.expected.state);
        expect(ran.result.handle.revision).toBe(fixtureCase.expected.runRevision);
        expect(ran.result.handle.activeTurnRef.id).toBe(fixtureCase.expected.turnId);
        expect(ran.result.handle.activeTurnRef.kind).toBe("agent-turn");
        expect(ran.relationRevision).toBe(fixtureCase.expected.relationRevision);
        if (fixtureCase.expected.replay) {
          expect(ran.firstHandle?.revision).toBe(ran.result.handle.revision);
        }
      }
      if (fixtureCase.expected.status === "rejected" && ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
        expect(ran.result.error.safeContext.reasonCode).toBe(fixtureCase.expected.reasonCode);
        expect(ran.result.error.safeContext.field).toBe(fixtureCase.expected.field);
      }
    });
  }

  it("fingerprints independently of production helper", () => {
    const facts = fingerprintFacts({
      variant: "prepared-bound",
      runId: "run.activate.legal",
      key: "activate-legal-key",
    });
    expect(computeAgentActivateTurnCommandFingerprint(facts)).toBe(independentFingerprint(facts));
  });
});
