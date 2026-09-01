import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/adapters/collection-registry-service.js";
import {
  createM2AppDataSourceV1,
  type M2AppDataSecureRecoveryInspectionPortV1,
} from "../../src/app-data/adapters/m2-app-data-source.js";
import { getMutationRecoveryInspection } from "../../src/host/recovery-inspection.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type CanonicalStoreData,
  type RecoveryInspectableAtomicStore,
  type StoreCommit,
} from "../../src/kernel/store.js";
import { createMemoryHost, type MemoryHostCapabilityId } from "../../src/testing/memory-host.js";

const OWNER = Object.freeze({ appId: "app.m2.appdata", ownerSubjectId: "owner:m2-appdata" });
const RUNTIME_ID = "runtime.m2.appdata.001";
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ name: Object.freeze({ type: "string" }) }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
});

type MetadataCommitFault =
  | "none"
  | "before_commit_transport"
  | "after_commit_response_loss"
  | "malformed_receipt"
  | "proxy_receipt";

function registerInput(collectionId: string, dataClass: "metadata" | "secure_content"): AppDataCollectionRegisterInputV1 {
  return {
    collectionId,
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass,
    metadataSchema: SCHEMA,
    secureBodySchema: dataClass === "metadata"
      ? { presence: "absent" }
      : {
          presence: "present",
          schema: Object.freeze({
            type: "object",
            properties: Object.freeze({ value: Object.freeze({ type: "number" }) }),
            required: Object.freeze(["value"]),
            additionalProperties: false,
          }),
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
    idempotencyKey: `idem.register.${collectionId}`,
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

async function environment(
  availability: "ready" | "known_not_dispatched" = "ready",
  failAfterPublishCheckpoint = false,
  metadataCommitFault: MetadataCommitFault = "none",
) {
  let host;
  try { host = createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock: Object.freeze({
      now() {
        return Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "m2-app-data-clock" });
      },
    }),
  })); } catch { throw new Error("host create failed"); }
  try { await host.handshake(Object.freeze({
    clientProtocol: Object.freeze({ min: Object.freeze({ major: 1, minor: 0 }), max: Object.freeze({ major: 1, minor: 0 }) }),
    app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    requiredCapabilities: CAPABILITIES.map((id) => Object.freeze({ id, minMajor: 1, minMinor: 0, required: true })),
    optionalCapabilities: Object.freeze([]),
  })); } catch { throw new Error("handshake failed"); }
  const companion = getMutationRecoveryInspection(host);
  if (companion === undefined) throw new Error("missing recovery companion");
  const projection: M2AppDataSecureRecoveryInspectionPortV1 = Object.freeze({
    inspectSecureStage: companion.inspectSecureStage.bind(companion),
    inspectSecurePublish: companion.inspectSecurePublish.bind(companion),
  });
  let rawStore;
  try { rawStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }); } catch { throw new Error("store failed"); }
  let failed = false;
  let recordCommitCalls = 0;
  let trackerCommitCalls = 0;
  const store: RecoveryInspectableAtomicStore = Object.freeze({
    get: rawStore.get.bind(rawStore),
    list: rawStore.list.bind(rawStore),
    async commit<T extends CanonicalStoreData>(command: StoreCommit<T>) {
      if (command.kind === "app-data-record") recordCommitCalls += 1;
      if (command.kind === "app-data-secure-commit-recovery") trackerCommitCalls += 1;
      if (!failed && failAfterPublishCheckpoint
        && command.kind === "app-data-secure-commit-recovery" && command.expectedRevision === 3) {
        failed = true;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (!failed && command.kind === "app-data-record" && metadataCommitFault !== "none") {
        failed = true;
        if (metadataCommitFault === "before_commit_transport") {
          throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
        }
        const receipt = await rawStore.commit(command);
        if (metadataCommitFault === "after_commit_response_loss") {
          throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        }
        if (metadataCommitFault === "malformed_receipt") {
          return Object.freeze({ ...receipt, ref: Object.freeze({ ...receipt.ref, id: "wrong.record" }) });
        }
        return new Proxy(receipt, {
          getOwnPropertyDescriptor() { throw new Error("private receipt trap"); },
        });
      }
      return rawStore.commit(command);
    },
    [ATOMIC_COMMIT_RECOVERY_INSPECTION]: rawStore[ATOMIC_COMMIT_RECOVERY_INSPECTION].bind(rawStore),
  });
  let attachments;
  try { attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({ runtimeInstanceId: RUNTIME_ID }); } catch { throw new Error("attachments failed"); }
  let source;
  let stageCalls = 0;
  const secureContent = Object.freeze({
    ...host.secureContent,
    async beginStage(request: Parameters<typeof host.secureContent.beginStage>[0]) {
      stageCalls += 1;
      return host.secureContent.beginStage(request);
    },
  });
  try { source = createM2AppDataSourceV1({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock: host.clock,
    attachments,
    secureContent,
    secureRecoveryInspection: projection,
    secureAvailability: availability === "ready"
      ? Object.freeze({ schemaVersion: 1 as const, state: "ready" as const })
      : Object.freeze({ schemaVersion: 1 as const, state: "known_not_dispatched" as const, code: "HOST_CAPABILITY_MISSING" as const }),
  }); } catch { throw new Error("source failed"); }
  return {
    source,
    calls: Object.freeze({
      stage: () => stageCalls,
      recordCommit: () => recordCommitCalls,
      trackerCommit: () => trackerCommitCalls,
    }),
  };
}

