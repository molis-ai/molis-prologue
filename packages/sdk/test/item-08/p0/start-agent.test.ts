import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";
import {
  AGENT_RUN_STORE_CODEC,
  computeAgentStartCommandFingerprint,
  computeAgentStartOperationId,
  computeAgentStartRunId,
  startAgentRunV1,
  type AgentStartHandleV1,
  type AgentStartResultV1,
} from "../../../src/agent/core/application/start-agent.js";

type Expected = Readonly<{
  status: "started" | "rejected";
  runRef?: Readonly<{ kind: string; revision: number }>;
  sessionRef?: Readonly<{ kind: string; id: string; revision: number }>;
  operationRef?: Readonly<{ kind: string }>;
  state?: string;
  revision?: number;
  prepareCalls?: number;
  commitCalls?: number;
  clockCalls?: number;
  replay?: boolean;
  code?: string;
  reasonCode?: string;
  field?: string;
  secretAbsent?: boolean;
}>;

type CaseInput = Readonly<{
  variant: string;
  idempotencyKey: string;
  session?: string;
  aborted?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "start-agent";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/start-agent.v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const SECRET = "SECRET_PROMPT_BODY_TOKEN";
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;
const RECEIPT_FP_A = `sha256:${"cd".repeat(32)}` as const;
const RECEIPT_FP_B = `sha256:${"ef".repeat(32)}` as const;

const REQUIRED_IDS = Object.freeze([
  "min-committed",
  "replay-same",
  "conflict-different-receipt",
  "receipt-not-committed",
  "forbidden-operationRef",
  "forbidden-permission-key",
  "session-stale",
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

function prefixedHash(prefix: string, bytes: Uint8Array, branded: true): `sha256:${string}`;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: false): string;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: boolean): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return branded ? sha256Digest(combined) : sha256Hex(combined);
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

function independentRunId(key: string): string {
  return prefixedHash("prologue-agent-run-id-v1\0", encodeFacts({
    ownerNamespaceDigest: deriveOwnerNamespaceDigest(OWNER),
    sessionRef: { kind: SESSION_REF.kind, id: SESSION_REF.id, revision: SESSION_REF.revision },
    idempotencyKey: key,
  }), false);
}

function independentOperationId(key: string): string {
  return prefixedHash("prologue-agent-start-operation-id-v1\0", encodeFacts({
    ownerNamespaceDigest: deriveOwnerNamespaceDigest(OWNER),
    sessionRef: { kind: SESSION_REF.kind, id: SESSION_REF.id, revision: SESSION_REF.revision },
    idempotencyKey: key,
  }), false);
}

function independentCommandFingerprint(receipt: {
  ref: { kind: string; id: string; revision: number };
  receiptFingerprint: string;
  sessionRef: { kind: string; id: string; revision: number };
  mode: string;
  inputFingerprint: string;
}): `sha256:${string}` {
  return prefixedHash("prologue-agent-start-v1\0", encodeFacts({
    schemaVersion: 1,
    receiptRef: { kind: receipt.ref.kind, id: receipt.ref.id, revision: receipt.ref.revision },
    receiptFingerprint: receipt.receiptFingerprint,
    sessionRef: {
      kind: receipt.sessionRef.kind,
      id: receipt.sessionRef.id,
      revision: receipt.sessionRef.revision,
    },
    mode: receipt.mode,
    inputFingerprint: receipt.inputFingerprint,
  }), true);
}

function minReceipt(input: CaseInput): Record<string, unknown> {
  const receipt: Record<string, unknown> = {
    ref: { kind: "agent-resolution-receipt", id: "receipt.example", revision: 1 },
    sessionRef: SESSION_REF,
    state: "committed",
    executor: { kind: "default" },
    skillRefs: [],
    toolRefs: [],
    mcpServerRefs: [],
    contextMountRefs: [],
    mode: "build",
    inputFingerprint: INPUT_FP,
    receiptFingerprint: input.variant === "conflict-receipt" ? RECEIPT_FP_B : RECEIPT_FP_A,
    schemaVersion: 1,
  };
  if (input.variant === "not-committed") {
    receipt.state = "rejected";
  }
  if (input.variant === "forbidden-operationRef") {
    receipt.operationRef = { kind: "operation", id: "operation.forbidden", revision: 1 };
  }
  if (input.variant === "forbidden-permission") {
    receipt.permissionSnapshotRef = { kind: "permission-snapshot", id: "perm.forbidden", revision: 1 };
  }
  if (input.variant === "secret-prompt") {
    receipt.prompt = SECRET;
  }
  return receipt;
}

function createSession(mode: string | undefined) {
  return {
    async get() {
      if (mode === "throw-not-found") {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
      return Object.freeze({
        ref: SESSION_REF,
        state: "active",
        persistence: "ephemeral",
        tags: Object.freeze([]),
        favorite: false,
        metadataFingerprint: `sha256:${"22".repeat(32)}`,
        createdAtMs: 1,
        updatedAtMs: 1,
      });
    },
  };
}

function createOperations(counts: { prepare: number }) {
  return {
    async prepare(input: { operationId: string; inputFingerprint: `sha256:${string}` }) {
      counts.prepare += 1;
      return Object.freeze({
        disposition: "applied" as const,
        commandKind: "prepare-operation" as const,
        commandFingerprint: input.inputFingerprint,
        committedOperationRef: Object.freeze({
          kind: "operation" as const,
          id: input.operationId,
          revision: 1,
        }),
        operation: Object.freeze({
          ref: Object.freeze({ kind: "operation" as const, id: input.operationId, revision: 1 }),
          state: "prepared",
        }),
      });
    },
  };
}

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    get: store.get.bind(store),
    list: store.list.bind(store),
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

type Shared = {
  store: ReturnType<typeof createAtomicStoreKernel>;
  firstHandle?: AgentStartHandleV1;
};

async function runCase(
  input: CaseInput,
  shared?: Shared,
): Promise<{
  result: AgentStartResultV1;
  counts: { prepare: number; commit: number; clock: number };
  store: ReturnType<typeof createAtomicStoreKernel>;
}> {
  const counts = { prepare: 0, commit: 0, clock: 0 };
  const store = shared?.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    runtime: { schemaVersion: 1, owner: OWNER },
    session: createSession(input.session),
    operations: createOperations(counts),
    store: wrapStore(store, counts),
    clock: createClock(counts),
    idempotencyKey: input.idempotencyKey,
  };
  if (input.variant !== "missing-receipt") {
    envelope.receipt = minReceipt(input);
  }
  if (input.aborted) {
    envelope.signal = AbortSignal.abort();
  }
  const result = await startAgentRunV1(envelope);
  return { result, counts, store };
}

const sharedStartStore: Shared = {
  store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
};

describe("WO-ITEM-08-002 startAgent", () => {
  it("fixture root and sorted ids", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-007");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect([...FIXTURE.cases.map((row) => row.id)].sort()).toEqual([...REQUIRED_IDS].sort());
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("start-agent");
    }
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const shared = row.input.idempotencyKey === "start-agent-a" ? sharedStartStore : undefined;
      const { result, counts, store } = await runCase(row.input, shared);
      if (row.expected.prepareCalls !== undefined) {
        expect(counts.prepare).toBe(row.expected.prepareCalls);
      }
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      if (row.expected.clockCalls !== undefined) {
        expect(counts.clock).toBe(row.expected.clockCalls);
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
        expect(Object.keys(result.error.safeContext)).toEqual(["field", "reasonCode"]);
        if (row.expected.secretAbsent) {
          expect(JSON.stringify(result.error)).not.toContain(SECRET);
        }
        return;
      }
      expect(result.status).toBe("started");
      if (result.status !== "started") return;
      const handle = result.handle;
      const receipt = minReceipt(row.input);
      const runId = independentRunId(row.input.idempotencyKey);
      const operationId = independentOperationId(row.input.idempotencyKey);
      const commandFingerprint = independentCommandFingerprint({
        ref: receipt.ref as { kind: string; id: string; revision: number },
        receiptFingerprint: receipt.receiptFingerprint as string,
        sessionRef: receipt.sessionRef as { kind: string; id: string; revision: number },
        mode: receipt.mode as string,
        inputFingerprint: receipt.inputFingerprint as string,
      });
      expect(computeAgentStartRunId({
        owner: OWNER,
        sessionRef: SESSION_REF,
        idempotencyKey: row.input.idempotencyKey,
      })).toBe(runId);
      expect(computeAgentStartOperationId({
        owner: OWNER,
        sessionRef: SESSION_REF,
        idempotencyKey: row.input.idempotencyKey,
      })).toBe(operationId);
      expect(computeAgentStartCommandFingerprint({
        receiptRef: receipt.ref,
        receiptFingerprint: receipt.receiptFingerprint,
        sessionRef: receipt.sessionRef,
        mode: receipt.mode,
        inputFingerprint: receipt.inputFingerprint,
      })).toBe(commandFingerprint);
      expect(handle.runRef.kind).toBe(row.expected.runRef?.kind);
      expect(handle.runRef.id).toBe(runId);
      expect(handle.runRef.revision).toBe(row.expected.runRef?.revision);
      expect(handle.sessionRef).toEqual(row.expected.sessionRef);
      expect(handle.operationRef.kind).toBe(row.expected.operationRef?.kind);
      expect(handle.operationRef.id).toBe(operationId);
      expect(handle.state).toBe(row.expected.state);
      expect(handle.revision).toBe(row.expected.revision);
      expect(Object.keys(handle)).toEqual([
        "runRef",
        "sessionRef",
        "operationRef",
        "state",
        "revision",
      ]);
      expect("activeTurnRef" in handle).toBe(false);
      expect("pendingRefs" in handle).toBe(false);
      expect("budgetReceiptRef" in handle).toBe(false);
      if (row.expected.replay) {
        expect(handle.runRef).toEqual(sharedStartStore.firstHandle?.runRef);
        expect(handle.operationRef).toEqual(sharedStartStore.firstHandle?.operationRef);
      } else if (shared) {
        shared.firstHandle = handle;
      }
      const stored = await store.get({
        owner: OWNER,
        kind: "agent-run",
        id: runId,
        codec: AGENT_RUN_STORE_CODEC,
      });
      expect(stored).not.toBeNull();
      if (stored === null) return;
      expect(stored.value.run.state).toBe("prepared");
      expect(stored.value.run.activeTurnId).toBeUndefined();
      expect(stored.value.run.turns).toHaveLength(1);
      expect(stored.value.run.turns[0]?.id).toBe("turn-1");
      expect(stored.value.run.turns[0]?.state).toBe("prepared");
      expect(stored.value.run.lastCommand).toEqual({
        idempotencyKey: row.input.idempotencyKey,
        commandFingerprint,
      });
    });
  }

  it("replay-after-commit-loss", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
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
    const counts = { prepare: 0, commit: 0, clock: 0 };
    const envelope = {
      schemaVersion: 1,
      receipt: minReceipt({ variant: "min", idempotencyKey: "loss-key" }),
      runtime: { schemaVersion: 1, owner: OWNER },
      session: createSession(undefined),
      operations: createOperations(counts),
      store,
      clock: createClock(counts),
      idempotencyKey: "loss-key",
    };
    const first = await startAgentRunV1(envelope).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    expect(commits).toBe(1);
    const beforeRetry = commits;
    const second = await startAgentRunV1({
      ...envelope,
      operations: createOperations(counts),
      clock: createClock(counts),
    });
    expect(second.status).toBe("started");
    expect(commits).toBe(beforeRetry);
    if (second.status === "started") {
      expect(second.handle.runRef.id).toBe(independentRunId("loss-key"));
      expect("activeTurnRef" in second.handle).toBe(false);
    }
  });

  it("operation-applied-run-absent", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let allowCommit = false;
    const store = {
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit(request: Parameters<typeof inner.commit>[0]) {
        if (!allowCommit) {
          throw Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE" });
        }
        return inner.commit(request);
      },
    };
    const envelope = {
      schemaVersion: 1,
      receipt: minReceipt({ variant: "min", idempotencyKey: "absent-run" }),
      runtime: { schemaVersion: 1, owner: OWNER },
      session: createSession(undefined),
      operations: createOperations({ prepare: 0 }),
      store,
      clock: createClock({ clock: 0 }),
      idempotencyKey: "absent-run",
    };
    const first = await startAgentRunV1(envelope).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    expect(await inner.get({
      owner: OWNER,
      kind: "agent-run",
      id: independentRunId("absent-run"),
      codec: AGENT_RUN_STORE_CODEC,
    })).toBeNull();
    allowCommit = true;
    const second = await startAgentRunV1({
      ...envelope,
      operations: createOperations({ prepare: 0 }),
      clock: createClock({ clock: 0 }),
    });
    expect(second.status).toBe("started");
    const stored = await inner.get({
      owner: OWNER,
      kind: "agent-run",
      id: independentRunId("absent-run"),
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(stored).not.toBeNull();
    expect(stored?.value.run.state).toBe("prepared");
    expect(stored?.value.run.turns).toHaveLength(1);
    expect(stored?.value.run.turns[0]?.id).toBe("turn-1");
    expect(stored?.value.run.activeTurnId).toBeUndefined();
    const listed = await inner.list({
      owner: OWNER,
      kind: "agent-run",
      queryFingerprint: `sha256:${"00".repeat(32)}`,
      limit: 10,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(listed.items).toHaveLength(1);
  });

  it("concurrent-min-committed", async () => {
    const [left, right] = await Promise.all([
      runCase({ variant: "min", idempotencyKey: "conc-a" }),
      runCase({ variant: "min", idempotencyKey: "conc-b" }),
    ]);
    expect(left.result.status).toBe("started");
    expect(right.result.status).toBe("started");
    if (left.result.status === "started" && right.result.status === "started") {
      expect(left.result.handle).not.toBe(right.result.handle);
      expect(left.result.handle.runRef.id).not.toBe(right.result.handle.runRef.id);
      expect(left.result.handle.runRef.id).toBe(independentRunId("conc-a"));
      expect(right.result.handle.runRef.id).toBe(independentRunId("conc-b"));
    }
  });

  it("hostile-getter-revoked-proxy", async () => {
    const getterHits: string[] = [];
    const receipt = new Proxy(minReceipt({ variant: "min", idempotencyKey: "hostile" }), {
      get(target, key, receiver) {
        if (typeof key === "string") getterHits.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    const result = await startAgentRunV1({
      schemaVersion: 1,
      receipt,
      runtime: { schemaVersion: 1, owner: OWNER },
      session: createSession(undefined),
      operations: createOperations({ prepare: 0 }),
      store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0 }),
      clock: createClock({ clock: 0 }),
      idempotencyKey: "hostile",
    });
    expect(result.status === "rejected" || getterHits.length === 0).toBe(true);
    const revoked = Proxy.revocable({ schemaVersion: 1 }, {});
    revoked.revoke();
    await expect(startAgentRunV1(revoked.proxy)).resolves.toMatchObject({ status: "rejected" });
  });

  it("production source has no activate-turn or prepareAttempt", () => {
    const source = readFileSync(new URL("../../../src/agent/core/application/start-agent.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/activate-turn/);
    expect(source).not.toMatch(/prepareAttempt/);
    expect(source).not.toMatch(/resolve-start-input/);
    expect(source).not.toMatch(/permissionSnapshot|permission-snapshot|currentBinding/);
  });
});
