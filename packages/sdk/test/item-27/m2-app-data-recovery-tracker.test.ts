import { describe, expect, it } from "vitest";

import {
  createAtomicM2AppDataRecoveryTrackerV1,
  M2_APP_DATA_RECOVERY_CODEC_ID,
  M2_APP_DATA_RECOVERY_KIND,
} from "../../src/app-data/adapters/atomic-m2-app-data-recovery-tracker.js";
import type {
  AppDataSecureCommitLifecycleEventV1,
  AppDataSecureCommitRecoveryInputV1,
} from "../../src/app-data/adapters/secure-record-commit-service.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../../src/host/recovery-inspection.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { computeAtomicCommitFingerprint } from "../../src/kernel/atomic-commit-fingerprint.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { validateCanonicalAppDataCollectionDefinitionV1 } from "../../src/app-data/core/domain/collection.js";
import { reduceAppDataRecordV1 } from "../../src/app-data/core/domain/record.js";
import { createAppDataRecordEnvelopeCodecV1 } from "../../src/app-data/core/ports/record-store-codec.js";
import { compileJsonSchemaV1 } from "../../src/function/public/contract.js";
import { APP_DATA_SCHEMA_COMPILE_LIMITS_V1 } from "../../src/app-data/core/application/collection-query.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type AtomicCommitRecoveryInput,
  type CanonicalStoreCodec,
  type CanonicalStoreData,
  type RecoveryInspectableAtomicStore,
  type StoreCommit,
} from "../../src/kernel/store.js";
import type { M2AppDataOwnerCommittedProofV1 } from "../../src/app-data/adapters/m2-app-data-recovery-tracker-port.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";

