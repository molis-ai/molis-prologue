import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  CanonicalStoreData,
  OwnerScope,
  StoreCommit,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import type {
  AdminDeleteCapability,
  AdminMutationDigest,
  DeletePolicy,
} from "../../src/admin/core/domain/commands.js";
import {
  createAdminDeleteService,
  type AdminDeleteService,
} from "../../src/admin/core/application/delete-service.js";
import {
  evaluateDeletePolicy,
  type AdminReferenceTruthAdapter,
  type GuardedTombstoneCommitResult,
  type ReferenceGuardSnapshot,
} from "../../src/admin/core/domain/delete-policy.js";
import { createAdminMutationLedger } from "../../src/admin/core/application/mutation-service.js";
import {
  createNoActiveReferenceTruthAdapter,
  type NoActiveReferenceDeclaration,
} from "../../src/admin/core/application/no-active-reference.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../src/admin/core/domain/snapshot.js";
import {
  createAdminStoredRecordCodec,
  createLiveAdminStoredRecord,
  type AdminStoredRecord,
} from "../../src/admin/core/domain/stored-record.js";
import {
  createAdminTombstone,
  createAdminTombstoneCodec,
} from "../../src/admin/core/domain/tombstone.js";

type PolicyCase = Readonly<{
  caseId: string;
  policy: DeletePolicy;
  referenceCount: number;
  guardRevision: number;
  referenceSetDigest: AdminMutationDigest;
  expectedDelete: "SUCCESS" | "RESOURCE_IN_USE";
  expectedFrozenUse: "preserve_exact" | "RESOURCE_REVOKED" | "no_active_reference";
}>;

type NoActiveCase = Readonly<{
  caseId: string;
  declarationVariant: "valid" | "extra-field" | "bad-kind" |
    "bad-registration-version" | "bad-contract-id" | "runtime-override";
  targetId: string;
  targetRevision: number;
  storeOutcome: "success" | "revision-conflict" | "unavailable" | "not-called";
  expectedCode: "SUCCESS" | "ADMIN_INPUT_INVALID" | "REVISION_CONFLICT" |
    "STORAGE_UNAVAILABLE" | "CONTRACT_MISMATCH";
  expectedGuardRevision: 0;
  expectedReferenceCount: 0;
  expectedStoreCommitCalls: 0 | 1;
  expectedDeclarationFingerprint?: AdminMutationDigest;
  expectedReferenceSetDigest?: AdminMutationDigest;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  kind: "synthetic-resource";
  capabilityCases: readonly Readonly<{
    caseId: string;
    capability: AdminDeleteCapability;
    expected: "continue" | "DELETE_NOT_ALLOWED";
  }>[];
  policyCases: readonly PolicyCase[];
  tombstoneVectors: readonly Readonly<{
    caseId: string;
    previousRevision: number;
    commandFingerprint: AdminMutationDigest;
    previousFingerprint: AdminMutationDigest;
    mutationReceiptId: string;
    referenceCountAtCommit: number;
    expectedCanonicalHex: string;
    expectedTombstoneFingerprint: AdminMutationDigest;
  }>[];
  replayCases: readonly Readonly<{
    caseId: string;
    crashPoint: "before_prepare" | "after_prepare" | "after_guarded_commit" | "after_finalize";
    commandRelation: "same_fingerprint" | "different_fingerprint" | "a_b_a";
    expectedCode: "SUCCESS" | "IDEMPOTENCY_CONFLICT" | "RESOURCE_IN_USE" | "RESOURCE_TOMBSTONED";
    expectedGuardCalls: number;
    expectedCommitCalls: number;
  }>[];
  raceCases: readonly Readonly<{
    caseId: string;
    race: "delete-vs-delete" | "reference-add-vs-delete" | "reference-remove-vs-delete";
    winner: "delete" | "reference";
    expectedDelete: "SUCCESS" | "RESOURCE_IN_USE" | "RESOURCE_TOMBSTONED" | "REVISION_CONFLICT";
    expectedReference: "SUCCESS" | "RESOURCE_TOMBSTONED";
  }>[];
  noActiveCases: readonly NoActiveCase[];
  invalidCases: readonly Readonly<{
    caseId: string;
    variant: "extra-authority" | "ref-revision-mismatch" | "max-revision" |
      "guard-shape" | "guard-digest" | "guard-receipt-mismatch" |
      "store-receipt-mismatch" | "codec-nondeterministic" | "private-marker";
    expectedCode: "ADMIN_INPUT_INVALID" | "CONTRACT_MISMATCH" | "STORAGE_CORRUPT";
  }>[];
}>;

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = join(HERE, "../fixtures/item-06/delete-policies-v1.json");
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, "utf8");
const FIXTURE = JSON.parse(FIXTURE_RAW) as Fixture;
const KIND = "synthetic-resource" as const;
const OWNER = Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner-1" });
const CURSOR_EPOCH = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const GUARD_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
const encoder = new TextEncoder();
const executedCases = new Set<string>();

type DefinitionValue = Readonly<{ label: string; privateMarker?: string }>;

type StoreCounts = {
  ledgerGet: number;
  ledgerCommit: number;
  resourceGet: number;
  resourceCommit: number;
};

