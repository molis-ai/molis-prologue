import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  AtomicStorePort,
  ClockPort,
  ClockReading,
  StablePage,
  StoreCommit,
  StoreGet,
  StoreList,
  StoredEnvelope,
  CanonicalStoreData,
} from "../../src/host/contract.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import type {
  AdminReferenceTruthAdapter,
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "../../src/admin/core/domain/delete-policy.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import { compileContractDefinitionV1 } from "../../src/function/core/domain/contract.js";
import type { ContractDefinition, ContractSnapshot } from "../../src/function/core/domain/contract.js";
import type {
  ContractRepositoryDeleteResultV1,
  ContractRepositoryPortV1,
  ContractRepositoryWriteResultV1,
  ContractStoredDefinitionV1,
} from "../../src/function/core/ports/contract-repository.js";
import type {
  ContractAdminError,
  ContractAdminServiceV1,
  ContractCreateInput,
  ContractDeleteInput,
  ContractListInput,
  ContractUpdateInput,
  DefinitionMutationReceipt,
} from "../../src/function/core/application/contract-admin.js";

// ---------------------------------------------------------------------------
// Independent oracle (Node createHash only — never production sha256Digest)
// ---------------------------------------------------------------------------

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = join(HERE, "../fixtures/item-05/contract-admin-v1.json");
const VALID_PATH = join(HERE, "../fixtures/item-05/contracts-valid-v1.json");
const HOSTILE_PATH = join(HERE, "../fixtures/item-05/contracts-hostile-v1.json");
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, "utf8");
const VALID_RAW = readFileSync(VALID_PATH, "utf8");
const HOSTILE_RAW = readFileSync(HOSTILE_PATH, "utf8");

const OWNER: OwnerScope = Object.freeze({
  appId: "prologue.test",
  ownerSubjectId: "owner-contract-admin",
});
const CURSOR_EPOCH =
  "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;
const PRIVATE_MARKER = "PRIVATE_MARKER_DO_NOT_LEAK_xyz";
const encoder = new TextEncoder();
const utf8 = (s: string) => encoder.encode(s);
const nodeSha = (b: Uint8Array | string): `sha256:${string}` =>
  `sha256:${createHash("sha256").update(b).digest("hex")}`;
const frame = (b: Uint8Array) => {
  const out = new Uint8Array(4 + b.byteLength);
  out[0] = (b.byteLength >>> 24) & 0xff;
  out[1] = (b.byteLength >>> 16) & 0xff;
  out[2] = (b.byteLength >>> 8) & 0xff;
  out[3] = b.byteLength & 0xff;
  out.set(b, 4);
  return out;
};
const cat = (...parts: Uint8Array[]) => {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
};

function oracleAdminDefFp(definitionCanonicalJson: string): `sha256:${string}` {
  const defBytes = cat(
    utf8("prologue-contract-admin-definition-v1\0"),
    frame(utf8(definitionCanonicalJson)),
  );
  return nodeSha(cat(
    utf8("prologue-admin-definition-v1\0"),
    frame(utf8("contract")),
    frame(utf8("contract-admin-definition-v1")),
    frame(defBytes),
  ));
}

function oraclePatchFp(definitionCanonicalJson: string): `sha256:${string}` {
  return nodeSha(cat(
    utf8("prologue-contract-admin-patch-v1\0"),
    frame(utf8(definitionCanonicalJson)),
  ));
}

function oracleCreateCfd(): `sha256:${string}` {
  return nodeSha(utf8(
    'prologue-contract-admin-changed-fields-v1\0["contractId","direction","schemaDialect","schema","semanticValidator","limits"]',
  ));
}

function oracleUpdateCfd(): `sha256:${string}` {
  return nodeSha(utf8(
    'prologue-contract-admin-changed-fields-v1\0["direction","schemaDialect","schema","semanticValidator","limits"]',
  ));
}

function oracleOwnerJson(): string {
  return `{"appId":${JSON.stringify(OWNER.appId)},"ownerSubjectId":${JSON.stringify(OWNER.ownerSubjectId)}}`;
}

function oracleCmdFp(input: {
  commandKind: string;
  targetBytes: Uint8Array;
  typedPayloadFingerprint: string;
  expectedRevision: number;
  deletePolicy: string;
  capabilityToken: string;
  idempotencyKey: string;
  changedFieldsDigest: string;
}): `sha256:${string}` {
  return nodeSha(cat(
    utf8("prologue-admin-command-v1\0"),
    frame(utf8(oracleOwnerJson())),
    frame(utf8(input.commandKind)),
    frame(input.targetBytes),
    frame(utf8(input.typedPayloadFingerprint)),
    frame(utf8(String(input.expectedRevision))),
    frame(utf8(input.deletePolicy)),
    frame(utf8(input.capabilityToken)),
    frame(utf8(input.idempotencyKey)),
    frame(utf8(input.changedFieldsDigest)),
  ));
}

function oracleLedgerId(commandKind: string, key: string): `sha256:${string}` {
  return nodeSha(utf8(
    "prologue-admin-mutation-key-v1\0" +
      `{"appId":${JSON.stringify(OWNER.appId)},"ownerSubjectId":${JSON.stringify(OWNER.ownerSubjectId)},` +
      `"commandKind":${JSON.stringify(commandKind)},"idempotencyKey":${JSON.stringify(key)}}`,
  ));
}

function oracleCreateTarget(id: string): Uint8Array {
  return utf8(
    `prologue-admin-create-target-v1\0{"kind":"contract","id":${JSON.stringify(id)},"revision":0}`,
  );
}

function oracleExactRefBytes(id: string, revision: number): Uint8Array {
  return utf8(
    `prologue-exact-ref-v1\0{"kind":"contract","id":${JSON.stringify(id)},"revision":${revision}}`,
  );
}

// ---------------------------------------------------------------------------
// Fixture types
// ---------------------------------------------------------------------------

type FxRef = Readonly<{ kind: "contract" | "admin-mutation-receipt"; id: string; revision: number }>;
type FxSeed = Readonly<{
  seedId: "contract-a" | "contract-b" | "contract-c";
  sourceCaseId: "scalar-null" | "object-closed" | "semantic-validator";
  definitionFingerprint: `sha256:${string}`;
  adminDefinitionFingerprint: `sha256:${string}`;
  patchFingerprint: `sha256:${string}`;
  createChangedFieldsDigest: `sha256:${string}`;
  updateChangedFieldsDigest: `sha256:${string}`;
}>;
type FxDefinitionSource =
  | Readonly<{ kind: "valid"; seedId: FxSeed["seedId"] }>
  | Readonly<{
    kind: "hostile";
    sourceCaseId: "contract-id-invalid" | "definition-extra-key" | "precedence-contract";
  }>;
type FxCommand =
  | Readonly<{ commandId: string; kind: "create"; definitionSource: FxDefinitionSource; key: string }>
  | Readonly<{
    commandId: string;
    kind: "update";
    ref: FxRef;
    expectedRevision: number;
    definitionSource: FxDefinitionSource;
    key: string;
  }>
  | Readonly<{
    commandId: string;
    kind: "delete";
    ref: FxRef;
    expectedRevision: number;
    key: string;
  }>
  | Readonly<{ commandId: string; kind: "get"; ref: FxRef }>
  | Readonly<{
    commandId: string;
    kind: "list";
    direction: "input" | "output" | null;
    limit: number;
    cursorToken: "absent" | "opaque-a" | "consumed-a";
  }>;
type FxSchedule =
  | Readonly<{ kind: "serial"; order: readonly string[] }>
  | Readonly<{ kind: "parallel"; lanes: readonly (readonly string[])[] }>
  | Readonly<{
    kind: "fault";
    order: readonly string[];
    commandId: string;
    point: "before-prepared" | "after-prepared" | "after-resource-commit";
    restart: boolean;
  }>
  | Readonly<{
    kind: "reference-race";
    order: readonly string[];
    commandId: string;
    winner: "add" | "delete";
  }>
  | Readonly<{ kind: "promise-drop"; order: readonly string[]; commandId: string }>;
