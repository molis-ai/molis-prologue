import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createAgentLifecycleOperationBindingAdapterV1 } from "../../src/session/adapters/agent-lifecycle-operation-binding.js";
import { createAgentLifecycleEventAdapterV1 } from "../../src/session/adapters/agent-lifecycle-event.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createCanonicalEventJournal } from "../../src/session/core/application/event-journal.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createEventJournalStore } from "../../src/session/adapters/event-journal-store.js";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseStorePort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/agent-lifecycle-adapters.v1.json", import.meta.url), "utf8"),
) as {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-128";
  contractVersion: 1;
  cases: readonly { id: string }[];
};

const BINDING_SOURCE = readFileSync(
  new URL("../../src/session/adapters/agent-lifecycle-operation-binding.ts", import.meta.url),
  "utf8",
);
const EVENT_SOURCE = readFileSync(
  new URL("../../src/session/adapters/agent-lifecycle-event.ts", import.meta.url),
  "utf8",
);

const HASH_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const UTF8 = new TextEncoder();
const BINDING_FP = `sha256:${"22".repeat(32)}` as const;
const TRANSITION = `sha256:${"11".repeat(32)}` as const;
const RUN = Object.freeze({ kind: "agent-run" as const, id: "run.example", revision: 1 });
const STREAM = Object.freeze({ kind: "event-stream" as const, id: "session.example", revision: 1 });
const EVENT_ID = `evt_run_${"11".repeat(32)}` as const;
const SESSION = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const OPERATION_ID = "operation.example";
const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;

const IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "app.example", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner.example",
  runtimeInstanceId: "runtime.example",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "app.example", ownerSubjectId: "owner.example" }),
});

function expectedToken(tag: string, value: unknown): string {
  const encoded = encodeCanonicalJsonValueV1({ schemaVersion: 1, value, limits: HASH_LIMITS });
  if (encoded.status !== "valid") throw new Error("token oracle");
  const prefix = UTF8.encode(`${tag}\0`);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function createOperationHarness() {
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now() {
        return Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clk" });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: sha256Digest(UTF8.encode("cursor-04-032")),
    assertCurrentFence: (fence) => leaseKernel.assertCurrentFence(fence),
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> =>
      atomicKernel.get(input),
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> =>
      atomicKernel.commit(input),
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity: IDENTITY, atomicStore, leaseStore });
  const service = createOperationApplicationService({
    runtimeIdentity: IDENTITY,
    repository,
    effects: Object.freeze({
      sampleClock: () => Object.freeze({ wallTimeMs: 2, monotonicMs: 2, clockFingerprint: "clk" }),
    }),
  });
  return Object.freeze({ repository, service });
}

async function preparedAgentRun() {
  const harness = createOperationHarness();
  const prepared = await harness.service.prepare({
    kind: "agent_run",
    sessionRef: SESSION,
    operationId: OPERATION_ID,
    inputFingerprint: INPUT_FP,
    idempotencyKey: "agent-run:prepare:04-032",
  });
  const envelope = await harness.repository.get(OPERATION_ID);
  return Object.freeze({ harness, prepared, envelope });
}

function bindRequest(operationRef: { kind: "operation"; id: string; revision: number }, extra = false) {
  const request: Record<string, unknown> = {
    schemaVersion: 1,
    transitionId: TRANSITION,
    bindingFingerprint: BINDING_FP,
    type: "SessionStart",
    beforeRunRef: null,
    committedRunRef: RUN,
    sessionRef: SESSION,
    operationRef,
    sourceCommand: Object.freeze({ kind: "start" }),
    projection: Object.freeze({ type: "SessionStart", cause: "run_created", status: "prepared" }),
    expectation: Object.freeze({
      mode: "cite_exact",
      factRef: operationRef,
      expectedState: "prepared",
      origin: "start-prepare",
    }),
  };
  if (extra) request.zzz = true;
  return request;
}

function createJournal() {
  const clock = Object.freeze({
    now() {
      return Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clk" });
    },
  });
  const leases = createLeaseStoreKernel({ clock });
  const journalKernel = createJournalStoreKernel({ assertCurrentFence: leases.assertCurrentFence });
  const store = createEventJournalStore({
    identity: IDENTITY,
    journal: journalKernel,
    leases,
  });
  return createCanonicalEventJournal({
    identity: IDENTITY,
    store,
    payloadRegistry: {
      get(request: { kind: string; schemaVersion: number }) {
        if (request.schemaVersion !== 1) return null;
        return {
          kind: request.kind,
          schemaVersion: 1 as const,
          maxEncodedBytes: 16_384,
          validate(value: unknown) {
            return { ok: true as const, value: value as never };
          },
        };
      },
    },
  });
}

