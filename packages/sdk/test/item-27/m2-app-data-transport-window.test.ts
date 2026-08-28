import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/adapters/collection-registry-service.js";
import { createM2AppDataSourceV1 } from "../../src/app-data/adapters/m2-app-data-source.js";
import { getMutationRecoveryInspection } from "../../src/host/recovery-inspection.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type AtomicCommitRecoveryInput,
  type CanonicalStoreData,
  type RecoveryInspectableAtomicStore,
  type StoreCommit,
} from "../../src/kernel/store.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createMemoryHost, type MemoryHostCapabilityId } from "../../src/testing/memory-host.js";

const OWNER = Object.freeze({ appId: "app.transport", ownerSubjectId: "owner:transport" });
const RUNTIME_ID = "runtime.transport.001";
const ZERO = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as const;
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);

type Fault =
  | "before_stage_idp"
  | "stage_unavailable"
  | "header_idp"
  | "header_revision_conflict"
  | "header_runtime_options"
  | "publish_idp"
  | "publish_revision_conflict"
  | "publish_runtime_options"
  | "tracker_after_publish_loss"
  | "tracker_raw_proxy";

function registerInput(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "vault.transport.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
    secureBodySchema: {
      presence: "present",
      schema: { type: "object", properties: { value: { type: "number" } }, required: ["value"], additionalProperties: false },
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
    idempotencyKey: "idem.transport.register",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

async function boot(fault: Fault) {
  const clock = Object.freeze({
    now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "transport-clock" }),
  });
  const host = createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock,
  }));
  await host.handshake(Object.freeze({
    clientProtocol: Object.freeze({ min: Object.freeze({ major: 1, minor: 0 }), max: Object.freeze({ major: 1, minor: 0 }) }),
    app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    requiredCapabilities: CAPABILITIES.map((id) => Object.freeze({ id, minMajor: 1, minMinor: 0, required: true })),
    optionalCapabilities: Object.freeze([]),
  }));
  const raw = createAtomicStoreKernel({ cursorEpoch: ZERO });
  let stageCalls = 0;
  let headerCalls = 0;
  let publishCalls = 0;
  let trackerCalls = 0;
  let atomicRecoveryInspectionCalls = 0;
  let secureRecoveryInspectionCalls = 0;
  let faulted = false;
  const store: RecoveryInspectableAtomicStore = Object.freeze({
    get: raw.get.bind(raw),
    list: raw.list.bind(raw),
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      if (input.kind === "app-data-secure-commit-recovery") {
        trackerCalls += 1;
        if (!faulted && fault === "before_stage_idp" && input.expectedRevision === 0) {
          faulted = true;
          throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
        }
        if (!faulted && fault === "tracker_after_publish_loss" && input.expectedRevision === 3) {
          faulted = true;
          throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
        }
        if (!faulted && fault === "tracker_raw_proxy" && input.expectedRevision === 0) {
          faulted = true;
          throw new Proxy({}, { getOwnPropertyDescriptor() { throw new Error("private tracker error"); } });
        }
      }
      if (input.kind === "app-data-record") {
        headerCalls += 1;
        if (!faulted && (fault === "header_idp"
          || fault === "header_revision_conflict"
          || fault === "header_runtime_options")) {
          faulted = true;
          throw createRuntimeHostError(
            fault === "header_idp"
              ? "IDEMPOTENCY_CONFLICT"
              : fault === "header_revision_conflict"
                ? "REVISION_CONFLICT"
                : "RUNTIME_OPTIONS_INVALID",
            fault === "header_revision_conflict" ? { currentRevision: 0 } : undefined,
          );
        }
      }
      return raw.commit(input);
    },
    async [ATOMIC_COMMIT_RECOVERY_INSPECTION](input: AtomicCommitRecoveryInput) {
      atomicRecoveryInspectionCalls += 1;
      return raw[ATOMIC_COMMIT_RECOVERY_INSPECTION](input);
    },
  });
  const secureContent = Object.freeze({
    ...host.secureContent,
    async beginStage(input: Parameters<typeof host.secureContent.beginStage>[0]) {
      stageCalls += 1;
      if (!faulted && fault === "stage_unavailable") {
        faulted = true;
        throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
      }
      return host.secureContent.beginStage(input);
    },
    async publish(input: Parameters<typeof host.secureContent.publish>[0]) {
      publishCalls += 1;
      if (!faulted && (fault === "publish_idp"
        || fault === "publish_revision_conflict"
        || fault === "publish_runtime_options")) {
        faulted = true;
        throw createRuntimeHostError(
          fault === "publish_idp"
            ? "IDEMPOTENCY_CONFLICT"
            : fault === "publish_revision_conflict"
              ? "REVISION_CONFLICT"
              : "RUNTIME_OPTIONS_INVALID",
          fault === "publish_revision_conflict" ? { currentRevision: input.expectedRevision } : undefined,
        );
      }
      return host.secureContent.publish(input);
    },
  });
  const companion = getMutationRecoveryInspection(host);
  if (companion === undefined) throw new Error("missing recovery inspection");
  const source = createM2AppDataSourceV1({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments: createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({ runtimeInstanceId: RUNTIME_ID }),
    secureContent,
    secureRecoveryInspection: Object.freeze({
      async inspectSecureStage(input) {
        secureRecoveryInspectionCalls += 1;
        return companion.inspectSecureStage(input);
      },
      async inspectSecurePublish(input) {
        secureRecoveryInspectionCalls += 1;
        return companion.inspectSecurePublish(input);
      },
    }),
    secureAvailability: Object.freeze({ schemaVersion: 1, state: "ready" }),
  });
  expect((await source.attachCollection(registerInput())).status).toBe("ok");
  return {
    source,
    calls: {
      stage: () => stageCalls,
      header: () => headerCalls,
      publish: () => publishCalls,
      tracker: () => trackerCalls,
      atomicRecoveryInspection: () => atomicRecoveryInspectionCalls,
      secureRecoveryInspection: () => secureRecoveryInspectionCalls,
    },
  };
}