type StoreHooks = Readonly<{
  beforeGet?: (input: StoreGet<CanonicalStoreData>) => void | Promise<void>;
  afterGet?: (
    input: StoreGet<CanonicalStoreData>,
    result: StoredEnvelope<CanonicalStoreData> | null,
  ) => StoredEnvelope<CanonicalStoreData> | null | Promise<StoredEnvelope<CanonicalStoreData> | null>;
  beforeCommit?: (input: StoreCommit<CanonicalStoreData>) => void | Promise<void>;
  afterCommit?: (input: StoreCommit<CanonicalStoreData>) => void | Promise<void>;
}>;

function mark(caseId: string): void {
  executedCases.add(caseId);
}

function bytesHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function sha(bytes: Uint8Array): AdminMutationDigest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function fixtureRow<T extends { caseId: string }>(rows: readonly T[], caseId: string): T {
  const row = rows.find((candidate) => candidate.caseId === caseId);
  if (!row) throw new Error(`missing fixture row ${caseId}`);
  return row;
}

function makeDefinitionCodec(): AdminSnapshotCodec<typeof KIND, DefinitionValue> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: "1",
    maxCanonicalBytes: 4096,
    parse(input: unknown): DefinitionValue {
      if (typeof input !== "object" || input === null) throw new Error("invalid definition");
      const value = input as { label?: unknown; privateMarker?: unknown };
      if (typeof value.label !== "string" ||
        (value.privateMarker !== undefined && typeof value.privateMarker !== "string")) {
        throw new Error("invalid definition");
      }
      return Object.freeze({
        label: value.label,
        ...(typeof value.privateMarker === "string" ? { privateMarker: value.privateMarker } : {}),
      });
    },
    canonicalBytes(value: Readonly<DefinitionValue>): Uint8Array {
      return encoder.encode(JSON.stringify({
        label: value.label,
        ...(value.privateMarker !== undefined ? { privateMarker: value.privateMarker } : {}),
      }));
    },
  });
}

function makeDefinition(
  label = "definition-a",
  privateMarker?: string,
): CanonicalAdminDefinition<typeof KIND, DefinitionValue> {
  return canonicalizeAdminDefinition(
    {
      label,
      ...(privateMarker !== undefined ? { privateMarker } : {}),
    },
    makeDefinitionCodec(),
  );
}

function makeSnapshotCodec(): CanonicalStoreCodec<AdminSnapshot<typeof KIND, DefinitionValue>> {
  return Object.freeze({
    codecId: "synthetic-snapshot",
    codecVersion: 1,
    encode(value: Readonly<AdminSnapshot<typeof KIND, DefinitionValue>>): Uint8Array {
      return encoder.encode(JSON.stringify({
        ref: value.ref,
        owner: value.owner,
        state: value.state,
        fingerprint: value.fingerprint,
        value: value.value,
        createdAtMs: value.createdAtMs,
        updatedAtMs: value.updatedAtMs,
      }));
    },
    decode(bytes: Uint8Array): Readonly<AdminSnapshot<typeof KIND, DefinitionValue>> {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as AdminSnapshot<typeof KIND, DefinitionValue>;
      return Object.freeze({
        ref: Object.freeze({ ...parsed.ref }),
        owner: Object.freeze({ ...parsed.owner }),
        state: parsed.state,
        fingerprint: parsed.fingerprint,
        value: Object.freeze({ ...parsed.value }),
        createdAtMs: parsed.createdAtMs,
        updatedAtMs: parsed.updatedAtMs,
      });
    },
  });
}

function makeStoredRecordCodec(): CanonicalStoreCodec<AdminStoredRecord<typeof KIND, DefinitionValue>> {
  return createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: 1,
    snapshotCodec: makeSnapshotCodec(),
    tombstoneCodec: createAdminTombstoneCodec(KIND),
  });
}

function makeSnapshot(
  revision: number,
  options?: Readonly<{ id?: string; privateMarker?: string; fingerprint?: AdminMutationDigest }>,
): AdminSnapshot<typeof KIND, DefinitionValue> {
  if (options?.fingerprint !== undefined) {
    return Object.freeze({
      ref: Object.freeze({ kind: KIND, id: options.id ?? "resource-1", revision }),
      owner: OWNER,
      state: "active" as const,
      fingerprint: options.fingerprint,
      value: Object.freeze({ label: "definition-a" }),
      createdAtMs: 1,
      updatedAtMs: 1,
    });
  }
  return createImmutableAdminSnapshot({
    ref: { kind: KIND, id: options?.id ?? "resource-1", revision },
    owner: OWNER,
    state: "active",
    definition: makeDefinition("definition-a", options?.privateMarker),
    createdAtMs: 1,
    updatedAtMs: 1,
  });
}

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: CURSOR_EPOCH });
}

function instrumentStore(
  base: AtomicStorePort,
  hooks: StoreHooks = {},
): Readonly<{ store: AtomicStorePort; counts: StoreCounts }> {
  const counts: StoreCounts = { ledgerGet: 0, ledgerCommit: 0, resourceGet: 0, resourceCommit: 0 };
  const store: AtomicStorePort = Object.freeze({
    async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      if (input.kind === "admin-mutation-receipt") counts.ledgerGet += 1;
      if (input.kind === KIND) counts.resourceGet += 1;
      await hooks.beforeGet?.(input as StoreGet<CanonicalStoreData>);
      const result = await base.get(input);
      if (!hooks.afterGet) return result;
      return await hooks.afterGet(
        input as StoreGet<CanonicalStoreData>,
        result as StoredEnvelope<CanonicalStoreData> | null,
      ) as StoredEnvelope<T> | null;
    },
    async list<T extends CanonicalStoreData>(input: StoreList<T>) {
      return base.list(input);
    },
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      if (input.kind === "admin-mutation-receipt") counts.ledgerCommit += 1;
      if (input.kind === KIND) counts.resourceCommit += 1;
      await hooks.beforeCommit?.(input as StoreCommit<CanonicalStoreData>);
      const receipt = await base.commit(input);
      await hooks.afterCommit?.(input as StoreCommit<CanonicalStoreData>);
      return receipt;
    },
  });
  return Object.freeze({ store, counts });
}