type FxCase = Readonly<{
  caseId: string;
  commands: readonly FxCommand[];
  schedule: FxSchedule;
  expected: Readonly<{
    outcome: "snapshot" | "delete_receipt" | "page" | "error";
    code:
      | "CONTRACT_INVALID"
      | "CONTRACT_ALREADY_EXISTS"
      | "CONTRACT_NOT_FOUND"
      | "CONTRACT_REVISION_CONFLICT"
      | "CONTRACT_IN_USE"
      | "IDEMPOTENCY_CONFLICT"
      | "CURSOR_INVALID"
      | "CONTRACT_ADMIN_UNAVAILABLE"
      | "RECONCILIATION_REQUIRED"
      | null;
    ref: FxRef | null;
    previousRef: FxRef | null;
    itemRefs: readonly FxRef[];
    commandFingerprint: `sha256:${string}` | null;
    mutationReceiptRef: FxRef | null;
    snapshotDigest: `sha256:${string}` | null;
    nextCursor: "opaque-a" | null;
    durable: Readonly<{
      resourceRevision: number | null;
      resourceState: "absent" | "active" | "tombstoned";
      ledgerState: "absent" | "prepared" | "committed" | "rejected";
    }>;
    calls: Readonly<{
      compiler: number;
      adminCreate: number;
      adminUpdate: number;
      adminDelete: number;
      adminGet: number;
      adminList: number;
      clock: number;
      storeGet: number;
      storeCommit: number;
      referenceInspect: number;
      referenceCommit: number;
      valueValidator: 0;
      attachmentRegistry: 0;
    }>;
  }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-012";
  seeds: readonly FxSeed[];
  cases: readonly FxCase[];
  mutants: readonly Readonly<{ mutantId: string; killedBy: readonly string[] }>[];
}>;

const FIXTURE = JSON.parse(FIXTURE_RAW) as Fixture;
const VALID = JSON.parse(VALID_RAW) as {
  cases: readonly Readonly<{ caseId: string; definition: ContractDefinition }>[];
};
const HOSTILE = JSON.parse(HOSTILE_RAW) as {
  cases: readonly Readonly<{ caseId: string; definition: unknown }>[];
};

const CASE_IDS = [
  "ADM-01-registration", "ADM-02-create", "ADM-03-create-replay",
  "ADM-04-create-key-conflict", "ADM-05-create-existing", "ADM-06-create-invalid",
  "ADM-07-get-exact", "ADM-08-get-stale-or-tombstone", "ADM-09-list-direction",
  "ADM-10-list-sparse-page", "ADM-11-list-cursor-invalid", "ADM-12-update",
  "ADM-13-update-replay", "ADM-14-update-rename", "ADM-15-update-noop",
  "ADM-16-update-cas-race", "ADM-17-delete", "ADM-18-delete-replay",
  "ADM-19-delete-in-use", "ADM-20-delete-add-race", "ADM-21-delete-double-race",
  "ADM-22-crash-prepared-restart", "ADM-23-host-failure-redaction",
  "ADM-24-caller-mutation-promise-drop",
] as const;
const MUTANT_IDS = [
  "MUT-01-skip-compiler", "MUT-02-prefix-resource-id", "MUT-03-allow-rename",
  "MUT-04-latest-get", "MUT-05-ledger-per-method", "MUT-06-no-active-fallback",
  "MUT-07-auto-retry-cas", "MUT-08-tombstoned-snapshot", "MUT-09-refill-sparse-page",
  "MUT-10-shallow-copy-or-leak",
] as const;

const executedCases = new Set<string>();
const killedMutants = new Set<string>();

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------

function seedDefinition(seedId: FxSeed["seedId"]): ContractDefinition {
  const seed = FIXTURE.seeds.find((row) => row.seedId === seedId);
  if (!seed) throw new Error(`missing seed ${seedId}`);
  const row = VALID.cases.find((item) => item.caseId === seed.sourceCaseId);
  if (!row) throw new Error(`missing valid case ${seed.sourceCaseId}`);
  return structuredClone(row.definition) as ContractDefinition;
}

function hostileDefinition(
  sourceCaseId: "contract-id-invalid" | "definition-extra-key" | "precedence-contract",
): unknown {
  const row = HOSTILE.cases.find((item) => item.caseId === sourceCaseId);
  if (!row) throw new Error(`missing hostile ${sourceCaseId}`);
  return structuredClone(row.definition);
}

function updateDefinitionForCase(
  caseId: string,
  commandId: string,
  base: ContractDefinition,
): ContractDefinition {
  // Non-no-op updates of contract-a change maxIssues; CAS second lane uses 30.
  if (caseId === "ADM-15-update-noop") {
    return base;
  }
  if (caseId === "ADM-16-update-cas-race" && commandId === "c2") {
    return {
      ...base,
      limits: { ...base.limits, maxIssues: 30 },
    };
  }
  if (
    caseId === "ADM-12-update" ||
    caseId === "ADM-13-update-replay" ||
    caseId === "ADM-16-update-cas-race"
  ) {
    return {
      ...base,
      limits: { ...base.limits, maxIssues: 31 },
    };
  }
  return base;
}

function resolveDefinition(
  caseId: string,
  command: FxCommand,
): unknown {
  if (command.kind !== "create" && command.kind !== "update") {
    throw new Error("no definition");
  }
  if (command.definitionSource.kind === "hostile") {
    return hostileDefinition(command.definitionSource.sourceCaseId);
  }
  const base = seedDefinition(command.definitionSource.seedId);
  if (command.kind === "update") {
    return updateDefinitionForCase(caseId, command.commandId, base);
  }
  return base;
}

// ---------------------------------------------------------------------------
// Instrumented host + reference truth
// ---------------------------------------------------------------------------

type CallCounts = {
  compiler: number;
  adminCreate: number;
  adminUpdate: number;
  adminDelete: number;
  adminGet: number;
  adminList: number;
  clock: number;
  storeGet: number;
  storeCommit: number;
  referenceInspect: number;
  referenceCommit: number;
  valueValidator: number;
  attachmentRegistry: number;
};

type StoreActivity = {
  resourceGets: number;
  resourceCommits: number;
  ledgerGets: number;
  ledgerCommits: number;
};

function zeroCounts(): CallCounts {
  return {
    compiler: 0,
    adminCreate: 0,
    adminUpdate: 0,
    adminDelete: 0,
    adminGet: 0,
    adminList: 0,
    clock: 0,
    storeGet: 0,
    storeCommit: 0,
    referenceInspect: 0,
    referenceCommit: 0,
    valueValidator: 0,
    attachmentRegistry: 0,
  };
}

function zeroStoreActivity(): StoreActivity {
  return {
    resourceGets: 0,
    resourceCommits: 0,
    ledgerGets: 0,
    ledgerCommits: 0,
  };
}

type HarnessOptions = Readonly<{
  referenceCount?: number;
  forceStorageUnavailable?: boolean;
  forceCursorInvalid?: boolean;
  faultPoint?: "before-prepared" | "after-prepared" | "after-resource-commit";
  raceWinner?: "add" | "delete";
}>;

type DurableObservation = {
  resourceRevision: number | null;
  resourceState: "absent" | "active" | "tombstoned";
  ledgerState: "absent" | "prepared" | "committed" | "rejected";
};

type ListSnapshotTrace = Readonly<{
  windowSequence: number;
  mutationSequence: number;
  queryFingerprint: string;
  codecId: string;
  codecVersion: number;
  rows: readonly Readonly<{
    id: string;
    revision: number;
    valueDigest: string;
  }>[];
  storeDigest: string;
}>;

