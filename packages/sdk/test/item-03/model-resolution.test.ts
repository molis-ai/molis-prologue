import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AtomicStorePort, ClockPort } from "../../src/host/contract.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import type { AdminStoredRecord } from "../../src/admin/core/domain/stored-record.js";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import { createModelAdminRegistration } from "../../src/model/adapters/model-catalog-admin-registration.js";
import { createModelResolutionFreezeAdapter } from "../../src/model/adapters/model-resolution-freeze.js";
import { createModelResolutionCredentialAdapter } from "../../src/model/adapters/model-resolution-credential.js";
import { createModelAdminService, type ModelAdminService } from "../../src/model/core/index.js";
import { createProviderAdapterRegistry } from "../../src/model/adapters/provider-adapter-registry.js";
import {
  createModelResolutionService,
  createModelResolutionError,
  type ModelResolutionError,
  type ModelResolutionErrorCode,
  type ModelResolutionReceiptV1,
  type ReplayModelResolutionByKeyInputV1,
  type ResolveModelInputV1,
} from "../../src/model/core/index.js";
import { createCredentialDomainError } from "../../src/model/core/domain/credential.js";
import {
  type ModelCatalogDefinitionV1,
  type ModelDefinition,
} from "../../src/model/core/index.js";
import type { ProviderAdapterDescriptor } from "../../src/model/core/index.js";
import type { ProviderAdapter } from "../../src/model/core/index.js";
import type { CredentialSnapshot } from "../../src/model/core/domain/credential.js";

const catalogUrl = new URL("../fixtures/item-03/model-resolution-v1.json", import.meta.url);
const useUrl = new URL("../fixtures/item-03/model-resolution-use-v1.json", import.meta.url);
const replayUrl = new URL("../fixtures/item-03/model-resolution-replay-v1.json", import.meta.url);
const catalogFixture = JSON.parse(readFileSync(catalogUrl, "utf8")) as CatalogFixture;
const fixture = JSON.parse(readFileSync(useUrl, "utf8")) as UseFixture;
const replayFixture = JSON.parse(readFileSync(replayUrl, "utf8")) as ReplayFixture;
const ENCODER = new TextEncoder();
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ZERO_DIGEST = ("sha256:" + "0".repeat(64)) as `sha256:${string}`;
const DRIFT_FINGERPRINT = ("sha256:" + "3".repeat(64)) as `sha256:${string}`;

const CASE_IDS = [
  "RES-POS-exact-one-row", "RES-POS-purpose-two-row", "RES-POS-exact-full-option",
  "RES-POS-purpose-min-tokens", "RES-NEG-input-invalid", "RES-NEG-scope-denied",
  "RES-NEG-purpose-absent", "RES-NEG-purpose-cleared", "RES-NEG-purpose-drift",
  "RES-NEG-model-stale", "RES-NEG-model-disabled", "RES-NEG-binding-digest-drift",
  "RES-NEG-credential-missing", "RES-NEG-credential-reauth", "RES-NEG-credential-unavailable",
  "RES-NEG-credential-provider-mismatch", "RES-NEG-capability-input", "RES-NEG-capability-option",
  "RES-NEG-capability-token", "RES-NEG-idempotency-conflict", "RES-NEG-attachment-missing",
  "RES-NEG-attachment-mismatch", "RES-REC-bundle-commit-response-loss",
  "RES-REC-receipt-response-loss", "RES-REC-restart-before-reattach",
  "RES-REC-explicit-retry-after-bundle-commit", "RES-CON-purpose-vs-freeze-left",
  "RES-CON-purpose-vs-freeze-right", "RES-CON-model-update-vs-freeze-left",
  "RES-CON-model-update-vs-freeze-right", "RES-CON-model-delete-vs-use-left",
  "RES-CON-model-delete-vs-use-right", "RES-CON-credential-replace-vs-inspect-left",
  "RES-CON-credential-replace-vs-inspect-right", "RES-CON-credential-delete-vs-inspect-left",
  "RES-CON-credential-delete-vs-inspect-right", "RES-CON-attachment-detach-vs-lease-left",
  "RES-CON-attachment-detach-vs-lease-right",
] as const;

const ROW_KEYS = [
  "caseId", "category", "input", "seed", "requirement", "clock", "owner", "digestInputs",
  "expectedCode", "expectedSource", "frozenResourceCount", "expectedFreezeCalls",
  "expectedCredentialCalls", "expectedAttachmentCalls", "expectedProofCalls",
  "expectedDispatchCalls", "expectedFenceWrites", "expectedProviderReplay", "winner", "fault",
] as const;