function resetCounts(counts: StoreCounts): void {
  counts.ledgerGet = 0;
  counts.ledgerCommit = 0;
  counts.resourceGet = 0;
  counts.resourceCommit = 0;
}

async function seedLive(
  store: AtomicStorePort,
  codec: CanonicalStoreCodec<AdminStoredRecord<typeof KIND, DefinitionValue>>,
  options?: Readonly<{ id?: string; privateMarker?: string }>,
): Promise<AdminSnapshot<typeof KIND, DefinitionValue>> {
  const snapshot = makeSnapshot(1, options);
  const value = createLiveAdminStoredRecord(snapshot);
  const base = Object.freeze({
    owner: OWNER,
    kind: KIND,
    id: snapshot.ref.id,
    expectedRevision: 0,
    value,
    codec,
  });
  await store.commit({
    ...base,
    idempotencyKey: `seed-${snapshot.ref.id}`,
    inputFingerprint: computeAtomicCommitFingerprint(base),
  });
  return snapshot;
}

type ReferenceCalls = { inspect: number; commit: number };

function scriptedReference(
  store: AtomicStorePort,
  options: Readonly<{
    referenceCount?: number;
    guardRevision?: number;
    referenceSetDigest?: AdminMutationDigest;
    inspectResult?: unknown;
    inspectThrow?: unknown;
    commitResult?: GuardedTombstoneCommitResult<typeof KIND> | ((
      input: Parameters<AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>["commitTombstone"]>[0],
    ) => Promise<GuardedTombstoneCommitResult<typeof KIND>>);
    commitThrow?: unknown;
  }> = {},
): Readonly<{
  adapter: AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>;
  calls: ReferenceCalls;
}> {
  const calls: ReferenceCalls = { inspect: 0, commit: 0 };
  const adapter: AdminReferenceTruthAdapter<typeof KIND, DefinitionValue> = Object.freeze({
    async inspect(
      input: Parameters<AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>["inspect"]>[0],
    ) {
      calls.inspect += 1;
      if (options.inspectThrow !== undefined) throw options.inspectThrow;
      if (options.inspectResult !== undefined) return options.inspectResult as ReferenceGuardSnapshot<typeof KIND>;
      return Object.freeze({
        targetRef: Object.freeze({ ...input.targetRef }),
        guardRevision: options.guardRevision ?? 1,
        referenceCount: options.referenceCount ?? 0,
        referenceSetDigest: options.referenceSetDigest ?? GUARD_DIGEST,
      });
    },
    async commitTombstone(
      input: Parameters<AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>["commitTombstone"]>[0],
    ) {
      calls.commit += 1;
      if (options.commitThrow !== undefined) throw options.commitThrow;
      if (typeof options.commitResult === "function") return options.commitResult(input);
      if (options.commitResult !== undefined) return options.commitResult;
      const storeReceipt = await store.commit(input.commit);
      return Object.freeze({
        outcome: "committed" as const,
        storeReceipt,
        committedGuard: Object.freeze({
          targetRef: Object.freeze({ ...input.prepared.targetRef }),
          guardRevision: input.prepared.guardRevision,
          referenceCount: input.prepared.referenceCount,
          referenceSetDigest: input.prepared.referenceSetDigest,
        }),
      });
    },
  });
  return Object.freeze({ adapter, calls });
}

