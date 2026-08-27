import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  bindRootPermissionCurrentReadPortV1,
  computeRootPermissionReplaceFingerprintV1,
  inspectRootPermissionCurrentV1,
  replaceRootPermissionCurrentV1,
} from "../../../src/agent/core/application/permission-current.js";
import { continueAgentRunV1 } from "../../../src/agent/core/application/continue-agent.js";
import { controlAgentRunV1 } from "../../../src/agent/core/application/control-agent.js";
import {
  AGENT_RUN_STORE_CODEC,
  computeRootPermissionAttachFingerprintV1,
  copyAgentRunStoreValueV1,
  startAgentRunV1,
  startAgentRunWithPermissionCurrentV1,
} from "../../../src/agent/core/application/start-agent.js";
import {
  compileRootPermissionCurrentViewV1,
  readAttachedBindingV1,
  transitionRootPermissionCurrentV1,
} from "../../../src/agent/core/domain/permission-current.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: string;
  relationRevision?: number;
  commitCalls?: number;
  prepareCalls?: number;
  code?: string;
  replay?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/permission-current.v1.json", import.meta.url), "utf8"),
) as Fixture;

const DOMAIN_SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/permission-current.ts", import.meta.url),
  "utf8",
);
const APPLICATION_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/permission-current.ts", import.meta.url),
  "utf8",
);
const START_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/start-agent.ts", import.meta.url),
  "utf8",
);
const CONTINUE_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/continue-agent.ts", import.meta.url),
  "utf8",
);
const CONTROL_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/control-agent.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/ports/permission-current-binding-read.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const SNAP_A = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.a", revision: 1 });
const SNAP_B = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.b", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;
const RECEIPT_FP_A = `sha256:${"cd".repeat(32)}` as const;
const RECEIPT_FP_B = `sha256:${"ef".repeat(32)}` as const;

