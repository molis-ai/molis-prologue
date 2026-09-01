import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  CanonicalStoreCodec,
  ClockReading,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createAdminFreezeService,
  type AdminFreezeDigest,
  type AdminFreezeService,
  type AdminFrozenAttachmentBinding,
  type AdminFrozenBundleRecord,
  type FreezeExactInput,
} from "../../src/admin/core/application/freeze-service.js";
import type {
  ReadFrozenBundleByCommandKeyInput,
  ReadFrozenBundleByCommandKeyResult,
} from "../../src/admin/core/index.js";
import {
  createExecutableAttachmentRegistry,
  type ExecutableAttachmentDescriptor,
  type ExecutableAttachmentRegistry,
} from "../../src/admin/core/application/attachment-registry.js";
import type { DeletePolicy } from "../../src/admin/core/domain/commands.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
} from "../../src/admin/core/domain/snapshot.js";
import {
  createAdminStoredRecordCodec,
  createLiveAdminStoredRecord,
  createTombstoneAdminStoredRecord,
  type AdminStoredRecord,
} from "../../src/admin/core/domain/stored-record.js";
import { createAdminTombstone, createAdminTombstoneCodec } from "../../src/admin/core/domain/tombstone.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";

type Definition = Readonly<{ readonly label: string }>;
type Kind = "synthetic-resource";
type Callback = (value: string) => string;

interface FreezeCallCountsV1 {
  readonly bundleFirstGet: number;
  readonly resourceGet: number;
  readonly descriptorFor: number;
  readonly clockNow: number;
  readonly commitFingerprint: number;
  readonly bundleCommit: number;
  readonly winnerGet: number;
}

type FreezeStoreAttemptV1 =
  | Readonly<{
      phase: "candidate";
      candidateId: "candidate-a" | "candidate-b";
      expectedCommandFingerprint: AdminFreezeDigest;
      expectedReceiptDigest: AdminFreezeDigest;
      expectedBundleValueDigest: AdminFreezeDigest;
      expectedCommitFingerprint: AdminFreezeDigest;
      expectedStoreResult: "COMMITTED" | "IDEMPOTENCY_CONFLICT" | "RECEIPT_LOST";
      expectedServiceResult: "WINNER_RECEIPT" | "IDEMPOTENCY_CONFLICT" | "HOST_TRANSPORT_UNAVAILABLE";
      expectedCalls: FreezeCallCountsV1;
    }>
  | Readonly<{
      phase: "explicit-retry";
      expectedStoreResult: "NOT_CALLED";
      expectedServiceResult: "WINNER_RECEIPT";
      expectedCalls: FreezeCallCountsV1;
    }>;

interface FreezeFixtureV1 {
  readonly schemaVersion: 1;
  readonly kind: Kind;
  readonly bundleCases: readonly Readonly<{
    caseId: string;
    scope: "session" | "operation";
    resourceRevisions: readonly number[];
    expectedFingerprints: readonly AdminFreezeDigest[];
    capabilityContextDigest: AdminFreezeDigest;
    attachment: "none" | "exact";
    expectedFreezeKey: AdminFreezeDigest;
    expectedCommandFingerprint: AdminFreezeDigest;
    expectedReceiptDigest: AdminFreezeDigest;
    expectedBundleValueDigest: AdminFreezeDigest;
    expectedCommitFingerprint: AdminFreezeDigest;
    expectedBundleHex: string;
    expectedFirstCalls: FreezeCallCountsV1;
    expectedExistingReplayCalls: FreezeCallCountsV1;
  }>[];
  readonly storeCases: readonly Readonly<{
    caseId: string;
    scenario: "same-command-different-bundle" | "different-command-same-key" | "after-commit-response-loss";
    attempts: readonly FreezeStoreAttemptV1[];
  }>[];
  readonly useCases: readonly Readonly<{
    caseId: string;
    current: "live-same" | "live-newer" | "live-disabled" |
      "tombstone-preserve" | "tombstone-revoke" | "tombstone-deny";
    capability: "same" | "different";
    attachment: "none" | "attached" | "missing" | "mismatch";
    expected: "READY" | "RESOURCE_DISABLED" | "RESOURCE_REVOKED" |
      "RESOLUTION_DENIED" | "ATTACHMENT_MISSING" | "ATTACHMENT_MISMATCH";
    expectedUseDigest?: AdminFreezeDigest;
  }>[];
  readonly raceCases: readonly Readonly<{
    caseId: string;
    race: "freeze-vs-update" | "freeze-vs-delete" | "use-vs-update" |
      "use-vs-delete" | "attachment-detach-vs-use";
    winner: "freeze" | "mutation" | "use" | "detach";
    expectedFreeze: "SUCCESS" | "REF_STALE";
    expectedUse: "READY" | "RESOURCE_REVOKED" | "ATTACHMENT_MISSING";
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    variant: string;
    expectedCode: string;
  }>[];
}

const fixture = JSON.parse(readFileSync(
  fileURLToPath(new URL("../fixtures/item-06/freeze-races-v1.json", import.meta.url)),
  "utf8",
)) as FreezeFixtureV1;

const OWNER = Object.freeze({
  appId: "prologue.freeze.fixture",
  ownerSubjectId: "owner-fixture",
}) satisfies OwnerScope;
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-fixture", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation-fixture", revision: 1 });
const CONTEXT = fixture.bundleCases[0]?.capabilityContextDigest ?? sha256Digest(new TextEncoder().encode("missing"));
const OTHER_CONTEXT = sha256Digest(new TextEncoder().encode("fixture-alternate-context"));
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

function utf8(value: string): Uint8Array {
  return ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function toHex(bytes: Uint8Array): string {
  let output = "";
  for (const byte of bytes) output += byte.toString(16).padStart(2, "0");
  return output;
}

function snapshotRef(index: number, revision = 1): ExactRef<Kind> {
  return Object.freeze({
    kind: fixture.kind,
    id: `resource-${String(index).padStart(3, "0")}`,
    revision,
  });
}

const definitionCodec = Object.freeze({
  kind: fixture.kind,
  schemaVersion: "1",
  maxCanonicalBytes: 1024,
  parse(input: unknown): Definition {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
      throw new Error("invalid");
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, "label");
    if (Reflect.ownKeys(input).length !== 1 || !descriptor || !("value" in descriptor) ||
      descriptor.enumerable !== true || typeof descriptor.value !== "string") {
      throw new Error("invalid");
    }
    return Object.freeze({ label: descriptor.value });
  },
  canonicalBytes(value: Readonly<Definition>): Uint8Array {
    return utf8(JSON.stringify({ label: value.label }));
  },
}) satisfies AdminSnapshotCodec<Kind, Definition>;

function makeSnapshot(
  index: number,
  revision = 1,
  state: "active" | "disabled" = "active",
  label = `value-${String(index).padStart(3, "0")}`,
): AdminSnapshot<Kind, Definition> {
  const createdAtMs = 1_699_999_900_000 + index;
  const definition = canonicalizeAdminDefinition({ label }, definitionCodec);
  return createImmutableAdminSnapshot({
    ref: snapshotRef(index, revision),
    owner: OWNER,
    state,
    definition,
    createdAtMs,
    updatedAtMs: createdAtMs + ((revision - 1) * 100),
  });
}

const snapshotStoreCodec = Object.freeze({
  codecId: "synthetic-admin-snapshot",
  codecVersion: 1,
  encode(snapshot: Readonly<AdminSnapshot<Kind, Definition>>): Uint8Array {
    const body = JSON.stringify({
      kind: snapshot.ref.kind,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
      appId: snapshot.owner.appId,
      ownerSubjectId: snapshot.owner.ownerSubjectId,
      state: snapshot.state,
      fingerprint: snapshot.fingerprint,
      label: snapshot.value.label,
      createdAtMs: snapshot.createdAtMs,
      updatedAtMs: snapshot.updatedAtMs,
    });
    return concatBytes([utf8("synthetic-admin-snapshot-v1\0"), frame(utf8(body))]);
  },
  decode(bytes: Uint8Array): Readonly<AdminSnapshot<Kind, Definition>> {
    const source = new Uint8Array(bytes);
    const prefix = utf8("synthetic-admin-snapshot-v1\0");
    if (source.byteLength < prefix.byteLength + 4 ||
      !prefix.every((byte, index) => source[index] === byte)) throw new Error("corrupt");
    const offset = prefix.byteLength;
    const length = ((source[offset] ?? 0) * 0x1_00_00_00) +
      ((source[offset + 1] ?? 0) << 16) + ((source[offset + 2] ?? 0) << 8) +
      (source[offset + 3] ?? 0);
    if (offset + 4 + length !== source.byteLength) throw new Error("corrupt");
    const parsed = JSON.parse(DECODER.decode(source.subarray(offset + 4))) as {
      kind: Kind; id: string; revision: number; appId: string; ownerSubjectId: string;
      state: "active" | "disabled"; fingerprint: AdminFreezeDigest; label: string;
      createdAtMs: number; updatedAtMs: number;
    };
    return Object.freeze({
      ref: Object.freeze({ kind: parsed.kind, id: parsed.id, revision: parsed.revision }),
      owner: Object.freeze({ appId: parsed.appId, ownerSubjectId: parsed.ownerSubjectId }),
      state: parsed.state,
      fingerprint: parsed.fingerprint,
      value: Object.freeze({ label: parsed.label }),
      createdAtMs: parsed.createdAtMs,
      updatedAtMs: parsed.updatedAtMs,
    });
  },
}) satisfies CanonicalStoreCodec<AdminSnapshot<Kind, Definition>>;