const ERROR_POLICY: Readonly<Record<ModelResolutionErrorCode, Readonly<{
  retry: ModelResolutionError["retry"];
  recovery: ModelResolutionError["recovery"];
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_RESOLUTION_DENIED: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_RESOLUTION_AMBIGUOUS: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_REF_STALE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_CAPABILITY_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CREDENTIAL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  REAUTH_REQUIRED: Object.freeze({ retry: "after_reauth", recovery: "reauthenticate" }),
  CREDENTIAL_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  ATTACHMENT_MISSING: Object.freeze({ retry: "never", recovery: "recompose_runtime" }),
  ATTACHMENT_MISMATCH: Object.freeze({ retry: "never", recovery: "recompose_runtime" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});

interface CatalogModelSeed {
  readonly seedId: string;
  readonly resourceId: string;
  readonly definition: ModelDefinition;
}

interface CatalogFixture {
  readonly models: readonly CatalogModelSeed[];
  readonly purposeCatalog: Readonly<{
    readonly bindings: readonly Readonly<{
      purpose: string;
      modelRef: ExactRef<"model">;
    }>[];
  }>;
}

interface UseRow {
  readonly caseId: string;
  readonly category: string;
  readonly input: ResolveModelInputV1 | (ResolveModelInputV1 & { readonly providerId?: string }) | null;
  readonly seed: Readonly<{
    catalogBase: string;
    modelSeedId: string;
    purposeSeedId: "purpose-chat" | "purpose-draft" | "absent" | "cleared";
    credentialSeedId: string;
    credentialState: "ready" | "reauth_required" | "unavailable" | "deleted" | "absent";
    credentialProviderIdOverride: string | null;
    attachmentState: "attached" | "missing" | "mismatch" | "detached";
    liveGetOverlay: null | "stale-target" | "stale-revision" | "disabled" | "binding-digest-drift" | "raw-store-overlay";
    priorReceiptCaseId: string | null;
  }>;
  readonly requirement: unknown;
  readonly clock: "pinned" | unknown;
  readonly owner: "pinned" | "foreign";
  readonly digestInputs: null | Readonly<{
    owner: OwnerScope;
    clock: unknown;
    seedId: string;
    idempotencyKey: string;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation"> | null;
    selectionKindForDigest: "exact" | "purpose";
    selector: ExactRef<"model"> | string;
    requirementCanonicalJson: string;
  }>;
  readonly expectedCode: ModelResolutionErrorCode | null;
  readonly expectedSource: "exact" | "purpose_binding" | null;
  readonly frozenResourceCount: 0 | 1 | 2;
  readonly expectedFreezeCalls: 0 | 1;
  readonly expectedCredentialCalls: 0 | 1;
  readonly expectedAttachmentCalls: 0 | 1;
  readonly expectedProofCalls: 0;
  readonly expectedDispatchCalls: 0;
  readonly expectedFenceWrites: 0;
  readonly expectedProviderReplay: 0;
  readonly winner: "left" | "right" | null;
  readonly fault: string | null;
}

interface UseFixture {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-024";
  readonly pinned: Readonly<{
    owner: OwnerScope;
    clock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
    sessionRef: ExactRef<"session">;
    expectedSessionRef: ExactRef<"session">;
  }>;
  readonly localSeeds: Readonly<Record<string, unknown>>;
  readonly positiveCases: readonly UseRow[];
  readonly negativeCases: readonly UseRow[];
  readonly recoveryCases: readonly UseRow[];
  readonly concurrencyCases: readonly UseRow[];
}

interface ReplayCase {
  readonly caseId: string;
  readonly surface: "ordinary" | "replay" | "fake-port";
  readonly idempotencyKey: string;
  readonly expectedKind: "receipt" | "present" | "absent" | "error";
  readonly expectedCode: ModelResolutionErrorCode | null;
  readonly expectedSource: "exact" | "purpose_binding" | null;
  readonly expectedReadByKey: 0 | 1;
  readonly expectedModelGet: 0 | 1;
  readonly expectedPurposeGet: 0 | 1;
  readonly expectedFreeze: 0 | 1;
  readonly expectedCredential: 0 | 1;
  readonly expectedAttachment: 0 | 1;
}

interface ReplayFixture {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-038";
  readonly contractVersion: 1;
  readonly pinned: Readonly<{
    owner: OwnerScope;
    clock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
    sessionRef: ExactRef<"session">;
    expectedSessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    laterOperationRef: ExactRef<"operation">;
  }>;
  readonly requirement: ResolveModelInputV1["requiredCapabilities"];
  readonly driftRequirement: ResolveModelInputV1["requiredCapabilities"];
  readonly exactSelection: Extract<ResolveModelInputV1["selection"], { kind: "exact" }>;
  readonly purposeSelection: Extract<ResolveModelInputV1["selection"], { kind: "purpose" }>;
  readonly otherExactSelection: Extract<ResolveModelInputV1["selection"], { kind: "exact" }>;
  readonly cases: readonly ReplayCase[];
}

interface Counts {
  freeze: number;
  credential: number;
  attachment: number;
  modelGet: number;
  purposeGet: number;
  readByKey: number;
  proof: number;
  dispatch: number;
  fence: number;
}

function nodeDigest(value: Uint8Array | string): `sha256:${string}` {
  return ("sha256:" + createHash("sha256").update(value).digest("hex")) as `sha256:${string}`;
}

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

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function exactRefBytes(ref: ExactRef<string>): Uint8Array {
  return utf8(
    "prologue-exact-ref-v1\0" +
      `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`,
  );
}

function ownerNamespaceDigest(owner: OwnerScope): `sha256:${string}` {
  return nodeDigest(
    "prologue-owner-namespace-v1\0" +
      `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`,
  );
}

function freezeKey(owner: OwnerScope, idempotencyKey: string): `sha256:${string}` {
  return nodeDigest(concat([
    utf8("prologue-admin-freeze-key-v1\0"),
    frame(utf8(ownerNamespaceDigest(owner))),
    frame(utf8("model")),
    frame(utf8(idempotencyKey)),
  ]));
}

function requirementDigest(canonicalJson: string): `sha256:${string}` {
  return nodeDigest(concat([
    utf8("prologue-model-capability-requirement-v1\0"),
    frame(utf8(canonicalJson)),
  ]));
}

function contextDigest(input: Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation"> | null;
  selectionKindForDigest: "exact" | "purpose";
  selectorBytes: Uint8Array;
  requirementDigest: `sha256:${string}`;
}>): `sha256:${string}` {
  return nodeDigest(concat([
    utf8("prologue-model-resolution-capability-context-v1\0"),
    frame(exactRefBytes(input.sessionRef)),
    frame(input.operationRef ? exactRefBytes(input.operationRef) : new Uint8Array(0)),
    frame(utf8(input.selectionKindForDigest)),
    frame(input.selectorBytes),
    frame(utf8(input.requirementDigest)),
  ]));
}

function receiptDigestIndependent(receipt: ModelResolutionReceiptV1): `sha256:${string}` {
  const purposeBytes = receipt.purposeBinding
    ? concat([
      utf8("prologue-model-resolution-purpose-binding-v1\0"),
      frame(utf8(receipt.purposeBinding.purpose)),
      frame(exactRefBytes(receipt.purposeBinding.catalogRef)),
      frame(utf8(receipt.purposeBinding.catalogFingerprint)),
      frame(utf8(receipt.purposeBinding.bindingFingerprint)),
    ])
    : new Uint8Array(0);
  return nodeDigest(concat([
    utf8("prologue-model-resolution-receipt-v1\0"),
    frame(exactRefBytes(receipt.sessionRef)),
    frame(receipt.operationRef ? exactRefBytes(receipt.operationRef) : new Uint8Array(0)),
    frame(utf8(receipt.source)),
    frame(exactRefBytes(receipt.modelRef)),
    frame(utf8(receipt.modelFingerprint)),
    frame(utf8(receipt.providerId)),
    frame(exactRefBytes(receipt.credentialRef)),
    frame(exactRefBytes(receipt.adapterRef)),
    frame(utf8(receipt.adapterDescriptorDigest)),
    frame(utf8(receipt.providerModelName)),
    frame(utf8(receipt.capabilityRequirementDigest)),
    frame(utf8(receipt.capabilityFingerprint)),
    frame(exactRefBytes(receipt.frozenBundleRef)),
    frame(utf8(receipt.frozenBundleReceiptDigest)),
    frame(purposeBytes),
  ]));
}

function allRows(): readonly UseRow[] {
  return [
    ...fixture.positiveCases,
    ...fixture.negativeCases,
    ...fixture.recoveryCases,
    ...fixture.concurrencyCases,
  ];
}

function rowById(caseId: string): UseRow {
  const row = allRows().find((entry) => entry.caseId === caseId);
  if (!row) throw new Error("missing case " + caseId);
  return row;
}

function catalogModel(seedId: string): CatalogModelSeed {
  const seed = catalogFixture.models.find((entry) => entry.seedId === seedId);
  if (!seed) throw new Error("missing catalog model " + seedId);
  return seed;
}

function definitionFor(seedId: string): ModelDefinition {
  if (seedId === "model-full") {
    const base = catalogModel("model-a").definition;
    const local = fixture.localSeeds["model-full"] as {
      modelId: string;
      capabilities: ModelDefinition["capabilities"];
    };
    return {
      modelId: local.modelId,
      provider: base.provider,
      credentialRef: base.credentialRef,
      providerModelName: local.modelId,
      capabilities: local.capabilities,
      enabled: true,
    };
  }
  if (seedId === "model-tokens") {
    const base = catalogModel("model-a").definition;
    return {
      modelId: "gpt-4-tokens",
      provider: base.provider,
      credentialRef: base.credentialRef,
      providerModelName: "gpt-4-tokens",
      capabilities: {
        ...base.capabilities,
        maxInputTokens: 8192,
        maxOutputTokens: 1024,
      },
      enabled: true,
    };
  }
  return catalogModel(seedId).definition;
}