const REQUIRED_IDS = Object.freeze([
  "attach-legal",
  "snapshots-get-throw",
  "get-other-candidate",
  "parent-not-null",
  "inspect-extra-current-ref",
  "inspect-extra-relation-revision",
  "inspect-extra-run-ref",
  "inspect-unattached",
  "inspect-stale-context-revision",
  "replace-winner",
  "attach-replay",
  "attach-idempotency-conflict",
  "replace-replay",
  "replace-idempotency-conflict",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const CEILING = Object.freeze({
  skillRefs: [SKILL_A],
  toolRefs: [TOOL_A],
  mcpServerRefs: [],
  contextSourceRefs: [],
  mode: "build",
});
const BUDGET = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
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

function independentAttachFingerprint(input: {
  compositionRef: { kind: string; id: string; revision: number };
  candidateRef: { kind: string; id: string; revision: number };
}): `sha256:${string}` {
  return prefixedHash("prologue-agent-run-permission-current-attach-v1\0", encodeFacts({
    schemaVersion: 1,
    compositionRef: input.compositionRef,
    candidateRef: input.candidateRef,
    parent: null,
  }), true);
}

function independentReplaceFingerprint(input: {
  compositionRef: { kind: string; id: string; revision: number };
  previousCurrentRef: { kind: string; id: string; revision: number };
  candidateRef: { kind: string; id: string; revision: number };
  expectedRunRevision: number;
  expectedRelationRevision: number;
}): `sha256:${string}` {
  return prefixedHash("prologue-agent-run-permission-current-replace-v1\0", encodeFacts({
    schemaVersion: 1,
    compositionRef: input.compositionRef,
    previousCurrentRef: input.previousCurrentRef,
    candidateRef: input.candidateRef,
    expectedRunRevision: input.expectedRunRevision,
    expectedRelationRevision: input.expectedRelationRevision,
  }), true);
}

function minReceipt(fingerprint = RECEIPT_FP_A): Record<string, unknown> {
  return {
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
    receiptFingerprint: fingerprint,
    schemaVersion: 1,
  };
}

function createSession() {
  return {
    async get() {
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
  counts: { commit: number; get: number },
) {
  return {
    get: async (request: Parameters<typeof store.get>[0]) => {
      counts.get += 1;
      return store.get(request);
    },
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

type SnapshotMode = "ok" | "throw" | "mismatch" | "parent" | "extra" | "other";

function createSnapshots(
  counts: { get: number; delete: number; publish: number },
  mode: SnapshotMode,
  ref: { kind: "permission-snapshot"; id: string; revision: number } = SNAP_A,
) {
  return {
    async get(input: { ref: { kind: string; id: string; revision: number } }) {
      counts.get += 1;
      if (mode === "throw") throw Object.freeze({ code: "NOT_PUBLISHED" });
      const requested = input.ref;
      const candidate = mode === "mismatch" || mode === "other" ? SNAP_B : requested;
      const identity: Record<string, unknown> = {
        schemaVersion: 1,
        candidateRef: { kind: candidate.kind, id: candidate.id, revision: candidate.revision },
        parent: mode === "parent" ? { kind: "agent-run" } : null,
      };
      if (mode === "extra") identity.hash = "x";
      return Object.freeze(identity);
    },
    async delete() {
      counts.delete += 1;
    },
    async publish() {
      counts.publish += 1;
    },
  };
}

function attachEnvelope(input: {
  store: ReturnType<typeof wrapStore>;
  clock: ReturnType<typeof createClock>;
  operations: ReturnType<typeof createOperations>;
  snapshots: ReturnType<typeof createSnapshots>;
  idempotencyKey: string;
  candidateRef?: typeof SNAP_A | typeof SNAP_B;
  receiptFingerprint?: `sha256:${string}`;
}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    receipt: minReceipt(input.receiptFingerprint),
    runtime: { schemaVersion: 1, owner: OWNER },
    session: createSession(),
    operations: input.operations,
    store: input.store,
    clock: input.clock,
    idempotencyKey: input.idempotencyKey,
    snapshots: input.snapshots,
    candidateRef: input.candidateRef ?? SNAP_A,
  };
}

describe("WO-ITEM-08-011 root permission current", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0, snapGet: 0, delete: 0, publish: 0 };
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, counts);
    const clock = createClock(counts);
    const operations = createOperations(counts);
    if (row.operation === "attach-legal") {
      const snapshots = createSnapshots(counts, "ok");
      const result = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-legal",
      }));
      expect(result.status).toBe("started");
      if (result.status !== "started") return;
      expect(counts.commit).toBe(row.expected.commitCalls);
      expect(counts.prepare).toBe(row.expected.prepareCalls);
      expect(Object.keys(result)).toEqual(["status", "handle", "current"]);
      expect(Object.keys(result.handle)).toEqual([
        "runRef",
        "sessionRef",
        "operationRef",
        "state",
        "revision",
      ]);
      expect("permission" in result.handle).toBe(false);
      expect(Object.keys(result.current)).toEqual([
        "schemaVersion",
        "contextRef",
        "currentRef",
        "relationRevision",
      ]);
      expect(result.current.relationRevision).toBe(1);
      expect(Object.is(result.current.relationRevision, 1)).toBe(true);
      expect(result.current.currentRef).toEqual(SNAP_A);
      expect(result.current.contextRef).toEqual(result.handle.runRef);
      const receipt = minReceipt();
      const attachFp = independentAttachFingerprint({
        compositionRef: receipt.ref as { kind: string; id: string; revision: number },
        candidateRef: SNAP_A,
      });
      expect(computeRootPermissionAttachFingerprintV1({
        schemaVersion: 1,
        compositionRef: receipt.ref,
        candidateRef: SNAP_A,
        parent: null,
      })).toBe(attachFp);
      const inspected = await inspectRootPermissionCurrentV1({
        schemaVersion: 1,
        store,
        owner: OWNER,
        contextRef: result.handle.runRef,
      });
      expect(inspected.status).toBe("ok");
      if (inspected.status === "ok") {
        expect(inspected.value).toEqual(result.current);
        expect(inspected.value.currentRef.kind).toBe(SNAP_A.kind);
        expect(inspected.value.currentRef.id).toBe(SNAP_A.id);
        expect(inspected.value.currentRef.revision).toBe(SNAP_A.revision);
      }
      const stored = await store.get({
        owner: OWNER,
        kind: "agent-run",
        id: result.handle.runRef.id,
        codec: AGENT_RUN_STORE_CODEC,
      });
      expect(stored).not.toBeNull();
      if (stored === null) return;
      expect(Object.keys(stored.value)).toEqual(["schemaVersion", "run", "currentBinding"]);
      expect("current" in stored.value.run).toBe(false);
      expect(readAttachedBindingV1(stored.value)?.relationRevision).toBe(1);
      return;
    }
    if (row.operation === "attach-unpublished") {
      const snapshots = createSnapshots(counts, "throw");
      const result = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-unpub",
      }));
      expect(result.status).toBe("rejected");
      if (result.status !== "rejected") return;
      expect(result.error.code).toBe(row.expected.code);
      expect(result.error.name).toBe("PermissionCurrentError");
      expect(result.error.retryable).toBe(false);
      expect(result.error.recovery).toBe("none");
      expect(Object.keys(result.error.safeContext)).toEqual(["field", "reasonCode"]);
      expect(counts.prepare).toBe(0);
      expect(counts.commit).toBe(0);
      expect(counts.clock).toBe(0);
      return;
    }
    if (row.operation === "attach-mismatch") {
      const snapshots = createSnapshots(counts, "mismatch");
      const result = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-mismatch",
      }));
      expect(result.status).toBe("rejected");
      if (result.status !== "rejected") return;
      expect(result.error.code).toBe(row.expected.code);
      expect(counts.commit).toBe(0);
      expect(counts.prepare).toBe(0);
      return;
    }
    if (row.operation === "attach-parent") {
      const snapshots = createSnapshots(counts, "parent");
      const result = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-parent",
      }));
      expect(result.status).toBe("rejected");
      if (result.status !== "rejected") return;
      expect(result.error.code).toBe(row.expected.code);
      expect(counts.commit).toBe(0);
      return;
    }
    if (row.operation.startsWith("inspect-extra-")) {
      const snapshots = createSnapshots(counts, "ok");
      const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: `inspect-extra-${row.id}`,
      }));
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const extra: Record<string, unknown> = {
        schemaVersion: 1,
        store,
        owner: OWNER,
        contextRef: started.handle.runRef,
      };
      if (row.operation === "inspect-extra-current-ref") extra.currentRef = SNAP_A;
      if (row.operation === "inspect-extra-relation-revision") extra.relationRevision = 1;
      if (row.operation === "inspect-extra-run-ref") extra.runRef = started.handle.runRef;
      const inspected = await inspectRootPermissionCurrentV1(extra);
      expect(inspected.status).toBe("rejected");
      if (inspected.status !== "rejected") return;
      expect(inspected.error.code).toBe("AGENT_INPUT_INVALID");
      const port = bindRootPermissionCurrentReadPortV1({ schemaVersion: 1, store, owner: OWNER });
      const portInput: Record<string, unknown> = {
        schemaVersion: 1,
        contextRef: started.handle.runRef,
      };
      if (row.operation === "inspect-extra-current-ref") portInput.currentRef = SNAP_A;
      if (row.operation === "inspect-extra-relation-revision") portInput.relationRevision = 1;
      if (row.operation === "inspect-extra-run-ref") portInput.runRef = started.handle.runRef;
      await expect(port.inspect(portInput as never)).rejects.toMatchObject({
        name: "PermissionCurrentError",
        code: "AGENT_INPUT_INVALID",
      });
      return;
    }
    if (row.operation === "inspect-unattached") {
      const started = await startAgentRunV1({
        schemaVersion: 1,
        receipt: minReceipt(),
        runtime: { schemaVersion: 1, owner: OWNER },
        session: createSession(),
        operations,
        store: wrapped,
        clock,
        idempotencyKey: "unattached",
      });
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const inspected = await inspectRootPermissionCurrentV1({
        schemaVersion: 1,
        store,
        owner: OWNER,
        contextRef: started.handle.runRef,
      });
      expect(inspected.status).toBe("rejected");
      if (inspected.status !== "rejected") return;
      expect(inspected.error.code).toBe("PERMISSION_CURRENT_NOT_FOUND");
      expect(inspected.error.code).not.toBe("PERMISSION_SNAPSHOT_INTEGRITY_INVALID");
      return;
    }
    if (row.operation === "inspect-stale-revision") {
      const snapshots = createSnapshots(counts, "ok");
      const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "stale-rev",
      }));
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const inspected = await inspectRootPermissionCurrentV1({
        schemaVersion: 1,
        store,
        owner: OWNER,
        contextRef: {
          kind: "agent-run",
          id: started.handle.runRef.id,
          revision: 9,
        },
      });
      expect(inspected.status).toBe("rejected");
      if (inspected.status !== "rejected") return;
      expect(inspected.error.code).toBe("PERMISSION_CURRENT_CONFLICT");
      return;
    }
    if (row.operation === "replace-winner") {
      const snapshots = createSnapshots(counts, "ok");
      const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "replace-win",
      }));
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const beforeRevision = started.handle.revision;
      const snapCounts = { get: 0, delete: 0, publish: 0 };
      const replaceSnaps = createSnapshots(snapCounts, "ok", SNAP_B);
      const replaced = await replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: replaceSnaps,
        contextRef: started.handle.runRef,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "replace-win-key",
      });
      expect(replaced.status).toBe("replaced");
      if (replaced.status !== "replaced") return;
      expect(replaced.current.relationRevision).toBe(2);
      expect(replaced.current.currentRef).toEqual(SNAP_B);
      expect(replaced.current.contextRef.kind).toBe(started.handle.runRef.kind);
      expect(replaced.current.contextRef.id).toBe(started.handle.runRef.id);
      const stored = await store.get({
        owner: OWNER,
        kind: "agent-run",
        id: started.handle.runRef.id,
        codec: AGENT_RUN_STORE_CODEC,
      });
      expect(stored?.value.run.revision).toBe(beforeRevision);
      expect(snapCounts.delete).toBe(0);
      expect(snapCounts.publish).toBe(0);
      const receipt = minReceipt();
      expect(computeRootPermissionReplaceFingerprintV1({
        schemaVersion: 1,
        compositionRef: receipt.ref,
        previousCurrentRef: SNAP_A,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
      })).toBe(independentReplaceFingerprint({
        compositionRef: receipt.ref as { kind: string; id: string; revision: number },
        previousCurrentRef: SNAP_A,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
      }));
      return;
    }
    if (row.operation === "attach-replay") {
      const snapshots = createSnapshots(counts, "ok");
      const first = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-replay",
      }));
      expect(first.status).toBe("started");
      if (first.status !== "started") return;
      const beforeCommit = counts.commit;
      const beforePrepare = counts.prepare;
      const second = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock: createClock({ clock: 0 }),
        operations: createOperations({ prepare: 0 }),
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
        idempotencyKey: "attach-replay",
      }));
      expect(second.status).toBe("started");
      if (second.status !== "started") return;
      expect(second.handle.runRef).toEqual(first.handle.runRef);
      expect(second.current).toEqual(first.current);
      expect(counts.commit).toBe(beforeCommit);
      expect(counts.prepare).toBe(beforePrepare);
      return;
    }
    if (row.operation === "attach-conflict") {
      const snapshots = createSnapshots(counts, "ok");
      const first = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "attach-conflict",
      }));
      expect(first.status).toBe("started");
      const second = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock: createClock({ clock: 0 }),
        operations: createOperations({ prepare: 0 }),
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
        idempotencyKey: "attach-conflict",
        candidateRef: SNAP_B,
      }));
      expect(second.status).toBe("rejected");
      if (second.status !== "rejected") return;
      expect(second.error.code).toBe("IDEMPOTENCY_CONFLICT");
      return;
    }
    if (row.operation === "replace-replay") {
      const snapshots = createSnapshots(counts, "ok");
      const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "replace-replay-start",
      }));
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const replaceInput = {
        schemaVersion: 1 as const,
        runtime: { schemaVersion: 1 as const, owner: OWNER },
        store,
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
        contextRef: started.handle.runRef,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "replace-replay-key",
      };
      const first = await replaceRootPermissionCurrentV1(replaceInput);
      expect(first.status).toBe("replaced");
      const second = await replaceRootPermissionCurrentV1(replaceInput);
      expect(second.status).toBe("replayed");
      if (first.status === "replaced" && second.status === "replayed") {
        expect(second.current).toEqual(first.current);
      }
      return;
    }
    if (row.operation === "replace-conflict") {
      const snapshots = createSnapshots(counts, "ok");
      const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
        store: wrapped,
        clock,
        operations,
        snapshots,
        idempotencyKey: "replace-conflict-start",
      }));
      expect(started.status).toBe("started");
      if (started.status !== "started") return;
      const first = await replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
        contextRef: started.handle.runRef,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "replace-conflict-key",
      });
      expect(first.status).toBe("replaced");
      const second = await replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
        contextRef: started.handle.runRef,
        candidateRef: SNAP_A,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "replace-conflict-key",
      });
      expect(second.status).toBe("rejected");
      if (second.status !== "rejected") return;
      expect(second.error.code).toBe("IDEMPOTENCY_CONFLICT");
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("replace concurrent loser is conflict with one write", async () => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store: wrapStore(store, counts),
      clock: createClock(counts),
      operations: createOperations(counts),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "conc-start",
    }));
    expect(started.status).toBe("started");
    if (started.status !== "started") return;
    const [left, right] = await Promise.all([
      replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
        contextRef: started.handle.runRef,
        candidateRef: SNAP_B,
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "conc-left",
      }),
      replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
        contextRef: started.handle.runRef,
        candidateRef: Object.freeze({ kind: "permission-snapshot" as const, id: "snap.c", revision: 1 }),
        expectedRunRevision: started.handle.revision,
        expectedRelationRevision: 1,
        idempotencyKey: "conc-right",
      }),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual(["rejected", "replaced"]);
    const rejected = left.status === "rejected" ? left : right;
    if (rejected.status === "rejected") {
      expect(rejected.error.code).toBe("PERMISSION_CURRENT_CONFLICT");
    }
    const inspected = await inspectRootPermissionCurrentV1({
      schemaVersion: 1,
      store,
      owner: OWNER,
      contextRef: started.handle.runRef,
    });
    expect(inspected.status).toBe("ok");
    if (inspected.status === "ok") {
      expect(inspected.value.relationRevision).toBe(2);
    }
  });

  it("replace rejects the same key and candidate when either expected revision changes", async () => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const store = wrapStore(inner, counts);
    const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store,
      clock: createClock(counts),
      operations: createOperations(counts),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "expected-revision-start",
    }));
    expect(started.status).toBe("started");
    if (started.status !== "started") return;

    const first = await replaceRootPermissionCurrentV1({
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store,
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
      contextRef: started.handle.runRef,
      candidateRef: SNAP_B,
      expectedRunRevision: started.handle.revision,
      expectedRelationRevision: 1,
      idempotencyKey: "expected-revision-replace",
    });
    expect(first.status).toBe("replaced");
    if (first.status !== "replaced") return;

    const stored = await inner.get({
      owner: OWNER,
      kind: "agent-run",
      id: started.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    const binding = stored === null ? undefined : readAttachedBindingV1(stored.value);
    expect(binding).toBeDefined();
    if (binding === undefined) return;

    for (const changed of [
      { expectedRunRevision: 2, expectedRelationRevision: 1 },
      { expectedRunRevision: 1, expectedRelationRevision: 2 },
    ] as const) {
      const retryCounts = { get: 0, delete: 0, publish: 0 };
      const beforeCommit = counts.commit;
      const retried = await replaceRootPermissionCurrentV1({
        schemaVersion: 1,
        runtime: { schemaVersion: 1, owner: OWNER },
        store,
        snapshots: createSnapshots(retryCounts, "throw", SNAP_B),
        contextRef: started.handle.runRef,
        candidateRef: SNAP_B,
        expectedRunRevision: changed.expectedRunRevision,
        expectedRelationRevision: changed.expectedRelationRevision,
        idempotencyKey: "expected-revision-replace",
      });
      expect(retried.status).toBe("rejected");
      if (retried.status === "rejected") {
        expect(retried.error.code).toBe("IDEMPOTENCY_CONFLICT");
      }
      expect(retryCounts.get).toBe(0);
      expect(counts.commit).toBe(beforeCommit);

      const direct = transitionRootPermissionCurrentV1({
        schemaVersion: 1,
        binding,
        command: {
          kind: "replace",
          idempotencyKey: "expected-revision-replace",
          commandFingerprint: independentReplaceFingerprint({
            compositionRef: minReceipt().ref as { kind: string; id: string; revision: number },
            previousCurrentRef: SNAP_B,
            candidateRef: SNAP_B,
            expectedRunRevision: changed.expectedRunRevision,
            expectedRelationRevision: changed.expectedRelationRevision,
          }),
          compositionRef: minReceipt().ref,
          candidateRef: SNAP_B,
        },
        facts: {
          runState: "prepared",
          runRevision: started.handle.revision,
          runRef: started.handle.runRef,
          contextRef: started.handle.runRef,
          expectedRunRevision: changed.expectedRunRevision,
          expectedRelationRevision: changed.expectedRelationRevision,
          storedCompositionRef: minReceipt().ref,
        },
      });
      expect(direct).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    }
  });

  it("domain rejects an arbitrary fingerprint even when replace post-state facts match", () => {
    const compositionRef = Object.freeze({
      kind: "agent-resolution-receipt" as const,
      id: "receipt.example",
      revision: 1,
    });
    const runRef = Object.freeze({ kind: "agent-run" as const, id: "run.example", revision: 1 });
    const originalFingerprint = independentReplaceFingerprint({
      compositionRef,
      previousCurrentRef: SNAP_A,
      candidateRef: SNAP_B,
      expectedRunRevision: 1,
      expectedRelationRevision: 1,
    });
    const result = transitionRootPermissionCurrentV1({
      schemaVersion: 1,
      binding: {
        schemaVersion: 1,
        currentRef: SNAP_B,
        relationRevision: 2,
        lastCommand: {
          kind: "replace",
          idempotencyKey: "domain-fingerprint-key",
          commandFingerprint: originalFingerprint,
          compositionRef,
          candidateRef: SNAP_B,
        },
      },
      command: {
        kind: "replace",
        idempotencyKey: "domain-fingerprint-key",
        commandFingerprint: `sha256:${"fe".repeat(32)}`,
        compositionRef,
        candidateRef: SNAP_B,
      },
      facts: {
        runState: "prepared",
        runRevision: 1,
        runRef,
        contextRef: runRef,
        expectedRunRevision: 1,
        expectedRelationRevision: 1,
        storedCompositionRef: compositionRef,
      },
    });
    expect(result).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
  });

  it.each(["attach", "replace"] as const)(
    "replace rejects a malformed %s binding whose current ref differs from its last candidate",
    async (lastKind) => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store: wrapStore(store, counts),
      clock: createClock(counts),
      operations: createOperations(counts),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: `malformed-${lastKind}-binding-start`,
    }));
    expect(started.status).toBe("started");
    if (started.status !== "started") return;

    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: started.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(row).not.toBeNull();
    if (row === null) return;
    const lastIdempotencyKey = `malformed-${lastKind}-binding-command`;
    const lastCommand = lastKind === "attach"
      ? Object.freeze({
        kind: "attach" as const,
        idempotencyKey: lastIdempotencyKey,
        commandFingerprint: independentAttachFingerprint({
          compositionRef: row.value.run.resolutionReceiptRef,
          candidateRef: SNAP_B,
        }),
        compositionRef: row.value.run.resolutionReceiptRef,
        candidateRef: SNAP_B,
      })
      : Object.freeze({
        kind: "replace" as const,
        idempotencyKey: lastIdempotencyKey,
        commandFingerprint: independentReplaceFingerprint({
          compositionRef: row.value.run.resolutionReceiptRef,
          previousCurrentRef: SNAP_A,
          candidateRef: SNAP_B,
          expectedRunRevision: started.handle.revision,
          expectedRelationRevision: 1,
        }),
        compositionRef: row.value.run.resolutionReceiptRef,
        candidateRef: SNAP_B,
      });
    const malformedValue = Object.freeze({
      schemaVersion: 1 as const,
      run: row.value.run,
      currentBinding: Object.freeze({
        schemaVersion: 1 as const,
        currentRef: SNAP_A,
        relationRevision: lastKind === "attach" ? 1 : 2,
        lastCommand,
      }),
    });
    const malformedRow = Object.freeze({ ...row, value: malformedValue });
    let malformedCommitCalls = 0;
    const malformedStore = {
      async get() {
        return malformedRow;
      },
      async commit() {
        malformedCommitCalls += 1;
        throw new Error("commit must not be called for a malformed binding");
      },
    };
    const snapshotCounts = { get: 0, delete: 0, publish: 0 };
    const result = await replaceRootPermissionCurrentV1({
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store: malformedStore,
      snapshots: createSnapshots(snapshotCounts, "throw", SNAP_B),
      contextRef: started.handle.runRef,
      candidateRef: SNAP_B,
      expectedRunRevision: started.handle.revision,
      expectedRelationRevision: 1,
      idempotencyKey: lastKind === "replace"
        ? lastIdempotencyKey
        : "fresh-after-malformed-attach",
    });
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") {
      expect(result.error.code).toBe("PERMISSION_CURRENT_INVALID");
    }
    expect(snapshotCounts.get).toBe(0);
    expect(malformedCommitCalls).toBe(0);
    },
  );

  it("continue after attach keeps currentBinding and relationRevision", async () => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store: wrapStore(store, counts),
      clock: createClock(counts),
      operations: createOperations(counts),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "continue-attach",
    }));
    expect(started.status).toBe("started");
    if (started.status !== "started") return;
    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: started.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(row).not.toBeNull();
    if (row === null) return;
    const receiptRef = Object.freeze({
      kind: "agent-resolution-receipt" as const,
      id: "receipt.example",
      revision: 1,
    });
    const running = createAgentRunV1({
      runId: started.handle.runRef.id,
      sessionRef: SESSION_REF,
      operationRef: started.handle.operationRef,
      resolutionReceiptRef: receiptRef,
      mode: "build",
      nowMs: 1,
      resolutionCommitted: true,
      turnId: "turn-1",
    });
    expect(running.status).toBe("ok");
    if (running.status !== "ok") return;
    const firstTurn = running.value.turns[0];
    if (!firstTurn) throw new Error("expected turn");
    const planted = {
      ...running.value,
      state: "running" as const,
      revision: 2,
      ref: { kind: "agent-run" as const, id: started.handle.runRef.id, revision: 2 },
      updatedAtMs: 2,
      turns: [{
        ...firstTurn,
        state: "completed" as const,
        revision: 2,
        updatedAtMs: 2,
      }],
    };
    const commitInput = {
      owner: OWNER,
      kind: "agent-run" as const,
      id: started.handle.runRef.id,
      expectedRevision: row.ref.revision,
      value: copyAgentRunStoreValueV1(row, planted as typeof running.value),
      codec: AGENT_RUN_STORE_CODEC,
    };
    await store.commit({
      ...commitInput,
      idempotencyKey: "plant-running",
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    });
    const continued = await continueAgentRunV1({
      schemaVersion: 1,
      runtime: { schemaVersion: 1, owner: OWNER },
      store,
      clock: createClock({ clock: 0 }),
      command: {
        kind: "continue",
        schemaVersion: 1,
        runRef: { kind: "agent-run", id: started.handle.runRef.id, revision: 2 },
        sessionRef: SESSION_REF,
        expectedRunRevision: 2,
        turnIdempotencyKey: "continue-after",
        continuation: { kind: "user-input" },
      },
      ceiling: CEILING,
      remainingBudget: BUDGET,
      facts: { externalOutcome: "none" },
    });
    expect(continued.status).toBe("continued");
    const after = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: started.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(after).not.toBeNull();
    if (after === null) return;
    const binding = readAttachedBindingV1(after.value);
    expect(binding).toBeDefined();
    expect(binding?.relationRevision).toBe(1);
    expect(binding?.currentRef).toEqual(SNAP_A);
    const paused = await controlAgentRunV1({
      store,
      clock: createClock({ clock: 0 }),
      owner: OWNER,
      command: {
        kind: "pause",
        runRef: { kind: "agent-run", id: started.handle.runRef.id, revision: after.value.run.revision },
        idempotencyKey: "pause-after",
      },
    });
    expect(paused.status === "applied" || paused.status === "rejected").toBe(true);
    const afterPause = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: started.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    if (afterPause !== null) {
      expect(readAttachedBindingV1(afterPause.value)?.relationRevision).toBe(1);
    }
  });

  it("attach response-loss retries replay without a second winner-write", async () => {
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
    const envelope = attachEnvelope({
      store: store as never,
      clock: createClock({ clock: 0 }),
      operations: createOperations({ prepare: 0 }),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "loss-key",
    });
    const first = await startAgentRunWithPermissionCurrentV1(envelope).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    expect(commits).toBe(1);
    const before = commits;
    const second = await startAgentRunWithPermissionCurrentV1({
      ...envelope,
      operations: createOperations({ prepare: 0 }),
      clock: createClock({ clock: 0 }),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
    });
    expect(second.status).toBe("started");
    expect(commits).toBe(before);
    if (second.status === "started") {
      expect(second.current.relationRevision).toBe(1);
    }
  });

  it("attach response-loss replays the exact row before any throwing dependency is invoked", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let commits = 0;
    let storeGets = 0;
    const store = {
      async get(request: Parameters<typeof inner.get>[0]) {
        storeGets += 1;
        return inner.get(request);
      },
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
    const envelope = attachEnvelope({
      store: store as never,
      clock: createClock({ clock: 0 }),
      operations: createOperations({ prepare: 0 }),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "loss-before-dependencies",
    });
    const first = await startAgentRunWithPermissionCurrentV1(envelope).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    expect(commits).toBe(1);

    const dependencyCalls = { snapshots: 0, session: 0, prepare: 0, clock: 0 };
    const before = { commits, storeGets };
    const replayed = await startAgentRunWithPermissionCurrentV1({
      ...envelope,
      snapshots: {
        async get() {
          dependencyCalls.snapshots += 1;
          throw new Error("snapshots must not be called on exact replay");
        },
      },
      session: {
        async get() {
          dependencyCalls.session += 1;
          throw new Error("session must not be called on exact replay");
        },
      },
      operations: {
        async prepare() {
          dependencyCalls.prepare += 1;
          throw new Error("prepare must not be called on exact replay");
        },
      },
      clock: {
        now() {
          dependencyCalls.clock += 1;
          throw new Error("clock must not be called on exact replay");
        },
      },
    });
    expect(replayed.status).toBe("started");
    expect(dependencyCalls).toEqual({ snapshots: 0, session: 0, prepare: 0, clock: 0 });
    expect(storeGets - before.storeGets).toBe(1);
    expect(commits - before.commits).toBe(0);
  });

  it("attach existing-row replay rejects a malformed binding before any dependency or commit", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const first = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store: wrapStore(inner, { commit: 0, get: 0 }),
      clock: createClock({ clock: 0 }),
      operations: createOperations({ prepare: 0 }),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
      candidateRef: SNAP_B,
      idempotencyKey: "malformed-attach-existing-row",
    }));
    expect(first.status).toBe("started");
    if (first.status !== "started") return;
    const validRow = await inner.get({
      owner: OWNER,
      kind: "agent-run",
      id: first.handle.runRef.id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(validRow).not.toBeNull();
    if (validRow === null) return;
    const validBinding = readAttachedBindingV1(validRow.value);
    expect(validBinding).toBeDefined();
    if (validBinding === undefined) return;
    const malformedRow = Object.freeze({
      ...validRow,
      value: Object.freeze({
        ...validRow.value,
        currentBinding: Object.freeze({
          ...validBinding,
          currentRef: SNAP_A,
        }),
      }),
    });
    const calls = { storeGet: 0, commit: 0, snapshots: 0, session: 0, prepare: 0, clock: 0 };
    const malformedStore = {
      async get() {
        calls.storeGet += 1;
        return malformedRow;
      },
      async list() {
        throw new Error("list must not be called on exact replay");
      },
      async commit() {
        calls.commit += 1;
        throw new Error("commit must not be called on malformed replay");
      },
    };
    const retried = await startAgentRunWithPermissionCurrentV1({
      ...attachEnvelope({
        store: malformedStore as never,
        clock: createClock({ clock: 0 }),
        operations: createOperations({ prepare: 0 }),
        snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok", SNAP_B),
        candidateRef: SNAP_B,
        idempotencyKey: "malformed-attach-existing-row",
      }),
      snapshots: {
        async get() {
          calls.snapshots += 1;
          throw new Error("snapshots must not be called on malformed replay");
        },
      },
      session: {
        async get() {
          calls.session += 1;
          throw new Error("session must not be called on malformed replay");
        },
      },
      operations: {
        async prepare() {
          calls.prepare += 1;
          throw new Error("prepare must not be called on malformed replay");
        },
      },
      clock: {
        now() {
          calls.clock += 1;
          throw new Error("clock must not be called on malformed replay");
        },
      },
    });
    expect(retried.status).toBe("rejected");
    if (retried.status === "rejected") {
      expect(retried.error.code).toBe("PERMISSION_CURRENT_INVALID");
    }
    expect(calls).toEqual({ storeGet: 1, commit: 0, snapshots: 0, session: 0, prepare: 0, clock: 0 });
  });

  it("new inspect bind plus same store restores the view", async () => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const started = await startAgentRunWithPermissionCurrentV1(attachEnvelope({
      store: wrapStore(store, counts),
      clock: createClock(counts),
      operations: createOperations(counts),
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
      idempotencyKey: "restart-view",
    }));
    expect(started.status).toBe("started");
    if (started.status !== "started") return;
    const firstPort = bindRootPermissionCurrentReadPortV1({ schemaVersion: 1, store, owner: OWNER });
    const secondPort = bindRootPermissionCurrentReadPortV1({ schemaVersion: 1, store, owner: OWNER });
    const inspectInput = Object.freeze({
      schemaVersion: 1 as const,
      contextRef: started.handle.runRef,
    });
    const first = await firstPort.inspect(inspectInput);
    const second = await secondPort.inspect(inspectInput);
    expect(first).toEqual(second);
    expect(first.schemaVersion).toBe(second.schemaVersion);
    expect(first.contextRef.kind).toBe(second.contextRef.kind);
    expect(first.contextRef.id).toBe(second.contextRef.id);
    expect(first.contextRef.revision).toBe(second.contextRef.revision);
    expect(first.currentRef).toEqual(second.currentRef);
    expect(first.relationRevision).toBe(second.relationRevision);
    const again = await firstPort.inspect(inspectInput);
    expect(again).toEqual(first);
  });

  it("missing snapshots or candidateRef is AGENT_INPUT_INVALID", async () => {
    const counts = { prepare: 0, commit: 0, get: 0, clock: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const base = {
      schemaVersion: 1,
      receipt: minReceipt(),
      runtime: { schemaVersion: 1, owner: OWNER },
      session: createSession(),
      operations: createOperations(counts),
      store,
      clock: createClock(counts),
      idempotencyKey: "xor-key",
    };
    const onlySnapshots = await startAgentRunWithPermissionCurrentV1({
      ...base,
      snapshots: createSnapshots({ get: 0, delete: 0, publish: 0 }, "ok"),
    });
    expect(onlySnapshots.status).toBe("rejected");
    if (onlySnapshots.status === "rejected") {
      expect(onlySnapshots.error.code).toBe("AGENT_INPUT_INVALID");
      expect(onlySnapshots.error.name).toBe("AgentStartError");
    }
    const onlyCandidate = await startAgentRunWithPermissionCurrentV1({
      ...base,
      candidateRef: SNAP_A,
    });
    expect(onlyCandidate.status).toBe("rejected");
    if (onlyCandidate.status === "rejected") {
      expect(onlyCandidate.error.code).toBe("AGENT_INPUT_INVALID");
    }
    expect(counts.prepare).toBe(0);
    expect(counts.commit).toBe(0);
  });

  it("domain view and transition cover attach start and replace ceiling", () => {
    const view = compileRootPermissionCurrentViewV1({
      schemaVersion: 1,
      contextRef: { kind: "agent-run", id: "run_1", revision: 1 },
      currentRef: SNAP_A,
      relationRevision: 1,
    });
    expect(view.status).toBe("ok");
    expect(compileRootPermissionCurrentViewV1({
      schemaVersion: 1,
      contextRef: { kind: "agent-run", id: "run_1", revision: 1 },
      currentRef: SNAP_A,
      relationRevision: 1,
      lastCommand: { kind: "attach" },
    }).status).toBe("error");
    const attached = transitionRootPermissionCurrentV1({
      schemaVersion: 1,
      binding: null,
      command: {
        kind: "attach",
        idempotencyKey: "k1",
        commandFingerprint: `sha256:${"aa".repeat(32)}`,
        compositionRef: { kind: "agent-resolution-receipt", id: "receipt.example", revision: 1 },
        candidateRef: SNAP_A,
      },
      facts: { parent: null },
    });
    expect(attached.status).toBe("applied");
    if (attached.status !== "applied") return;
    expect(attached.write).toBe(true);
    expect(attached.binding.relationRevision).toBe(1);
    const capped = transitionRootPermissionCurrentV1({
      schemaVersion: 1,
      binding: {
        ...attached.binding,
        relationRevision: 2147483647,
      },
      command: {
        kind: "replace",
        idempotencyKey: "k2",
        commandFingerprint: `sha256:${"bb".repeat(32)}`,
        compositionRef: { kind: "agent-resolution-receipt", id: "receipt.example", revision: 1 },
        candidateRef: SNAP_B,
      },
      facts: {
        runState: "prepared",
        runRevision: 1,
        runRef: { kind: "agent-run", id: "run_1", revision: 1 },
        contextRef: { kind: "agent-run", id: "run_1", revision: 1 },
        expectedRunRevision: 1,
        expectedRelationRevision: 2147483647,
        storedCompositionRef: { kind: "agent-resolution-receipt", id: "receipt.example", revision: 1 },
      },
    });
    expect(capped).toEqual({ status: "error", code: "PERMISSION_CURRENT_INVALID" });
  });

  it("product source stays closed", () => {
    const sources = [
      DOMAIN_SOURCE,
      APPLICATION_SOURCE,
      START_SOURCE,
      CONTINUE_SOURCE,
      CONTROL_SOURCE,
      PORT_SOURCE,
    ];
    for (const source of sources) {
      expect(source).not.toContain("https://");
      expect(source).not.toContain("fetch(");
      expect(source).not.toContain("new Date");
      expect(source).not.toContain("validateExactRef");
      expect(source).not.toContain("issue(");
      expect(source).not.toContain("revalidate(");
      expect(source).not.toContain("policy/");
      expect(source).not.toContain("2_147_483_647");
      expect(source).not.toContain("PERMISSION_CONTEXT_INVALID");
      expect(source).not.toContain("PERMISSION_SNAPSHOT_INTEGRITY_INVALID");
    }
    expect(START_SOURCE).toContain("copyAgentRunStoreValueV1");
    expect(START_SOURCE).toContain("startAgentRunWithPermissionCurrentV1");
    expect(CONTINUE_SOURCE).toContain("copyAgentRunStoreValueV1");
    expect(CONTROL_SOURCE).toContain("copyAgentRunStoreValueV1");
    expect(START_SOURCE).not.toMatch(/permissionSnapshot|permission-snapshot|currentBinding/);
    expect(deriveOwnerNamespaceDigest(OWNER).startsWith("sha256:")).toBe(true);
  });
});