const STORED_CODEC = createAdminStoredRecordCodec({
  kind: fixture.kind,
  registrationVersion: 1,
  snapshotCodec: snapshotStoreCodec,
  tombstoneCodec: createAdminTombstoneCodec(fixture.kind),
});

function descriptorFor(snapshot: AdminSnapshot<Kind, Definition>): ExecutableAttachmentDescriptor<Kind> {
  return Object.freeze({
    ref: Object.freeze({ ...snapshot.ref }),
    key: "execute",
    version: "1",
    fingerprint: sha256Digest(utf8(`synthetic-attachment:${snapshot.ref.id}`)),
  });
}

function fixtureClock(bundleCaseIndex: number): ClockReading {
  if (bundleCaseIndex === 0) {
    return Object.freeze({ wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000, clockFingerprint: "clock-bundle-one" });
  }
  if (bundleCaseIndex === 1) {
    return Object.freeze({ wallTimeMs: 1_700_000_000_100, monotonicMs: 1_100, clockFingerprint: "clock-bundle-attachment" });
  }
  return Object.freeze({ wallTimeMs: 1_700_000_000_200, monotonicMs: 1_200, clockFingerprint: "clock-bundle-sixty-four" });
}

function freezeInputFor(bundleCaseIndex: number): FreezeExactInput<Kind> {
  const current = fixture.bundleCases[bundleCaseIndex];
  if (!current) throw new Error("fixture");
  const resources = Object.freeze(current.resourceRevisions.map((revision, index) => Object.freeze({
    ref: snapshotRef(index + 1, revision),
    expectedFingerprint: current.expectedFingerprints[index] as AdminFreezeDigest,
  })));
  const common = {
    sessionRef: SESSION_REF,
    resources,
    capabilityContextDigest: current.capabilityContextDigest,
    idempotencyKey: bundleCaseIndex === 0
      ? "freeze-one"
      : bundleCaseIndex === 1 ? "freeze-attachment" : "freeze-sixty-four",
  };
  return current.scope === "operation"
    ? Object.freeze({ ...common, operationRef: OPERATION_REF })
    : Object.freeze(common);
}

type BundleCommit = StoreCommit<AdminFrozenBundleRecord<Kind, Definition>>;

interface Harness {
  readonly store: AtomicStorePort;
  readonly inner: AtomicStorePort;
  readonly service: AdminFreezeService<Kind, Definition, Callback>;
  readonly registry: ExecutableAttachmentRegistry<Kind, Callback>;
  readonly calls: {
    bundleGet: number;
    resourceGet: number;
    bundleCommit: number;
    clockNow: number;
    descriptorFor: number;
    registryResolve: number;
  };
  readonly capturedBundleCommits: BundleCommit[];
  seed(record: AdminStoredRecord<Kind, Definition>, expectedRevision?: number): Promise<void>;
  replace(record: AdminStoredRecord<Kind, Definition>, expectedRevision: number): Promise<void>;
}

let nextHarnessEpoch = 1;

async function makeHarness(input: Readonly<{
  snapshots: readonly AdminSnapshot<Kind, Definition>[];
  clock: ClockReading;
  deletePolicy?: DeletePolicy;
  attachment?: boolean;
  binding?: AdminFrozenAttachmentBinding<Kind, Definition>;
  registry?: ExecutableAttachmentRegistry<Kind, Callback>;
  commitHook?: (commit: BundleCommit, inner: AtomicStorePort) => Promise<StoreCommitReceipt>;
}>): Promise<Harness> {
  const epoch = nextHarnessEpoch;
  nextHarnessEpoch += 1;
  const inner = createAtomicStoreKernel({ cursorEpoch: sha256Digest(utf8(`cursor:${epoch}`)) });
  const calls = {
    bundleGet: 0,
    resourceGet: 0,
    bundleCommit: 0,
    clockNow: 0,
    descriptorFor: 0,
    registryResolve: 0,
  };
  const capturedBundleCommits: BundleCommit[] = [];
  const commitRecord = async (
    record: AdminStoredRecord<Kind, Definition>,
    expectedRevision: number,
  ): Promise<void> => {
    const id = record.recordType === "live" ? record.snapshot.ref.id : record.tombstone.ref.id;
    const base = Object.freeze({
      owner: OWNER,
      kind: fixture.kind,
      id,
      expectedRevision,
      value: record,
      codec: STORED_CODEC,
    });
    const fingerprint = computeAtomicCommitFingerprint(base);
    await inner.commit({
      ...base,
      idempotencyKey: `resource-${id}-${expectedRevision}`,
      inputFingerprint: fingerprint,
    });
  };
  for (const snapshot of input.snapshots) {
    const index = Number(snapshot.ref.id.slice("resource-".length));
    for (let revision = 1; revision <= snapshot.ref.revision; revision += 1) {
      const value = revision === snapshot.ref.revision
        ? snapshot
        : makeSnapshot(index, revision, snapshot.state, snapshot.value.label);
      await commitRecord(createLiveAdminStoredRecord(value), revision - 1);
    }
  }
  const store: AtomicStorePort = Object.freeze({
    async get<T extends CanonicalStoreData>(getInput: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      if (getInput.kind === "frozen-resource-bundle") calls.bundleGet += 1;
      else calls.resourceGet += 1;
      return inner.get(getInput);
    },
    list<T extends CanonicalStoreData>(listInput: StoreList<T>) {
      return inner.list(listInput);
    },
    async commit<T extends CanonicalStoreData>(commitInput: StoreCommit<T>): Promise<StoreCommitReceipt> {
      if (commitInput.kind !== "frozen-resource-bundle") return inner.commit(commitInput);
      calls.bundleCommit += 1;
      const captured = commitInput as unknown as BundleCommit;
      capturedBundleCommits.push(captured);
      return input.commitHook ? input.commitHook(captured, inner) : inner.commit(commitInput);
    },
  });
  const rawRegistry = input.registry ?? createExecutableAttachmentRegistry<Kind, Callback>({
    runtimeInstanceId: "runtime-freeze-fixture",
  });
  const registry: ExecutableAttachmentRegistry<Kind, Callback> = Object.freeze({
    attach: rawRegistry.attach,
    resolveUseLease(resolveInput: Readonly<{ descriptor: ExecutableAttachmentDescriptor<Kind> }>) {
      calls.registryResolve += 1;
      return rawRegistry.resolveUseLease(resolveInput);
    },
    detach: rawRegistry.detach,
  });
  const binding: AdminFrozenAttachmentBinding<Kind, Definition> = input.binding ?? Object.freeze({
    bindingVersion: "synthetic-binding-v1",
    descriptorFor(snapshot: Readonly<AdminSnapshot<Kind, Definition>>) {
      calls.descriptorFor += 1;
      return descriptorFor(snapshot);
    },
  });
  const clock = Object.freeze({
    now() {
      calls.clockNow += 1;
      return Object.freeze({ ...input.clock });
    },
  });
  const service = createAdminFreezeService<Kind, Definition, Callback>({
    owner: OWNER,
    resourceKind: fixture.kind,
    deletePolicy: input.deletePolicy ?? "preserve_frozen_snapshot",
    store,
    clock,
    storedRecordCodec: STORED_CODEC,
    ...(input.attachment ? { attachment: Object.freeze({ binding, registry }) } : {}),
  });
  return Object.freeze({
    store,
    inner,
    service,
    registry,
    calls,
    capturedBundleCommits,
    seed: async (record: AdminStoredRecord<Kind, Definition>, expectedRevision = 0) => commitRecord(record, expectedRevision),
    replace: commitRecord,
  });
}

function expectCallCounts(harness: Harness, expected: FreezeCallCountsV1): void {
  expect(harness.calls.bundleGet).toBe(expected.bundleFirstGet + expected.winnerGet);
  expect(harness.calls.resourceGet).toBe(expected.resourceGet);
  expect(harness.calls.descriptorFor).toBe(expected.descriptorFor);
  expect(harness.calls.clockNow).toBe(expected.clockNow);
  expect(harness.calls.bundleCommit).toBe(expected.bundleCommit);
  expect(harness.capturedBundleCommits.length).toBe(expected.commitFingerprint);
}

async function expectCode<T>(promise: Promise<T>, code: string): Promise<void> {
  try {
    await promise;
    throw new Error(`expected ${code}`);
  } catch (error) {
    const descriptor = typeof error === "object" && error !== null
      ? Object.getOwnPropertyDescriptor(error, "code")
      : undefined;
    expect(descriptor && "value" in descriptor ? descriptor.value : undefined).toBe(code);
  }
}

