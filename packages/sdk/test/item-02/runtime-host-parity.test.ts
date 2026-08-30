import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import type { PrologueHost } from "../../src/host/contract.js";
import { getMutationRecoveryInspection } from "../../src/host/recovery-inspection.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../src/storage/atomic-store.js";
import {
  createFaultHost,
  type CreateFaultHostOptions,
  type FaultHostPointId,
} from "../../src/testing/fault-host.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

const SEED = `sha256:${"2".repeat(64)}` as const;
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic-batch@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const OWNER = Object.freeze({
  appId: "com.prologue.fault-host-parity",
  ownerSubjectId: "owner:fault-host-parity",
});
const NAMESPACE = deriveOwnerNamespaceDigest(OWNER);
const PLACEHOLDER_DIGEST = `sha256:${"a".repeat(64)}` as const;
const CODEC = Object.freeze({
  codecId: "utf8",
  codecVersion: 1,
  encode(value: Readonly<string>): Uint8Array {
    return new TextEncoder().encode(value);
  },
  decode(bytes: Uint8Array): Readonly<string> {
    return new TextDecoder().decode(bytes);
  },
});
const FIXTURE_ROW_KEYS = Object.freeze([
  "caseId",
  "pointId",
  "operation",
  "phase",
  "occurrence",
  "expectedDelegateCalls",
  "callerErrorCode",
  "inspectionKind",
  "expectedVerdict",
  "autoReplayAllowed",
] as const);
const FIXTURE_LITERALS = Object.freeze([
  Object.freeze(["CASE-01-atomic-before-call", "atomic.commit.before-call", "atomic.commit", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-02-atomic-after-commit", "atomic.commit.after-commit-before-receipt", "atomic.commit", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-03-journal-before-call", "journal.append.before-call", "journal.append", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-04-journal-after-commit", "journal.append.after-commit-before-receipt", "journal.append", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-05-schema-before-call", "schema.apply.before-call", "schema.apply", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-06-schema-after-commit", "schema.apply.after-commit-before-receipt", "schema.apply", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-07-secure-before-call", "secure.destroy.before-call", "secure.destroy", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "not_committed", "old", false] as const),
  Object.freeze(["CASE-08-secure-after-commit", "secure.destroy.after-commit-before-receipt", "secure.destroy", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-09-atomic-conflict", "atomic.commit.after-commit-before-receipt", "atomic.commit", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-10-journal-conflict", "journal.append.after-commit-before-receipt", "journal.append", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-11-schema-conflict", "schema.apply.after-commit-before-receipt", "schema.apply", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-12-secure-unknown", "secure.destroy.after-commit-before-receipt", "secure.destroy", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "unknown", "reconciliation_required", false] as const),
] as const);

type CallerVerdict = "old" | "new" | "reconciliation_required";

function makeClock() {
  return Object.freeze({
    now() {
      return Object.freeze({
        wallTimeMs: 20_000,
        monotonicMs: 8_000,
        clockFingerprint: "clock:fault-host-parity",
      });
    },
  });
}

function memoryOptions(): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock: makeClock(),
  });
}

function handshakeRequest() {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 }),
    }),
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze(CAPABILITIES.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    }))),
    optionalCapabilities: Object.freeze([]),
  });
}

function atomicRecoveryInput(input: {
  id: string;
  expectedRevision: number;
  valueDigest: `sha256:${string}` | null;
  idempotencyKey: string;
}) {
  const draft = Object.freeze({
    owner: OWNER,
    kind: "settings",
    id: input.id,
    expectedRevision: input.expectedRevision,
    codecId: CODEC.codecId,
    codecVersion: CODEC.codecVersion,
    valueDigest: input.valueDigest,
    idempotencyKey: input.idempotencyKey,
    inputFingerprint: PLACEHOLDER_DIGEST,
  });
  return Object.freeze({
    ...draft,
    inputFingerprint: computeAtomicCommitFingerprint(draft),
  });
}

function planOptions(delegate: PrologueHost, pointId: FaultHostPointId, occurrence = 1): CreateFaultHostOptions {
  return {
    schemaVersion: 1,
    delegate,
    plan: {
      schemaVersion: 1,
      faultId: "fault:parity",
      pointId,
      occurrence,
    },
  };
}