function makeService(input: Readonly<{
  store: AtomicStorePort;
  referenceTruth: AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>;
  codec: CanonicalStoreCodec<AdminStoredRecord<typeof KIND, DefinitionValue>>;
  capability?: AdminDeleteCapability;
  policy?: DeletePolicy;
}>): AdminDeleteService<typeof KIND> {
  return createAdminDeleteService({
    owner: OWNER,
    resourceKind: KIND,
    deleteCapability: input.capability ?? "enabled",
    deletePolicy: input.policy ?? "preserve_frozen_snapshot",
    ledger: createAdminMutationLedger({ owner: OWNER, store: input.store }),
    store: input.store,
    storedRecordCodec: input.codec,
    referenceTruth: input.referenceTruth,
  });
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<unknown> {
  try {
    await promise;
    expect.fail(`expected ${code}`);
  } catch (error) {
    expect(error).toMatchObject({ code });
    return error;
  }
}

function validDeclaration(): NoActiveReferenceDeclaration<typeof KIND> {
  return Object.freeze({
    schemaVersion: 1,
    kind: KIND,
    registrationVersion: 1,
    contractId: "CTR-ITEM-06-003",
    activeReferenceCreatePaths: "none",
  });
}

function assertFixtureShape(): void {
  expect(Object.keys(FIXTURE)).toEqual([
    "schemaVersion",
    "kind",
    "capabilityCases",
    "policyCases",
    "tombstoneVectors",
    "replayCases",
    "raceCases",
    "noActiveCases",
    "invalidCases",
  ]);
  expect(FIXTURE.schemaVersion).toBe(1);
  expect(FIXTURE.kind).toBe(KIND);
  expect(new Set(FIXTURE.capabilityCases.map((row) => row.capability))).toEqual(
    new Set(["enabled", "disabled"]),
  );
  for (const policy of [
    "preserve_frozen_snapshot",
    "revoke_on_next_use",
    "deny_while_referenced",
  ] as const) {
    expect(FIXTURE.policyCases.filter((row) => row.policy === policy).map((row) => row.referenceCount))
      .toEqual(expect.arrayContaining([0, 1]));
    expect(FIXTURE.policyCases.some((row) => row.policy === policy && row.referenceCount > 1)).toBe(true);
  }
  expect(new Set(FIXTURE.replayCases.map((row) => row.crashPoint))).toEqual(
    new Set(["before_prepare", "after_prepare", "after_guarded_commit", "after_finalize"]),
  );
  expect(new Set(FIXTURE.noActiveCases.map((row) => row.declarationVariant))).toEqual(
    new Set(["valid", "extra-field", "bad-kind", "bad-registration-version", "bad-contract-id", "runtime-override"]),
  );
  for (const row of FIXTURE.noActiveCases) {
    const hasDeclaration = row.expectedDeclarationFingerprint !== undefined;
    const hasReference = row.expectedReferenceSetDigest !== undefined;
    expect(hasDeclaration).toBe(hasReference);
    expect(hasDeclaration).toBe(row.declarationVariant === "valid");
  }
}

describe("WO-ITEM-06-004 typed delete policy/tombstone", () => {
  it("CASE-01 capability disabled terminalizes DELETE_NOT_ALLOWED without resource/reference calls", async () => {
    mark("CASE-01");
    const row = fixtureRow(FIXTURE.capabilityCases, "CAP-02-disabled");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    const reference = scriptedReference(wrapped.store);
    const service = makeService({
      store: wrapped.store,
      referenceTruth: reference.adapter,
      codec,
      capability: row.capability,
    });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-disabled",
    }), row.expected);
    expect(wrapped.counts).toMatchObject({ resourceGet: 0, ledgerCommit: 1 });
    expect(reference.calls).toEqual({ inspect: 0, commit: 0 });
  });

  it("CASE-02 preserve policy commits with exact referenced count", async () => {
    mark("CASE-02");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store, { referenceCount: 3, guardRevision: 4 });
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    const receipt = await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-preserve",
    });
    expect(receipt).toMatchObject({ policy: "preserve_frozen_snapshot", referenceCountAtCommit: 3 });
    expect(receipt.tombstoneRef.revision).toBe(2);
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
    expect(Object.isFrozen(receipt)).toBe(true);
  });

  it("CASE-03 revoke policy persists policy without returning RESOURCE_REVOKED", async () => {
    mark("CASE-03");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store, { referenceCount: 2 });
    const service = makeService({
      store: wrapped.store,
      referenceTruth: reference.adapter,
      codec,
      policy: "revoke_on_next_use",
    });
    const receipt = await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-revoke",
    });
    expect(receipt.policy).toBe("revoke_on_next_use");
    expect(receipt.referenceCountAtCommit).toBe(2);
    expect(JSON.stringify(receipt)).not.toContain("RESOURCE_REVOKED");
  });

  it("CASE-04 deny policy rejects count one and many before commit", async () => {
    mark("CASE-04");
    for (const row of FIXTURE.policyCases.filter(
      (candidate) => candidate.policy === "deny_while_referenced" && candidate.referenceCount > 0,
    )) {
      const wrapped = instrumentStore(makeStore());
      const codec = makeStoredRecordCodec();
      await seedLive(wrapped.store, codec);
      resetCounts(wrapped.counts);
      const reference = scriptedReference(wrapped.store, {
        referenceCount: row.referenceCount,
        guardRevision: row.guardRevision,
        referenceSetDigest: row.referenceSetDigest,
      });
      const service = makeService({
        store: wrapped.store,
        referenceTruth: reference.adapter,
        codec,
        policy: row.policy,
      });
      await expectCode(service.delete({
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: `delete-${row.caseId}`,
      }), row.expectedDelete);
      expect(reference.calls).toEqual({ inspect: 1, commit: 0 });
      expect(wrapped.counts.resourceCommit).toBe(0);
    }
  });

  it("CASE-05 deny count zero commits against the exact guard", async () => {
    mark("CASE-05");
    const row = fixtureRow(FIXTURE.policyCases, "POL-07-deny-zero");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store, {
      referenceCount: row.referenceCount,
      guardRevision: row.guardRevision,
      referenceSetDigest: row.referenceSetDigest,
    });
    const service = makeService({
      store: wrapped.store,
      referenceTruth: reference.adapter,
      codec,
      policy: row.policy,
    });
    const receipt = await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-deny-zero",
    });
    expect(receipt.referenceCountAtCommit).toBe(0);
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
  });

  it("CASE-06 reference add winning maps guarded references_present to RESOURCE_IN_USE", async () => {
    mark("CASE-06");
    const race = fixtureRow(FIXTURE.raceCases, "RACE-02-reference-add-wins");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store, {
      commitResult: Object.freeze({ outcome: "references_present" as const, referenceCount: 1 }),
    });
    const service = makeService({
      store: wrapped.store,
      referenceTruth: reference.adapter,
      codec,
      policy: "deny_while_referenced",
    });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-add-race",
    }), race.expectedDelete);
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
  });

  it("CASE-07 prepared guard drift maps to REVISION_CONFLICT without re-inspect", async () => {
    mark("CASE-07");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store, {
      commitResult: Object.freeze({ outcome: "guard_changed" as const }),
    });
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-guard-drift",
    }), "REVISION_CONFLICT");
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
  });

  it("CASE-08 two prepared deletes yield one receipt and one tombstoned loser", async () => {
    mark("CASE-08");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    let arrivals = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const calls: ReferenceCalls = { inspect: 0, commit: 0 };
    const adapter: AdminReferenceTruthAdapter<typeof KIND, DefinitionValue> = Object.freeze({
      async inspect(
        input: Parameters<AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>["inspect"]>[0],
      ) {
        calls.inspect += 1;
        return Object.freeze({
          targetRef: Object.freeze({ ...input.targetRef }),
          guardRevision: 1,
          referenceCount: 0,
          referenceSetDigest: GUARD_DIGEST,
        });
      },
      async commitTombstone(
        input: Parameters<AdminReferenceTruthAdapter<typeof KIND, DefinitionValue>["commitTombstone"]>[0],
      ) {
        calls.commit += 1;
        arrivals += 1;
        if (arrivals === 2) release?.();
        await gate;
        try {
          const storeReceipt = await wrapped.store.commit(input.commit);
          return Object.freeze({
            outcome: "committed" as const,
            storeReceipt,
            committedGuard: input.prepared,
          });
        } catch (error) {
          if ((error as { code?: string }).code === "REVISION_CONFLICT") {
            return Object.freeze({ outcome: "target_tombstoned" as const });
          }
          throw error;
        }
      },
    });
    const serviceA = makeService({ store: wrapped.store, referenceTruth: adapter, codec });
    const serviceB = makeService({ store: wrapped.store, referenceTruth: adapter, codec });
    const results = await Promise.allSettled([
      serviceA.delete({
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: "delete-race-a",
      }),
      serviceB.delete({
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: "delete-race-b",
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const failure = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(failure.reason).toMatchObject({ code: "RESOURCE_TOMBSTONED" });
    expect(calls).toEqual({ inspect: 2, commit: 2 });
  });

  it("CASE-09 same command and A-B-A replay original terminal without new guard/commit", async () => {
    mark("CASE-09");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store);
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    const input = Object.freeze({
      ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "delete-replay-a",
    });
    const first = await service.delete(input);
    await expectCode(service.delete({ ...input, idempotencyKey: "delete-replay-b" }), "RESOURCE_TOMBSTONED");
    const replay = await service.delete(input);
    expect(replay).toEqual(first);
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
  });

  it("CASE-10 same identity with target/policy/capability drift conflicts before resource/reference", async () => {
    mark("CASE-10");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store);
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-shared-key",
    });
    resetCounts(wrapped.counts);
    const changedPolicy = makeService({
      store: wrapped.store,
      referenceTruth: reference.adapter,
      codec,
      policy: "revoke_on_next_use",
    });
    await expectCode(changedPolicy.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-shared-key",
    }), "IDEMPOTENCY_CONFLICT");
    expect(wrapped.counts.resourceGet).toBe(0);
    expect(reference.calls).toEqual({ inspect: 1, commit: 1 });
  });

  it("CASE-11 four crash windows recover only from absent/prepared/terminal ledger truth", async () => {
    mark("CASE-11");
    for (const crashPoint of [
      "before_prepare",
      "after_prepare",
      "after_guarded_commit",
      "after_finalize",
    ] as const) {
      const base = makeStore();
      let armed = false;
      let faulted = false;
      const wrapped = instrumentStore(base, {
        beforeGet(input) {
          if (armed && !faulted && crashPoint === "before_prepare" && input.kind === KIND) {
            faulted = true;
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
        },
        afterCommit(input) {
          if (!armed || faulted) return;
          if (crashPoint === "after_prepare" && input.kind === "admin-mutation-receipt" &&
            input.expectedRevision === 0) {
            faulted = true;
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
          if (crashPoint === "after_guarded_commit" && input.kind === KIND) {
            faulted = true;
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
          if (crashPoint === "after_finalize" && input.kind === "admin-mutation-receipt" &&
            input.expectedRevision === 1) {
            faulted = true;
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
        },
      });
      const codec = makeStoredRecordCodec();
      await seedLive(wrapped.store, codec);
      resetCounts(wrapped.counts);
      const reference = scriptedReference(wrapped.store);
      const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
      const input = Object.freeze({
        ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 1 }),
        expectedRevision: 1,
        idempotencyKey: `crash-${crashPoint}`,
      });
      armed = true;
      await expectCode(service.delete(input), "STORAGE_UNAVAILABLE");
      const receipt = await service.delete(input);
      expect(receipt.tombstoneRef.revision).toBe(2);
      expect(faulted).toBe(true);
      expect(reference.calls.inspect).toBe(1);
    }
  });

  it("CASE-12 absent/stale/tombstoned resources produce stable business verdicts", async () => {
    mark("CASE-12");
    const absentWrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    const absentReference = scriptedReference(absentWrapped.store);
    const absent = makeService({
      store: absentWrapped.store,
      referenceTruth: absentReference.adapter,
      codec,
    });
    await expectCode(absent.delete({
      ref: { kind: KIND, id: "missing", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-missing",
    }), "RESOURCE_NOT_FOUND");
    expect(absentReference.calls.inspect).toBe(0);

    const wrapped = instrumentStore(makeStore());
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store);
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 2 },
      expectedRevision: 2,
      idempotencyKey: "delete-stale",
    }), "REVISION_CONFLICT");
    await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-current",
    });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-tombstone",
    }), "RESOURCE_TOMBSTONED");
  });

  it("CASE-13 max-1 succeeds; max revision is repeatable nonterminal with zero ledger/reference writes", async () => {
    mark("CASE-13");
    const codec = makeStoredRecordCodec();
    const makeRevisionStore = (revision: number) => {
      const ledgerStore = makeStore();
      const snapshot = makeSnapshot(revision);
      const value = createLiveAdminStoredRecord(snapshot);
      const encoded = codec.encode(value);
      const counts: StoreCounts = { ledgerGet: 0, ledgerCommit: 0, resourceGet: 0, resourceCommit: 0 };
      const store: AtomicStorePort = Object.freeze({
        async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
          if (input.kind === KIND) {
            counts.resourceGet += 1;
            return Object.freeze({
              ref: Object.freeze({ kind: KIND, id: "resource-1", revision }),
              ownerDigest: deriveOwnerNamespaceDigest(OWNER),
              codecVersion: codec.codecVersion,
              value,
              valueDigest: sha(encoded),
            }) as StoredEnvelope<T>;
          }
          counts.ledgerGet += 1;
          return ledgerStore.get(input);
        },
        async list<T extends CanonicalStoreData>(input: StoreList<T>) {
          return ledgerStore.list(input);
        },
        async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
          if (input.kind === "admin-mutation-receipt") counts.ledgerCommit += 1;
          else counts.resourceCommit += 1;
          return ledgerStore.commit(input);
        },
      });
      return { store, counts, snapshot };
    };

    const maxMinusOne = makeRevisionStore(2_147_483_646);
    const maxMinusReference = scriptedReference(maxMinusOne.store, {
      commitResult: async (input) => {
        const valueDigest = sha(input.commit.codec.encode(input.commit.value!));
        return Object.freeze({
          outcome: "committed" as const,
          storeReceipt: Object.freeze({
            ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 2_147_483_647 }),
            previousRevision: 2_147_483_646,
            revision: 2_147_483_647,
            inputFingerprint: input.commit.inputFingerprint,
            valueDigest,
          }),
          committedGuard: input.prepared,
        });
      },
    });
    const maxMinusService = makeService({
      store: maxMinusOne.store,
      referenceTruth: maxMinusReference.adapter,
      codec,
    });
    const maxReceipt = await maxMinusService.delete({
      ref: { kind: KIND, id: "resource-1", revision: 2_147_483_646 },
      expectedRevision: 2_147_483_646,
      idempotencyKey: "delete-max-minus-one",
    });
    expect(maxReceipt.tombstoneRef.revision).toBe(2_147_483_647);

    const max = makeRevisionStore(2_147_483_647);
    const maxReference = scriptedReference(max.store);
    const maxService = makeService({ store: max.store, referenceTruth: maxReference.adapter, codec });
    const input = Object.freeze({
      ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 2_147_483_647 }),
      expectedRevision: 2_147_483_647,
      idempotencyKey: "delete-max",
    });
    await expectCode(maxService.delete(input), "CONTRACT_MISMATCH");
    await expectCode(maxService.delete(input), "CONTRACT_MISMATCH");
    expect(max.counts).toMatchObject({ ledgerCommit: 0, resourceGet: 2, resourceCommit: 0 });
    expect(maxReference.calls).toEqual({ inspect: 0, commit: 0 });
  });

  it("CASE-14 literal tombstone vectors encode/decode canonically and remain detached/frozen", () => {
    mark("CASE-14");
    const codec = createAdminTombstoneCodec(KIND);
    for (const row of FIXTURE.tombstoneVectors) {
      const snapshot = makeSnapshot(row.previousRevision, { fingerprint: row.previousFingerprint });
      const guard = Object.freeze({
        targetRef: Object.freeze({ ...snapshot.ref }),
        guardRevision: 1,
        referenceCount: row.referenceCountAtCommit,
        referenceSetDigest: GUARD_DIGEST,
      });
      const tombstone = createAdminTombstone({
        previous: snapshot as AdminSnapshot<typeof KIND, unknown>,
        policy: "preserve_frozen_snapshot",
        guard,
        commandFingerprint: row.commandFingerprint,
        mutationReceiptRef: {
          kind: "admin-mutation-receipt",
          id: row.mutationReceiptId,
          revision: 2,
        },
      });
      expect(tombstone.tombstoneFingerprint).toBe(row.expectedTombstoneFingerprint);
      expect(bytesHex(codec.encode(tombstone))).toBe(row.expectedCanonicalHex);
      const decoded = codec.decode(new Uint8Array(Buffer.from(row.expectedCanonicalHex, "hex")));
      expect(decoded).toEqual(tombstone);
      expect(Object.isFrozen(decoded)).toBe(true);
      expect(Object.isFrozen(decoded.ref)).toBe(true);
      expect(() => { (decoded.ref as { revision: number }).revision = 9; }).toThrow();
    }
  });

  it("CASE-15 malformed guard/result/receipt/digest drift fail closed without finalize", async () => {
    mark("CASE-15");
    const codec = makeStoredRecordCodec();
    const run = async (reference: ReturnType<typeof scriptedReference>, expected: string) => {
      const wrapped = instrumentStore(makeStore());
      await seedLive(wrapped.store, codec);
      resetCounts(wrapped.counts);
      const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
      await expectCode(service.delete({
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: `invalid-${expected}-${reference.calls.inspect}`,
      }), expected);
      return wrapped;
    };
    const malformedStore = makeStore();
    const malformed = scriptedReference(malformedStore, {
      inspectResult: {
        targetRef: { kind: KIND, id: "resource-1", revision: 1 },
        guardRevision: 0,
        referenceCount: 0,
        referenceSetDigest: GUARD_DIGEST,
        extra: true,
      },
    });
    const first = await run(malformed, "CONTRACT_MISMATCH");
    expect(first.counts.ledgerCommit).toBe(0);

    const wrongTargetStore = makeStore();
    const wrongTarget = scriptedReference(wrongTargetStore, {
      inspectResult: Object.freeze({
        targetRef: Object.freeze({ kind: KIND, id: "resource-2", revision: 1 }),
        guardRevision: 0,
        referenceCount: 0,
        referenceSetDigest: GUARD_DIGEST,
      }),
    });
    const second = await run(wrongTarget, "CONTRACT_MISMATCH");
    expect(second.counts.ledgerCommit).toBe(0);

    const badReceiptBase = makeStore();
    const badReceipt = scriptedReference(badReceiptBase, {
      commitResult: async (input) => Object.freeze({
        outcome: "committed" as const,
        storeReceipt: Object.freeze({
          ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 2 }),
          previousRevision: 1,
          revision: 2,
          inputFingerprint: input.commit.inputFingerprint,
          valueDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        }),
        committedGuard: input.prepared,
      }),
    });
    const third = await run(badReceipt, "STORAGE_CORRUPT");
    expect(third.counts.ledgerCommit).toBe(1);
  });

  it("CASE-16 private definition markers never enter tombstone/receipt/error", async () => {
    mark("CASE-16");
    const marker = "PRIVATE_MARKER_DELETE_004";
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec, { privateMarker: marker });
    resetCounts(wrapped.counts);
    const reference = scriptedReference(wrapped.store);
    const service = makeService({ store: wrapped.store, referenceTruth: reference.adapter, codec });
    const receipt = await service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-private",
    });
    const stored = await wrapped.store.get({ owner: OWNER, kind: KIND, id: "resource-1", codec });
    expect(JSON.stringify(receipt)).not.toContain(marker);
    expect(JSON.stringify(stored?.value)).not.toContain(marker);
    const error = await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-private-again",
    }), "RESOURCE_TOMBSTONED");
    expect(JSON.stringify(error)).not.toContain(marker);
  });

  it("CASE-17 accepted RuntimeHost errors keep their owner and unknown outcomes never become success", async () => {
    mark("CASE-17");
    const codec = makeStoredRecordCodec();
    const inspectWrapped = instrumentStore(makeStore());
    await seedLive(inspectWrapped.store, codec);
    resetCounts(inspectWrapped.counts);
    const inspectError = createRuntimeHostError("STORAGE_UNAVAILABLE");
    const inspectReference = scriptedReference(inspectWrapped.store, { inspectThrow: inspectError });
    const inspectService = makeService({
      store: inspectWrapped.store,
      referenceTruth: inspectReference.adapter,
      codec,
    });
    const caught = await expectCode(inspectService.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-inspect-runtime",
    }), "STORAGE_UNAVAILABLE");
    expect(caught).toBe(inspectError);
    expect(inspectWrapped.counts.ledgerCommit).toBe(0);

    const commitWrapped = instrumentStore(makeStore());
    await seedLive(commitWrapped.store, codec);
    resetCounts(commitWrapped.counts);
    const commitReference = scriptedReference(commitWrapped.store, {
      commitThrow: createRuntimeHostError("STORAGE_UNAVAILABLE"),
    });
    const commitService = makeService({
      store: commitWrapped.store,
      referenceTruth: commitReference.adapter,
      codec,
    });
    await expectCode(commitService.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-commit-runtime",
    }), "STORAGE_UNAVAILABLE");
    expect(commitWrapped.counts.ledgerCommit).toBe(1);
  });

  it("CASE-18 valid no-active declaration produces literal 0/0 guard and one real target commit", async () => {
    mark("CASE-18");
    const row = fixtureRow(FIXTURE.noActiveCases, "NOREF-01-success");
    const wrapped = instrumentStore(makeStore());
    const codec = makeStoredRecordCodec();
    await seedLive(wrapped.store, codec);
    resetCounts(wrapped.counts);
    const adapter = createNoActiveReferenceTruthAdapter<typeof KIND, DefinitionValue>({
      owner: OWNER,
      store: wrapped.store,
      declaration: validDeclaration(),
    });
    const guard = await adapter.inspect({
      targetRef: { kind: KIND, id: row.targetId, revision: row.targetRevision },
      commandFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    });
    expect(guard).toMatchObject({
      guardRevision: row.expectedGuardRevision,
      referenceCount: row.expectedReferenceCount,
      referenceSetDigest: row.expectedReferenceSetDigest,
    });
    expect(wrapped.counts.resourceGet).toBe(0);
    const service = makeService({ store: wrapped.store, referenceTruth: adapter, codec });
    const receipt = await service.delete({
      ref: { kind: KIND, id: row.targetId, revision: row.targetRevision },
      expectedRevision: row.targetRevision,
      idempotencyKey: "delete-no-active",
    });
    expect(receipt.referenceCountAtCommit).toBe(0);
    expect(wrapped.counts.resourceCommit).toBe(row.expectedStoreCommitCalls);
  });

  it("CASE-19 no-active adapter restart has byte-equivalent guard and no process state", async () => {
    mark("CASE-19");
    const row = fixtureRow(FIXTURE.noActiveCases, "NOREF-02-restart");
    const firstStore = instrumentStore(makeStore());
    const secondStore = instrumentStore(makeStore());
    const first = createNoActiveReferenceTruthAdapter<typeof KIND, DefinitionValue>({
      owner: OWNER,
      store: firstStore.store,
      declaration: validDeclaration(),
    });
    const second = createNoActiveReferenceTruthAdapter<typeof KIND, DefinitionValue>({
      owner: OWNER,
      store: secondStore.store,
      declaration: validDeclaration(),
    });
    const input = Object.freeze({
      targetRef: Object.freeze({ kind: KIND, id: row.targetId, revision: row.targetRevision }),
      commandFingerprint: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const,
    });
    expect(await first.inspect(input)).toEqual(await second.inspect(input));
    expect(firstStore.counts).toMatchObject({ resourceGet: 0, resourceCommit: 0 });
    expect(secondStore.counts).toMatchObject({ resourceGet: 0, resourceCommit: 0 });
  });

  it("CASE-20 no-active target revision conflict maps business error; unavailable stays RuntimeHost", async () => {
    mark("CASE-20");
    const codec = makeStoredRecordCodec();
    for (const scenario of ["revision-conflict", "unavailable"] as const) {
      const base = makeStore();
      const wrapped = instrumentStore(base, {
        beforeCommit(input) {
          if (input.kind !== KIND) return;
          if (scenario === "revision-conflict") {
            throw createRuntimeHostError("REVISION_CONFLICT", {
              currentRevision: input.expectedRevision + 1,
            });
          }
          throw createRuntimeHostError("STORAGE_UNAVAILABLE");
        },
      });
      await seedLive(base, codec);
      resetCounts(wrapped.counts);
      const adapter = createNoActiveReferenceTruthAdapter<typeof KIND, DefinitionValue>({
        owner: OWNER,
        store: wrapped.store,
        declaration: validDeclaration(),
      });
      const service = makeService({ store: wrapped.store, referenceTruth: adapter, codec });
      await expectCode(service.delete({
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: `delete-no-active-${scenario}`,
      }), scenario === "revision-conflict" ? "REVISION_CONFLICT" : "STORAGE_UNAVAILABLE");
      expect(wrapped.counts.resourceCommit).toBe(1);
    }
  });

  it("CASE-21 malformed declarations and public declaration override fail before effects", async () => {
    mark("CASE-21");
    const store = instrumentStore(makeStore());
    const variants: readonly unknown[] = [
      { ...validDeclaration(), extra: true },
      { ...validDeclaration(), kind: "Bad Kind" },
      { ...validDeclaration(), registrationVersion: 0 },
      { ...validDeclaration(), contractId: "bad" },
    ];
    for (const declaration of variants) {
      expect(() => createNoActiveReferenceTruthAdapter({
        owner: OWNER,
        store: store.store,
        declaration: declaration as NoActiveReferenceDeclaration<string>,
      })).toThrow(expect.objectContaining({ code: "CONTRACT_MISMATCH" }));
    }
    expect(store.counts).toMatchObject({ resourceGet: 0, resourceCommit: 0, ledgerCommit: 0 });

    const codec = makeStoredRecordCodec();
    const reference = scriptedReference(store.store);
    const service = makeService({ store: store.store, referenceTruth: reference.adapter, codec });
    await expectCode(service.delete({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "delete-runtime-override",
      declaration: validDeclaration(),
    } as never), "ADMIN_INPUT_INVALID");
    expect(reference.calls).toEqual({ inspect: 0, commit: 0 });
    expect(store.counts).toMatchObject({ resourceGet: 0, ledgerCommit: 0 });
  });

  it("CASE-22 fixture/source scan enforces unique owners and all focused cases", () => {
    mark("CASE-22");
    assertFixtureShape();
    expect(FIXTURE_RAW).not.toMatch(/PLACEHOLDER|TODO|FIXME|example\.com|\/Users\//i);
    const sourceNames = [
      "core/domain/delete-policy.ts",
      "core/application/no-active-reference.ts",
      "core/domain/tombstone.ts",
      "core/application/delete-service.ts",
    ];
    const sources = sourceNames.map((name) => readFileSync(join(HERE, `../../src/admin/${name}`), "utf8"));
    const combined = sources.join("\n");
    expect(combined).not.toMatch(/node:crypto|Date\.now|Math\.random|value\s*:\s*null/);
    expect(combined).not.toMatch(/\bnew\s+Map\b|\bMutex\b/);
    expect(sources.filter((source) => source.includes("createNoActiveReferenceTruthAdapter"))).toHaveLength(1);
    expect(combined).not.toMatch(/artifact.*app-data-collection|app-data-collection.*artifact/);
    for (let index = 1; index <= 21; index += 1) {
      expect(executedCases.has(`CASE-${String(index).padStart(2, "0")}`)).toBe(true);
    }
  });
});