function appendIntent() {
  return Object.freeze({
    schemaVersion: 1,
    eventId: EVENT_ID,
    streamRef: STREAM,
    occurredAtMs: 1,
    kind: "agent.session_start",
    operationRef: Object.freeze({ kind: "operation" as const, id: OPERATION_ID, revision: 1 }),
    payloadSchemaVersion: 1,
    safePayload: Object.freeze({
      schemaVersion: 1,
      type: "SessionStart",
      sessionRef: SESSION,
      runRef: RUN,
      operationRef: Object.freeze({ kind: "operation" as const, id: OPERATION_ID, revision: 1 }),
      cause: "run_created",
      status: "prepared",
    }),
    source: Object.freeze({
      kind: "agent-run-transition-fact",
      ref: RUN,
      transitionId: TRANSITION,
      transitionFingerprint: BINDING_FP,
      operationFact: Object.freeze({
        ref: Object.freeze({ kind: "operation" as const, id: OPERATION_ID, revision: 1 }),
        commandId: `sha256:${"ab".repeat(32)}`,
        commandFingerprint: `sha256:${"cd".repeat(32)}`,
      }),
    }),
  });
}

describe("WO-ITEM-04-032 agent lifecycle adapters", () => {
  it("fixture identity", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-128");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "bind-start-prepare",
      "bind-ensure-mismatch",
      "bind-extra-key",
      "bind-get-throw",
      "bind-non-codec",
      "append-session-start",
      "append-replay",
      "append-event-invalid",
      "append-wrong-source",
      "append-journal-event-invalid",
    ]);
  });

  it("source has no Run CAS or composition", () => {
    expect(BINDING_SOURCE).not.toContain("openMutation");
    expect(BINDING_SOURCE).not.toContain("composition/");
    expect(BINDING_SOURCE).not.toContain("startAgentRunV1");
    expect(EVENT_SOURCE).not.toContain("openMutation");
    expect(EVENT_SOURCE).not.toContain("composition/");
    expect(EVENT_SOURCE).not.toContain(".sequence");
  });

  it("bind-start-prepare against Memory get after agent_run prepare", async () => {
    const seeded = await preparedAgentRun();
    expect(seeded.envelope).not.toBeNull();
    if (!seeded.envelope) return;
    const port = createAgentLifecycleOperationBindingAdapterV1({
      schemaVersion: 1,
      operations: { get: (id: string) => seeded.harness.repository.get(id) },
    });
    const result = await port.bind(bindRequest(seeded.envelope.record.operation.ref));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const fact = seeded.envelope.record.commandFacts[0];
    expect(result.binding.operationFact.ref).toEqual(fact?.committedOperationRef);
    expect(result.binding.operationFact.commandId).toBe(fact?.commandId);
    expect(result.binding.relationReceipt.relationToken).toBe(expectedToken("prologue-agent-lifecycle-relation-v1", {
      ref: {
        kind: result.binding.operationFact.ref.kind,
        id: result.binding.operationFact.ref.id,
        revision: result.binding.operationFact.ref.revision,
      },
      commandId: result.binding.operationFact.commandId,
      commandFingerprint: result.binding.operationFact.commandFingerprint,
    }));
    expect(JSON.stringify(result.binding)).not.toContain("sequence");
  });

  it("bind-ensure last-fact success and mismatch", async () => {
    const seeded = await preparedAgentRun();
    if (!seeded.envelope) return;
    const port = createAgentLifecycleOperationBindingAdapterV1({
      schemaVersion: 1,
      operations: { get: (id: string) => seeded.harness.repository.get(id) },
    });
    const okRequest = bindRequest(seeded.envelope.record.operation.ref);
    okRequest.expectation = Object.freeze({
      mode: "ensure_state",
      expectedState: "prepared",
      origin: "stop-not-dispatched",
    });
    const mismatchedOrigin = await port.bind(okRequest);
    expect(mismatchedOrigin).toEqual({ status: "error", code: "RECONCILIATION_REQUIRED" });
    okRequest.expectation = Object.freeze({
      mode: "ensure_state",
      expectedState: "cancelled",
      origin: "stop-not-dispatched",
    });
    const mismatch = await port.bind(okRequest);
    expect(mismatch).toEqual({ status: "error", code: "RECONCILIATION_REQUIRED" });
  });

  it("bind-extra-key", async () => {
    const seeded = await preparedAgentRun();
    if (!seeded.envelope) return;
    const port = createAgentLifecycleOperationBindingAdapterV1({
      schemaVersion: 1,
      operations: { get: (id: string) => seeded.harness.repository.get(id) },
    });
    const result = await port.bind(bindRequest(seeded.envelope.record.operation.ref, true));
    expect(result).toEqual({ status: "error", code: "RECONCILIATION_REQUIRED" });
  });

  it("bind-get-throw", async () => {
    const port = createAgentLifecycleOperationBindingAdapterV1({
      schemaVersion: 1,
      operations: {
        get: async () => {
          throw Object.assign(new Error("unavailable"), { code: "STORAGE_UNAVAILABLE" });
        },
      },
    });
    const result = await port.bind(bindRequest(Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 })));
    expect(result).toEqual({ status: "error", code: "AGENT_LIFECYCLE_RELATION_UNAVAILABLE" });
  });

  it("bind-non-codec envelope", async () => {
    const port = createAgentLifecycleOperationBindingAdapterV1({
      schemaVersion: 1,
      operations: {
        get: async () => Object.freeze({
          record: Object.freeze({
            operation: Object.freeze({ kind: "agent_run", state: "prepared", sessionRef: SESSION }),
            commandFacts: Object.freeze([{
              commandId: `sha256:${"ab".repeat(32)}`,
              commandFingerprint: `sha256:${"cd".repeat(32)}`,
              committedOperationRef: Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 }),
            }]),
          }),
        }),
      },
    });
    const result = await port.bind(bindRequest(Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 })));
    expect(result).toEqual({ status: "error", code: "RECONCILIATION_REQUIRED" });
  });

  it("append-session-start and replay", async () => {
    const journal = createJournal();
    const port = createAgentLifecycleEventAdapterV1({ schemaVersion: 1, journal });
    const first = await port.append(appendIntent());
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.receipt.eventId).toBe(EVENT_ID);
    expect(first.receipt.streamRef).toEqual(STREAM);
    expect(Object.keys(first.receipt).sort()).toEqual(["eventId", "receiptToken", "schemaVersion", "streamRef"]);
    expect(JSON.stringify(first.receipt)).not.toContain("sequence");
    expect(first.receipt.receiptToken).toBe(expectedToken("prologue-agent-lifecycle-event-receipt-v1", {
      streamRef: { kind: STREAM.kind, id: STREAM.id, revision: STREAM.revision },
      eventId: EVENT_ID,
    }));
    const second = await port.append(appendIntent());
    expect(second.status).toBe("ok");
    if (second.status !== "ok") return;
    expect(second.receipt.receiptToken).toBe(first.receipt.receiptToken);
  });

  it("append-event-invalid", async () => {
    const journal = createJournal();
    const port = createAgentLifecycleEventAdapterV1({ schemaVersion: 1, journal });
    const extra = await port.append({ ...appendIntent(), zzz: true });
    expect(extra).toEqual({ status: "error", code: "EVENT_INVALID" });
  });

  it("append-wrong-source", async () => {
    const journal = createJournal();
    const port = createAgentLifecycleEventAdapterV1({ schemaVersion: 1, journal });
    const wrongSource = await port.append({
      ...appendIntent(),
      source: Object.freeze({
        kind: "operation-command-fact",
        ref: Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 }),
        commandId: `sha256:${"ab".repeat(32)}`,
        commandFingerprint: `sha256:${"cd".repeat(32)}`,
      }),
    });
    expect(wrongSource).toEqual({ status: "error", code: "EVENT_INVALID" });
  });

  it("append-journal-event-invalid", async () => {
    const port = createAgentLifecycleEventAdapterV1({
      schemaVersion: 1,
      journal: {
        async append() {
          throw Object.assign(new Error("journal"), { code: "EVENT_INVALID" });
        },
      },
    });
    const result = await port.append(appendIntent());
    expect(result).toEqual({ status: "error", code: "EVENT_INVALID" });
  });
});