function makeTombstone(
  previous: AdminSnapshot<Kind, Definition>,
  policy: DeletePolicy,
): AdminStoredRecord<Kind, Definition> {
  const commandFingerprint = sha256Digest(utf8(`delete:${previous.ref.id}:${policy}`));
  const tombstone = createAdminTombstone({
    previous,
    policy,
    guard: Object.freeze({
      targetRef: previous.ref,
      guardRevision: 1,
      referenceCount: 0,
      referenceSetDigest: sha256Digest(utf8(`references:${previous.ref.id}`)),
    }),
    commandFingerprint,
    mutationReceiptRef: Object.freeze({
      kind: "admin-mutation-receipt" as const,
      id: sha256Digest(utf8(`receipt:${previous.ref.id}:${policy}`)),
      revision: 2,
    }),
  });
  return createTombstoneAdminStoredRecord(tombstone);
}

function readBundleCommit(harness: Harness): BundleCommit {
  const value = harness.capturedBundleCommits[0];
  if (!value) throw new Error("missing commit");
  return value;
}

function expectAttemptLiteral(commit: BundleCommit, attempt: Extract<FreezeStoreAttemptV1, { phase: "candidate" }>): void {
  const value = commit.value as AdminFrozenBundleRecord<Kind, Definition>;
  const bytes = commit.codec.encode(value);
  expect(value.receipt.commandFingerprint).toBe(attempt.expectedCommandFingerprint);
  expect(value.receipt.receiptDigest).toBe(attempt.expectedReceiptDigest);
  expect(sha256Digest(bytes)).toBe(attempt.expectedBundleValueDigest);
  expect(commit.inputFingerprint).toBe(attempt.expectedCommitFingerprint);
}