const OWNER = Object.freeze({ appId: "app.tracker", ownerSubjectId: "owner:tracker" });
const D0 = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as const;
const D1 = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const D2 = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const SECURE_REF = Object.freeze({ kind: "secure-content" as const, id: "secure.01", revision: 1 });

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function recoveryInputs() {
  const metadataSchema = compileJsonSchemaV1({
    schemaDialect: "prologue-json-schema-2020-12@1",
    schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
    limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
  });
  const secureBodySchema = compileJsonSchemaV1({
    schemaDialect: "prologue-json-schema-2020-12@1",
    schema: { type: "object", properties: { n: { type: "number" } }, required: ["n"], additionalProperties: false },
    limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
  });
  const definition = validateCanonicalAppDataCollectionDefinitionV1({
    collectionId: "vault.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema,
    secureBodySchema: {
      presence: "present",
      schema: secureBodySchema,
    },
    validator: {
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    },
    migrationChain: [],
    limits: { maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
  });
  if (definition.status !== "ok") throw new Error("definition fixture invalid");
  const stageCore = Object.freeze({
    schemaVersion: 1 as const,
    owner: OWNER,
    aadDigest: D1,
    contentDigest: D2,
    idempotencyKey: "idem.tracker.01",
  });
  const secureStage = Object.freeze({
    ...stageCore,
    inputFingerprint: computeSecureContentStageRecoveryInputFingerprintV1(stageCore),
  });
  const publishCore = Object.freeze({
    schemaVersion: 1 as const,
    owner: OWNER,
    ref: SECURE_REF,
    expectedRevision: 1,
    idempotencyKey: "idem.tracker.01",
  });
  const securePublish = Object.freeze({
    ...publishCore,
    inputFingerprint: computeSecureContentPublishRecoveryInputFingerprintV1(publishCore),
  });
  const stage = Object.freeze({
    schemaVersion: 1 as const,
    operation: "secure_create" as const,
    phase: "stage" as const,
    definitionFingerprint: definition.value.definitionFingerprint,
    secureStage,
  }) satisfies AppDataSecureCommitRecoveryInputV1;
  const reduced = reduceAppDataRecordV1({
    current: { presence: "absent" },
    command: {
      commandSchemaVersion: 1,
      kind: "create",
      collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
      owner: OWNER,
      definitionFingerprint: definition.value.definitionFingerprint,
      recordSchemaVersion: 1,
      idempotencyKey: "idem.tracker.01",
      recordId: "record.01",
      expectedRevision: 0,
      metadata: { name: "one" },
      secureBody: { presence: "present", ref: SECURE_REF },
    },
    definition: definition.value,
    collectionState: "ready",
    clockMs: 1,
  });
  if (reduced.status !== "ok") throw new Error("record fixture invalid");
  const recordCodec = createAppDataRecordEnvelopeCodecV1();
  const atomicCore = Object.freeze({
    owner: OWNER,
    kind: "app-data-record",
    id: "record.01",
    expectedRevision: 0,
    codecId: recordCodec.codecId,
    codecVersion: recordCodec.codecVersion,
    valueDigest: sha256Digest(recordCodec.encode(reduced.value.next)),
    idempotencyKey: "idem.tracker.01",
    inputFingerprint: D0,
  });
  const atomic = Object.freeze({ ...atomicCore, inputFingerprint: computeAtomicCommitFingerprint(atomicCore) });
  const header = Object.freeze({
    schemaVersion: 1 as const,
    operation: "secure_create" as const,
    phase: "header_or_publish" as const,
    definitionFingerprint: definition.value.definitionFingerprint,
    expectedEnvelope: reduced.value.next,
    commandFingerprint: reduced.value.commandFingerprint,
    atomic,
    secureStage,
    securePublish,
  }) satisfies AppDataSecureCommitRecoveryInputV1;
  return { stage, header };
}

function event(
  boundary: AppDataSecureCommitLifecycleEventV1["boundary"],
): AppDataSecureCommitLifecycleEventV1 {
  const { stage, header } = recoveryInputs();
  const stageReceipt = Object.freeze({ ref: SECURE_REF, digest: D1 });
  const atomicReceipt = Object.freeze({
    ref: Object.freeze({ kind: "app-data-record", id: "record.01", revision: 1 }),
    previousRevision: 0,
    revision: 1,
    inputFingerprint: header.atomic.inputFingerprint,
    valueDigest: header.atomic.valueDigest,
  });
  if (boundary === "before_stage") return Object.freeze({ schemaVersion: 1, boundary, recovery: stage });
  if (boundary === "after_stage_before_header") return Object.freeze({ schemaVersion: 1, boundary, recovery: header, stageReceipt });
  if (boundary === "after_header_before_publish") return Object.freeze({ schemaVersion: 1, boundary, recovery: header, stageReceipt, atomicReceipt });
  return Object.freeze({
    schemaVersion: 1,
    boundary,
    recovery: header,
    stageReceipt,
    atomicReceipt,
    publishReceipt: Object.freeze({ ref: SECURE_REF, digest: D2 }),
  });
}

const KEY = Object.freeze({ schemaVersion: 1 as const, operation: "secure_create" as const, idempotencyKey: "idem.tracker.01" });

describe("WO-ITEM-27-013 Atomic recovery tracker", () => {
  it("creates, idempotently acknowledges, and advances only adjacent states", async () => {
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({
      owner: OWNER,
      store: createAtomicStoreKernel({ cursorEpoch: D0 }),
    });
    await tracker.observe(event("before_stage"));
    const first = await tracker.load(KEY);
    expect(first).toMatchObject({ status: "ok", value: { presence: "present", snapshot: { record: { state: "stage_call" } } } });
    await tracker.observe(event("before_stage"));
    const replay = await tracker.load(KEY);
    expect(replay).toMatchObject({ status: "ok", value: { presence: "present", snapshot: { ref: { revision: 1 } } } });
    await tracker.observe(event("after_stage_before_header"));
    await tracker.observe(event("after_header_before_publish"));
    expect(await tracker.load(KEY)).toMatchObject({
      status: "ok",
      value: { presence: "present", snapshot: { ref: { revision: 3 }, record: { state: "publish_call" } } },
    });
  });

  it("persists published terminal proof and prunes only by matching terminal ref", async () => {
    const raw = createAtomicStoreKernel({ cursorEpoch: D0 });
    let commitCalls = 0;
    let inspectionCalls = 0;
    const store: RecoveryInspectableAtomicStore = Object.freeze({
      get: raw.get.bind(raw),
      list: raw.list.bind(raw),
      async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
        commitCalls += 1;
        return raw.commit(input);
      },
      async [ATOMIC_COMMIT_RECOVERY_INSPECTION](input: AtomicCommitRecoveryInput) {
        inspectionCalls += 1;
        return raw[ATOMIC_COMMIT_RECOVERY_INSPECTION](input);
      },
    });
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({
      owner: OWNER,
      store,
    });
    for (const boundary of ["before_stage", "after_stage_before_header", "after_header_before_publish", "after_publish"] as const) {
      await tracker.observe(event(boundary));
    }
    const terminal = await tracker.load(KEY);
    expect(terminal).toMatchObject({ status: "ok", value: { presence: "present", snapshot: { record: { state: "published" } } } });
    if (terminal.status !== "ok" || terminal.value.presence !== "present") return;
    const pruned = await tracker.prune({
      schemaVersion: 1,
      key: KEY,
      expectedRef: terminal.value.snapshot.ref,
      idempotencyKey: "idem.tracker.prune.01",
    });
    expect(pruned).toMatchObject({ status: "ok", value: { pruned: true } });
    expect(await tracker.load(KEY)).toEqual({ status: "ok", value: { presence: "absent" } });
    expect((await tracker.prune({
      schemaVersion: 1,
      key: KEY,
      expectedRef: terminal.value.snapshot.ref,
      idempotencyKey: "idem.tracker.prune.01",
    })).status).toBe("ok");

    commitCalls = 0;
    inspectionCalls = 0;
    const restartedTracker = createAtomicM2AppDataRecoveryTrackerV1({ owner: OWNER, store });
    expect(await restartedTracker.prune({
      schemaVersion: 1,
      key: KEY,
      expectedRef: Object.freeze({
        ...terminal.value.snapshot.ref,
        id: "forged.other.recovery.id",
      }),
      idempotencyKey: "idem.tracker.prune.01",
    })).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
    });
    expect(inspectionCalls).toBe(0);
    expect(commitCalls).toBe(0);
  });

  it("rejects same key with a different secure-stage binding", async () => {
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({
      owner: OWNER,
      store: createAtomicStoreKernel({ cursorEpoch: D0 }),
    });
    await tracker.observe(event("before_stage"));
    const original = event("before_stage");
    if (original.boundary !== "before_stage") return;
    const different = Object.freeze({
      ...original,
      recovery: Object.freeze({
        ...original.recovery,
        definitionFingerprint: D2,
      }),
    });
    await expect(tracker.observe(different)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("rejects a durably corrupted published header before load, terminalize, or prune authority", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: D0 });
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({ owner: OWNER, store });
    for (const boundary of ["before_stage", "after_stage_before_header", "after_header_before_publish", "after_publish"] as const) {
      await tracker.observe(event(boundary));
    }
    const terminal = await tracker.load(KEY);
    expect(terminal).toMatchObject({ status: "ok", value: { presence: "present" } });
    if (terminal.status !== "ok" || terminal.value.presence !== "present") return;
    const snapshot = terminal.value.snapshot;
    const recovery = snapshot.record.recovery;
    if (recovery.phase !== "header_or_publish") throw new Error("published recovery fixture must retain header input");
    const corruptValue = {
      ...snapshot.record,
      recovery: {
        ...recovery,
        expectedEnvelope: {
          ...recovery.expectedEnvelope,
          recordFingerprint: D2,
        },
      },
    };
    const corruptCodec: CanonicalStoreCodec<Readonly<object>> = Object.freeze({
      codecId: M2_APP_DATA_RECOVERY_CODEC_ID,
      codecVersion: 1,
      encode(value: Readonly<object>) { return new TextEncoder().encode(JSON.stringify(value)); },
      decode(bytes: Uint8Array) {
        const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
        if (typeof decoded !== "object" || decoded === null) throw new Error("corrupt fixture decode failed");
        return decoded;
      },
    });
    const core = Object.freeze({
      owner: OWNER,
      kind: M2_APP_DATA_RECOVERY_KIND,
      id: snapshot.ref.id,
      expectedRevision: snapshot.ref.revision,
      value: corruptValue,
      codec: corruptCodec,
    });
    await store.commit(Object.freeze({
      ...core,
      idempotencyKey: "idem.tracker.corrupt.published",
      inputFingerprint: computeAtomicCommitFingerprint(core),
    }));
    expect(await tracker.load(KEY)).toMatchObject({ status: "error", error: { code: "APP_DATA_RECONCILIATION_REQUIRED" } });
    const headerEvent = event("after_publish");
    if (headerEvent.boundary !== "after_publish") return;
    const atomicValueDigest = headerEvent.atomicReceipt.valueDigest;
    const rawAtomicReceiptRef = headerEvent.atomicReceipt.ref;
    if (!isDigest(headerEvent.stageReceipt.digest)
      || !isDigest(atomicValueDigest)
      || !isDigest(headerEvent.publishReceipt.digest)
      || rawAtomicReceiptRef.kind !== "app-data-record") throw new Error("owner receipt fixture invalid");
    const atomicReceiptRef = Object.freeze({
      kind: "app-data-record" as const,
      id: rawAtomicReceiptRef.id,
      revision: rawAtomicReceiptRef.revision,
    });
    const proof: M2AppDataOwnerCommittedProofV1 = Object.freeze({
      schemaVersion: 1,
      key: KEY,
      owner: OWNER,
      trackerRef: snapshot.ref,
      bindingFingerprint: snapshot.record.bindingFingerprint,
      recoveryFingerprint: snapshot.record.recoveryFingerprint,
      definitionFingerprint: headerEvent.recovery.definitionFingerprint,
      expectedEnvelopeRef: headerEvent.recovery.expectedEnvelope.ref,
      commandFingerprint: headerEvent.recovery.commandFingerprint,
      stageInputFingerprint: headerEvent.recovery.secureStage.inputFingerprint,
      stageReceiptRef: headerEvent.stageReceipt.ref,
      stageReceiptDigest: headerEvent.stageReceipt.digest,
      stageState: "active",
      atomicInputFingerprint: headerEvent.recovery.atomic.inputFingerprint,
      atomicReceiptRef,
      atomicPreviousRevision: headerEvent.atomicReceipt.previousRevision,
      atomicRevision: headerEvent.atomicReceipt.revision,
      atomicValueDigest,
      publishInputFingerprint: headerEvent.recovery.securePublish.inputFingerprint,
      publishReceiptRef: headerEvent.publishReceipt.ref,
      publishReceiptDigest: headerEvent.publishReceipt.digest,
    });
    expect(await tracker.terminalize({ schemaVersion: 1, key: KEY, expectedRef: snapshot.ref, ownerProof: proof }))
      .toMatchObject({ status: "error", error: { code: "APP_DATA_RECONCILIATION_REQUIRED" } });
    expect(await tracker.prune({
      schemaVersion: 1,
      key: KEY,
      expectedRef: snapshot.ref,
      idempotencyKey: "idem.tracker.corrupt.prune",
    })).toMatchObject({ status: "error", error: { code: "APP_DATA_RECONCILIATION_REQUIRED" } });
  });

  it("maps a concurrent prune winner into an explicit stale-revision conflict", async () => {
    const raw = createAtomicStoreKernel({ cursorEpoch: D0 });
    let racePrune = false;
    const store: RecoveryInspectableAtomicStore = Object.freeze({
      get: raw.get.bind(raw),
      list: raw.list.bind(raw),
      async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
        if (racePrune && input.kind === M2_APP_DATA_RECOVERY_KIND && input.value === null) {
          racePrune = false;
          await raw.commit(Object.freeze({
            ...input,
            idempotencyKey: "idem.tracker.concurrent-winner",
          }));
          throw createRuntimeHostError("REVISION_CONFLICT", {
            currentRevision: input.expectedRevision + 1,
          });
        }
        return raw.commit(input);
      },
      [ATOMIC_COMMIT_RECOVERY_INSPECTION]: raw[ATOMIC_COMMIT_RECOVERY_INSPECTION].bind(raw),
    });
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({ owner: OWNER, store });
    for (const boundary of ["before_stage", "after_stage_before_header", "after_header_before_publish", "after_publish"] as const) {
      await tracker.observe(event(boundary));
    }
    const terminal = await tracker.load(KEY);
    if (terminal.status !== "ok" || terminal.value.presence !== "present") return;
    racePrune = true;
    expect(await tracker.prune({
      schemaVersion: 1,
      key: KEY,
      expectedRef: terminal.value.snapshot.ref,
      idempotencyKey: "idem.tracker.concurrent-loser",
    })).toMatchObject({ status: "error", error: { code: "APP_DATA_REVISION_CONFLICT" } });
  });
});