async function readyDelegate() {
  const host = createMemoryHost(memoryOptions());
  await host.handshake(handshakeRequest());
  return host;
}

function errorCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "NON_RUNTIME_ERROR";
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  return descriptor && "value" in descriptor && typeof descriptor.value === "string"
    ? descriptor.value
    : "NON_RUNTIME_ERROR";
}

async function captured(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
    return undefined;
  } catch (error) {
    return error;
  }
}

function classifyAtomic(inspection: unknown, oldFact: unknown, nextReceipt: unknown): CallerVerdict {
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "absent"
    && "current" in inspection
    && JSON.stringify(inspection.current) === JSON.stringify(oldFact)
  ) {
    return "old";
  }
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "committed"
    && "receipt" in inspection
    && typeof inspection.receipt === "object"
    && inspection.receipt !== null
    && typeof nextReceipt === "object"
    && nextReceipt !== null
    && "revision" in nextReceipt
    && "revision" in inspection.receipt
    && inspection.receipt.revision === nextReceipt.revision
  ) {
    return "new";
  }
  return "reconciliation_required";
}

function classifyJournal(inspection: unknown, nextReceipt: unknown): CallerVerdict {
  if (typeof inspection === "object" && inspection !== null && "kind" in inspection && inspection.kind === "absent") {
    return "old";
  }
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "committed"
    && "receipt" in inspection
    && typeof inspection.receipt === "object"
    && inspection.receipt !== null
    && typeof nextReceipt === "object"
    && nextReceipt !== null
    && "physicalOffset" in nextReceipt
    && "physicalOffset" in inspection.receipt
    && inspection.receipt.physicalOffset === nextReceipt.physicalOffset
  ) {
    return "new";
  }
  return "reconciliation_required";
}

function classifySchema(inspection: unknown, oldState: unknown, nextReceipt: unknown): CallerVerdict {
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "absent"
    && "state" in inspection
    && typeof inspection.state === "object"
    && inspection.state !== null
    && typeof oldState === "object"
    && oldState !== null
    && "currentVersion" in inspection.state
    && "currentVersion" in oldState
    && inspection.state.currentVersion === oldState.currentVersion
  ) {
    return "old";
  }
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "committed"
    && "receipt" in inspection
    && typeof inspection.receipt === "object"
    && inspection.receipt !== null
    && typeof nextReceipt === "object"
    && nextReceipt !== null
    && "targetVersion" in inspection.receipt
    && "targetVersion" in nextReceipt
    && inspection.receipt.targetVersion === nextReceipt.targetVersion
  ) {
    return "new";
  }
  return "reconciliation_required";
}

function classifySecure(inspection: unknown, oldRevision: number, nextReceipt: unknown): CallerVerdict {
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "not_committed"
    && "activeRevision" in inspection
    && inspection.activeRevision === oldRevision
  ) {
    return "old";
  }
  if (
    typeof inspection === "object"
    && inspection !== null
    && "kind" in inspection
    && inspection.kind === "committed"
    && "receipt" in inspection
    && typeof inspection.receipt === "object"
    && inspection.receipt !== null
    && typeof nextReceipt === "object"
    && nextReceipt !== null
    && "idempotencyKey" in inspection.receipt
    && "idempotencyKey" in nextReceipt
    && inspection.receipt.idempotencyKey === nextReceipt.idempotencyKey
  ) {
    return "new";
  }
  return "reconciliation_required";
}