describe("WO-ITEM-06-005 freeze service", () => {
  it("CASE-01 freezes 1/64 resources with literal canonical bundle and dual fingerprints", async () => {
    for (let caseIndex = 0; caseIndex < fixture.bundleCases.length; caseIndex += 1) {
      const current = fixture.bundleCases[caseIndex];
      if (!current) throw new Error("fixture");
      const snapshots = current.resourceRevisions.map((revision, index) => makeSnapshot(index + 1, revision));
      expect(snapshots.map((snapshot) => snapshot.fingerprint)).toEqual(current.expectedFingerprints);
      const harness = await makeHarness({
        snapshots,
        clock: fixtureClock(caseIndex),
        attachment: current.attachment === "exact",
      });
      const receipt = await harness.service.freeze(freezeInputFor(caseIndex));
      const commit = readBundleCommit(harness);
      const bundleBytes = commit.codec.encode(commit.value as AdminFrozenBundleRecord<Kind, Definition>);
      expect(receipt.bundleRef.id).toBe(current.expectedFreezeKey);
      expect(receipt.commandFingerprint).toBe(current.expectedCommandFingerprint);
      expect(receipt.receiptDigest).toBe(current.expectedReceiptDigest);
      expect(receipt.resources.map((entry) => entry.snapshot.ref.id)).toEqual(
        snapshots.map((snapshot) => snapshot.ref.id).sort(),
      );
      expect(toHex(bundleBytes)).toBe(current.expectedBundleHex);
      expect(sha256Digest(bundleBytes)).toBe(current.expectedBundleValueDigest);
      expect(commit.inputFingerprint).toBe(current.expectedCommitFingerprint);
      expect(Object.hasOwn(commit.value as object, "commitFingerprint")).toBe(false);
      expect(Object.hasOwn(receipt as object, "inputFingerprint")).toBe(false);
      expectCallCounts(harness, current.expectedFirstCalls);
    }
  });

  it("CASE-02 rejects non-closed inputs, bad scope/digest/key and duplicates before I/O", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({ snapshots: [snapshot], clock: fixtureClock(0) });
    const good = freezeInputFor(0) as Readonly<Record<string, unknown>>;
    const badInputs: unknown[] = [
      { ...good, extra: true },
      { ...good, capabilityContextDigest: "sha256:ABC" },
      { ...good, idempotencyKey: "bad key" },
      { ...good, sessionRef: undefined },
      { ...good, resources: [good.resources, good.resources] },
      Object.assign(Object.create({ inherited: true }), good),
      Object.defineProperty({ ...good }, "idempotencyKey", { enumerable: true, get: () => "freeze-one" }),
    ];
    for (const bad of badInputs) {
      await expectCode(harness.service.freeze(bad as FreezeExactInput<Kind>), "ADMIN_INPUT_INVALID");
    }
    const duplicated = Object.freeze({
      ...good,
      resources: Object.freeze([
        Object.freeze({ ref: snapshot.ref, expectedFingerprint: snapshot.fingerprint }),
        Object.freeze({ ref: snapshot.ref, expectedFingerprint: snapshot.fingerprint }),
      ]),
    });
    await expectCode(harness.service.freeze(duplicated as FreezeExactInput<Kind>), "ADMIN_INPUT_INVALID");
    expect(harness.calls).toMatchObject({ bundleGet: 0, resourceGet: 0, bundleCommit: 0, clockNow: 0, descriptorFor: 0 });
  });

  it("CASE-03 returns the unique first-pass stale/tombstone/fingerprint/disabled errors", async () => {
    const active = makeSnapshot(1);
    const staleHarness = await makeHarness({ snapshots: [makeSnapshot(1, 2)], clock: fixtureClock(0) });
    await expectCode(staleHarness.service.freeze(freezeInputFor(0)), "REF_STALE");

    const tombstoneHarness = await makeHarness({ snapshots: [active], clock: fixtureClock(0) });
    await tombstoneHarness.replace(makeTombstone(active, "preserve_frozen_snapshot"), 1);
    await expectCode(tombstoneHarness.service.freeze(freezeInputFor(0)), "RESOURCE_TOMBSTONED");

    const fingerprintHarness = await makeHarness({ snapshots: [active], clock: fixtureClock(0) });
    const wrong = Object.freeze({
      ...freezeInputFor(0),
      resources: Object.freeze([Object.freeze({
        ref: active.ref,
        expectedFingerprint: sha256Digest(utf8("wrong")),
      })]),
    });
    await expectCode(fingerprintHarness.service.freeze(wrong), "FINGERPRINT_MISMATCH");

    const disabledHarness = await makeHarness({ snapshots: [makeSnapshot(1, 1, "disabled")], clock: fixtureClock(0) });
    const disabledInput = Object.freeze({
      ...freezeInputFor(0),
      resources: Object.freeze([Object.freeze({
        ref: snapshotRef(1),
        expectedFingerprint: makeSnapshot(1, 1, "disabled").fingerprint,
      })]),
    });
    await expectCode(disabledHarness.service.freeze(disabledInput), "RESOURCE_DISABLED");
    for (const item of [staleHarness, tombstoneHarness, fingerprintHarness, disabledHarness]) {
      expect(item.calls.clockNow).toBe(0);
      expect(item.calls.bundleCommit).toBe(0);
    }
  });

  it("CASE-04 proves the two-pass overlap and maps pass-B ref/digest drift to REF_STALE without a third pass", async () => {
    const snapshot = makeSnapshot(1);
    const inner = createAtomicStoreKernel({ cursorEpoch: sha256Digest(utf8("two-pass")) });
    const seedBase = Object.freeze({ owner: OWNER, kind: fixture.kind, id: snapshot.ref.id, expectedRevision: 0,
      value: createLiveAdminStoredRecord(snapshot), codec: STORED_CODEC });
    await inner.commit({ ...seedBase, idempotencyKey: "seed-two-pass", inputFingerprint: computeAtomicCommitFingerprint(seedBase) });
    let resourceReads = 0;
    let clockCalls = 0;
    let commits = 0;
    const store: AtomicStorePort = Object.freeze({
      async get<T extends CanonicalStoreData>(getInput: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
        if (getInput.kind === fixture.kind) {
          resourceReads += 1;
          if (resourceReads === 2) {
            const newer = createLiveAdminStoredRecord(makeSnapshot(1, 2));
            const base = Object.freeze({ owner: OWNER, kind: fixture.kind, id: snapshot.ref.id,
              expectedRevision: 1, value: newer, codec: STORED_CODEC });
            await inner.commit({ ...base, idempotencyKey: "update-two-pass", inputFingerprint: computeAtomicCommitFingerprint(base) });
          }
        }
        return inner.get(getInput);
      },
      list: inner.list,
      commit<T extends CanonicalStoreData>(commitInput: StoreCommit<T>): Promise<StoreCommitReceipt> {
        commits += 1;
        return inner.commit(commitInput);
      },
    });
    const service = createAdminFreezeService({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store, clock: Object.freeze({ now() { clockCalls += 1; return fixtureClock(0); } }),
      storedRecordCodec: STORED_CODEC,
    });
    await expectCode(service.freeze(freezeInputFor(0)), "REF_STALE");
    expect(resourceReads).toBe(2);
    expect(clockCalls).toBe(0);
    expect(commits).toBe(0);
  });

  it("CASE-05 freezes only deterministic full descriptors and never resolves callbacks during freeze", async () => {
    const snapshot = makeSnapshot(1);
    let alternating = false;
    const nondeterministic = Object.freeze({
      bindingVersion: "synthetic-binding-v1",
      descriptorFor(current: Readonly<AdminSnapshot<Kind, Definition>>) {
        alternating = !alternating;
        return alternating ? descriptorFor(current) : null;
      },
    });
    const invalidHarness = await makeHarness({
      snapshots: [snapshot], clock: fixtureClock(1), attachment: true, binding: nondeterministic,
    });
    await expectCode(invalidHarness.service.freeze(freezeInputFor(1)), "CONTRACT_MISMATCH");
    expect(invalidHarness.calls.registryResolve).toBe(0);
    expect(invalidHarness.calls.clockNow).toBe(0);

    const harness = await makeHarness({ snapshots: [snapshot], clock: fixtureClock(1), attachment: true });
    const receipt = await harness.service.freeze(freezeInputFor(1));
    expect(receipt.resources[0]?.attachment?.descriptor).toEqual(descriptorFor(snapshot));
    expect(harness.calls.descriptorFor).toBe(2);
    expect(harness.calls.registryResolve).toBe(0);
  });

  it("CASE-06 performs bundle-first same/different/A-B-A replay and read-only recovery", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({ snapshots: [snapshot], clock: fixtureClock(0) });
    const inputA = freezeInputFor(0);
    const first = await harness.service.freeze(inputA);
    const before = { ...harness.calls };
    const replay = await harness.service.freeze(inputA);
    expect(replay).toEqual(first);
    expect(harness.calls.bundleGet - before.bundleGet).toBe(1);
    expect(harness.calls.resourceGet - before.resourceGet).toBe(0);
    expect(harness.calls.clockNow - before.clockNow).toBe(0);
    expect(harness.calls.bundleCommit - before.bundleCommit).toBe(0);

    const inputB = Object.freeze({ ...inputA, idempotencyKey: "freeze-b" });
    const second = await harness.service.freeze(inputB);
    expect(second.bundleRef.id).not.toBe(first.bundleRef.id);
    const again = await harness.service.freeze(inputA);
    expect(again).toEqual(first);

    const beforeRead = { ...harness.calls };
    const recovered = await harness.service.readBundle({
      bundleRef: first.bundleRef,
      expectedReceiptDigest: first.receiptDigest,
      sessionRef: SESSION_REF,
      capabilityContextDigest: CONTEXT,
    });
    expect(recovered).toEqual(first);
    expect(harness.calls.bundleGet - beforeRead.bundleGet).toBe(1);
    expect(harness.calls.resourceGet - beforeRead.resourceGet).toBe(0);
    expect(harness.calls.clockNow - beforeRead.clockNow).toBe(0);

    await expectCode(harness.service.readBundle({
      bundleRef: first.bundleRef,
      expectedReceiptDigest: sha256Digest(utf8("wrong-before-scope")),
      sessionRef: Object.freeze({ kind: "session", id: "other-session", revision: 1 }),
      capabilityContextDigest: OTHER_CONTEXT,
    }), "RESOLUTION_DENIED");
    await expectCode(harness.service.readBundle({
      bundleRef: first.bundleRef,
      expectedReceiptDigest: sha256Digest(utf8("wrong-after-scope")),
      sessionRef: SESSION_REF,
      capabilityContextDigest: CONTEXT,
    }), "FINGERPRINT_MISMATCH");

    const conflict = Object.freeze({ ...inputA, capabilityContextDigest: OTHER_CONTEXT });
    await expectCode(harness.service.freeze(conflict), "IDEMPOTENCY_CONFLICT");
  });

  it("CASE-07 resolves Store same-command races by winner, different commands by conflict, and response loss only on explicit retry", async () => {
    const snapshot = makeSnapshot(1);
    const sameCase = fixture.storeCases.find((current) => current.scenario === "same-command-different-bundle");
    const sameA = sameCase?.attempts[0];
    const sameB = sameCase?.attempts[1];
    if (!sameA || sameA.phase !== "candidate" || !sameB || sameB.phase !== "candidate") throw new Error("fixture");
    const raceInput = Object.freeze({ ...freezeInputFor(0), idempotencyKey: "freeze-race-same" });
    const sameWinnerHarness = await makeHarness({
      snapshots: [snapshot],
      clock: Object.freeze({ wallTimeMs: 1_700_000_001_000, monotonicMs: 2_000, clockFingerprint: "clock-race-same-a" }),
    });
    const sameWinner = await sameWinnerHarness.service.freeze(raceInput);
    const sameWinnerCommit = readBundleCommit(sameWinnerHarness);
    expectAttemptLiteral(sameWinnerCommit, sameA);
    expectCallCounts(sameWinnerHarness, sameA.expectedCalls);
    const sameLoserHarness = await makeHarness({
      snapshots: [snapshot],
      clock: Object.freeze({ wallTimeMs: 1_700_000_001_100, monotonicMs: 2_100, clockFingerprint: "clock-race-same-b" }),
      async commitHook(_commit, inner) {
        await inner.commit(sameWinnerCommit);
        throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      },
    });
    const sameLoserResult = await sameLoserHarness.service.freeze(raceInput);
    expectAttemptLiteral(readBundleCommit(sameLoserHarness), sameB);
    expect(sameLoserResult).toEqual(sameWinner);
    expect(sameA.expectedCommandFingerprint).toBe(sameB.expectedCommandFingerprint);
    expect(sameA.expectedBundleValueDigest).not.toBe(sameB.expectedBundleValueDigest);
    expect(sameA.expectedCommitFingerprint).not.toBe(sameB.expectedCommitFingerprint);
    expectCallCounts(sameLoserHarness, sameB.expectedCalls);

    const differentCase = fixture.storeCases.find((current) => current.scenario === "different-command-same-key");
    const differentA = differentCase?.attempts[0];
    const differentB = differentCase?.attempts[1];
    if (!differentA || differentA.phase !== "candidate" || !differentB || differentB.phase !== "candidate") {
      throw new Error("fixture");
    }
    const sharedKey = "freeze-race-different";
    const differentInputA = Object.freeze({ ...freezeInputFor(0), idempotencyKey: sharedKey });
    const differentInputB = Object.freeze({
      ...differentInputA,
      operationRef: OPERATION_REF,
    });
    const differentWinnerHarness = await makeHarness({
      snapshots: [snapshot],
      clock: Object.freeze({ wallTimeMs: 1_700_000_001_200, monotonicMs: 2_200, clockFingerprint: "clock-race-different-a" }),
    });
    await differentWinnerHarness.service.freeze(differentInputA);
    const differentWinnerCommit = readBundleCommit(differentWinnerHarness);
    expectAttemptLiteral(differentWinnerCommit, differentA);
    const differentLoserHarness = await makeHarness({
      snapshots: [snapshot],
      clock: Object.freeze({ wallTimeMs: 1_700_000_001_300, monotonicMs: 2_300, clockFingerprint: "clock-race-different-b" }),
      async commitHook(_commit, inner) {
        await inner.commit(differentWinnerCommit);
        throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      },
    });
    await expectCode(differentLoserHarness.service.freeze(differentInputB), "IDEMPOTENCY_CONFLICT");
    expectAttemptLiteral(readBundleCommit(differentLoserHarness), differentB);
    expect(differentA.expectedCommandFingerprint).not.toBe(differentB.expectedCommandFingerprint);
    expectCallCounts(differentLoserHarness, differentB.expectedCalls);

    let lost = true;
    const lossCase = fixture.storeCases.find((current) => current.scenario === "after-commit-response-loss");
    const lossAttempt = lossCase?.attempts[0];
    const retryAttempt = lossCase?.attempts[1];
    if (!lossAttempt || lossAttempt.phase !== "candidate" || !retryAttempt || retryAttempt.phase !== "explicit-retry") {
      throw new Error("fixture");
    }
    const lossHarness = await makeHarness({
      snapshots: [snapshot], clock: Object.freeze({ wallTimeMs: 1_700_000_001_400, monotonicMs: 2_400, clockFingerprint: "clock-response-loss" }),
      async commitHook(commit, inner) {
        if (lost) {
          lost = false;
          await inner.commit(commit);
          throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
        }
        return inner.commit(commit);
      },
    });
    const lossInput = Object.freeze({ ...freezeInputFor(0), idempotencyKey: "freeze-response-loss" });
    await expectCode(lossHarness.service.freeze(lossInput), "HOST_TRANSPORT_UNAVAILABLE");
    expectAttemptLiteral(readBundleCommit(lossHarness), lossAttempt);
    expectCallCounts(lossHarness, lossAttempt.expectedCalls);
    const beforeRetry = { ...lossHarness.calls };
    const retry = await lossHarness.service.freeze(lossInput);
    expect(retry.bundleRef.id).toBe(lossHarness.capturedBundleCommits[0]?.id);
    expect(lossHarness.calls.bundleGet - beforeRetry.bundleGet).toBe(retryAttempt.expectedCalls.bundleFirstGet);
    expect(lossHarness.calls.resourceGet - beforeRetry.resourceGet).toBe(retryAttempt.expectedCalls.resourceGet);
    expect(lossHarness.calls.clockNow - beforeRetry.clockNow).toBe(retryAttempt.expectedCalls.clockNow);
    expect(lossHarness.calls.bundleCommit - beforeRetry.bundleCommit).toBe(retryAttempt.expectedCalls.bundleCommit);
  });

  it("CASE-08 returns the old frozen snapshot for live-same and live-newer current observations", async () => {
    for (const newer of [false, true]) {
      const frozen = makeSnapshot(1);
      const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
      const receipt = await harness.service.freeze(freezeInputFor(0));
      if (newer) await harness.replace(createLiveAdminStoredRecord(makeSnapshot(1, 2)), 1);
      const lease = await harness.service.resolveForUse({
        bundleRef: receipt.bundleRef,
        expectedReceiptDigest: receipt.receiptDigest,
        sessionRef: SESSION_REF,
        resourceRef: frozen.ref,
        capabilityContextDigest: CONTEXT,
      });
      expect(lease.snapshot.ref.revision).toBe(1);
      expect(lease.snapshot.fingerprint).toBe(frozen.fingerprint);
      expect(lease.observedRecord.ref.revision).toBe(newer ? 2 : 1);
      const expected = fixture.useCases.find((current) => current.current === (newer ? "live-newer" : "live-same"));
      expect(lease.useDigest).toBe(expected?.expectedUseDigest);
    }
    const frozen = makeSnapshot(1);
    const disabledHarness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const receipt = await disabledHarness.service.freeze(freezeInputFor(0));
    await disabledHarness.replace(createLiveAdminStoredRecord(makeSnapshot(1, 2, "disabled")), 1);
    await expectCode(disabledHarness.service.resolveForUse({
      bundleRef: receipt.bundleRef,
      expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF,
      resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    }), "RESOURCE_DISABLED");
  });

  it("CASE-09 enforces preserve/revoke/deny tombstone policy exactly", async () => {
    const matrix = [
      ["preserve_frozen_snapshot", "READY"],
      ["revoke_on_next_use", "RESOURCE_REVOKED"],
      ["deny_while_referenced", "RESOLUTION_DENIED"],
    ] as const;
    for (const [policy, expected] of matrix) {
      const frozen = makeSnapshot(1);
      const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0), deletePolicy: policy });
      const receipt = await harness.service.freeze(freezeInputFor(0));
      await harness.replace(makeTombstone(frozen, policy), 1);
      const use = harness.service.resolveForUse({
        bundleRef: receipt.bundleRef,
        expectedReceiptDigest: receipt.receiptDigest,
        sessionRef: SESSION_REF,
        resourceRef: frozen.ref,
        capabilityContextDigest: CONTEXT,
      });
      if (expected === "READY") {
        const lease = await use;
        expect(lease.observedRecord.recordType).toBe("tombstone");
      } else {
        await expectCode(use, expected);
      }
    }
  });

  it("CASE-10 denies a capability mismatch before reading the current resource and makes no Policy claim", async () => {
    const frozen = makeSnapshot(1);
    const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const receipt = await harness.service.freeze(freezeInputFor(0));
    const before = harness.calls.resourceGet;
    await expectCode(harness.service.resolveForUse({
      bundleRef: receipt.bundleRef,
      expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF,
      resourceRef: frozen.ref,
      capabilityContextDigest: OTHER_CONTEXT,
    }), "RESOLUTION_DENIED");
    expect(harness.calls.resourceGet).toBe(before);
    expect(harness.calls.registryResolve).toBe(0);
  });

  it("CASE-11 handles attachment attached/missing/mismatch/restart while callback remains opaque", async () => {
    const frozen = makeSnapshot(1);
    const callback: Callback = (value) => `callback:${value}`;
    const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(1), attachment: true });
    const descriptor = descriptorFor(frozen);
    harness.registry.attach({ descriptor, callback });
    const receipt = await harness.service.freeze(freezeInputFor(1));
    const ready = await harness.service.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, operationRef: OPERATION_REF, resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    });
    expect(ready.attachment?.callback).toBe(callback);
    expect(ready.useDigest).toBe(
      fixture.useCases.find((current) => current.caseId === "USE-08-attachment-attached")?.expectedUseDigest,
    );
    expect(JSON.stringify(receipt)).not.toContain("callback:");

    const emptyRegistry = createExecutableAttachmentRegistry<Kind, Callback>({ runtimeInstanceId: "runtime-freeze-restart" });
    const restart = await makeHarness({
      snapshots: [], clock: fixtureClock(1), attachment: true, registry: emptyRegistry,
    });
    const restartService = createAdminFreezeService<Kind, Definition, Callback>({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: harness.store, clock: Object.freeze({ now: () => fixtureClock(1) }), storedRecordCodec: STORED_CODEC,
      attachment: Object.freeze({
        binding: Object.freeze({ bindingVersion: "synthetic-binding-v1", descriptorFor }),
        registry: emptyRegistry,
      }),
    });
    await expectCode(restartService.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, operationRef: OPERATION_REF, resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    }), "ATTACHMENT_MISSING");
    expect(restart.calls.registryResolve).toBe(0);

    const mismatchRegistry = createExecutableAttachmentRegistry<Kind, Callback>({
      runtimeInstanceId: "runtime-freeze-mismatch",
    });
    mismatchRegistry.attach({
      descriptor: Object.freeze({
        ...descriptor,
        version: "2",
        fingerprint: sha256Digest(utf8("mismatched-attachment")),
      }),
      callback,
    });
    const mismatchService = createAdminFreezeService<Kind, Definition, Callback>({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: harness.store, clock: Object.freeze({ now: () => fixtureClock(1) }), storedRecordCodec: STORED_CODEC,
      attachment: Object.freeze({
        binding: Object.freeze({ bindingVersion: "synthetic-binding-v1", descriptorFor }),
        registry: mismatchRegistry,
      }),
    });
    await expectCode(mismatchService.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, operationRef: OPERATION_REF, resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    }), "ATTACHMENT_MISMATCH");
  });

  it("CASE-12 exposes only freeze/use versus mutation linearization outcomes", async () => {
    const races = fixture.raceCases.filter((current) => current.race !== "attachment-detach-vs-use");
    expect(races).toHaveLength(8);
    const frozen = makeSnapshot(1);
    const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const receipt = await harness.service.freeze(freezeInputFor(0));
    const issued = await harness.service.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, resourceRef: frozen.ref, capabilityContextDigest: CONTEXT,
    });
    await harness.replace(createLiveAdminStoredRecord(makeSnapshot(1, 2)), 1);
    expect(issued.snapshot.ref.revision).toBe(1);
    const after = await harness.service.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, resourceRef: frozen.ref, capabilityContextDigest: CONTEXT,
    });
    expect(after.snapshot.ref.revision).toBe(1);
    expect(after.observedRecord.ref.revision).toBe(2);
  });

  it("CASE-13 keeps an issued attachment lease valid while detach wins only for a later use", async () => {
    const frozen = makeSnapshot(1);
    const callback: Callback = (value) => value;
    const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(1), attachment: true });
    const descriptor = descriptorFor(frozen);
    const attachmentReceipt = harness.registry.attach({ descriptor, callback });
    const receipt = await harness.service.freeze(freezeInputFor(1));
    const issued = await harness.service.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, operationRef: OPERATION_REF, resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    });
    harness.registry.detach({ descriptor, expectedAttachmentReceiptDigest: attachmentReceipt.receiptDigest });
    expect(issued.attachment?.callback).toBe(callback);
    await expectCode(harness.service.resolveForUse({
      bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest,
      sessionRef: SESSION_REF, operationRef: OPERATION_REF, resourceRef: frozen.ref,
      capabilityContextDigest: CONTEXT,
    }), "ATTACHMENT_MISSING");
  });

  it("CASE-14 round-trips the private codec, fails cross-links/size, detaches bytes and keeps the fingerprint DAG acyclic", async () => {
    const frozen = makeSnapshot(1);
    const harness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const receipt = await harness.service.freeze(freezeInputFor(0));
    const commit = readBundleCommit(harness);
    const bytes = commit.codec.encode(commit.value as AdminFrozenBundleRecord<Kind, Definition>);
    const decoded = commit.codec.decode(bytes);
    expect(commit.codec.encode(decoded)).toEqual(bytes);
    bytes.fill(0);
    expect(commit.codec.encode(decoded)[0]).not.toBe(0);
    expect(Object.isFrozen(decoded)).toBe(true);
    expect(Object.isFrozen(decoded.receipt.resources[0]?.snapshot.value)).toBe(true);
    expect(JSON.stringify(decoded)).not.toContain(commit.inputFingerprint);
    expect(decoded.receipt.receiptDigest).toBe(receipt.receiptDigest);
    const corrupt = new Uint8Array(commit.codec.encode(decoded));
    corrupt[corrupt.length - 1] = (corrupt[corrupt.length - 1] ?? 0) ^ 1;
    expect(() => commit.codec.decode(corrupt)).toThrow();

    const largeDefinitionCodec = Object.freeze({ ...definitionCodec, maxCanonicalBytes: 32_768 });
    const largeSnapshots = Array.from({ length: 64 }, (_, offset) => {
      const index = offset + 1;
      const createdAtMs = 1_699_999_900_000 + index;
      return createImmutableAdminSnapshot({
        ref: snapshotRef(index),
        owner: OWNER,
        state: "active" as const,
        definition: canonicalizeAdminDefinition(
          { label: `${String(index).padStart(3, "0")}:${"x".repeat(18_000)}` },
          largeDefinitionCodec,
        ),
        createdAtMs,
        updatedAtMs: createdAtMs,
      });
    });
    const oversizedHarness = await makeHarness({ snapshots: largeSnapshots, clock: fixtureClock(2) });
    await expectCode(oversizedHarness.service.freeze(Object.freeze({
      sessionRef: SESSION_REF,
      operationRef: OPERATION_REF,
      resources: Object.freeze(largeSnapshots.map((snapshot) => Object.freeze({
        ref: snapshot.ref,
        expectedFingerprint: snapshot.fingerprint,
      }))),
      capabilityContextDigest: CONTEXT,
      idempotencyKey: "freeze-oversized",
    })), "CONTRACT_MISMATCH");
    expect(oversizedHarness.calls.clockNow).toBe(1);
    expect(oversizedHarness.calls.bundleCommit).toBe(0);
    expect(oversizedHarness.capturedBundleCommits).toHaveLength(0);
  });

  it("CASE-15 safely normalizes hostile Store/Clock/codec/binder faults and rejects receipt mismatches without partial facts", async () => {
    const frozen = makeSnapshot(1);
    let storeCalls = 0;
    const unavailableStore: AtomicStorePort = Object.freeze({
      get() { storeCalls += 1; throw { code: "fake", privateBody: "do-not-project" }; },
      list() { throw new Error("unused"); },
      commit() { throw new Error("unused"); },
    });
    const service = createAdminFreezeService({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: unavailableStore, clock: Object.freeze({ now: () => fixtureClock(0) }), storedRecordCodec: STORED_CODEC,
    });
    await expectCode(service.freeze(freezeInputFor(0)), "STORAGE_UNAVAILABLE");
    expect(storeCalls).toBe(1);

    const clockHarness = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const unsafe = createAdminFreezeService({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: clockHarness.store, clock: Object.freeze({ now() { throw { code: "fake" }; } }), storedRecordCodec: STORED_CODEC,
    });
    await expectCode(unsafe.freeze(freezeInputFor(0)), "CLOCK_UNSAFE");
    expect(clockHarness.calls.bundleCommit).toBe(0);

    const valid = await makeHarness({ snapshots: [frozen], clock: fixtureClock(0) });
    const receipt = await valid.service.freeze(freezeInputFor(0));
    await expectCode(valid.service.readBundle({
      bundleRef: receipt.bundleRef,
      expectedReceiptDigest: sha256Digest(utf8("wrong-receipt")),
      sessionRef: SESSION_REF,
      capabilityContextDigest: CONTEXT,
    }), "FINGERPRINT_MISMATCH");
  });

  it("CASE-16 source uses the accepted helper and contains no second owner/latest/Map/multi-row/dispatch/Policy implementation", () => {
    const source = readFileSync(fileURLToPath(new URL(
      "../../src/admin/core/application/freeze-service.ts",
      import.meta.url,
    )), "utf8");
    expect(source).toContain('from "../../../kernel/store.js"');
    expect(source.match(/computeAtomicCommitFingerprint\(/g)).toHaveLength(1);
    expect(source).not.toMatch(/createAtomicStoreKernel|class\s+.*Store|new\s+Map|latest(?:Ref|Snapshot|Lookup)|multi[-Rr]ow|dispatchFence|policyEvaluator/);
    expect(source).not.toMatch(/Date\.now|Math\.random|node:crypto|callback\s*\(/);
    expect(fixture.invalidCases).toHaveLength(14);
    expect(Object.keys(fixture)).toEqual([
      "schemaVersion", "kind", "bundleCases", "storeCases", "useCases", "raceCases", "invalidCases",
    ]);
    const countKeys = [
      "bundleFirstGet", "resourceGet", "descriptorFor", "clockNow",
      "commitFingerprint", "bundleCommit", "winnerGet",
    ];
    for (const bundleCase of fixture.bundleCases) {
      expect(Object.keys(bundleCase)).toEqual([
        "caseId", "scope", "resourceRevisions", "expectedFingerprints",
        "capabilityContextDigest", "attachment", "expectedFreezeKey",
        "expectedCommandFingerprint", "expectedReceiptDigest", "expectedBundleValueDigest",
        "expectedCommitFingerprint", "expectedBundleHex", "expectedFirstCalls",
        "expectedExistingReplayCalls",
      ]);
      expect(Object.keys(bundleCase.expectedFirstCalls)).toEqual(countKeys);
      expect(Object.keys(bundleCase.expectedExistingReplayCalls)).toEqual(countKeys);
      expect(bundleCase.expectedBundleHex).toMatch(/^[0-9a-f]+$/);
    }
    for (const storeCase of fixture.storeCases) {
      expect(Object.keys(storeCase)).toEqual(["caseId", "scenario", "attempts"]);
      for (const attempt of storeCase.attempts) {
        if (attempt.phase === "candidate") {
          expect(Object.keys(attempt)).toEqual([
            "phase", "candidateId", "expectedCommandFingerprint", "expectedReceiptDigest",
            "expectedBundleValueDigest", "expectedCommitFingerprint", "expectedStoreResult",
            "expectedServiceResult", "expectedCalls",
          ]);
        } else {
          expect(Object.keys(attempt)).toEqual([
            "phase", "expectedStoreResult", "expectedServiceResult", "expectedCalls",
          ]);
        }
        expect(Object.keys(attempt.expectedCalls)).toEqual(countKeys);
      }
    }
    for (const useCase of fixture.useCases) {
      expect(Object.keys(useCase)).toEqual(useCase.expectedUseDigest === undefined
        ? ["caseId", "current", "capability", "attachment", "expected"]
        : ["caseId", "current", "capability", "attachment", "expected", "expectedUseDigest"]);
    }
    for (const raceCase of fixture.raceCases) {
      expect(Object.keys(raceCase)).toEqual([
        "caseId", "race", "winner", "expectedFreeze", "expectedUse",
      ]);
    }
    for (const invalidCase of fixture.invalidCases) {
      expect(Object.keys(invalidCase)).toEqual(["caseId", "variant", "expectedCode"]);
    }
    const fixtureText = readFileSync(fileURLToPath(new URL(
      "../fixtures/item-06/freeze-races-v1.json",
      import.meta.url,
    )), "utf8");
    expect(fixtureText).not.toMatch(/TODO|placeholder|generatedAt|updateMode|\/Users\/|file:\/\/|privateKey|secret|prompt/);
    expect(deriveOwnerNamespaceDigest(OWNER)).toMatch(DIGEST_PATTERN_FOR_TEST);
  });
});