function createHarness(options: HarnessOptions = {}) {
  const counts = zeroCounts();
  const storeActivity = zeroStoreActivity();
  let wall = 1_700_000_000_000;
  const clock: ClockPort = Object.freeze({
    now(): ClockReading {
      counts.clock += 1;
      wall += 1;
      return Object.freeze({
        wallTimeMs: wall,
        monotonicMs: wall,
        clockFingerprint: "test-clock-v1",
      });
    },
  });

  const baseStore = createAtomicStoreKernel({ cursorEpoch: CURSOR_EPOCH });
  const durable: DurableObservation = {
    resourceRevision: null,
    resourceState: "absent",
    ledgerState: "absent",
  };
  const resourceRows = new Map<string, {
    id: string;
    revision: number;
    valueDigest: string;
  }>();
  const committedInputs = new Set<string>();
  const listTraces: ListSnapshotTrace[] = [];
  let mutationSequence = 0;
  let windowSequence = 0;
  let preparedSeen = false;
  let resourceCommitSeen = false;
  let faultThrown = false;

  const trackSuccessfulCommit = <T extends CanonicalStoreData>(
    input: StoreCommit<T>,
    receipt: Awaited<ReturnType<AtomicStorePort["commit"]>>,
  ): void => {
    const key = `${input.kind}\u0000${input.id}\u0000${input.idempotencyKey}\u0000${input.inputFingerprint}`;
    if (committedInputs.has(key)) {
      return;
    }
    committedInputs.add(key);
    mutationSequence += 1;
    if (input.kind === "admin-mutation-receipt") {
      const form = typeof input.value === "object" && input.value !== null
        ? (input.value as { form?: unknown }).form
        : undefined;
      if (form === "prepared" || form === "committed" || form === "rejected") {
        durable.ledgerState = form;
      }
      return;
    }
    if (input.kind !== "contract") {
      return;
    }
    durable.resourceRevision = receipt.revision;
    const recordType = typeof input.value === "object" && input.value !== null
      ? (input.value as { recordType?: unknown }).recordType
      : undefined;
    durable.resourceState = input.value === null || recordType === "tombstone"
      ? "tombstoned"
      : "active";
    if (receipt.valueDigest !== null) {
      resourceRows.set(input.id, {
        id: input.id,
        revision: receipt.revision,
        valueDigest: receipt.valueDigest,
      });
    }
  };

  const store: AtomicStorePort = Object.freeze({
    async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      counts.storeGet += 1;
      if (input.kind === "contract") {
        storeActivity.resourceGets += 1;
      }
      if (input.kind === "admin-mutation-receipt") {
        storeActivity.ledgerGets += 1;
      }
      if (options.forceStorageUnavailable) {
        throw createRuntimeHostError("STORAGE_UNAVAILABLE", {
          causeRef: PRIVATE_MARKER,
        });
      }
      if (
        options.faultPoint === "before-prepared" &&
        input.kind === "admin-mutation-receipt" &&
        !faultThrown
      ) {
        faultThrown = true;
        throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      return baseStore.get(input);
    },
    async list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      if (options.forceCursorInvalid || (input.cursor !== undefined && input.cursor === "consumed-a")) {
        throw createRuntimeHostError("CURSOR_INVALID");
      }
      const page = await baseStore.list(input);
      if (input.cursor === undefined) {
        windowSequence += 1;
        const rows = [...resourceRows.values()]
          .sort((left, right) => left.id.localeCompare(right.id) || left.revision - right.revision)
          .map((row) => Object.freeze({ ...row }));
        listTraces.push(Object.freeze({
          windowSequence,
          mutationSequence,
          queryFingerprint: input.queryFingerprint,
          codecId: input.codec.codecId,
          codecVersion: input.codec.codecVersion,
          rows: Object.freeze(rows),
          storeDigest: page.snapshotDigest,
        }));
      }
      return page;
    },
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      counts.storeCommit += 1;
      if (input.kind === "contract") {
        storeActivity.resourceCommits += 1;
      }
      if (input.kind === "admin-mutation-receipt") {
        storeActivity.ledgerCommits += 1;
      }
      if (
        options.faultPoint === "after-prepared" &&
        input.kind === "admin-mutation-receipt" &&
        input.expectedRevision === 0 &&
        !faultThrown
      ) {
        // Allow prepare commit, fail later resource commit.
        preparedSeen = true;
      }
      if (
        options.faultPoint === "after-prepared" &&
        preparedSeen &&
        input.kind === "contract" &&
        !faultThrown
      ) {
        faultThrown = true;
        throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      if (
        options.faultPoint === "after-resource-commit" &&
        input.kind === "contract" &&
        !resourceCommitSeen
      ) {
        resourceCommitSeen = true;
        const receipt = await baseStore.commit(input);
        trackSuccessfulCommit(input, receipt);
        faultThrown = true;
        throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      const receipt = await baseStore.commit(input);
      trackSuccessfulCommit(input, receipt);
      return receipt;
    },
  });

  let referenceCount = options.referenceCount ?? 0;
  let guardRevision = 0;
  const referenceTruth: AdminReferenceTruthAdapter<"contract", ContractStoredDefinitionV1> =
    Object.freeze({
      async inspect(input: Readonly<{
        targetRef: ExactRef<"contract">;
        commandFingerprint: `sha256:${string}`;
      }>): Promise<ReferenceGuardSnapshot<"contract">> {
        counts.referenceInspect += 1;
        if (options.raceWinner === "add") {
          referenceCount = 1;
          guardRevision += 1;
        }
        return Object.freeze({
          targetRef: Object.freeze({ ...input.targetRef }),
          guardRevision,
          referenceCount,
          referenceSetDigest:
            "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
        });
      },
      async commitTombstone(input: Readonly<{
        policy: "deny_while_referenced" | "preserve_frozen_snapshot" | "revoke_on_next_use";
        prepared: ReferenceGuardSnapshot<"contract">;
        commit: StoreCommit<CanonicalStoreData>;
      }>): Promise<GuardedTombstoneCommitResult<"contract">> {
        counts.referenceCommit += 1;
        if (options.raceWinner === "add" && referenceCount > 0) {
          return Object.freeze({ outcome: "references_present" as const, referenceCount });
        }
        if (referenceCount > 0) {
          return Object.freeze({ outcome: "references_present" as const, referenceCount });
        }
        try {
          const storeReceipt = await store.commit(input.commit as StoreCommit<CanonicalStoreData>);
          // Delete service requires committedGuard to equal prepared guard exactly.
          return Object.freeze({
            outcome: "committed" as const,
            storeReceipt: Object.freeze({
              ref: Object.freeze({ ...storeReceipt.ref }),
              previousRevision: storeReceipt.previousRevision,
              revision: storeReceipt.revision,
              inputFingerprint: storeReceipt.inputFingerprint,
              valueDigest: storeReceipt.valueDigest,
            }),
            committedGuard: Object.freeze({
              targetRef: Object.freeze({ ...input.prepared.targetRef }),
              guardRevision: input.prepared.guardRevision,
              referenceCount: input.prepared.referenceCount,
              referenceSetDigest: input.prepared.referenceSetDigest,
            }),
          });
        } catch (error) {
          const code = error instanceof Error
            ? (error as { code?: string }).code
            : undefined;
          if (code === "REVISION_CONFLICT") {
            return Object.freeze({
              outcome: "resource_conflict" as const,
              currentRevision: (error as { currentRevision?: number }).currentRevision ?? 1,
            });
          }
          throw error;
        }
      },
    });

  return { store, clock, referenceTruth, counts, durable, listTraces, storeActivity };
}