describe("WO-ITEM-27-013 phase-aware transport mapping", () => {
  it.each([
    ["before_stage_idp", "IDEMPOTENCY_CONFLICT", "absent", 0, 0, 0],
    ["stage_unavailable", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 0, 0],
    ["header_idp", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 0],
    ["header_runtime_options", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 0],
    ["publish_idp", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 1],
    ["publish_revision_conflict", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 1],
    ["publish_runtime_options", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 1],
    ["tracker_after_publish_loss", "APP_DATA_RECONCILIATION_REQUIRED", "present", 1, 1, 1],
    ["tracker_raw_proxy", "APP_DATA_RECONCILIATION_REQUIRED", "present", 0, 0, 0],
  ] as const)(
    "%s maps by durable lifecycle phase without replay or raw leakage",
    async (fault, expectedCode, recoveryPresence, stage, header, publish) => {
      const env = await boot(fault);
      const result = await env.source.create({
        schemaVersion: 1,
        mode: "secure",
        command: {
          collectionRef: { kind: "app-data-collection", id: "vault.transport.v1", revision: 1 },
          recordId: `record.${fault}`,
          metadata: { name: fault },
          secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
          idempotencyKey: `idem.transport.${fault}`,
        },
      });
      expect(result).toMatchObject({
        status: "error",
        error: { code: expectedCode },
        recovery: { presence: recoveryPresence },
      });
      expect(JSON.stringify(result)).not.toContain("private");
      expect(JSON.stringify(result)).not.toContain("HOST_");
      expect(env.calls.stage()).toBe(stage);
      expect(env.calls.header()).toBe(header);
      expect(env.calls.publish()).toBe(publish);
      if (recoveryPresence === "present") {
        expect(result).toMatchObject({ recovery: { request: { source: "tracker" } } });
      }
      if (fault === "publish_revision_conflict") {
        expect(result).toMatchObject({
          recovery: {
            presence: "present",
            request: {
              schemaVersion: 1,
              source: "tracker",
              key: {
                schemaVersion: 1,
                operation: "secure_create",
                idempotencyKey: "idem.transport.publish_revision_conflict",
              },
            },
          },
        });
        expect(env.calls.tracker()).toBe(3);
        expect(env.calls.atomicRecoveryInspection()).toBe(0);
        expect(env.calls.secureRecoveryInspection()).toBe(0);
        if (result.status !== "error" || result.recovery.presence !== "present") {
          throw new Error("publish conflict must carry tracker recovery");
        }
        expect(await env.source.inspectRecovery(result.recovery.request)).toMatchObject({
          status: "ok",
          value: {
            state: "reconciliation_required",
            tracker: { presence: "present", ref: { revision: 3 } },
          },
        });
        expect(env.calls.atomicRecoveryInspection()).toBe(1);
        expect(env.calls.secureRecoveryInspection()).toBe(2);
        expect(env.calls.stage()).toBe(1);
        expect(env.calls.header()).toBe(1);
        expect(env.calls.publish()).toBe(1);
        expect(env.calls.tracker()).toBe(3);
      }
      if (fault === "header_runtime_options") {
        const conflict = await boot("header_revision_conflict");
        const conflictResult = await conflict.source.create({
          schemaVersion: 1,
          mode: "secure",
          command: {
            collectionRef: { kind: "app-data-collection", id: "vault.transport.v1", revision: 1 },
            recordId: "record.header_revision_conflict",
            metadata: { name: "header_revision_conflict" },
            secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
            idempotencyKey: "idem.transport.header_revision_conflict",
          },
        });
        expect(conflictResult).toMatchObject({
          status: "error",
          error: { code: "APP_DATA_REVISION_CONFLICT" },
          recovery: { presence: "absent" },
        });
        expect(conflict.calls.stage()).toBe(1);
        expect(conflict.calls.header()).toBe(1);
        expect(conflict.calls.publish()).toBe(0);
        expect(conflict.calls.atomicRecoveryInspection()).toBe(0);
        expect(conflict.calls.secureRecoveryInspection()).toBe(0);
      }
    },
  );
});