interface CommandKeyFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-06-018";
  readonly kind: Kind;
  readonly ownerNamespaceDigest: AdminFreezeDigest;
  readonly sessionId: string;
  readonly operationId: string;
  readonly presentKey: string;
  readonly presentFreezeKey: AdminFreezeDigest;
  readonly absentKey: string;
  readonly absentFreezeKey: AdminFreezeDigest;
  readonly sessionOnlyKey: string;
  readonly sessionOnlyFreezeKey: AdminFreezeDigest;
  readonly foreignSessionId: string;
  readonly foreignOperationId: string;
  readonly historicalOperationRevision: 1;
  readonly currentOperationRevision: 2;
  readonly notes: Readonly<{
    readonly consumerEquality: string;
    readonly capabilityDigest: string;
  }>;
}

const commandKeyFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL("../fixtures/item-06/freeze-command-key-read-v1.json", import.meta.url)),
  "utf8",
)) as CommandKeyFixtureV1;

function commandKeyInput(overrides: Readonly<Record<string, unknown>> = {}) {
  return Object.freeze({
    sessionRef: SESSION_REF,
    operationId: commandKeyFixture.operationId,
    idempotencyKey: commandKeyFixture.presentKey,
    ...overrides,
  });
}

const _commandKeyTypes: readonly [
  ReadFrozenBundleByCommandKeyInput,
  ReadFrozenBundleByCommandKeyResult<Kind, Definition>,
] | undefined = undefined;
void _commandKeyTypes;