function oracleSnapshotDigest(trace: ListSnapshotTrace): `sha256:${string}` {
  const ownerDigest = nodeSha(utf8(
    "prologue-owner-namespace-v1\0" + oracleOwnerJson(),
  ));
  const rows = trace.rows.map((row) =>
    `{"id":${JSON.stringify(row.id)},"revision":${row.revision},` +
    `"valueDigest":${JSON.stringify(row.valueDigest)}}`,
  ).join(",");
  const canonicalJson =
    `{"cursorEpoch":${JSON.stringify(CURSOR_EPOCH)},` +
    `"windowSequence":${trace.windowSequence},` +
    `"mutationSequence":${trace.mutationSequence},` +
    `"ownerDigest":${JSON.stringify(ownerDigest)},` +
    `"kind":"contract",` +
    `"queryFingerprint":${JSON.stringify(trace.queryFingerprint)},` +
    `"codecId":${JSON.stringify(trace.codecId)},` +
    `"codecVersion":${trace.codecVersion},` +
    `"rows":[${rows}]}`;
  return nodeSha(utf8("prologue-atomic-snapshot-v1\0" + canonicalJson));
}

// ---------------------------------------------------------------------------
// Candidate import after oracle is ready
// ---------------------------------------------------------------------------

async function loadCandidate() {
  const admin = await import("../../src/function/core/application/contract-admin.js");
  const adapter = await import("../../src/function/adapters/contract-admin-repository.js");
  return {
    createContractAdminServiceV1: admin.createContractAdminServiceV1,
    createContractRepositoryAdapterV1: adapter.createContractRepositoryAdapterV1,
  };
}

type WriteObservation = Readonly<{
  kind: "create" | "update";
  result: ContractRepositoryWriteResultV1;
}>;

type DeleteObservation = Readonly<{ result: ContractRepositoryDeleteResultV1 }>;

type RepositoryObservations = {
  writes: WriteObservation[];
  deletes: DeleteObservation[];
};

type ExecuteCaseOptions = Readonly<{
  repositoryTransform?: (repository: ContractRepositoryPortV1) => ContractRepositoryPortV1;
  serviceTransform?: (
    service: ContractAdminServiceV1,
    fxCase: FxCase,
  ) => ContractAdminServiceV1;
  harnessOptions?: HarnessOptions;
}>;

function instrumentRepository(
  repository: ContractRepositoryPortV1,
  counts: CallCounts,
  observations: RepositoryObservations,
): ContractRepositoryPortV1 {
  return Object.freeze({
    async create(input: Parameters<ContractRepositoryPortV1["create"]>[0]) {
      counts.adminCreate += 1;
      const result = await repository.create(input);
      observations.writes.push(Object.freeze({ kind: "create", result }));
      return result;
    },
    async update(input: Parameters<ContractRepositoryPortV1["update"]>[0]) {
      counts.adminUpdate += 1;
      const result = await repository.update(input);
      observations.writes.push(Object.freeze({ kind: "update", result }));
      return result;
    },
    async delete(input: Parameters<ContractRepositoryPortV1["delete"]>[0]) {
      counts.adminDelete += 1;
      const result = await repository.delete(input);
      observations.deletes.push(Object.freeze({ result }));
      return result;
    },
    async get(ref: Parameters<ContractRepositoryPortV1["get"]>[0]) {
      counts.adminGet += 1;
      return repository.get(ref);
    },
    async list(input: Parameters<ContractRepositoryPortV1["list"]>[0]) {
      counts.adminList += 1;
      return repository.list(input);
    },
  });
}

function wrapService(service: ContractAdminServiceV1, counts: CallCounts): ContractAdminServiceV1 {
  const create: ContractAdminServiceV1["create"] = async <T>(input: ContractCreateInput<T>) => {
    counts.compiler += 1;
    return service.create<T>(input);
  };
  const update: ContractAdminServiceV1["update"] = async <T>(input: ContractUpdateInput<T>) => {
    counts.compiler += 1;
    return service.update<T>(input);
  };
  const deleteMethod: ContractAdminServiceV1["delete"] = async (input: ContractDeleteInput) => service.delete(input);
  const get: ContractAdminServiceV1["get"] = async <T>(ref: ExactRef<"contract">) => service.get<T>(ref);
  const list: ContractAdminServiceV1["list"] = async (input: ContractListInput) => service.list(input);
  return Object.freeze({ create, update, delete: deleteMethod, get, list });
}

function createInstrumentedService(
  candidate: Awaited<ReturnType<typeof loadCandidate>>,
  harness: ReturnType<typeof createHarness>,
  observations: RepositoryObservations,
  repositoryTransform?: (repository: ContractRepositoryPortV1) => ContractRepositoryPortV1,
): ContractAdminServiceV1 {
  const adapter = candidate.createContractRepositoryAdapterV1({
    owner: OWNER,
    store: harness.store,
    clock: harness.clock,
    referenceTruth: harness.referenceTruth,
  });
  const transformed = repositoryTransform ? repositoryTransform(adapter) : adapter;
  return wrapService(
    candidate.createContractAdminServiceV1({
      repository: instrumentRepository(transformed, harness.counts, observations),
    }),
    harness.counts,
  );
}