describe("WO-ITEM-27-013 M2 AppData source", () => {
  it("attaches metadata collection and exposes only the nine closed methods", async () => {
    const sourceText = readFileSync(
      new URL("../../src/app-data/adapters/m2-app-data-source.ts", import.meta.url),
      "utf8",
    );
    expect(sourceText.match(/createAtomicM2AppDataRecoveryTrackerV1\(/g)).toHaveLength(1);
    expect(sourceText.match(/createAppDataSecureRecordCommitService\(/g)).toHaveLength(1);
    expect(sourceText).toContain("recoveryObserver: tracker");
    expect(sourceText).not.toMatch(/\b(?:attempted|acknowledged)\b/);
    expect(sourceText).not.toContain("const secureService =");

    const { source } = await environment();
    expect(Object.keys(source)).toEqual([
      "attachCollection",
      "create",
      "get",
      "replace",
      "delete",
      "query",
      "inspectRecovery",
      "terminalizeRecovery",
      "pruneRecovery",
    ]);
    let attached;
    try { attached = await source.attachCollection(registerInput("notes.v1", "metadata")); } catch { throw new Error("attach failed"); }
    expect(attached.status).toBe("ok");
    const created = await source.create({
      schemaVersion: 1,
      mode: "metadata",
      command: {
        collectionRef: { kind: "app-data-collection", id: "notes.v1", revision: 1 },
        recordId: "record.01",
        metadata: { name: "one" },
        idempotencyKey: "idem.record.create.01",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    expect((await source.get(created.value.envelope.ref)).status).toBe("ok");
    expect((await source.query({
      schemaVersion: 1,
      command: {
        filter: { schemaVersion: 1, collectionRef: { kind: "app-data-collection", id: "notes.v1", revision: 1 } },
        limit: 10,
      },
    })).status).toBe("ok");
  });

  it("runs secure create through the service-owned sequence and retains terminal recovery", async () => {
    const { source } = await environment();
    expect((await source.attachCollection(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const result = await source.create({
      schemaVersion: 1,
      mode: "secure",
      command: {
        collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
        recordId: "secret.01",
        metadata: { name: "secret" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
        idempotencyKey: "idem.secure.create.01",
      },
    });
    expect(result.status).toBe("ok");
    expect(JSON.stringify(result)).not.toContain("\"value\":1");
    const inspected = await source.inspectRecovery({
      schemaVersion: 1,
      source: "tracker",
      key: { schemaVersion: 1, operation: "secure_create", idempotencyKey: "idem.secure.create.01" },
    });
    expect(inspected).toMatchObject({ status: "ok", value: { state: "committed", tracker: { presence: "present" } } });
  });

  it("returns closed known-not-dispatched unavailable before tracker or product mutation", async () => {
    const { source } = await environment("known_not_dispatched");
    const result = await source.create({
      schemaVersion: 1,
      mode: "secure",
      command: {
        collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
        recordId: "secret.02",
        metadata: { name: "secret" },
        secureBody: { plaintext: new Uint8Array([1]) },
        idempotencyKey: "idem.secure.create.02",
      },
    });
    expect(result).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_SECURE_CONTENT_UNAVAILABLE" },
      recovery: { presence: "absent" },
    });
  });

  it("terminalizes a committed publish_call using fresh owner facts, then explicitly prunes", async () => {
    const { source } = await environment("ready", true);
    expect((await source.attachCollection(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const key = Object.freeze({ schemaVersion: 1 as const, operation: "secure_create" as const, idempotencyKey: "idem.secure.terminal.01" });
    const result = await source.create({
      schemaVersion: 1,
      mode: "secure",
      command: {
        collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
        recordId: "secret.terminal.01",
        metadata: { name: "terminal" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":2}") },
        idempotencyKey: key.idempotencyKey,
      },
    });
    expect(result).toMatchObject({ status: "error", error: { code: "APP_DATA_RECONCILIATION_REQUIRED" } });
    expect(await source.inspectRecovery({ schemaVersion: 1, source: "tracker", key })).toMatchObject({
      status: "ok",
      value: { state: "committed", tracker: { presence: "present" } },
    });
    const terminal = await source.terminalizeRecovery({ schemaVersion: 1, key });
    expect(terminal).toMatchObject({ status: "ok", value: { state: "published" } });
    if (terminal.status !== "ok") return;
    expect((await source.pruneRecovery({
      schemaVersion: 1,
      key,
      expectedRef: terminal.value.ref,
      idempotencyKey: "idem.secure.prune.01",
    })).status).toBe("ok");
    expect(await source.inspectRecovery({ schemaVersion: 1, source: "tracker", key })).toMatchObject({
      status: "ok",
      value: { state: "reconciliation_required", tracker: { presence: "absent" } },
    });
  });

  it("returns captured inline recovery for metadata transport windows and inspects owner facts without replay", async () => {
    const before = await environment("ready", false, "before_commit_transport");
    expect((await before.source.attachCollection(registerInput("notes.before.v1", "metadata"))).status).toBe("ok");
    const beforeResult = await before.source.create({
      schemaVersion: 1,
      mode: "metadata",
      command: {
        collectionRef: { kind: "app-data-collection", id: "notes.before.v1", revision: 1 },
        recordId: "record.before",
        metadata: { name: "before" },
        idempotencyKey: "idem.metadata.before",
      },
    });
    expect(beforeResult).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
      recovery: { presence: "present", request: { source: "inline" } },
    });
    if (beforeResult.status !== "error" || beforeResult.recovery.presence !== "present") return;
    expect(await before.source.inspectRecovery(beforeResult.recovery.request)).toMatchObject({
      status: "ok",
      value: { state: "not_committed", tracker: { presence: "absent" } },
    });

    const after = await environment("ready", false, "after_commit_response_loss");
    expect((await after.source.attachCollection(registerInput("notes.after.v1", "metadata"))).status).toBe("ok");
    const afterResult = await after.source.create({
      schemaVersion: 1,
      mode: "metadata",
      command: {
        collectionRef: { kind: "app-data-collection", id: "notes.after.v1", revision: 1 },
        recordId: "record.after",
        metadata: { name: "after" },
        idempotencyKey: "idem.metadata.after",
      },
    });
    expect(afterResult).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
      recovery: { presence: "present", request: { source: "inline" } },
    });
    if (afterResult.status !== "error" || afterResult.recovery.presence !== "present") return;
    const inspected = await after.source.inspectRecovery(afterResult.recovery.request);
    expect(inspected).toMatchObject({
      status: "ok",
      value: { state: "committed", tracker: { presence: "absent" } },
    });
    if (inspected.status !== "ok" || inspected.value.state !== "committed") return;
    expect(inspected.value.receipt.envelope.ref).toEqual({
      kind: "app-data-record",
      id: "record.after",
      revision: 1,
    });
  });

  it("isolates same-key concurrent metadata capture and omits recovery for the explicit conflict", async () => {
    const { source } = await environment("ready", false, "after_commit_response_loss");
    expect((await source.attachCollection(registerInput("notes.concurrent.v1", "metadata"))).status).toBe("ok");
    const [first, second] = await Promise.all([
      source.create({
        schemaVersion: 1,
        mode: "metadata",
        command: {
          collectionRef: { kind: "app-data-collection", id: "notes.concurrent.v1", revision: 1 },
          recordId: "record.concurrent.first",
          metadata: { name: "first" },
          idempotencyKey: "idem.metadata.concurrent",
        },
      }),
      source.create({
        schemaVersion: 1,
        mode: "metadata",
        command: {
          collectionRef: { kind: "app-data-collection", id: "notes.concurrent.v1", revision: 1 },
          recordId: "record.concurrent.second",
          metadata: { name: "second" },
          idempotencyKey: "idem.metadata.concurrent",
        },
      }),
    ]);
    expect(first).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
      recovery: { presence: "present", request: { source: "inline", recovery: { atomic: { id: "record.concurrent.first" } } } },
    });
    expect(second).toMatchObject({
      status: "error",
      error: { code: "IDEMPOTENCY_CONFLICT" },
      recovery: { presence: "absent" },
    });
  });

  it.each(["malformed_receipt", "proxy_receipt"] as const)(
    "keeps captured inline recovery when the resolved metadata receipt is %s",
    async (fault) => {
      const { source } = await environment("ready", false, fault);
      expect((await source.attachCollection(registerInput(`notes.${fault}.v1`, "metadata"))).status).toBe("ok");
      const result = await source.create({
        schemaVersion: 1,
        mode: "metadata",
        command: {
          collectionRef: { kind: "app-data-collection", id: `notes.${fault}.v1`, revision: 1 },
          recordId: `record.${fault}`,
          metadata: { name: fault },
          idempotencyKey: `idem.metadata.${fault}`,
        },
      });
      expect(result).toMatchObject({
        status: "error",
        error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
        recovery: { presence: "present", request: { source: "inline" } },
      });
      if (result.status !== "error" || result.recovery.presence !== "present") return;
      expect(await source.inspectRecovery(result.recovery.request)).toMatchObject({
        status: "ok",
        value: { state: "committed" },
      });
    },
  );

  it.each(["accessor", "proxy"] as const)(
    "lets the secure service reject an inner %s command without source-side reads or effects",
    async (shape) => {
      const { source, calls } = await environment();
      let getterCalls = 0;
      const baseCommand = {
        collectionRef: { kind: "app-data-collection", id: "vault.inner.v1", revision: 1 },
        recordId: "record.inner",
        metadata: { name: "inner" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
        idempotencyKey: "idem.inner",
      };
      let command: unknown;
      if (shape === "accessor") {
        const value = { ...baseCommand } as Record<string, unknown>;
        Object.defineProperty(value, "idempotencyKey", {
          enumerable: true,
          configurable: true,
          get() { getterCalls += 1; throw new Error("private getter"); },
        });
        command = value;
      } else {
        command = new Proxy(baseCommand, {
          getOwnPropertyDescriptor() { throw new Error("private descriptor trap"); },
        });
      }
      const result = await source.create({ schemaVersion: 1, mode: "secure", command } as never);
      expect(result).toMatchObject({
        status: "error",
        error: { code: "APP_DATA_RECORD_INVALID" },
        recovery: { presence: "absent" },
      });
      expect(getterCalls).toBe(0);
      expect(calls.stage()).toBe(0);
      expect(calls.recordCommit()).toBe(0);
      expect(calls.trackerCommit()).toBe(0);
    },
  );
});