function readPrefixedFrames(source: Uint8Array, prefix: Uint8Array): Uint8Array[] {
  if (source.byteLength < prefix.byteLength || !prefix.every((byte, index) => source[index] === byte)) {
    throw new Error("prefix");
  }
  const frames: Uint8Array[] = [];
  let offset = prefix.byteLength;
  while (offset < source.byteLength) {
    const length = ((source[offset] ?? 0) * 0x1_00_00_00) +
      ((source[offset + 1] ?? 0) << 16) +
      ((source[offset + 2] ?? 0) << 8) +
      (source[offset + 3] ?? 0);
    const start = offset + 4;
    const end = start + length;
    if (end > source.byteLength) throw new Error("frame");
    frames.push(source.subarray(start, end));
    offset = end;
  }
  return frames;
}

function plantCommandFingerprint(
  bundleBytes: Uint8Array,
  from: AdminFreezeDigest,
  to: AdminFreezeDigest,
): Uint8Array {
  const outerPrefix = utf8("prologue-admin-frozen-bundle-record-v1\0");
  const receiptPrefix = utf8("prologue-admin-frozen-bundle-receipt-v1\0");
  const outer = readPrefixedFrames(bundleBytes, outerPrefix);
  const receiptPreimage = outer[5];
  const receiptDigestFrame = outer[6];
  if (!receiptPreimage || !receiptDigestFrame) throw new Error("outer");
  const receiptFrames = readPrefixedFrames(receiptPreimage, receiptPrefix);
  if (DECODER.decode(receiptFrames[1] ?? new Uint8Array()) !== from) throw new Error("command");
  receiptFrames[1] = utf8(to);
  const newPreimage = concatBytes([receiptPrefix, ...receiptFrames.map((part) => frame(part))]);
  outer[5] = newPreimage;
  outer[6] = utf8(sha256Digest(newPreimage));
  return concatBytes([outerPrefix, ...outer.map((part) => frame(part))]);
}