function dummyAdapter(descriptor: Readonly<ProviderAdapterDescriptor>): ProviderAdapter {
  return Object.freeze({
    descriptor,
    prepare() { throw new Error("unused"); },
    consume() { throw new Error("unused"); },
    cancel() { throw new Error("unused"); },
    finalize() { throw new Error("unused"); },
    classify() { throw new Error("unused"); },
  }) as ProviderAdapter;
}

function freshCounts(): Counts {
  return {
    freeze: 0, credential: 0, attachment: 0, modelGet: 0, purposeGet: 0,
    readByKey: 0, proof: 0, dispatch: 0, fence: 0,
  };
}

function assertResolutionError(error: unknown, code: ModelResolutionErrorCode): void {
  expect(typeof error).toBe("object");
  expect(error).not.toBeNull();
  expect(Object.getPrototypeOf(error as object)).toBe(Error.prototype);
  expect(Object.isFrozen(error)).toBe(true);
  const candidate = error as ModelResolutionError;
  expect(candidate.name).toBe("ModelDomainError");
  expect(candidate.code).toBe(code);
  expect(candidate.message).toBe(code);
  expect(candidate.stack).toBeUndefined();
  expect(candidate.retry).toBe(ERROR_POLICY[code].retry);
  expect(candidate.recovery).toBe(ERROR_POLICY[code].recovery);
  expect(Object.keys(candidate).sort()).toEqual(["name", "code", "retry", "recovery"].sort());
  const serialized = JSON.stringify(candidate);
  expect(serialized).not.toMatch(/secret|callback|prompt|ownerSubjectId|Authorization|bearer/i);
}

interface Harness {
  readonly owner: OwnerScope;
  readonly models: ModelAdminService;
  readonly counts: Counts;
  readonly service: ReturnType<typeof createModelResolutionService>;
  readonly attachments: ReturnType<typeof createProviderAdapterRegistry>;
  readonly readByCommandKey: ReturnType<typeof createModelResolutionFreezeAdapter>["readByCommandKey"];
  credentialState: UseRow["seed"]["credentialState"];
  credentialProviderId: string;
  digestOverlay: boolean;
  bundleFault: boolean;
  forceReadAbsent: boolean;
  beforeFreeze?: (() => Promise<void>) | undefined;
  beforeInspect?: (() => void) | undefined;
  beforeLease?: (() => void) | undefined;
  attachCurrent(descriptor: Readonly<ProviderAdapterDescriptor>): void;
  detachCurrent(descriptor: Readonly<ProviderAdapterDescriptor>): void;
  attachDrifted(descriptor: Readonly<ProviderAdapterDescriptor>): void;
  restartAttachments(): void;
  resetCounts(): void;
}