describe("ITEM-02 FaultHost MemoryHost parity", () => {
  it("rejects a closed-plan violation before any MemoryHost mutation", async () => {
    const delegate = await readyDelegate();
    const before = await delegate.atomicStore.get({
      owner: OWNER,
      kind: "settings",
      id: "uncreated",
      codec: CODEC,
    });
    expect(before).toBeNull();
    expect(() => createFaultHost({
      schemaVersion: 1,
      delegate,
      plan: {
        schemaVersion: 1,
        faultId: "",
        pointId: "atomic.commit.before-call",
        occurrence: 1,
      },
    })).toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    const after = await delegate.atomicStore.get({
      owner: OWNER,
      kind: "settings",
      id: "uncreated",
      codec: CODEC,
    });
    expect(after).toBeNull();
  });

  it("loses an atomic commit receipt and classifies old/new/conflict from the companion only", async () => {
    const delegate = await readyDelegate();
    const value = "parity-one";
    const valueDigest = sha256Digest(CODEC.encode(value));
    const inputFingerprint = computeAtomicCommitFingerprint(Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "alpha",
      expectedRevision: 0,
      value,
      codec: CODEC,
    }));
    const commitInput = Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "alpha",
      expectedRevision: 0,
      value,
      codec: CODEC,
      idempotencyKey: "create-alpha",
      inputFingerprint,
    });
    const beforeHost = createFaultHost(planOptions(delegate, "atomic.commit.before-call"));
    const beforeError = await captured(() => beforeHost.host.atomicStore.commit(commitInput));
    expect(errorCode(beforeError)).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(beforeHost.inspect()).toMatchObject({ state: "fired", reached: 1 });
    const beforeCompanion = getMutationRecoveryInspection(beforeHost.host);
    if (!beforeCompanion) throw new Error("companion was not forwarded");
    const inspectCreate = atomicRecoveryInput({
      id: "alpha",
      expectedRevision: 0,
      valueDigest,
      idempotencyKey: "create-alpha",
    });
    const absent = await beforeCompanion.inspectAtomicCommit(inspectCreate);
    expect(classifyAtomic(absent, { kind: "absent" }, { revision: 1 })).toBe("old");

    const afterHost = createFaultHost(planOptions(delegate, "atomic.commit.after-commit-before-receipt"));
    const afterError = await captured(() => afterHost.host.atomicStore.commit(commitInput));
    expect(errorCode(afterError)).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(afterHost.inspect()).toMatchObject({ state: "fired", reached: 1 });
    const afterCompanion = getMutationRecoveryInspection(afterHost.host);
    if (!afterCompanion) throw new Error("companion was not forwarded");
    const committed = await afterCompanion.inspectAtomicCommit(inspectCreate);
    expect(classifyAtomic(committed, { kind: "absent" }, { revision: 1 })).toBe("new");
    const conflict = await afterCompanion.inspectAtomicCommit(atomicRecoveryInput({
      id: "other",
      expectedRevision: 0,
      valueDigest,
      idempotencyKey: "create-alpha",
    }));
    expect(classifyAtomic(conflict, { kind: "absent" }, { revision: 1 })).toBe("reconciliation_required");
    const replay = await captured(() => afterHost.host.atomicStore.commit(commitInput));
    expect(replay).toBeUndefined();
  });

  it("loses a journal append receipt and never auto-replays", async () => {
    const delegate = await readyDelegate();
    const identity = Object.freeze({
      idempotencyKey: "journal-one",
      inputFingerprint: `sha256:${"b".repeat(64)}` as const,
    });
    const appendInput = Object.freeze({
      owner: OWNER,
      streamKey: "events",
      expectedPhysicalOffset: 0n,
      bytes: new Uint8Array([1, 2, 3]),
      identity,
    });
    const beforeHost = createFaultHost(planOptions(delegate, "journal.append.before-call"));
    expect(errorCode(await captured(() => beforeHost.host.journalStore.append(appendInput))))
      .toBe("HOST_TRANSPORT_UNAVAILABLE");
    const beforeCompanion = getMutationRecoveryInspection(beforeHost.host);
    if (!beforeCompanion) throw new Error("companion was not forwarded");
    const absent = await beforeCompanion.inspectJournalAppend(Object.freeze({
      owner: OWNER,
      streamKey: "events",
      identity,
    }));
    expect(classifyJournal(absent, { physicalOffset: 0n })).toBe("old");

    const afterHost = createFaultHost(planOptions(delegate, "journal.append.after-commit-before-receipt"));
    expect(errorCode(await captured(() => afterHost.host.journalStore.append(appendInput))))
      .toBe("HOST_TRANSPORT_UNAVAILABLE");
    const afterCompanion = getMutationRecoveryInspection(afterHost.host);
    if (!afterCompanion) throw new Error("companion was not forwarded");
    const committed = await afterCompanion.inspectJournalAppend(Object.freeze({
      owner: OWNER,
      streamKey: "events",
      identity,
    }));
    expect(classifyJournal(committed, { physicalOffset: 0n })).toBe("new");
    const conflict = await afterCompanion.inspectJournalAppend(Object.freeze({
      owner: OWNER,
      streamKey: "events",
      identity: Object.freeze({
        idempotencyKey: "journal-one",
        inputFingerprint: `sha256:${"c".repeat(64)}` as const,
      }),
    }));
    expect(classifyJournal(conflict, { physicalOffset: 0n })).toBe("reconciliation_required");
  });

  it("loses a schema apply receipt and classifies from the companion union", async () => {
    const delegate = await readyDelegate();
    const applyInput = Object.freeze({
      owner: OWNER,
      namespace: NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-one",
    });
    const lease = await delegate.leaseStore.acquire(Object.freeze({
      owner: OWNER,
      key: "runtime-schema",
      holder: "runtime-parity",
      ttlMs: 60_000,
    }));
    const beforeHost = createFaultHost(planOptions(delegate, "schema.apply.before-call"));
    expect(errorCode(await captured(() => beforeHost.host.schema.apply({
      ...applyInput,
      leaseFence: lease.fence,
    })))).toBe("HOST_TRANSPORT_UNAVAILABLE");
    const beforeCompanion = getMutationRecoveryInspection(beforeHost.host);
    if (!beforeCompanion) throw new Error("companion was not forwarded");
    const absent = await beforeCompanion.inspectSchemaApply(applyInput);
    expect(classifySchema(absent, { currentVersion: 0 }, { targetVersion: 1 })).toBe("old");

    const afterHost = createFaultHost(planOptions(delegate, "schema.apply.after-commit-before-receipt"));
    expect(errorCode(await captured(() => afterHost.host.schema.apply({
      ...applyInput,
      leaseFence: lease.fence,
    })))).toBe("HOST_TRANSPORT_UNAVAILABLE");
    const afterCompanion = getMutationRecoveryInspection(afterHost.host);
    if (!afterCompanion) throw new Error("companion was not forwarded");
    const committed = await afterCompanion.inspectSchemaApply(applyInput);
    expect(classifySchema(committed, { currentVersion: 0 }, { targetVersion: 1 })).toBe("new");
    const advanced = await afterCompanion.inspectSchemaApply(Object.freeze({
      owner: OWNER,
      namespace: NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-other",
    }));
    expect(classifySchema(advanced, { currentVersion: 0 }, { targetVersion: 1 })).toBe("reconciliation_required");
  });

  it("loses a secure destroy receipt and treats unknown as reconciliation", async () => {
    const delegate = await readyDelegate();
    const provisioned = await delegate.secureContent.provisionKeyScope(Object.freeze({
      owner: OWNER,
      aad: "session:parity-one",
      purpose: "session" as const,
      idempotencyKey: "provision-one",
    }));
    const destroyInput = Object.freeze({
      owner: OWNER,
      ref: provisioned.ref,
      expectedRevision: provisioned.ref.revision,
      idempotencyKey: "destroy-one",
    });
    const beforeHost = createFaultHost(planOptions(delegate, "secure.destroy.before-call"));
    expect(errorCode(await captured(() => beforeHost.host.secureContent.destroy(destroyInput))))
      .toBe("HOST_TRANSPORT_UNAVAILABLE");
    const beforeCompanion = getMutationRecoveryInspection(beforeHost.host);
    if (!beforeCompanion) throw new Error("companion was not forwarded");
    const notCommitted = await beforeCompanion.inspectSecureDestroy(destroyInput);
    expect(classifySecure(notCommitted, provisioned.ref.revision, { idempotencyKey: "destroy-one" })).toBe("old");

    const afterHost = createFaultHost(planOptions(delegate, "secure.destroy.after-commit-before-receipt"));
    expect(errorCode(await captured(() => afterHost.host.secureContent.destroy(destroyInput))))
      .toBe("HOST_TRANSPORT_UNAVAILABLE");
    const afterCompanion = getMutationRecoveryInspection(afterHost.host);
    if (!afterCompanion) throw new Error("companion was not forwarded");
    const committed = await afterCompanion.inspectSecureDestroy(destroyInput);
    expect(classifySecure(committed, provisioned.ref.revision, { idempotencyKey: "destroy-one" })).toBe("new");
    const unknown = await afterCompanion.inspectSecureDestroy(Object.freeze({
      owner: OWNER,
      ref: Object.freeze({ kind: "secure-content" as const, id: "secure:missing", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "destroy-missing",
    }));
    expect(classifySecure(unknown, 1, { idempotencyKey: "destroy-one" })).toBe("reconciliation_required");
  });

  it("passes current non-target Host methods through a MemoryHost wrapper", async () => {
    const delegate = await readyDelegate();
    const harness = createFaultHost(planOptions(delegate, "atomic.commit.before-call"));
    const initial = harness.inspect();
    const clock = harness.host.clock.now();
    expect(clock.clockFingerprint).toBe("clock:fault-host-parity");
    await expect(harness.host.atomicStore.get({
      owner: OWNER,
      kind: "settings",
      id: "missing",
      codec: CODEC,
    })).resolves.toBeNull();
    const lease = await harness.host.leaseStore.acquire(Object.freeze({
      owner: OWNER,
      key: "parity-lease",
      holder: "holder-a",
      ttlMs: 30_000,
    }));
    expect(lease.holder).toBe("holder-a");
    const journal = await harness.host.journalStore.append(Object.freeze({
      owner: OWNER,
      streamKey: "pass-through",
      expectedPhysicalOffset: 0n,
      bytes: new Uint8Array([9]),
      identity: Object.freeze({
        idempotencyKey: "pass-through",
        inputFingerprint: `sha256:${"d".repeat(64)}` as const,
      }),
    }));
    expect(journal.physicalOffset).toBe(0n);
    expect(harness.inspect()).toEqual(initial);
    expect(delegate.securityEvidence).toBe("none");
  });

  it("counts a before-call occurrence-2 arrival even when the first MemoryHost commit rejects", async () => {
    const delegate = await readyDelegate();
    const harness = createFaultHost(planOptions(delegate, "atomic.commit.before-call", 2));
    const bad = await captured(() => harness.host.atomicStore.commit(Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "beta",
      expectedRevision: 0,
      value: "x",
      codec: CODEC,
      idempotencyKey: "bad-beta",
      inputFingerprint: `sha256:${"e".repeat(64)}` as const,
    })));
    expect(errorCode(bad)).not.toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(harness.inspect()).toMatchObject({ state: "armed", reached: 1 });
    const nextFingerprint = computeAtomicCommitFingerprint(Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "beta",
      expectedRevision: 0,
      value: "ok",
      codec: CODEC,
    }));
    const fired = await captured(() => harness.host.atomicStore.commit(Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "beta",
      expectedRevision: 0,
      value: "ok",
      codec: CODEC,
      idempotencyKey: "ok-beta",
      inputFingerprint: nextFingerprint,
    })));
    expect(errorCode(fired)).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(harness.inspect()).toMatchObject({ state: "fired", reached: 2 });
    const stored = await harness.host.atomicStore.get({
      owner: OWNER,
      kind: "settings",
      id: "beta",
      codec: CODEC,
    });
    expect(stored).toBeNull();
  });

  it("matches the frozen crash-fence matrix without feeding those fields into the harness", async () => {
    const text = await readFile(new URL("../fixtures/item-02/crash-fences-v1.json", import.meta.url), "utf8");
    const fixture = JSON.parse(text) as {
      schemaVersion: number;
      cases: Array<Record<string, unknown>>;
    };
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.cases).toHaveLength(12);
    const caseIds = fixture.cases.map((row) => row.caseId);
    expect(caseIds).toEqual([...caseIds].sort());
    for (const [index, row] of fixture.cases.entries()) {
      expect(Object.keys(row)).toEqual([...FIXTURE_ROW_KEYS]);
      const literal = FIXTURE_LITERALS[index];
      if (!literal) throw new Error("missing independent fixture literal");
      expect([
        row.caseId,
        row.pointId,
        row.operation,
        row.phase,
        row.occurrence,
        row.expectedDelegateCalls,
        row.callerErrorCode,
        row.inspectionKind,
        row.expectedVerdict,
        row.autoReplayAllowed,
      ]).toEqual([...literal]);
      expect(row.autoReplayAllowed).toBe(false);
    }
    expect(createHash("sha256").update("prologue-fault-parity", "utf8").digest("hex")).toHaveLength(64);
  });
});