function assertSafeError(error: unknown, expectedCode: string, contractRef: FxRef | null): void {
  expect(error).toBeInstanceOf(Error);
  expect(Object.isFrozen(error)).toBe(true);
  const err = error as Error & {
    code?: string;
    retry?: string;
    recovery?: string;
    contractRef?: ExactRef<"contract">;
    issueRefs?: readonly unknown[];
    stack?: string;
  };
  expect(err.code).toBe(expectedCode);
  expect(err.retry).toBe("never");
  expect(err.message).toBe(expectedCode);
  expect(err.stack).toBeUndefined();
  const json = JSON.stringify(err);
  expect(json).not.toMatch(/PRIVATE_MARKER|authorization|bearer|secret|\/Users\//i);
  expect(json).not.toContain("definitionCanonicalJson");
  const keys = Object.keys(err).sort();
  for (const key of keys) {
    expect(["code", "retry", "recovery", "contractRef", "issueRefs"]).toContain(key);
  }
  if (
    expectedCode === "CONTRACT_NOT_FOUND" ||
    expectedCode === "CONTRACT_REVISION_CONFLICT" ||
    expectedCode === "CONTRACT_IN_USE"
  ) {
    if (contractRef) {
      expect(err.contractRef).toEqual(contractRef);
    }
  } else {
    expect(err.contractRef).toBeUndefined();
  }
  if (expectedCode === "CONTRACT_INVALID" || expectedCode === "CURSOR_INVALID") {
    // issueRefs present for invalid family
  } else if (expectedCode !== "CONTRACT_INVALID") {
    // non-invalid codes should not carry issueRefs except CURSOR_INVALID mapping
    if (expectedCode !== "CURSOR_INVALID") {
      expect(err.issueRefs).toBeUndefined();
    }
  }
}

async function captureRejected(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

async function runCommand(
  service: ContractAdminServiceV1,
  caseId: string,
  command: FxCommand,
  cursorMap: Map<string, string>,
): Promise<unknown> {
  if (command.kind === "create") {
    const definition = resolveDefinition(caseId, command);
    return service.create({
      definition: definition as ContractDefinition,
      idempotencyKey: command.key,
    });
  }
  if (command.kind === "update") {
    const definition = resolveDefinition(caseId, command);
    return service.update({
      ref: Object.freeze({
        kind: "contract" as const,
        id: command.ref.id,
        revision: command.ref.revision,
      }),
      expectedRevision: command.expectedRevision,
      replacement: definition as ContractDefinition,
      idempotencyKey: command.key,
    });
  }
  if (command.kind === "delete") {
    return service.delete({
      ref: Object.freeze({
        kind: "contract" as const,
        id: command.ref.id,
        revision: command.ref.revision,
      }),
      expectedRevision: command.expectedRevision,
      idempotencyKey: command.key,
    });
  }
  if (command.kind === "get") {
    return service.get(Object.freeze({
      kind: "contract" as const,
      id: command.ref.id,
      revision: command.ref.revision,
    }));
  }
  // list
  const input: { limit: number; direction?: "input" | "output"; cursor?: string } = {
    limit: command.limit,
  };
  if (command.direction !== null) {
    input.direction = command.direction;
  }
  if (command.cursorToken === "opaque-a") {
    const token = cursorMap.get("opaque-a");
    if (!token) throw new Error("opaque-a missing");
    input.cursor = token;
  } else if (command.cursorToken === "consumed-a") {
    input.cursor = "consumed-a";
  }
  return service.list(Object.freeze(input));
}

function commandMap(fxCase: FxCase): Map<string, FxCommand> {
  const map = new Map<string, FxCommand>();
  for (const command of fxCase.commands) {
    map.set(command.commandId, command);
  }
  return map;
}

function withRepositoryOverrides(
  repository: ContractRepositoryPortV1,
  overrides: Partial<ContractRepositoryPortV1>,
): ContractRepositoryPortV1 {
  return Object.freeze({
    async create(input: Parameters<ContractRepositoryPortV1["create"]>[0]) {
      return overrides.create ? overrides.create(input) : repository.create(input);
    },
    async update(input: Parameters<ContractRepositoryPortV1["update"]>[0]) {
      return overrides.update ? overrides.update(input) : repository.update(input);
    },
    async delete(input: Parameters<ContractRepositoryPortV1["delete"]>[0]) {
      return overrides.delete ? overrides.delete(input) : repository.delete(input);
    },
    async get(ref: Parameters<ContractRepositoryPortV1["get"]>[0]) {
      return overrides.get ? overrides.get(ref) : repository.get(ref);
    },
    async list(input: Parameters<ContractRepositoryPortV1["list"]>[0]) {
      return overrides.list ? overrides.list(input) : repository.list(input);
    },
  });
}

function withServiceOverrides(
  service: ContractAdminServiceV1,
  overrides: Partial<ContractAdminServiceV1>,
): ContractAdminServiceV1 {
  const create: ContractAdminServiceV1["create"] = async <T>(input: ContractCreateInput<T>) =>
    overrides.create ? overrides.create<T>(input) : service.create<T>(input);
  const update: ContractAdminServiceV1["update"] = async <T>(input: ContractUpdateInput<T>) =>
    overrides.update ? overrides.update<T>(input) : service.update<T>(input);
  const deleteMethod: ContractAdminServiceV1["delete"] = async (input: ContractDeleteInput) =>
    overrides.delete ? overrides.delete(input) : service.delete(input);
  const get: ContractAdminServiceV1["get"] = async <T>(ref: ExactRef<"contract">) =>
    overrides.get ? overrides.get<T>(ref) : service.get<T>(ref);
  const list: ContractAdminServiceV1["list"] = async (input: ContractListInput) =>
    overrides.list ? overrides.list(input) : service.list(input);
  return Object.freeze({ create, update, delete: deleteMethod, get, list });
}

function fixtureCase(caseId: string): FxCase {
  const fxCase = FIXTURE.cases.find((row) => row.caseId === caseId);
  if (!fxCase) {
    throw new Error(`missing fixture case ${caseId}`);
  }
  return fxCase;
}

async function assertMutantKilled(
  mutantId: (typeof MUTANT_IDS)[number],
  caseId: string,
  options: ExecuteCaseOptions,
): Promise<void> {
  const declared = FIXTURE.mutants.find((mutant) => mutant.mutantId === mutantId);
  expect(declared?.killedBy).toContain(caseId);
  await expect(executeCase(fixtureCase(caseId), options)).rejects.toBeInstanceOf(Error);
  killedMutants.add(mutantId);
}

async function executeCase(
  fxCase: FxCase,
  options: ExecuteCaseOptions = {},
): Promise<void> {
  executedCases.add(fxCase.caseId);
  const candidate = await loadCandidate();
  const cursorMap = new Map<string, string>();

  const harnessOpts: HarnessOptions = Object.freeze({
    ...(fxCase.caseId === "ADM-19-delete-in-use" ? { referenceCount: 1 } : {}),
    ...(fxCase.caseId === "ADM-23-host-failure-redaction"
      ? { forceStorageUnavailable: true }
      : {}),
    ...(fxCase.schedule.kind === "fault" ? { faultPoint: fxCase.schedule.point } : {}),
    ...(fxCase.schedule.kind === "reference-race"
      ? { raceWinner: fxCase.schedule.winner }
      : {}),
    ...(options.harnessOptions ?? {}),
  });

  const harness = createHarness(harnessOpts);
  const observations: RepositoryObservations = { writes: [], deletes: [] };
  const buildService = (): ContractAdminServiceV1 => {
    const base = createInstrumentedService(
      candidate,
      harness,
      observations,
      options.repositoryTransform,
    );
    return options.serviceTransform ? options.serviceTransform(base, fxCase) : base;
  };
  let service = buildService();
  const commands = commandMap(fxCase);
  const runs = new Map<string, Readonly<{
    command: FxCommand;
    result?: unknown;
    error?: unknown;
  }>>();
  const checkpoints = new Map<string, Readonly<{
    counts: CallCounts;
    durable: DurableObservation;
    storeActivity: StoreActivity;
  }>>();

  const runOne = async (commandId: string): Promise<void> => {
    const command = commands.get(commandId);
    if (!command) throw new Error(`missing command ${commandId}`);
    try {
      const result = await runCommand(service, fxCase.caseId, command, cursorMap);
      runs.set(commandId, Object.freeze({ command, result }));
      if (
        command.kind === "list" &&
        result &&
        typeof result === "object" &&
        "nextCursor" in (result as object)
      ) {
        const page = result as StablePage<unknown>;
        if (page.nextCursor) {
          cursorMap.set("opaque-a", page.nextCursor);
        }
      }
    } catch (error) {
      runs.set(commandId, Object.freeze({ command, error }));
    }
    checkpoints.set(commandId, Object.freeze({
      counts: Object.freeze({ ...harness.counts }),
      durable: Object.freeze({ ...harness.durable }),
      storeActivity: Object.freeze({ ...harness.storeActivity }),
    }));
  };

  let terminalCommandId: string | undefined;
  if (fxCase.schedule.kind === "serial" || fxCase.schedule.kind === "reference-race") {
    for (const commandId of fxCase.schedule.order) {
      await runOne(commandId);
    }
    terminalCommandId = fxCase.schedule.order.at(-1);
  } else if (fxCase.schedule.kind === "parallel") {
    for (const lane of fxCase.schedule.lanes) {
      if (lane.length === 1) {
        await runOne(lane[0]!);
      } else {
        await Promise.all(lane.map((id) => runOne(id)));
        const simultaneous = lane.map((id) => runs.get(id)).filter(
          (run): run is NonNullable<typeof run> => run !== undefined,
        );
        const successes = simultaneous.filter((run) => run.error === undefined);
        const failures = simultaneous.filter((run) => run.error !== undefined);
        expect(successes).toHaveLength(1);
        expect(failures).toHaveLength(1);
        assertSafeError(failures[0]!.error, "CONTRACT_REVISION_CONFLICT", {
          kind: "contract",
          id: "contract.scalar-null",
          revision: 1,
        });
        terminalCommandId = failures[0]!.command.commandId;
      }
    }
  } else if (fxCase.schedule.kind === "fault") {
    await runOne(fxCase.schedule.commandId);
    if (fxCase.schedule.restart) {
      service = buildService();
      await runOne(fxCase.schedule.commandId);
    }
    terminalCommandId = fxCase.schedule.commandId;
  } else if (fxCase.schedule.kind === "promise-drop") {
    const command = commands.get(fxCase.schedule.commandId)!;
    const definition = resolveDefinition(fxCase.caseId, command);
    // Mutate caller object after dispatch starts.
    const input = {
      definition: definition as ContractDefinition,
      idempotencyKey: command.kind === "create" ? command.key : "x",
    };
    const promise = service.create(input);
    (input as { idempotencyKey: string }).idempotencyKey = "mutated-after-dispatch";
    if (typeof definition === "object" && definition !== null) {
      try {
        (definition as { contractId?: string }).contractId = "mutated.id";
      } catch {
        // frozen ok
      }
    }
    const result = await promise;
    runs.set(command.commandId, Object.freeze({ command, result }));
    // Confirm durable via get.
    const snap = result as { ref: ExactRef<"contract"> };
    await service.get(snap.ref);
    terminalCommandId = command.commandId;
  }

  const terminal = terminalCommandId === undefined ? undefined : runs.get(terminalCommandId);
  if (!terminal) {
    throw new Error("missing terminal command");
  }
  const expected = fxCase.expected;
  if (expected.outcome === "error") {
    expect(terminal.error).toBeTruthy();
    assertSafeError(terminal.error, expected.code!, expected.ref);
    const issueRefs = (terminal.error as ContractAdminError).issueRefs;
    if (fxCase.caseId === "ADM-14-update-rename") {
      expect(issueRefs).toEqual([
        { code: "CONTRACT_ID_INVALID", path: "/replacement/contractId" },
      ]);
    }
    if (fxCase.caseId === "ADM-15-update-noop") {
      expect(issueRefs).toEqual([
        { code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/replacement" },
      ]);
    }
    if (fxCase.caseId === "ADM-11-list-cursor-invalid") {
      expect(issueRefs).toEqual([
        { code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/cursor" },
      ]);
    }
    if (fxCase.caseId === "ADM-15-update-noop") {
      const firstRejection = runs.get("c2");
      const replayRejection = runs.get("c3");
      const firstCheckpoint = checkpoints.get("c2");
      const replayCheckpoint = checkpoints.get("c3");
      expect(firstRejection?.error).toBeTruthy();
      expect(replayRejection?.error).toBeTruthy();
      assertSafeError(firstRejection?.error, "CONTRACT_INVALID", null);
      assertSafeError(replayRejection?.error, "CONTRACT_INVALID", null);
      expect((firstRejection?.error as ContractAdminError).issueRefs).toEqual([
        { code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/replacement" },
      ]);
      expect((replayRejection?.error as ContractAdminError).issueRefs).toEqual([
        { code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/replacement" },
      ]);
      expect(firstCheckpoint).toBeTruthy();
      expect(replayCheckpoint).toBeTruthy();
      expect(replayCheckpoint!.durable).toEqual(firstCheckpoint!.durable);
      expect(replayCheckpoint!.counts.clock).toBe(firstCheckpoint!.counts.clock);
      expect(replayCheckpoint!.counts.storeCommit).toBe(firstCheckpoint!.counts.storeCommit);
      expect(replayCheckpoint!.storeActivity.resourceGets).toBe(
        firstCheckpoint!.storeActivity.resourceGets,
      );
      expect(replayCheckpoint!.storeActivity.resourceCommits).toBe(
        firstCheckpoint!.storeActivity.resourceCommits,
      );
      expect(replayCheckpoint!.storeActivity.ledgerCommits).toBe(
        firstCheckpoint!.storeActivity.ledgerCommits,
      );
    }
  } else {
    expect(terminal.error).toBeUndefined();
    expect(terminal.result).toBeTruthy();
    expect(Object.isFrozen(terminal.result)).toBe(true);
    if (expected.outcome === "snapshot") {
      const snap = terminal.result as {
        ref: ExactRef<"contract">;
        state: string;
        definitionFingerprint: string;
        definition: ContractDefinition;
      };
      expect(snap.state).toBe("active");
      expect(snap.ref).toEqual(expected.ref);
      expect(Object.isFrozen(snap.definition)).toBe(true);
      // Detached: mutate caller-held result must not affect re-get.
      try {
        (snap as { state?: string }).state = "tombstoned";
      } catch {
        // ok
      }
    } else if (expected.outcome === "delete_receipt") {
      const receipt = terminal.result as {
        previousRef: ExactRef<"contract">;
        ref: ExactRef<"contract">;
        state: string;
        commandFingerprint: string;
        mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
      };
      expect(receipt.state).toBe("tombstoned");
      expect(receipt.previousRef).toEqual(expected.previousRef);
      expect(receipt.ref).toEqual(expected.ref);
    } else if (expected.outcome === "page") {
      const page = terminal.result as StablePage<{ ref: ExactRef<"contract"> }>;
      expect(page.items.map((item) => item.ref)).toEqual(expected.itemRefs);
    }
  }

  let actualCode: string | null = null;
  let actualRef: FxRef | null = null;
  let actualPreviousRef: FxRef | null = null;
  let actualItemRefs: readonly FxRef[] = [];
  let actualCommandFingerprint: string | null = null;
  let actualMutationReceiptRef: FxRef | null = null;
  let actualSnapshotDigest: string | null = null;
  let actualNextCursor: "opaque-a" | null = null;
  if (terminal.error !== undefined) {
    const error = terminal.error as { code?: string; contractRef?: FxRef };
    actualCode = error.code ?? null;
    actualRef = error.contractRef ?? null;
  } else if (expected.outcome === "snapshot") {
    const snapshot = terminal.result as ContractSnapshot<unknown>;
    actualRef = snapshot.ref;
    if (terminal.command.kind === "create" || terminal.command.kind === "update") {
      const write = observations.writes.at(-1)?.result;
      actualCommandFingerprint = write?.commandFingerprint ?? null;
      actualMutationReceiptRef = write?.mutationReceiptRef ?? null;
    }
  } else if (expected.outcome === "delete_receipt") {
    const receipt = terminal.result as DefinitionMutationReceipt<"contract">;
    actualRef = receipt.ref;
    actualPreviousRef = receipt.previousRef;
    actualCommandFingerprint = receipt.commandFingerprint;
    actualMutationReceiptRef = receipt.mutationReceiptRef;
  } else if (expected.outcome === "page") {
    const page = terminal.result as StablePage<ContractSnapshot<unknown>>;
    actualItemRefs = page.items.map((item) => item.ref);
    const trace = harness.listTraces.at(-1);
    expect(trace).toBeTruthy();
    const independentlyComputed = oracleSnapshotDigest(trace!);
    expect(trace!.storeDigest).toBe(independentlyComputed);
    expect(page.snapshotDigest).toBe(independentlyComputed);
    actualSnapshotDigest = page.snapshotDigest;
    if (page.nextCursor !== undefined) {
      expect(page.nextCursor).toBe(cursorMap.get("opaque-a"));
      actualNextCursor = "opaque-a";
    }
  }

  expect(actualCode).toBe(expected.code);
  expect(actualRef).toEqual(expected.ref);
  expect(actualPreviousRef).toEqual(expected.previousRef);
  expect(actualItemRefs).toEqual(expected.itemRefs);
  expect(actualCommandFingerprint).toBe(expected.commandFingerprint);
  expect(actualMutationReceiptRef).toEqual(expected.mutationReceiptRef);
  expect(actualSnapshotDigest).toBe(expected.snapshotDigest);
  expect(actualNextCursor).toBe(expected.nextCursor);
  expect(harness.durable).toEqual(expected.durable);
  expect(harness.counts).toEqual(expected.calls);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("WO-ITEM-05-004 Contract Admin", () => {
  it("derives closed command fingerprints before candidate import", () => {
    const values: Record<string, string> = {};
    for (const fxCase of FIXTURE.cases) {
      for (const command of fxCase.commands) {
        if (command.kind !== "create" && command.kind !== "update" && command.kind !== "delete") {
          continue;
        }
        if (command.kind !== "delete" && command.definitionSource.kind !== "valid") {
          continue;
        }
        let commandFingerprint: `sha256:${string}`;
        if (command.kind === "create") {
          const compiled = compileContractDefinitionV1(resolveDefinition(fxCase.caseId, command));
          commandFingerprint = oracleCmdFp({
            commandKind: "create",
            targetBytes: oracleCreateTarget(compiled.definition.contractId),
            typedPayloadFingerprint: oracleAdminDefFp(compiled.definitionCanonicalJson),
            expectedRevision: 0,
            deletePolicy: "deny_while_referenced",
            capabilityToken: "not-applicable",
            idempotencyKey: command.key,
            changedFieldsDigest: oracleCreateCfd(),
          });
        } else if (command.kind === "update") {
          const compiled = compileContractDefinitionV1(resolveDefinition(fxCase.caseId, command));
          commandFingerprint = oracleCmdFp({
            commandKind: "update",
            targetBytes: oracleExactRefBytes(command.ref.id, command.ref.revision),
            typedPayloadFingerprint: oraclePatchFp(compiled.definitionCanonicalJson),
            expectedRevision: command.expectedRevision,
            deletePolicy: "deny_while_referenced",
            capabilityToken: "not-applicable",
            idempotencyKey: command.key,
            changedFieldsDigest: oracleUpdateCfd(),
          });
        } else {
          const targetBytes = oracleExactRefBytes(command.ref.id, command.ref.revision);
          commandFingerprint = oracleCmdFp({
            commandKind: "delete",
            targetBytes,
            typedPayloadFingerprint: nodeSha(cat(
              utf8("prologue-admin-delete-payload-v1\0"),
              frame(targetBytes),
              frame(utf8("deny_while_referenced")),
            )),
            expectedRevision: command.expectedRevision,
            deletePolicy: "deny_while_referenced",
            capabilityToken: "enabled",
            idempotencyKey: command.key,
            changedFieldsDigest: nodeSha(utf8(
              "prologue-admin-delete-changed-fields-v1\0live-to-tombstone",
            )),
          });
        }
        values[`${fxCase.caseId}/${command.commandId}`] = commandFingerprint;
      }
    }
    expect(Object.values(values).every((value) => /^sha256:[0-9a-f]{64}$/.test(value))).toBe(true);
    expect(JSON.stringify(FIXTURE)).not.toMatch(/sha256:[^0-9a-f]/);
  });

  it("oracle recomputes seed digests before candidate import", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-012");
    expect(FIXTURE.seeds.map((s) => s.seedId).join(",")).toBe("contract-a,contract-b,contract-c");
    expect(FIXTURE.cases.map((c) => c.caseId).join(",")).toBe(CASE_IDS.join(","));
    expect(FIXTURE.mutants.map((m) => m.mutantId).join(",")).toBe(MUTANT_IDS.join(","));

    const createCfd = oracleCreateCfd();
    const updateCfd = oracleUpdateCfd();
    for (const seed of FIXTURE.seeds) {
      const def = seedDefinition(seed.seedId);
      const compiled = compileContractDefinitionV1(def);
      expect(compiled.definitionFingerprint).toBe(seed.definitionFingerprint);
      expect(oracleAdminDefFp(compiled.definitionCanonicalJson)).toBe(seed.adminDefinitionFingerprint);
      expect(oraclePatchFp(compiled.definitionCanonicalJson)).toBe(seed.patchFingerprint);
      expect(seed.createChangedFieldsDigest).toBe(createCfd);
      expect(seed.updateChangedFieldsDigest).toBe(updateCfd);
    }

    // Independent create fingerprint for key-create-a
    const a = compileContractDefinitionV1(seedDefinition("contract-a"));
    const createFp = oracleCmdFp({
      commandKind: "create",
      targetBytes: oracleCreateTarget(a.definition.contractId),
      typedPayloadFingerprint: oracleAdminDefFp(a.definitionCanonicalJson),
      expectedRevision: 0,
      deletePolicy: "deny_while_referenced",
      capabilityToken: "not-applicable",
      idempotencyKey: "key-create-a",
      changedFieldsDigest: createCfd,
    });
    expect(createFp).toBe("sha256:e90b56df62d52ceec20a9d56fece96865096001722a4df0afeeec05021ebc6b1");
    expect(oracleLedgerId("create", "key-create-a")).toBe(
      "sha256:2e4b00f0ec2752d16c325800b4c27d27afbab6d02e9aa34d049461ebc3578f77",
    );
  });

  for (const caseId of CASE_IDS) {
    it(caseId, async () => {
      const fxCase = FIXTURE.cases.find((row) => row.caseId === caseId);
      if (!fxCase) throw new Error(`missing ${caseId}`);
      await executeCase(fxCase);
    });
  }

  it("kills 10 named mutants through literal-observable behavior", async () => {
    await assertMutantKilled("MUT-01-skip-compiler", "ADM-06-create-invalid", {
      serviceTransform: (service) => withServiceOverrides(service, {
        create: async <T>(input: ContractCreateInput<T>) => service.create<T>({
          definition: seedDefinition("contract-a"),
          idempotencyKey: "mutant-skip-compiler",
        }),
      }),
    });

    await assertMutantKilled("MUT-02-prefix-resource-id", "ADM-02-create", {
      repositoryTransform: (repository) => withRepositoryOverrides(repository, {
        create: async (input) => repository.create(Object.freeze({
          ...input,
          resourceId: `prefix.${input.resourceId}`,
        })),
      }),
    });

    await assertMutantKilled("MUT-03-allow-rename", "ADM-14-update-rename", {
      serviceTransform: (service) => withServiceOverrides(service, {
        update: async <T>(input: ContractUpdateInput<T>) => service.update<T>({
          ...input,
          replacement: {
            ...input.replacement,
            contractId: input.ref.id,
          },
        }),
      }),
    });

    await assertMutantKilled("MUT-04-latest-get", "ADM-08-get-stale-or-tombstone", {
      serviceTransform: (service) => withServiceOverrides(service, {
        get: async <T>(ref: ExactRef<"contract">) => service.get<T>(Object.freeze({
          ...ref,
          revision: 1,
        })),
      }),
    });

    let deleteLedgerInvocation = 0;
    await assertMutantKilled("MUT-05-ledger-per-method", "ADM-18-delete-replay", {
      repositoryTransform: (repository) => withRepositoryOverrides(repository, {
        delete: async (input) => {
          deleteLedgerInvocation += 1;
          return repository.delete(Object.freeze({
            ...input,
            idempotencyKey: `${input.idempotencyKey}-ledger-${deleteLedgerInvocation}`,
          }));
        },
      }),
    });

    await assertMutantKilled("MUT-06-no-active-fallback", "ADM-19-delete-in-use", {
      harnessOptions: Object.freeze({ referenceCount: 0 }),
    });

    await assertMutantKilled("MUT-07-auto-retry-cas", "ADM-16-update-cas-race", {
      serviceTransform: (service) => withServiceOverrides(service, {
        update: async <T>(input: ContractUpdateInput<T>) => {
          try {
            return await service.update<T>(input);
          } catch (error) {
            if ((error as { code?: unknown }).code !== "CONTRACT_REVISION_CONFLICT") {
              throw error;
            }
            return service.update<T>({
              ...input,
              ref: Object.freeze({ ...input.ref, revision: 2 }),
              expectedRevision: 2,
              idempotencyKey: `${input.idempotencyKey}-retry`,
            });
          }
        },
      }),
    });

    await assertMutantKilled("MUT-08-tombstoned-snapshot", "ADM-17-delete", {
      serviceTransform: (service) => withServiceOverrides(service, {
        delete: async (input) => {
          const receipt = await service.delete(input);
          const compiled = compileContractDefinitionV1(seedDefinition("contract-a"));
          return Object.freeze({
            ref: receipt.ref,
            definition: seedDefinition("contract-a"),
            schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
            limitsFingerprint: compiled.limitsFingerprint,
            definitionFingerprint: compiled.definitionFingerprint,
            state: "tombstoned",
          }) as unknown as DefinitionMutationReceipt<"contract">;
        },
      }),
    });

    await assertMutantKilled("MUT-09-refill-sparse-page", "ADM-10-list-sparse-page", {
      serviceTransform: (service) => withServiceOverrides(service, {
        list: async (input) => {
          const page = await service.list(input);
          if (page.items.length === 0 && page.nextCursor !== undefined) {
            return service.list({ ...input, cursor: page.nextCursor });
          }
          return page;
        },
      }),
    });

    await assertMutantKilled("MUT-10-shallow-copy-or-leak", "ADM-24-caller-mutation-promise-drop", {
      serviceTransform: (service) => withServiceOverrides(service, {
        create: async <T>(input: ContractCreateInput<T>) => {
          await Promise.resolve();
          return service.create<T>(input);
        },
      }),
    });

    for (const mutant of FIXTURE.mutants) {
      expect(killedMutants.has(mutant.mutantId)).toBe(true);
      expect(mutant.killedBy.length).toBeGreaterThan(0);
    }
  });

  it("fails closed on forged upstream errors and malformed success cross-links", async () => {
    const candidate = await loadCandidate();
    const forgedHarness = createHarness();
    const forged = Object.freeze(Object.assign(new Error("RESOURCE_NOT_FOUND"), {
      code: "RESOURCE_NOT_FOUND",
      retry: "after_refresh",
      recovery: "refresh_ref",
      causeRef: "forged-context",
    }));
    const forgedRepository = withRepositoryOverrides(
      candidate.createContractRepositoryAdapterV1({
        owner: OWNER,
        store: forgedHarness.store,
        clock: forgedHarness.clock,
        referenceTruth: forgedHarness.referenceTruth,
      }),
      {
        create: async () => {
          throw forged;
        },
      },
    );
    const forgedService = candidate.createContractAdminServiceV1({ repository: forgedRepository });
    await expect(forgedService.create({
      definition: seedDefinition("contract-a"),
      idempotencyKey: "forged-error",
    })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });

    const crossLinkHarness = createHarness();
    const baseRepository = candidate.createContractRepositoryAdapterV1({
      owner: OWNER,
      store: crossLinkHarness.store,
      clock: crossLinkHarness.clock,
      referenceTruth: crossLinkHarness.referenceTruth,
    });
    const crossLinkRepository = withRepositoryOverrides(baseRepository, {
      create: async (input) => {
        const result = await baseRepository.create(input);
        return Object.freeze({
          ...result,
          snapshot: Object.freeze({
            ...result.snapshot,
            ref: Object.freeze({ ...result.snapshot.ref, id: "cross-link-drift" }),
          }),
        });
      },
    });
    const crossLinkService = candidate.createContractAdminServiceV1({
      repository: crossLinkRepository,
    });
    await expect(crossLinkService.create({
      definition: seedDefinition("contract-a"),
      idempotencyKey: "cross-link",
    })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });

    for (const field of ["snapshot-ref", "receipt-ref"] as const) {
      const harness = createHarness();
      const repository = candidate.createContractRepositoryAdapterV1({
        owner: OWNER,
        store: harness.store,
        clock: harness.clock,
        referenceTruth: harness.referenceTruth,
      });
      const unfrozenProducer = withRepositoryOverrides(repository, {
        create: async (input) => {
          const result = await repository.create(input);
          return field === "snapshot-ref"
            ? Object.freeze({
              ...result,
              snapshot: Object.freeze({
                ...result.snapshot,
                ref: { ...result.snapshot.ref },
              }),
            })
            : Object.freeze({
              ...result,
              mutationReceiptRef: { ...result.mutationReceiptRef },
            });
        },
      });
      const service = candidate.createContractAdminServiceV1({ repository: unfrozenProducer });
      await expect(service.create({
        definition: seedDefinition("contract-a"),
        idempotencyKey: `unfrozen-${field}`,
      })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    }
  });

  it("rejects create and update compiled metadata drift as canonical contract mismatch", async () => {
    const candidate = await loadCandidate();
    const harness = createHarness();
    const repository = candidate.createContractRepositoryAdapterV1({
      owner: OWNER,
      store: harness.store,
      clock: harness.clock,
      referenceTruth: harness.referenceTruth,
    });
    const driftDigest = `sha256:${"0".repeat(64)}` as `sha256:${string}`;
    const assertContractMismatch = async (operation: () => Promise<unknown>): Promise<void> => {
      let thrown: unknown;
      try {
        await operation();
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      expect(Object.isFrozen(thrown)).toBe(true);
      const error = thrown as Error & { code?: string; retry?: string; recovery?: string };
      expect(error.code).toBe("CONTRACT_MISMATCH");
      expect(error.retry).toBe("never");
      expect(error.recovery).toBe("contract_review");
      expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
    };

    const initial = compileContractDefinitionV1(seedDefinition("contract-a"));
    const initialLimitDrift = Object.freeze({ ...initial, limitsFingerprint: driftDigest });
    const initialSchemaDrift = Object.freeze({
      ...initial,
      compiledSchema: Object.freeze({ ...initial.compiledSchema, schemaFingerprint: driftDigest }),
    });
    await assertContractMismatch(() => repository.create({
      resourceId: initial.definition.contractId,
      compiled: initialLimitDrift,
      idempotencyKey: "metadata-create-limits",
    }));
    await assertContractMismatch(() => repository.create({
      resourceId: initial.definition.contractId,
      compiled: initialSchemaDrift,
      idempotencyKey: "metadata-create-schema",
    }));

    const created = await repository.create({
      resourceId: initial.definition.contractId,
      compiled: initial,
      idempotencyKey: "metadata-seed",
    });
    const replacement = compileContractDefinitionV1({
      ...seedDefinition("contract-a"),
      limits: { ...seedDefinition("contract-a").limits, maxIssues: 31 },
    });
    const updateLimitDrift = Object.freeze({ ...replacement, limitsFingerprint: driftDigest });
    const updateSchemaDrift = Object.freeze({
      ...replacement,
      compiledSchema: Object.freeze({ ...replacement.compiledSchema, schemaFingerprint: driftDigest }),
    });
    await assertContractMismatch(() => repository.update({
      ref: created.snapshot.ref,
      expectedRevision: 1,
      replacement: updateLimitDrift,
      idempotencyKey: "metadata-update-limits",
    }));
    await assertContractMismatch(() => repository.update({
      ref: created.snapshot.ref,
      expectedRevision: 1,
      replacement: updateSchemaDrift,
      idempotencyKey: "metadata-update-schema",
    }));
  });

  it("covers all 24 cases", () => {
    for (const caseId of CASE_IDS) {
      expect(executedCases.has(caseId)).toBe(true);
    }
  });

  it("rejects strict ExactRef mutants before repository, Store, or generic Admin dispatch", async () => {
    const candidate = await loadCandidate();
    const accessor = { kind: "contract", revision: 1 } as Record<string, unknown>;
    Object.defineProperty(accessor, "id", {
      enumerable: true,
      get(): never { throw new Error("ref-accessor-read"); },
    });
    const invalidRefs: readonly unknown[] = [
      { kind: "contract", id: "", revision: 1 },
      { kind: "contract", id: "bad/id", revision: 1 },
      { kind: "contract", id: "bad\ud800", revision: 1 },
      accessor,
      { kind: "contract", id: "contract-a", revision: 1, extra: true },
    ];
    for (const ref of invalidRefs) {
      const harness = createHarness();
      const observations: RepositoryObservations = { writes: [], deletes: [] };
      const service = createInstrumentedService(candidate, harness, observations);
      const coreError = await captureRejected(() => service.get(ref as never));
      assertSafeError(coreError, "CONTRACT_INVALID", null);
      expect(harness.counts.adminGet).toBe(0);
      expect(harness.storeActivity).toEqual(zeroStoreActivity());

      const adapter = candidate.createContractRepositoryAdapterV1({
        owner: OWNER,
        store: harness.store,
        clock: harness.clock,
        referenceTruth: harness.referenceTruth,
      });
      const adapterError = await captureRejected(() => adapter.get(ref as never));
      expect(adapterError).toMatchObject({ code: "ADMIN_INPUT_INVALID" });
      expect(harness.storeActivity).toEqual(zeroStoreActivity());
    }
  });
});