describe("WO-ITEM-06-018 frozen bundle command-key read", () => {
  it("returns present original receipt for same key/historical command and absent for other/missing rows", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    const frozen = await harness.service.freeze(freezeInputFor(1));
    expect(frozen.bundleRef.id).toBe(commandKeyFixture.presentFreezeKey);
    expect(frozen.operationRef?.id).toBe(commandKeyFixture.operationId);
    expect(frozen.operationRef?.revision).toBe(commandKeyFixture.historicalOperationRevision);

    const before = { ...harness.calls };
    const present = await harness.service.readBundleByCommandKey(commandKeyInput());
    expect(present).toEqual(Object.freeze({ kind: "present", receipt: frozen }));
    expect(harness.calls.bundleGet - before.bundleGet).toBe(1);
    expect(harness.calls.resourceGet - before.resourceGet).toBe(0);
    expect(harness.calls.clockNow - before.clockNow).toBe(0);
    expect(harness.calls.bundleCommit - before.bundleCommit).toBe(0);
    expect(harness.calls.descriptorFor - before.descriptorFor).toBe(0);
    expect(harness.calls.registryResolve - before.registryResolve).toBe(0);

    const beforeAbsent = { ...harness.calls };
    const absent = await harness.service.readBundleByCommandKey(commandKeyInput({
      idempotencyKey: commandKeyFixture.absentKey,
    }));
    expect(absent).toEqual(Object.freeze({ kind: "absent" }));
    expect(absent).toHaveProperty("kind", "absent");
    expect(Object.hasOwn(absent, "receipt")).toBe(false);
    expect(harness.calls.bundleGet - beforeAbsent.bundleGet).toBe(1);
    expect(harness.calls.resourceGet - beforeAbsent.resourceGet).toBe(0);
    expect(harness.calls.bundleCommit - beforeAbsent.bundleCommit).toBe(0);
  });

  it("does not take current operation revision or capability digest and still returns original receipt", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    const historicalOperationRef = Object.freeze({
      kind: "operation" as const,
      id: commandKeyFixture.operationId,
      revision: commandKeyFixture.currentOperationRevision,
    });
    const freezeInput = Object.freeze({
      ...freezeInputFor(1),
      operationRef: historicalOperationRef,
    });
    const frozen = await harness.service.freeze(freezeInput);
    expect(frozen.operationRef).toEqual(historicalOperationRef);
    const present = await harness.service.readBundleByCommandKey(commandKeyInput());
    expect(present.kind).toBe("present");
    if (present.kind !== "present") throw new Error("present");
    expect(present.receipt).toEqual(frozen);
    expect(present.receipt.operationRef?.revision).toBe(commandKeyFixture.currentOperationRevision);
    expect(present.receipt.capabilityContextDigest).toBe(frozen.capabilityContextDigest);
    expect(Object.keys(commandKeyInput())).toEqual(["sessionRef", "operationId", "idempotencyKey"]);
  });

  it("conflicts on same-key session/operation ID binding drift and session-only rows", async () => {
    const snapshot = makeSnapshot(1);
    const operationHarness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    await operationHarness.service.freeze(freezeInputFor(1));
    const beforeConflict = { ...operationHarness.calls };
    try {
      await operationHarness.service.readBundleByCommandKey(commandKeyInput({
        sessionRef: Object.freeze({ kind: "session", id: commandKeyFixture.foreignSessionId, revision: 1 }),
      }));
      throw new Error("expected IDEMPOTENCY_CONFLICT");
    } catch (error) {
      const descriptor = typeof error === "object" && error !== null
        ? Object.getOwnPropertyDescriptor(error, "code")
        : undefined;
      expect(descriptor && "value" in descriptor ? descriptor.value : undefined).toBe("IDEMPOTENCY_CONFLICT");
      expect(typeof error === "object" && error !== null && Object.hasOwn(error, "ref")).toBe(false);
      expect(typeof error === "object" && error !== null && Object.hasOwn(error, "currentRevision")).toBe(false);
      expect(JSON.stringify(error)).not.toContain(commandKeyFixture.presentFreezeKey);
      expect(JSON.stringify(error)).not.toContain("commandFingerprint");
    }
    expect(operationHarness.calls.bundleGet - beforeConflict.bundleGet).toBe(1);
    expect(operationHarness.calls.resourceGet - beforeConflict.resourceGet).toBe(0);
    expect(operationHarness.calls.bundleCommit - beforeConflict.bundleCommit).toBe(0);
    await expectCode(operationHarness.service.readBundleByCommandKey(commandKeyInput({
      operationId: commandKeyFixture.foreignOperationId,
    })), "IDEMPOTENCY_CONFLICT");

    const sessionHarness = await makeHarness({ snapshots: [snapshot], clock: fixtureClock(0) });
    const sessionReceipt = await sessionHarness.service.freeze(freezeInputFor(0));
    expect(sessionReceipt.bundleRef.id).toBe(commandKeyFixture.sessionOnlyFreezeKey);
    expect(sessionReceipt.operationRef).toBeUndefined();
    await expectCode(sessionHarness.service.readBundleByCommandKey(commandKeyInput({
      idempotencyKey: commandKeyFixture.sessionOnlyKey,
    })), "IDEMPOTENCY_CONFLICT");
  });

  it("leaves consumer capability/selection/requirements/payload equality to the consumer owner", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    const frozen = await harness.service.freeze(freezeInputFor(1));
    const present = await harness.service.readBundleByCommandKey(commandKeyInput());
    expect(present.kind).toBe("present");
    if (present.kind !== "present") throw new Error("present");
    expect(present.receipt).toEqual(frozen);
    expect(present.receipt.capabilityContextDigest).toBe(frozen.capabilityContextDigest);
    expect(commandKeyFixture.notes.consumerEquality).toContain("does not adjudicate");
  });

  it("rejects capability digest and other closed-input hostility before Store I/O", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    await harness.service.freeze(freezeInputFor(1));
    const before = { ...harness.calls };
    const good = commandKeyInput() as Readonly<Record<string, unknown>>;
    const badInputs: unknown[] = [
      { ...good, extra: true },
      { ...good, capabilityContextDigest: CONTEXT },
      { ...good, capabilityContextDigest: undefined },
      { sessionRef: good.sessionRef, operationId: good.operationId },
      { ...good, operationId: { id: good.operationId, revision: 1 } },
      { ...good, operationId: "bad key" },
      { ...good, idempotencyKey: "bad key" },
      { ...good, sessionRef: undefined },
      Object.assign(Object.create({ inherited: true }), good),
      Object.defineProperty({ ...good }, "idempotencyKey", {
        enumerable: true,
        get: () => commandKeyFixture.presentKey,
      }),
      new Proxy(good, {
        ownKeys(target) { return [...Reflect.ownKeys(target), Symbol("extra")]; },
        getOwnPropertyDescriptor(target, key) {
          if (typeof key === "symbol") {
            return { configurable: true, enumerable: true, value: true };
          }
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      }),
    ];
    for (const input of badInputs) {
      await expectCode(harness.service.readBundleByCommandKey(input as never), "ADMIN_INPUT_INVALID");
    }
    const accessor = {};
    Object.defineProperty(accessor, "sessionRef", { enumerable: true, get() { return SESSION_REF; } });
    Object.defineProperty(accessor, "operationId", { enumerable: true, value: commandKeyFixture.operationId });
    Object.defineProperty(accessor, "idempotencyKey", { enumerable: true, value: commandKeyFixture.presentKey });
    await expectCode(harness.service.readBundleByCommandKey(accessor as never), "ADMIN_INPUT_INVALID");
    expect(harness.calls.bundleGet).toBe(before.bundleGet);
    expect(harness.calls.resourceGet).toBe(before.resourceGet);
    expect(harness.calls.clockNow).toBe(before.clockNow);
    expect(harness.calls.bundleCommit).toBe(before.bundleCommit);
  });

  it("normalizes Store unavailable/unknown and envelope corrupt without writes", async () => {
    let getCalls = 0;
    const unavailable: AtomicStorePort = Object.freeze({
      get() { getCalls += 1; throw { code: "fake", privateBody: "do-not-project" }; },
      list() { throw new Error("unused"); },
      commit() { throw new Error("unused"); },
    });
    const unavailableService = createAdminFreezeService({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: unavailable, clock: Object.freeze({ now: () => fixtureClock(1) }), storedRecordCodec: STORED_CODEC,
    });
    await expectCode(unavailableService.readBundleByCommandKey(commandKeyInput()), "STORAGE_UNAVAILABLE");
    expect(getCalls).toBe(1);

    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    await harness.service.freeze(freezeInputFor(1));
    const corruptStore: AtomicStorePort = Object.freeze({
      async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
        const raw = await harness.inner.get(input);
        if (input.kind !== "frozen-resource-bundle" || raw === null) return raw;
        return Object.freeze({
          ref: raw.ref,
          ownerDigest: raw.ownerDigest,
          codecVersion: raw.codecVersion,
          value: Object.freeze({ extra: true }),
          valueDigest: raw.valueDigest,
        }) as StoredEnvelope<T>;
      },
      list<T extends CanonicalStoreData>(input: StoreList<T>) { return harness.inner.list(input); },
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>) { return harness.inner.commit(input); },
    });
    const corruptService = createAdminFreezeService<Kind, Definition, Callback>({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: corruptStore, clock: Object.freeze({ now: () => fixtureClock(1) }), storedRecordCodec: STORED_CODEC,
      attachment: Object.freeze({
        binding: Object.freeze({
          bindingVersion: "synthetic-binding-v1",
          descriptorFor,
        }),
        registry: harness.registry,
      }),
    });
    await expectCode(corruptService.readBundleByCommandKey(commandKeyInput()), "STORAGE_CORRUPT");
    expect(harness.calls.bundleCommit).toBe(1);

    const commit = readBundleCommit(harness);
    const originalBytes = commit.codec.encode(commit.value as AdminFrozenBundleRecord<Kind, Definition>);
    const plantedBytes = plantCommandFingerprint(
      originalBytes,
      (commit.value as AdminFrozenBundleRecord<Kind, Definition>).receipt.commandFingerprint,
      OTHER_CONTEXT,
    );
    const plantedRecord = commit.codec.decode(plantedBytes);
    expect(plantedRecord.receipt.commandFingerprint).toBe(OTHER_CONTEXT);
    expect(plantedRecord.receipt.sessionRef).toEqual(SESSION_REF);
    expect(plantedRecord.receipt.operationRef?.id).toBe(commandKeyFixture.operationId);
    expect(plantedRecord.receipt.resources.map((entry) => entry.snapshot.ref)).toEqual(
      (commit.value as AdminFrozenBundleRecord<Kind, Definition>).receipt.resources.map((entry) => entry.snapshot.ref),
    );
    let plantedGets = 0;
    const plantedStore: AtomicStorePort = Object.freeze({
      async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
        const raw = await harness.inner.get(input);
        if (input.kind !== "frozen-resource-bundle" || raw === null) return raw;
        plantedGets += 1;
        return Object.freeze({
          ref: raw.ref,
          ownerDigest: raw.ownerDigest,
          codecVersion: raw.codecVersion,
          value: plantedRecord,
          valueDigest: sha256Digest(plantedBytes),
        }) as StoredEnvelope<T>;
      },
      list<T extends CanonicalStoreData>(input: StoreList<T>) { return harness.inner.list(input); },
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>) { return harness.inner.commit(input); },
    });
    const plantedService = createAdminFreezeService<Kind, Definition, Callback>({
      owner: OWNER, resourceKind: fixture.kind, deletePolicy: "preserve_frozen_snapshot",
      store: plantedStore, clock: Object.freeze({ now: () => fixtureClock(1) }), storedRecordCodec: STORED_CODEC,
      attachment: Object.freeze({
        binding: Object.freeze({
          bindingVersion: "synthetic-binding-v1",
          descriptorFor,
        }),
        registry: harness.registry,
      }),
    });
    await expectCode(plantedService.readBundleByCommandKey(commandKeyInput()), "STORAGE_CORRUPT");
    expect(plantedGets).toBe(1);
    expect(harness.calls.bundleCommit).toBe(1);
  });

  it("captures Store get/receiver, returns detached frozen receipts, and allows concurrent absent-or-complete visibility", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    let redirected = 0;
    const mutableStore: AtomicStorePort = Object.assign(Object.create(Object.prototype), {
      get: harness.store.get,
      list: harness.store.list,
      commit: harness.store.commit,
    });
    const capturedService = createAdminFreezeService<Kind, Definition, Callback>({
      owner: OWNER,
      resourceKind: fixture.kind,
      deletePolicy: "preserve_frozen_snapshot",
      store: mutableStore,
      clock: Object.freeze({ now: () => fixtureClock(1) }),
      storedRecordCodec: STORED_CODEC,
      attachment: Object.freeze({
        binding: Object.freeze({
          bindingVersion: "synthetic-binding-v1",
          descriptorFor,
        }),
        registry: harness.registry,
      }),
    });
    const frozen = await capturedService.freeze(freezeInputFor(1));
    mutableStore.get = async () => {
      redirected += 1;
      throw new Error("must use captured get");
    };
    const first = await capturedService.readBundleByCommandKey(commandKeyInput());
    const second = await capturedService.readBundleByCommandKey(commandKeyInput());
    expect(redirected).toBe(0);
    expect(first).toEqual(second);
    expect(first.kind).toBe("present");
    if (first.kind !== "present" || second.kind !== "present") throw new Error("present");
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.receipt)).toBe(true);
    expect(first.receipt).toEqual(frozen);
    expect(first.receipt).not.toBe(frozen);
    expect(second.receipt).not.toBe(first.receipt);
    const mutated = first.receipt as { capabilityContextDigest: string };
    expect(() => {
      mutated.capabilityContextDigest = OTHER_CONTEXT;
    }).toThrow();
    expect(second.receipt.capabilityContextDigest).toBe(frozen.capabilityContextDigest);

    const emptyHarness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    const raced = await Promise.all([
      emptyHarness.service.readBundleByCommandKey(commandKeyInput()),
      emptyHarness.service.freeze(freezeInputFor(1)),
      emptyHarness.service.readBundleByCommandKey(commandKeyInput()),
    ]);
    const reads = [raced[0], raced[2]];
    for (const result of reads) {
      if (result.kind === "absent") {
        expect(result).toEqual(Object.freeze({ kind: "absent" }));
      } else {
        expect(result.receipt).toEqual(raced[1]);
        expect(result.receipt.commandFingerprint).toBe((raced[1] as typeof frozen).commandFingerprint);
      }
    }
    const after = await emptyHarness.service.readBundleByCommandKey(commandKeyInput());
    expect(after).toEqual(Object.freeze({ kind: "present", receipt: raced[1] }));
  });

  it("keeps freeze/readBundle/resolveForUse method set exact and does not scan/write/use Clock", async () => {
    const snapshot = makeSnapshot(1);
    const harness = await makeHarness({
      snapshots: [snapshot],
      clock: fixtureClock(1),
      attachment: true,
    });
    expect(Object.keys(harness.service)).toEqual([
      "freeze", "readBundle", "readBundleByCommandKey", "resolveForUse",
    ]);
    harness.registry.attach({ descriptor: descriptorFor(snapshot), callback: (value) => value });
    const frozen = await harness.service.freeze(freezeInputFor(1));
    const recovered = await harness.service.readBundle({
      bundleRef: frozen.bundleRef,
      expectedReceiptDigest: frozen.receiptDigest,
      sessionRef: SESSION_REF,
      operationRef: OPERATION_REF,
      capabilityContextDigest: frozen.capabilityContextDigest,
    });
    expect(recovered).toEqual(frozen);
    const used = await harness.service.resolveForUse({
      bundleRef: frozen.bundleRef,
      expectedReceiptDigest: frozen.receiptDigest,
      sessionRef: SESSION_REF,
      operationRef: OPERATION_REF,
      resourceRef: snapshot.ref,
      capabilityContextDigest: frozen.capabilityContextDigest,
    });
    expect(used.bundleRef).toEqual(frozen.bundleRef);
    const source = readFileSync(fileURLToPath(new URL(
      "../../src/admin/core/application/freeze-service.ts",
      import.meta.url,
    )), "utf8");
    expect(source).toContain("readBundleByCommandKey");
    expect(source).toContain("computeFreezeKey");
    expect(source.match(/computeAtomicCommitFingerprint\(/g)).toHaveLength(1);
    expect(commandKeyFixture.presentFreezeKey).toBe(
      fixture.bundleCases[1]?.expectedFreezeKey,
    );
    expect(commandKeyFixture.ownerNamespaceDigest).toBe(
      "sha256:253933ff48b9011fa0b5013b7f1639649fc34ac1cb39d7ccbf70f43dc5cabdb8",
    );
  });
});

const DIGEST_PATTERN_FOR_TEST = /^sha256:[0-9a-f]{64}$/;