function createHarness(): Harness {
  const owner = fixture.pinned.owner;
  const counts = freshCounts();
  const raw = createAtomicStoreKernel({ cursorEpoch: nodeDigest("item03-res-008-cursor-v1") });
  let digestOverlay = false;
  let bundleFault = false;
  const store = Object.freeze({
    async get(input: Parameters<AtomicStorePort["get"]>[0]) {
      const result = await raw.get(input);
      if (
        digestOverlay &&
        input.kind === "model" &&
        input.id === "model:gpt-4" &&
        result &&
        typeof result.value === "object" &&
        result.value !== null
      ) {
        const record = result.value as AdminStoredRecord<"model", ModelCatalogDefinitionV1>;
        if (record.recordType !== "live" || record.snapshot.value.entryType !== "model") return result;
        const mutated = {
          recordType: "live" as const,
          snapshot: {
            ...record.snapshot,
            value: {
              ...record.snapshot.value,
              model: {
                ...record.snapshot.value.model,
                provider: {
                  ...record.snapshot.value.model.provider,
                  descriptorDigest: ZERO_DIGEST,
                },
              },
            },
          },
        };
        const bytes = input.codec.encode(mutated);
        return Object.freeze({
          ...result,
          value: mutated,
          valueDigest: nodeDigest(bytes),
        });
      }
      return result;
    },
    async list(input: Parameters<AtomicStorePort["list"]>[0]) {
      return raw.list(input);
    },
    async commit(input: Parameters<AtomicStorePort["commit"]>[0]) {
      const receipt = await raw.commit(input);
      if (bundleFault && input.kind === "frozen-resource-bundle") {
        bundleFault = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return receipt;
    },
  });
  const clock: ClockPort = Object.freeze({
    now() {
      return Object.freeze({ ...fixture.pinned.clock });
    },
  });
  const modelsCore = createModelAdminService({
    admin: createModelAdminRegistration({ owner, store: store as AtomicStorePort, clock }),
  });
  const models: ModelAdminService = Object.freeze({
    create: (input: Parameters<ModelAdminService["create"]>[0]) => modelsCore.create(input),
    update: (input: Parameters<ModelAdminService["update"]>[0]) => modelsCore.update(input),
    delete: (input: Parameters<ModelAdminService["delete"]>[0]) => modelsCore.delete(input),
    get: async (ref: Parameters<ModelAdminService["get"]>[0]) => {
      counts.modelGet += 1;
      return modelsCore.get(ref);
    },
    list: (input: Parameters<ModelAdminService["list"]>[0]) => modelsCore.list(input),
    getPurposeBinding: async (purpose: Parameters<ModelAdminService["getPurposeBinding"]>[0]) => {
      counts.purposeGet += 1;
      return modelsCore.getPurposeBinding(purpose);
    },
    bindPurpose: (input: Parameters<ModelAdminService["bindPurpose"]>[0]) => modelsCore.bindPurpose(input),
    clearPurposeBinding: (input: Parameters<ModelAdminService["clearPurposeBinding"]>[0]) => {
      return modelsCore.clearPurposeBinding(input);
    },
  });
  const realFreeze = createModelResolutionFreezeAdapter({
    owner,
    store: store as AtomicStorePort,
    clock,
  });
  const harness: Harness = {
    owner,
    models,
    counts,
    get service() { return service; },
    get attachments() { return attachments; },
    get readByCommandKey() { return freezePort.readByCommandKey; },
    credentialState: "ready",
    credentialProviderId: "openai",
    get digestOverlay() { return digestOverlay; },
    set digestOverlay(value: boolean) { digestOverlay = value; },
    get bundleFault() { return bundleFault; },
    set bundleFault(value: boolean) { bundleFault = value; },
    forceReadAbsent: false,
    attachCurrent(descriptor) {
      attachments.attach({ descriptor, adapter: dummyAdapter(descriptor) });
    },
    detachCurrent(descriptor) {
      const known = catalogModel("model-a").definition.provider.descriptorDigest;
      const lease = attachments.resolveUseLease({
        descriptor,
        expectedDescriptorDigest: known,
      });
      attachments.detach({
        descriptor,
        expectedDescriptorDigest: lease.descriptorDigest,
        expectedAttachmentReceiptDigest: lease.attachmentReceiptDigest,
      });
    },
    attachDrifted(descriptor) {
      const drifted = Object.freeze({
        ...descriptor,
        implementationFingerprint: DRIFT_FINGERPRINT,
      });
      attachments.attach({ descriptor: drifted, adapter: dummyAdapter(drifted) });
    },
    restartAttachments() {
      ownerRegistry = createExecutableAttachmentRegistry({
        runtimeInstanceId: "runtime-item03-res-008-b",
      });
      attachments = createProviderAdapterRegistry({ attachments: ownerRegistry });
      service = createService();
    },
    resetCounts() {
      Object.assign(counts, freshCounts());
    },
  };
  const inspect = async (ref: ExactRef<"credential">): Promise<CredentialSnapshot> => {
    counts.credential += 1;
    harness.beforeInspect?.();
    if (harness.credentialState === "absent") {
      throw createCredentialDomainError("CREDENTIAL_NOT_FOUND");
    }
    if (harness.credentialState === "deleted") {
      return Object.freeze({ ref, state: "deleted" as const });
    }
    return Object.freeze({
      ref,
      providerId: harness.credentialProviderId,
      label: "alpha",
      state: harness.credentialState,
      createdAtMs: fixture.pinned.clock.wallTimeMs,
      updatedAtMs: fixture.pinned.clock.wallTimeMs,
    });
  };
  let ownerRegistry = createExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>({
    runtimeInstanceId: "runtime-item03-res-008",
  });
  let attachments = createProviderAdapterRegistry({ attachments: ownerRegistry });
  const freezePort = Object.freeze({
    async freeze(input: Parameters<typeof realFreeze.freeze>[0]) {
      counts.freeze += 1;
      await harness.beforeFreeze?.();
      return realFreeze.freeze(input);
    },
    readBundle: (input: Parameters<typeof realFreeze.readBundle>[0]) => realFreeze.readBundle(input),
    async readByCommandKey(input: Parameters<typeof realFreeze.readByCommandKey>[0]) {
      counts.readByKey += 1;
      if (harness.forceReadAbsent) {
        return Object.freeze({ kind: "absent" as const });
      }
      return realFreeze.readByCommandKey(input);
    },
    resolveForUse: (input: Parameters<typeof realFreeze.resolveForUse>[0]) => realFreeze.resolveForUse(input),
  });
  const attachmentPort = Object.freeze({
    resolveUseLease(input: Parameters<typeof attachments.resolveUseLease>[0]) {
      counts.attachment += 1;
      harness.beforeLease?.();
      return attachments.resolveUseLease(input);
    },
  });
  const credentialPort = createModelResolutionCredentialAdapter({
    credentials: Object.freeze({ inspect }),
  });
  const createService = () => createModelResolutionService({
    owner,
    models,
    credentials: credentialPort,
    freeze: freezePort,
    attachments: attachmentPort,
    expectedSessionRef: fixture.pinned.expectedSessionRef,
  });
  let service = createService();
  return harness;
}

async function seedCatalog(harness: Harness, row: UseRow): Promise<void> {
  const needed = new Set<string>();
  needed.add(row.seed.modelSeedId);
  if (
    row.seed.purposeSeedId === "purpose-chat" ||
    row.seed.purposeSeedId === "purpose-draft" ||
    row.seed.purposeSeedId === "cleared"
  ) {
    needed.add("model-a");
  }
  if (row.seed.purposeSeedId === "purpose-draft") needed.add("model-tokens");
  if (row.seed.priorReceiptCaseId === "RES-POS-exact-one-row") needed.add("model-a");
  if (row.caseId === "RES-NEG-idempotency-conflict") {
    needed.add("model-a");
    needed.add("model-b");
  }
  for (const seedId of needed) {
    const definition = definitionFor(seedId);
    try {
      await harness.models.create({
        definition,
        idempotencyKey: "seed:" + seedId,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
  }
  if (row.seed.purposeSeedId === "purpose-chat" || row.seed.purposeSeedId === "cleared") {
    try {
      await harness.models.bindPurpose({
        purpose: "chat",
        modelRef: { kind: "model", id: "model:gpt-4", revision: 1 },
        expectedBindingRevision: 0,
        idempotencyKey: "seed:purpose-chat",
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
    if (row.seed.purposeSeedId === "cleared") {
      const current = await harness.models.getPurposeBinding("chat");
      await harness.models.clearPurposeBinding({
        purpose: "chat",
        expectedBindingRevision: current.bindingRevision,
        idempotencyKey: "seed:purpose-cleared",
      });
    }
  }
  if (row.seed.purposeSeedId === "purpose-draft") {
    try {
      await harness.models.bindPurpose({
        purpose: "chat",
        modelRef: { kind: "model", id: "model:gpt-4", revision: 1 },
        expectedBindingRevision: 0,
        idempotencyKey: "seed:purpose-chat",
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
    const chat = await harness.models.getPurposeBinding("chat");
    try {
      await harness.models.bindPurpose({
        purpose: "draft",
        modelRef: { kind: "model", id: "model:gpt-4-tokens", revision: 1 },
        expectedBindingRevision: chat.bindingRevision,
        idempotencyKey: "seed:purpose-draft",
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
  }
  if (row.seed.liveGetOverlay === "stale-target") {
    const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
    await harness.models.delete({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      idempotencyKey: "overlay:stale-target",
    });
  }
  if (row.seed.liveGetOverlay === "stale-revision") {
    const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
    await harness.models.update({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      replacement: { ...definitionFor("model-a"), providerModelName: "gpt-4-rev2" },
      idempotencyKey: "overlay:stale-revision",
    });
  }
}

function providerDescriptorFor(seedId: string): Readonly<ProviderAdapterDescriptor> {
  if (seedId === "model-b") return catalogModel("model-b").definition.provider.descriptor;
  return catalogModel("model-a").definition.provider.descriptor;
}

function configureRuntime(harness: Harness, row: UseRow): void {
  harness.credentialState = row.seed.credentialState;
  harness.credentialProviderId = row.seed.credentialProviderIdOverride ??
    (row.seed.credentialSeedId === "credential-b" ? "anthropic" : "openai");
  harness.digestOverlay = false;
  harness.bundleFault = row.fault === "bundle_commit_response_loss";
  harness.beforeFreeze = undefined;
  harness.beforeInspect = undefined;
  harness.beforeLease = undefined;
  const descriptor = providerDescriptorFor(row.seed.modelSeedId);
  if (row.category === "positive" || (row.input !== null && row.expectedAttachmentCalls > 0)) {
    if (row.seed.attachmentState === "attached") {
      try { harness.attachCurrent(descriptor); } catch { /* already attached */ }
    }
  }
  if (row.seed.attachmentState === "mismatch" && row.input === null) {
    harness.restartAttachments();
    harness.attachDrifted(providerDescriptorFor("model-a"));
  }
  if (row.seed.attachmentState === "missing" && row.input === null) {
    harness.restartAttachments();
  }
  if (row.fault === "purpose_vs_freeze" && row.winner === "left") {
    harness.beforeFreeze = async () => {
      const current = await harness.models.getPurposeBinding("chat");
      await harness.models.clearPurposeBinding({
        purpose: "chat",
        expectedBindingRevision: current.bindingRevision,
        idempotencyKey: "race:purpose-clear",
      });
    };
  }
  if (row.fault === "model_update_vs_freeze" && row.winner === "left") {
    harness.beforeFreeze = async () => {
      const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
      await harness.models.update({
        ref: live.ref,
        expectedRevision: live.ref.revision,
        replacement: { ...definitionFor("model-a"), providerModelName: "gpt-4-raced" },
        idempotencyKey: "race:model-update",
      });
    };
  }
  if (row.fault === "binding_digest_drift") {
    harness.beforeFreeze = async () => {
      harness.digestOverlay = true;
    };
  }
  if (row.fault === "credential_replace_vs_inspect" && row.winner === "left") {
    harness.beforeInspect = () => {
      harness.credentialState = "unavailable";
    };
  }
  if (row.fault === "credential_delete_vs_inspect" && row.winner === "left") {
    harness.beforeInspect = () => {
      harness.credentialState = "absent";
    };
  }
  if (row.fault === "attachment_detach_vs_lease" && row.winner === "left") {
    harness.beforeLease = () => {
      try { harness.detachCurrent(providerDescriptorFor("model-a")); } catch { /* already empty */ }
    };
  }
}

async function rejected(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
    throw new Error("expected rejection");
  } catch (error) {
    return error;
  }
}

interface CaseResult {
  readonly harness: Harness;
  readonly receipt?: ModelResolutionReceiptV1;
}

async function executeRow(row: UseRow, inherited?: CaseResult): Promise<CaseResult> {
  let current = inherited;
  if (row.seed.priorReceiptCaseId && !inherited) {
    current = await executeRow(rowById(row.seed.priorReceiptCaseId));
    current.harness.resetCounts();
    current.harness.beforeFreeze = undefined;
    current.harness.beforeInspect = undefined;
    current.harness.beforeLease = undefined;
    current.harness.bundleFault = false;
    current.harness.digestOverlay = false;
  }
  const harness = current?.harness ?? createHarness();
  await seedCatalog(harness, row);
  configureRuntime(harness, row);
  if (row.fault === "model_delete_vs_use" && row.winner === "left") {
    const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
    await harness.models.delete({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      idempotencyKey: "race:model-delete",
    });
  }
  if (row.fault === "purpose_vs_freeze" && row.winner === "right") {
    // freeze first; mutation after success
  }
  if (row.input === null) {
    const receipt = current?.receipt;
    if (!receipt) throw new Error("missing prior receipt for " + row.caseId);
    harness.resetCounts();
    configureRuntime(harness, row);
    if (row.expectedCode) {
      const error = await rejected(() => harness.service.prepareUse(receipt));
      assertResolutionError(error, row.expectedCode);
    } else {
      const used = await harness.service.prepareUse(receipt);
      expect(used.receipt.source).toBe(row.expectedSource);
      expect(used.frozenModel.ref.id).toBe(receipt.modelRef.id);
      expect(used.frozenModel.fingerprint).toBe(receipt.modelFingerprint);
      if (row.fault === "model_delete_vs_use" && row.winner === "right") {
        const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
        await harness.models.delete({
          ref: live.ref,
          expectedRevision: live.ref.revision,
          idempotencyKey: "race:model-delete-after",
        });
        expect(used.frozenModel.ref.revision).toBe(receipt.modelRef.revision);
      }
      if (row.fault === "attachment_detach_vs_lease" && row.winner === "right") {
        harness.detachCurrent(providerDescriptorFor("model-a"));
        expect(used.providerUseLease.adapter).toBeTruthy();
      }
    }
    expect(harness.counts.freeze).toBe(row.expectedFreezeCalls);
    expect(harness.counts.credential).toBe(row.expectedCredentialCalls);
    expect(harness.counts.attachment).toBe(row.expectedAttachmentCalls);
    expect(harness.counts.proof).toBe(0);
    expect(harness.counts.dispatch).toBe(0);
    expect(harness.counts.fence).toBe(0);
    return { harness, receipt };
  }
  if (row.fault === "receipt_response_loss") {
    await harness.service.resolve(row.input);
    harness.resetCounts();
  }
  if (row.expectedCode) {
    const error = await rejected(() => harness.service.resolve(row.input as ResolveModelInputV1));
    assertResolutionError(error, row.expectedCode);
    expect(harness.counts.freeze).toBe(row.expectedFreezeCalls);
    expect(harness.counts.credential).toBe(row.expectedCredentialCalls);
    expect(harness.counts.attachment).toBe(row.expectedAttachmentCalls);
    return { harness };
  }
  const receipt = await harness.service.resolve(row.input);
  expect(receipt.source).toBe(row.expectedSource);
  expect(receipt.frozenBundleRef.kind).toBe("frozen-resource-bundle");
  expect(receipt.frozenBundleRef.revision).toBe(1);
  expect(receipt.receiptDigest).toMatch(SHA_PATTERN);
  expect(receiptDigestIndependent(receipt)).toBe(receipt.receiptDigest);
  if (row.digestInputs) {
    const reqDigest = requirementDigest(row.digestInputs.requirementCanonicalJson);
    expect(receipt.capabilityRequirementDigest).toBe(reqDigest);
    const selectorBytes = typeof row.digestInputs.selector === "string"
      ? utf8(row.digestInputs.selector)
      : exactRefBytes(row.digestInputs.selector);
    const expectedContext = contextDigest({
      sessionRef: row.digestInputs.sessionRef,
      operationRef: row.digestInputs.operationRef,
      selectionKindForDigest: row.digestInputs.selectionKindForDigest,
      selectorBytes,
      requirementDigest: reqDigest,
    });
    const wrongKind = contextDigest({
      sessionRef: row.digestInputs.sessionRef,
      operationRef: row.digestInputs.operationRef,
      selectionKindForDigest: row.digestInputs.selectionKindForDigest === "purpose" ? "exact" : "purpose",
      selectorBytes,
      requirementDigest: reqDigest,
    });
    expect(expectedContext).not.toBe(wrongKind);
    if (row.digestInputs.selectionKindForDigest === "purpose") {
      const purposeBindingKind = contextDigest({
        sessionRef: row.digestInputs.sessionRef,
        operationRef: row.digestInputs.operationRef,
        selectionKindForDigest: "purpose",
        selectorBytes,
        requirementDigest: reqDigest,
      });
      expect(purposeBindingKind).toBe(expectedContext);
    }
    expect(receipt.frozenBundleRef.id).toBe(freezeKey(row.digestInputs.owner, row.digestInputs.idempotencyKey));
  }
  if (row.category === "positive") {
    const used = await harness.service.prepareUse(receipt);
    expect(used.receipt.receiptDigest).toBe(receipt.receiptDigest);
    expect(used.frozenModel.fingerprint).toBe(receipt.modelFingerprint);
    expect(used.frozenModel.provider.descriptor.providerId).toBe(receipt.providerId);
    expect(used.frozenModel.credentialRef.id).toBe(receipt.credentialRef.id);
    if (receipt.purposeBinding) {
      expect(used.receipt.purposeBinding?.catalogRef.id).toBe("model-purpose-bindings");
    } else {
      expect(Object.prototype.hasOwnProperty.call(used.receipt, "purposeBinding")).toBe(false);
    }
    expect(used.modelUseDigest).toMatch(SHA_PATTERN);
    expect(used.providerLeaseDigest).toMatch(SHA_PATTERN);
  }
  if (row.fault === "purpose_vs_freeze" && row.winner === "right") {
    const current = await harness.models.getPurposeBinding("chat");
    await harness.models.clearPurposeBinding({
      purpose: "chat",
      expectedBindingRevision: current.bindingRevision,
      idempotencyKey: "race:purpose-clear-after",
    });
  }
  if (row.fault === "model_update_vs_freeze" && row.winner === "right") {
    const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
    await harness.models.update({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      replacement: { ...definitionFor("model-a"), providerModelName: "gpt-4-after" },
      idempotencyKey: "race:model-update-after",
    });
  }
  expect(harness.counts.freeze).toBe(row.expectedFreezeCalls);
  expect(harness.counts.credential).toBe(row.expectedCredentialCalls);
  expect(harness.counts.attachment).toBe(row.expectedAttachmentCalls);
  expect(harness.counts.proof).toBe(0);
  expect(harness.counts.dispatch).toBe(0);
  expect(harness.counts.fence).toBe(0);
  return { harness, receipt };
}

describe("WO-ITEM-03-008 model resolution", () => {
  it("validates FX-ITEM-03-024 closed oracle keys and order", () => {
    expect(Object.keys(fixture).sort().join(",")).toBe(
      "concurrencyCases,fixtureId,localSeeds,negativeCases,pinned,positiveCases,recoveryCases,schemaVersion",
    );
    expect(fixture.fixtureId).toBe("FX-ITEM-03-024");
    expect(fixture.schemaVersion).toBe(1);
    expect(allRows().map((row) => row.caseId)).toEqual([...CASE_IDS]);
    for (const row of allRows()) {
      expect(Object.keys(row).sort()).toEqual([...ROW_KEYS].sort());
    }
    expect(JSON.stringify(fixture)).not.toMatch(
      /secret|authorization|bearer|callback|prompt|responseBody|rawOwner|endpoint|\/Users\//i,
    );
  });

  it("executes the 38-row oracle with exact call counts", async () => {
    for (const row of allRows()) {
      try {
        await executeRow(row);
      } catch (error) {
        throw new Error(row.caseId + ": " + (error instanceof Error ? error.message : String(error)));
      }
    }
  });

  it("kills purpose_binding FRAME, empty exact selector, and live get backfill", async () => {
    const source = readFileSync(new URL("../../src/model/core/domain/resolution.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../../src/model/core/application/resolve-model.ts", import.meta.url), "utf8");
    expect(source).toContain("digestFromParts(");
    expect(source).toMatch(/digestFromParts\(\s*receipt\.sessionRef,\s*receipt\.operationRef,\s*"purpose"/);
    expect(source).not.toMatch(/digestFromParts\(\s*receipt\.sessionRef,\s*receipt\.operationRef,\s*receipt\.source/);
    expect(source).toContain("canonicalRefBytes(receipt.modelRef");
    expect(source).toContain("modelSnapshot.fingerprint");
    expect(source).not.toContain("authorizeUse");
    expect(app).not.toContain("authorizeUse");
    expect(app).not.toContain("evaluatePolicy");
    expect(app).not.toContain("prepareAttempt");
    expect(app).not.toContain("markDispatched");
    expect(app).not.toContain("recordGuardDigest");
    expect(source + app).not.toContain('ExactRef<"model-resolution-receipt">');

    const purposeRow = rowById("RES-POS-purpose-two-row");
    const purposeRun = await executeRow(purposeRow);
    const purposeReceipt = purposeRun.receipt;
    if (!purposeReceipt?.purposeBinding || !purposeRow.digestInputs) throw new Error("purpose receipt");
    const reqDigest = requirementDigest(purposeRow.digestInputs.requirementCanonicalJson);
    const correct = contextDigest({
      sessionRef: purposeRow.digestInputs.sessionRef,
      operationRef: null,
      selectionKindForDigest: "purpose",
      selectorBytes: utf8(purposeReceipt.purposeBinding.purpose),
      requirementDigest: reqDigest,
    });
    const leakedSource = contextDigest({
      sessionRef: purposeRow.digestInputs.sessionRef,
      operationRef: null,
      selectionKindForDigest: "purpose",
      selectorBytes: utf8("purpose_binding"),
      requirementDigest: reqDigest,
    });
    expect(correct).not.toBe(leakedSource);
    const used = await purposeRun.harness.service.prepareUse(purposeReceipt);
    expect(used.receipt.receiptDigest).toBe(purposeReceipt.receiptDigest);

    const exactRow = rowById("RES-POS-exact-one-row");
    const exactRun = await executeRow(exactRow);
    const exactReceipt = exactRun.receipt;
    if (!exactReceipt || !exactRow.digestInputs) throw new Error("exact receipt");
    const exactReq = requirementDigest(exactRow.digestInputs.requirementCanonicalJson);
    const exactCorrect = contextDigest({
      sessionRef: exactRow.digestInputs.sessionRef,
      operationRef: null,
      selectionKindForDigest: "exact",
      selectorBytes: exactRefBytes(exactReceipt.modelRef),
      requirementDigest: exactReq,
    });
    const emptySelector = contextDigest({
      sessionRef: exactRow.digestInputs.sessionRef,
      operationRef: null,
      selectionKindForDigest: "exact",
      selectorBytes: new Uint8Array(0),
      requirementDigest: exactReq,
    });
    expect(exactCorrect).not.toBe(emptySelector);

    exactRun.harness.resetCounts();
    const live = await exactRun.harness.models.get(exactReceipt.modelRef);
    await exactRun.harness.models.update({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      replacement: { ...definitionFor("model-a"), providerModelName: "gpt-4-live" },
      idempotencyKey: "kill:live-get",
    });
    const later = await exactRun.harness.models.get({
      kind: "model",
      id: "model:gpt-4",
      revision: live.ref.revision + 1,
    });
    expect(later.providerModelName).toBe("gpt-4-live");
    expect(later.fingerprint).not.toBe(exactReceipt.modelFingerprint);
    exactRun.harness.resetCounts();
    const prepared = await exactRun.harness.service.prepareUse(exactReceipt);
    expect(prepared.frozenModel.fingerprint).toBe(exactReceipt.modelFingerprint);
    expect(prepared.frozenModel.providerModelName).toBe(exactReceipt.providerModelName);
    expect(prepared.frozenModel.credentialRef.id).toBe(exactReceipt.credentialRef.id);
    expect(exactRun.harness.counts.modelGet).toBe(0);
    expect(exactRun.harness.counts.purposeGet).toBe(0);
    expect(exactRun.harness.counts.credential).toBe(0);
    expect(createModelResolutionError("ATTACHMENT_MISSING").recovery).toBe("recompose_runtime");
  });
});

const REPLAY_CASE_IDS = [
  "ordinary-absent-first-freeze",
  "ordinary-present-after-loss",
  "ordinary-present-catalog-drift",
  "ordinary-credential-still-unavailable",
  "ordinary-credential-recovered",
  "replay-present",
  "replay-absent",
  "ordinary-concurrent-absent-continues-freeze",
  "replay-concurrent-absent",
  "ordinary-present-revision-identical",
  "ordinary-selection-drift-conflict",
  "ordinary-purpose-drift-conflict",
  "fake-port-mismatch-reconcile",
] as const;

const REPLAY_ROW_KEYS = [
  "caseId", "surface", "idempotencyKey", "expectedKind", "expectedCode", "expectedSource",
  "expectedReadByKey", "expectedModelGet", "expectedPurposeGet", "expectedFreeze",
  "expectedCredential", "expectedAttachment",
] as const;

function replayCase(caseId: (typeof REPLAY_CASE_IDS)[number]): ReplayCase {
  const row = replayFixture.cases.find((entry) => entry.caseId === caseId);
  if (!row) throw new Error("missing replay case " + caseId);
  return row;
}

function replayResolveInput(
  idempotencyKey: string,
  overrides?: Readonly<{
    operationRef?: ExactRef<"operation">;
    selection?: ResolveModelInputV1["selection"];
    requiredCapabilities?: ResolveModelInputV1["requiredCapabilities"];
  }>,
): ResolveModelInputV1 {
  const input: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    selection: ResolveModelInputV1["selection"];
    requiredCapabilities: ResolveModelInputV1["requiredCapabilities"];
    idempotencyKey: string;
  } = {
    schemaVersion: 1,
    sessionRef: replayFixture.pinned.sessionRef,
    operationRef: overrides?.operationRef ?? replayFixture.pinned.operationRef,
    selection: overrides?.selection ?? replayFixture.exactSelection,
    requiredCapabilities: overrides?.requiredCapabilities ?? replayFixture.requirement,
    idempotencyKey,
  };
  return input;
}

function replayByKeyInput(
  idempotencyKey: string,
  overrides?: Readonly<{
    operationRef?: ExactRef<"operation">;
    selection?: ResolveModelInputV1["selection"];
    requiredCapabilities?: ResolveModelInputV1["requiredCapabilities"];
  }>,
): ReplayModelResolutionByKeyInputV1 {
  return replayResolveInput(idempotencyKey, overrides) as ReplayModelResolutionByKeyInputV1;
}

async function seedReplayCatalog(harness: Harness, purpose = false): Promise<void> {
  for (const seedId of ["model-a", "model-b"]) {
    try {
      await harness.models.create({
        definition: definitionFor(seedId),
        idempotencyKey: "seed:" + seedId,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
  }
  if (!purpose) return;
  try {
    await harness.models.bindPurpose({
      purpose: "chat",
      modelRef: { kind: "model", id: "model:gpt-4", revision: 1 },
      expectedBindingRevision: 0,
      idempotencyKey: "seed:purpose-chat",
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== "MODEL_ALREADY_EXISTS" && code !== "IDEMPOTENCY_CONFLICT") throw error;
  }
}

function expectReplayCounts(harness: Harness, row: ReplayCase): void {
  expect(harness.counts.readByKey).toBe(row.expectedReadByKey);
  expect(harness.counts.modelGet).toBe(row.expectedModelGet);
  expect(harness.counts.purposeGet).toBe(row.expectedPurposeGet);
  expect(harness.counts.freeze).toBe(row.expectedFreeze);
  expect(harness.counts.credential).toBe(row.expectedCredential);
  expect(harness.counts.attachment).toBe(row.expectedAttachment);
  expect(harness.counts.proof).toBe(0);
  expect(harness.counts.dispatch).toBe(0);
  expect(harness.counts.fence).toBe(0);
}

describe("WO-ITEM-03-038 Model Resolution bundle-first replay", () => {
  it("validates FX-ITEM-03-038 closed oracle keys and order", () => {
    expect(Object.keys(replayFixture).sort()).toEqual([
      "cases", "contractVersion", "driftRequirement", "exactSelection", "fixtureId",
      "otherExactSelection", "pinned", "purposeSelection", "requirement", "schemaVersion",
    ]);
    expect(replayFixture.fixtureId).toBe("FX-ITEM-03-038");
    expect(replayFixture.schemaVersion).toBe(1);
    expect(replayFixture.contractVersion).toBe(1);
    expect(replayFixture.cases.map((row) => row.caseId)).toEqual([...REPLAY_CASE_IDS]);
    for (const row of replayFixture.cases) {
      expect(Object.keys(row).sort()).toEqual([...REPLAY_ROW_KEYS].sort());
    }
    expect(JSON.stringify(replayFixture)).not.toMatch(
      /secret|authorization|bearer|callback|prompt|responseBody|rawOwner|endpoint|\/Users\//i,
    );
  });

  it("session-scoped resolve stays on the legacy path and does not consume the command-key seam", async () => {
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const receipt = await harness.service.resolve({
      schemaVersion: 1,
      sessionRef: replayFixture.pinned.sessionRef,
      selection: replayFixture.exactSelection,
      requiredCapabilities: replayFixture.requirement,
      idempotencyKey: "res-038-session-legacy",
    });
    expect(receipt.source).toBe("exact");
    expect(Object.prototype.hasOwnProperty.call(receipt, "operationRef")).toBe(false);
    expect(harness.counts.readByKey).toBe(0);
    expect(harness.counts.freeze).toBe(1);
    expect(harness.counts.credential).toBe(1);
    expect(harness.counts.modelGet).toBe(1);
  });

  it("ordinary scoped absent performs first freeze then present replay after loss", async () => {
    const first = replayCase("ordinary-absent-first-freeze");
    const lost = replayCase("ordinary-present-after-loss");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const input = replayResolveInput(lost.idempotencyKey);
    harness.bundleFault = true;
    const lostError = await rejected(() => harness.service.resolve(input));
    assertResolutionError(lostError, "RECONCILIATION_REQUIRED");
    expect(harness.counts.readByKey).toBe(1);
    expect(harness.counts.freeze).toBe(1);
    harness.bundleFault = false;
    harness.resetCounts();
    const receipt = await harness.service.resolve(input);
    expect(receipt.source).toBe(lost.expectedSource);
    expect(receipt.operationRef).toEqual(replayFixture.pinned.operationRef);
    expect(receiptDigestIndependent(receipt)).toBe(receipt.receiptDigest);
    expectReplayCounts(harness, lost);

    const fresh = createHarness();
    await seedReplayCatalog(fresh);
    const firstReceipt = await fresh.service.resolve(replayResolveInput(first.idempotencyKey));
    expect(firstReceipt.source).toBe(first.expectedSource);
    expectReplayCounts(fresh, first);
  });

  it("ordinary present keeps original snapshots across catalog drift and new operation revision", async () => {
    const drift = replayCase("ordinary-present-catalog-drift");
    const identical = replayCase("ordinary-present-revision-identical");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const original = await harness.service.resolve(replayResolveInput(drift.idempotencyKey));
    const live = await harness.models.get({ kind: "model", id: "model:gpt-4", revision: 1 });
    await harness.models.update({
      ref: live.ref,
      expectedRevision: live.ref.revision,
      replacement: { ...definitionFor("model-a"), providerModelName: "gpt-4-drifted" },
      idempotencyKey: "res-038-catalog-update",
    });
    harness.resetCounts();
    const replayed = await harness.service.resolve(replayResolveInput(drift.idempotencyKey, {
      operationRef: replayFixture.pinned.laterOperationRef,
    }));
    expect(replayed.receiptDigest).toBe(original.receiptDigest);
    expect(replayed.operationRef).toEqual(original.operationRef);
    expect(replayed.modelFingerprint).toBe(original.modelFingerprint);
    expect(replayed.providerModelName).toBe(original.providerModelName);
    expect(replayed.providerModelName).not.toBe("gpt-4-drifted");
    expectReplayCounts(harness, drift);

    const revisionHarness = createHarness();
    await seedReplayCatalog(revisionHarness);
    const first = await revisionHarness.service.resolve(replayResolveInput(identical.idempotencyKey));
    revisionHarness.resetCounts();
    const second = await revisionHarness.service.resolve(replayResolveInput(identical.idempotencyKey, {
      operationRef: replayFixture.pinned.laterOperationRef,
    }));
    expect(second.receiptDigest).toBe(first.receiptDigest);
    expect(second.operationRef?.revision).toBe(1);
    expectReplayCounts(revisionHarness, identical);
  });

  it("ordinary present keeps retryable credential errors and succeeds after recovery", async () => {
    const unavailable = replayCase("ordinary-credential-still-unavailable");
    const recovered = replayCase("ordinary-credential-recovered");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    harness.credentialState = "unavailable";
    const firstError = await rejected(() => harness.service.resolve(
      replayResolveInput(unavailable.idempotencyKey),
    ));
    assertResolutionError(firstError, "CREDENTIAL_UNAVAILABLE");
    expect(harness.counts.freeze).toBe(1);
    harness.resetCounts();
    const retryError = await rejected(() => harness.service.resolve(
      replayResolveInput(unavailable.idempotencyKey),
    ));
    assertResolutionError(retryError, "CREDENTIAL_UNAVAILABLE");
    expectReplayCounts(harness, unavailable);
    harness.credentialState = "ready";
    harness.resetCounts();
    const receipt = await harness.service.resolve(replayResolveInput(recovered.idempotencyKey));
    expect(receipt.source).toBe("exact");
    expectReplayCounts(harness, recovered);
    harness.attachCurrent(providerDescriptorFor("model-a"));
    const used = await harness.service.prepareUse(receipt);
    expect(used.receipt.receiptDigest).toBe(receipt.receiptDigest);
  });

  it("historical replay returns present without current fallback and absent without freeze", async () => {
    const presentRow = replayCase("replay-present");
    const absentRow = replayCase("replay-absent");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const original = await harness.service.resolve(replayResolveInput(presentRow.idempotencyKey));
    harness.resetCounts();
    const present = await harness.service.replayByKey(replayByKeyInput(presentRow.idempotencyKey, {
      operationRef: replayFixture.pinned.laterOperationRef,
    }));
    expect(present.kind).toBe("present");
    if (present.kind !== "present") return;
    expect(present.receipt.receiptDigest).toBe(original.receiptDigest);
    expect(present.receipt.operationRef).toEqual(original.operationRef);
    expectReplayCounts(harness, presentRow);

    const absentHarness = createHarness();
    await seedReplayCatalog(absentHarness);
    const absent = await absentHarness.service.replayByKey(replayByKeyInput(absentRow.idempotencyKey));
    expect(absent).toEqual({ kind: "absent" });
    expectReplayCounts(absentHarness, absentRow);
  });

  it("ordinary concurrent absent continues current freeze while historical concurrent absent stays absent", async () => {
    const ordinary = replayCase("ordinary-concurrent-absent-continues-freeze");
    const historical = replayCase("replay-concurrent-absent");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const input = replayResolveInput(ordinary.idempotencyKey);
    const first = await harness.service.resolve(input);
    harness.forceReadAbsent = true;
    harness.resetCounts();
    const second = await harness.service.resolve(input);
    expect(second.receiptDigest).toBe(first.receiptDigest);
    expectReplayCounts(harness, ordinary);
    harness.forceReadAbsent = false;

    const replayHarness = createHarness();
    await seedReplayCatalog(replayHarness);
    const firstResolve = await replayHarness.service.resolve(replayResolveInput(historical.idempotencyKey));
    expect(firstResolve.source).toBe("exact");
    replayHarness.forceReadAbsent = true;
    replayHarness.resetCounts();
    const hidden = await replayHarness.service.replayByKey(replayByKeyInput(historical.idempotencyKey));
    expect(hidden).toEqual({ kind: "absent" });
    expectReplayCounts(replayHarness, historical);
  });

  it("real adapter selection and purpose drift map to owner conflict without current fallback", async () => {
    const selection = replayCase("ordinary-selection-drift-conflict");
    const purpose = replayCase("ordinary-purpose-drift-conflict");
    const harness = createHarness();
    await seedReplayCatalog(harness, true);
    await harness.service.resolve(replayResolveInput(selection.idempotencyKey));
    harness.resetCounts();
    const drifted = await rejected(() => harness.service.resolve(replayResolveInput(selection.idempotencyKey, {
      selection: replayFixture.otherExactSelection,
    })));
    assertResolutionError(drifted, "IDEMPOTENCY_CONFLICT");
    expectReplayCounts(harness, selection);

    const purposeHarness = createHarness();
    await seedReplayCatalog(purposeHarness, true);
    await purposeHarness.service.resolve(replayResolveInput(purpose.idempotencyKey, {
      selection: replayFixture.purposeSelection,
    }));
    purposeHarness.resetCounts();
    const purposeDrift = await rejected(() => purposeHarness.service.resolve(replayResolveInput(purpose.idempotencyKey, {
      selection: replayFixture.purposeSelection,
      requiredCapabilities: replayFixture.driftRequirement,
    })));
    assertResolutionError(purposeDrift, "IDEMPOTENCY_CONFLICT");
    expectReplayCounts(purposeHarness, purpose);
  });

  it("fake Port relation mismatch is reconciliation and never owner conflict", async () => {
    const row = replayCase("fake-port-mismatch-reconcile");
    const harness = createHarness();
    await seedReplayCatalog(harness);
    const originalInput = replayResolveInput(row.idempotencyKey);
    await harness.service.resolve(originalInput);
    const present = await harness.readByCommandKey(Object.freeze({
      sessionRef: originalInput.sessionRef,
      operationRef: originalInput.operationRef!,
      selection: originalInput.selection,
      requiredCapabilities: originalInput.requiredCapabilities,
      idempotencyKey: originalInput.idempotencyKey,
    }));
    expect(present.kind).toBe("present");
    const counts = freshCounts();
    const fakeFreeze = Object.freeze({
      freeze: async () => { throw new Error("freeze must not be called"); },
      readBundle: async () => { throw new Error("readBundle must not be called"); },
      resolveForUse: async () => { throw new Error("resolveForUse must not be called"); },
      readByCommandKey: async () => {
        counts.readByKey += 1;
        return present;
      },
    });
    const fakeService = createModelResolutionService({
      owner: harness.owner,
      models: Object.freeze({
        get: async () => { counts.modelGet += 1; throw new Error("get"); },
        getPurposeBinding: async () => { counts.purposeGet += 1; throw new Error("purpose"); },
      }),
      credentials: Object.freeze({
        inspect: async () => { counts.credential += 1; throw new Error("inspect"); },
      }),
      freeze: fakeFreeze,
      attachments: Object.freeze({
        resolveUseLease: () => { counts.attachment += 1; throw new Error("lease"); },
      }),
      expectedSessionRef: fixture.pinned.expectedSessionRef,
    });
    const error = await rejected(() => fakeService.replayByKey(replayByKeyInput(row.idempotencyKey, {
      selection: replayFixture.otherExactSelection,
    })));
    assertResolutionError(error, "RECONCILIATION_REQUIRED");
    expect(counts.readByKey).toBe(row.expectedReadByKey);
    expect(counts.modelGet).toBe(row.expectedModelGet);
    expect(counts.purposeGet).toBe(row.expectedPurposeGet);
    expect(counts.freeze).toBe(row.expectedFreeze);
    expect(counts.credential).toBe(row.expectedCredential);
    expect(counts.attachment).toBe(row.expectedAttachment);
  });
});
