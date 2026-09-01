import type { ClockPort } from "../../kernel/clock.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StablePage,
} from "../../kernel/store.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminDeleteReceipt,
  type AdminMutationReceipt,
  type AdminMutationStateProjection,
} from "../../admin/core/index.js";
import { createAdminQueryService, type AdminQueryCodec } from "../../admin/core/index.js";
import { createAdminDeleteService } from "../../admin/core/index.js";
import { createNoActiveReferenceTruthAdapter } from "../../admin/core/index.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../admin/core/index.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../../admin/core/index.js";
import { createAdminTombstoneCodec } from "../../admin/core/index.js";
import { createAdminError, type AdminErrorCode } from "../../admin/core/index.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import {
  createRuntimeHostError,
  type RuntimeHostErrorCode,
} from "../../kernel/runtime-error.js";
import {
  canonicalModelCatalogDefinitionBytes,
  canonicalModelCatalogFilterBytes,
  canonicalModelCatalogSummaryBytes,
  changedFieldsDigestForModelCreate,
  changedFieldsDigestForModelUpdate,
  changedFieldsDigestForPurposeCatalog,
  createModelAdminError,
  createProviderAdapterBinding,
  mapModelAdminError,
  modelCatalogMatches,
  modelPatchTypedPayloadFingerprint,
  parseModelCatalogDefinition,
  parseModelCatalogFilter,
  parseModelCatalogPatch,
  parseModelCatalogSummary,
  projectModelCatalogSummary,
  reduceModelCatalogDefinition,
  type ModelCatalogAdminPort,
  type ModelCatalogDefinitionV1,
  type ModelCatalogDeleteReceipt,
  type ModelCatalogFilterV1,
  type ModelCatalogMutationReceipt,
  type ModelCatalogPage,
  type ModelCatalogPatchV1,
  type ModelCatalogSnapshot,
  type ModelCatalogSummaryV1,
} from "../core/index.js";

const MODEL_KIND = "model" as const;
const MODEL_SCHEMA_VERSION = "1";
const MODEL_REGISTRATION_VERSION = 1;
const MODEL_DELETE_POLICY = "preserve_frozen_snapshot" as const;
const MODEL_DELETE_CAPABILITY = "enabled" as const;
const MODEL_MAX_DEFINITION_BYTES = 65_536;
const MODEL_MAX_FILTER_BYTES = 4_096;
const MODEL_MAX_SUMMARY_BYTES = 65_536;
const MODEL_TEXT_ENCODER = new TextEncoder();
const MODEL_TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

// Model catalog registration (WO-ITEM-03-007)
export const MODEL_NO_ACTIVE_REFERENCE_DECLARATION = Object.freeze({
  schemaVersion: 1,
  kind: "model",
  registrationVersion: 1,
  contractId: "CTR-ITEM-03-003",
  activeReferenceCreatePaths: "none",
} as const);

type ModelAdminComposition = Readonly<{
  rawPort: RawModelCatalogAdminPort;
  storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"model", ModelCatalogDefinitionV1>
  >;
}>;

type RawModelCatalogAdminPort = Readonly<{
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<ModelCatalogDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  update(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    patch: Readonly<ModelCatalogPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  delete(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"model">>;
  get(ref: ExactRef<"model">): Promise<AdminSnapshot<"model", ModelCatalogDefinitionV1>>;
  list(input: Readonly<{
    filter: Readonly<ModelCatalogFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelCatalogSummaryV1>>;
}>;

function modelAdminInputInvalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function modelContractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function modelExactValues(
  input: unknown,
  expected: readonly string[],
): readonly unknown[] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return modelAdminInputInvalid();
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return modelAdminInputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length) return modelAdminInputInvalid();
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) return modelAdminInputInvalid();
    }
    const values: unknown[] = [];
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
        descriptor.get !== undefined || descriptor.set !== undefined ||
        descriptor.value === undefined
      ) return modelAdminInputInvalid();
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return modelAdminInputInvalid();
  }
}

function modelFreezeOwner(input: unknown): OwnerScope {
  const values = modelExactValues(input, ["appId", "ownerSubjectId"]);
  if (typeof values[0] !== "string" || typeof values[1] !== "string") {
    return modelAdminInputInvalid();
  }
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function modelSameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((value, index) => value === right[index]);
}

function makeModelDefinitionCodec(): AdminSnapshotCodec<
  "model",
  ModelCatalogDefinitionV1
> {
  return Object.freeze({
    kind: MODEL_KIND,
    schemaVersion: MODEL_SCHEMA_VERSION,
    maxCanonicalBytes: MODEL_MAX_DEFINITION_BYTES,
    parse(input: unknown): ModelCatalogDefinitionV1 {
      return parseModelCatalogDefinition(input);
    },
    canonicalBytes(value: Readonly<ModelCatalogDefinitionV1>): Uint8Array {
      return canonicalModelCatalogDefinitionBytes(value);
    },
  });
}

function makeModelSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"model", ModelCatalogDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"model", ModelCatalogDefinitionV1>> {
  const codecId = "admin-snapshot-model";
  const codecVersion = 1;
  const encode = (
    value: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
  ): Uint8Array => {
    if (typeof value !== "object" || value === null || value.ref.kind !== MODEL_KIND) {
      return modelAdminInputInvalid();
    }
    const json = JSON.stringify({
      ref: { kind: value.ref.kind, id: value.ref.id, revision: value.ref.revision },
      owner: { appId: value.owner.appId, ownerSubjectId: value.owner.ownerSubjectId },
      state: value.state,
      fingerprint: value.fingerprint,
      value: value.value,
      createdAtMs: value.createdAtMs,
      updatedAtMs: value.updatedAtMs,
    });
    const bytes = MODEL_TEXT_ENCODER.encode(json);
    if (bytes.byteLength < 1 || bytes.byteLength > 1_048_576) return modelContractMismatch();
    return new Uint8Array(bytes);
  };
  const decode = (
    input: Uint8Array,
  ): Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>> => {
    if (!(input instanceof Uint8Array) || input.constructor !== Uint8Array) return modelContractMismatch();
    let parsed: unknown;
    try {
      parsed = JSON.parse(MODEL_TEXT_DECODER.decode(input));
    } catch {
      return modelContractMismatch();
    }
    let values: readonly unknown[];
    try {
      values = modelExactValues(parsed, [
        "ref",
        "owner",
        "state",
        "fingerprint",
        "value",
        "createdAtMs",
        "updatedAtMs",
      ]);
    } catch {
      return modelContractMismatch();
    }
    if (
      (values[2] !== "active" && values[2] !== "disabled") ||
      typeof values[3] !== "string" ||
      typeof values[5] !== "number" ||
      typeof values[6] !== "number"
    ) return modelContractMismatch();
    let definition: CanonicalAdminDefinition<"model", ModelCatalogDefinitionV1>;
    try {
      definition = canonicalizeAdminDefinition(values[4], definitionCodec);
    } catch {
      return modelContractMismatch();
    }
    let snapshot: AdminSnapshot<"model", ModelCatalogDefinitionV1>;
    try {
      snapshot = createImmutableAdminSnapshot({
        ref: Object.freeze({
          kind: MODEL_KIND,
          id: (values[0] as ExactRef<"model">).id,
          revision: (values[0] as ExactRef<"model">).revision,
        }),
        owner: modelFreezeOwner(values[1]),
        state: values[2],
        definition,
        createdAtMs: values[5],
        updatedAtMs: values[6],
      });
    } catch {
      return modelContractMismatch();
    }
    if (snapshot.fingerprint !== values[3]) return modelContractMismatch();
    return snapshot;
  };
  return Object.freeze({ codecId, codecVersion, encode, decode });
}

/** Source-internal codec owner shared only by sibling Model adapters. */
export function createModelCatalogStoredRecordCodec(): CanonicalStoreCodec<
  AdminStoredRecord<"model", ModelCatalogDefinitionV1>
> {
  const definitionCodec = makeModelDefinitionCodec();
  return createAdminStoredRecordCodec({
    kind: MODEL_KIND,
    registrationVersion: MODEL_REGISTRATION_VERSION,
    snapshotCodec: makeModelSnapshotStoreCodec(definitionCodec),
    tombstoneCodec: createAdminTombstoneCodec(MODEL_KIND),
  });
}

function makeModelQueryCodec(): AdminQueryCodec<
  "model",
  ModelCatalogDefinitionV1,
  ModelCatalogFilterV1,
  ModelCatalogSummaryV1
> {
  return Object.freeze({
    kind: MODEL_KIND,
    filterSchemaVersion: MODEL_SCHEMA_VERSION,
    summarySchemaVersion: MODEL_SCHEMA_VERSION,
    maxCanonicalFilterBytes: MODEL_MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MODEL_MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter(input: unknown): ModelCatalogFilterV1 {
      return parseModelCatalogFilter(input);
    },
    canonicalFilterBytes(filter: Readonly<ModelCatalogFilterV1>): Uint8Array {
      return canonicalModelCatalogFilterBytes(filter);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
      filter: Readonly<ModelCatalogFilterV1>,
    ): boolean {
      return modelCatalogMatches(snapshot.value, filter);
    },
    projectSummary(
      snapshot: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
    ): ModelCatalogSummaryV1 {
      return projectModelCatalogSummary(snapshot);
    },
    canonicalSummaryBytes(summary: Readonly<ModelCatalogSummaryV1>): Uint8Array {
      return canonicalModelCatalogSummaryBytes(summary);
    },
  });
}

function modelDefinitionForSelfCheck(): ModelCatalogDefinitionV1 {
  const binding = createProviderAdapterBinding({
    protocolVersion: 1,
    providerId: "model-selfcheck",
    semanticVersion: "1.0.0",
    implementationFingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    capabilities: {
      input: ["image", "text"],
      streaming: true,
      toolCalls: true,
      nativeStructuredOutput: true,
      reasoningMetadata: true,
      options: {
        temperature: { min: 0, max: 2 },
        topP: { min: 0, max: 1 },
        stopSequences: { maxItems: 8, maxUtf8BytesPerItem: 64 },
        seed: true,
        toolChoice: ["auto", "exact_tool", "none", "required"],
        parallelToolCalls: true,
        reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
      },
    },
  });
  return parseModelCatalogDefinition({
    schemaVersion: 1,
    entryType: "model",
    model: {
      modelId: "model-selfcheck",
      provider: binding,
      credentialRef: { kind: "credential", id: "credential:selfcheck", revision: 1 },
      providerModelName: "model-selfcheck",
      capabilities: {
        input: ["image", "text"],
        toolCalls: true,
        nativeStructuredOutput: true,
        reasoning: "optional",
        options: {
          temperature: { min: 0, max: 1 },
          topP: { min: 0, max: 1 },
          stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 32 },
          seed: true,
          toolChoice: ["auto", "exact_tool", "none", "required"],
          parallelToolCalls: true,
          reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
        },
      },
      enabled: true,
    },
  });
}

function selfCheckModelRegistration(
  definitionCodec: AdminSnapshotCodec<"model", ModelCatalogDefinitionV1>,
  queryCodec: AdminQueryCodec<"model", ModelCatalogDefinitionV1, ModelCatalogFilterV1, ModelCatalogSummaryV1>,
): void {
  const sample = modelDefinitionForSelfCheck();
  if (sample.entryType !== "model") return modelContractMismatch();
  const firstDefinition = definitionCodec.canonicalBytes(sample);
  const secondDefinition = definitionCodec.canonicalBytes(sample);
  if (!modelSameBytes(firstDefinition, secondDefinition)) return modelContractMismatch();
  const replacement = parseModelCatalogDefinition({
    schemaVersion: 1,
    entryType: "model",
    model: { ...sample.model, enabled: false },
  });
  if (replacement.entryType !== "model") return modelContractMismatch();
  const patch = parseModelCatalogPatch({
    schemaVersion: 1,
    entryType: "model",
    replacement: replacement.model,
  });
  const next = reduceModelCatalogDefinition(sample, patch);
  const firstPatch = modelPatchTypedPayloadFingerprint(patch);
  const secondPatch = modelPatchTypedPayloadFingerprint(patch);
  if (next.entryType !== "model" || next.model.enabled !== false || firstPatch !== secondPatch) {
    return modelContractMismatch();
  }
  const filter = parseModelCatalogFilter({ schemaVersion: 1, entryType: "model", enabled: true });
  const firstFilter = queryCodec.canonicalFilterBytes(filter);
  const secondFilter = queryCodec.canonicalFilterBytes(filter);
  if (!modelSameBytes(firstFilter, secondFilter)) return modelContractMismatch();
}

function createModelAdminComposition(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelAdminComposition {
  const values = modelExactValues(input, ["owner", "store", "clock"]);
  const owner = modelFreezeOwner(values[0]);
  const store = values[1];
  const clock = values[2];
  if (
    typeof store !== "object" || store === null ||
    typeof (store as AtomicStorePort).get !== "function" ||
    typeof (store as AtomicStorePort).list !== "function" ||
    typeof (store as AtomicStorePort).commit !== "function" ||
    typeof clock !== "object" || clock === null ||
    typeof (clock as ClockPort).now !== "function"
  ) return modelAdminInputInvalid();

  const definitionCodec = makeModelDefinitionCodec();
  const queryCodec = makeModelQueryCodec();
  selfCheckModelRegistration(definitionCodec, queryCodec);
  const storedRecordCodec = createModelCatalogStoredRecordCodec();
  const ledger = createAdminMutationLedger({ owner, store: store as AtomicStorePort });
  const stateProjection: AdminMutationStateProjection<ModelCatalogDefinitionV1> = Object.freeze({
    projectState(definition: Readonly<ModelCatalogDefinitionV1>): "active" | "disabled" {
      return definition.entryType === "model" && definition.model.enabled === false ? "disabled" : "active";
    },
  });
  const mutation = createAdminMutationService({
    owner,
    resourceKind: MODEL_KIND,
    deletePolicy: MODEL_DELETE_POLICY,
    ledger,
    store: store as AtomicStorePort,
    clock: clock as ClockPort,
    storedRecordCodec,
    stateProjection,
  });
  const query = createAdminQueryService({
    owner,
    store: store as AtomicStorePort,
    storedRecordCodec,
    queryCodec,
  });
  const referenceTruth = createNoActiveReferenceTruthAdapter<
    "model",
    ModelCatalogDefinitionV1
  >({
    owner,
    store: store as AtomicStorePort,
    declaration: MODEL_NO_ACTIVE_REFERENCE_DECLARATION,
  });
  const deleteService = createAdminDeleteService({
    owner,
    resourceKind: MODEL_KIND,
    deleteCapability: MODEL_DELETE_CAPABILITY,
    deletePolicy: MODEL_DELETE_POLICY,
    ledger,
    store: store as AtomicStorePort,
    storedRecordCodec,
    referenceTruth,
  });

  const create: RawModelCatalogAdminPort["create"] = async (input) => {
    const createValues = modelExactValues(input, ["resourceId", "definition", "idempotencyKey"]);
    if (typeof createValues[0] !== "string" || typeof createValues[2] !== "string") return modelAdminInputInvalid();
    let definition: ModelCatalogDefinitionV1;
    try {
      definition = parseModelCatalogDefinition(createValues[1]);
    } catch (error) {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    const expectedId = definition.entryType === "model"
      ? "model:" + definition.model.modelId
      : "model-purpose-bindings";
    if (createValues[0] !== expectedId) return modelAdminInputInvalid();
    const canonical = canonicalizeAdminDefinition(definition, definitionCodec) as CanonicalAdminDefinition<
      "model",
      ModelCatalogDefinitionV1
    >;
    return mutation.create({
      resourceId: createValues[0],
      definition: canonical,
      changedFieldsDigest: definition.entryType === "model"
        ? changedFieldsDigestForModelCreate()
        : changedFieldsDigestForPurposeCatalog(),
      idempotencyKey: createValues[2],
    });
  };

  const update: RawModelCatalogAdminPort["update"] = async (input) => {
    const updateValues = modelExactValues(input, ["ref", "expectedRevision", "patch", "idempotencyKey"]);
    if (typeof updateValues[1] !== "number" || typeof updateValues[3] !== "string") return modelAdminInputInvalid();
    let patch: ModelCatalogPatchV1;
    try {
      patch = parseModelCatalogPatch(updateValues[2]);
    } catch {
      return modelAdminInputInvalid();
    }
    return mutation.update({
      ref: updateValues[0] as ExactRef<"model">,
      expectedRevision: updateValues[1],
      typedPayloadFingerprint: modelPatchTypedPayloadFingerprint(patch),
      changedFieldsDigest: patch.entryType === "model"
        ? changedFieldsDigestForModelUpdate()
        : changedFieldsDigestForPurposeCatalog(),
      idempotencyKey: updateValues[3],
      async prepareNextDefinition(current) {
        try {
          const next = reduceModelCatalogDefinition(current.value, patch);
          const definition = canonicalizeAdminDefinition(next, definitionCodec) as CanonicalAdminDefinition<
            "model",
            ModelCatalogDefinitionV1
          >;
          return Object.freeze({ outcome: "ready" as const, definition });
        } catch (error) {
          const mapped = mapModelAdminError(error);
          if (mapped.code === "MODEL_INPUT_INVALID") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
            });
          }
          if (mapped.code === "MODEL_NOT_FOUND") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_NOT_FOUND", kind: MODEL_KIND }),
            });
          }
          throw createAdminError({ code: "CONTRACT_MISMATCH" });
        }
      },
    });
  };

  const remove: RawModelCatalogAdminPort["delete"] = async (input) => {
    return deleteService.delete(input);
  };
  const get: RawModelCatalogAdminPort["get"] = async (ref) => query.get(ref);
  const list: RawModelCatalogAdminPort["list"] = async (input) => {
    const purposeCatalog = input.filter.entryType === "purpose_catalog";
    let page: StablePage<ModelCatalogSummaryV1>;
    if (Object.prototype.hasOwnProperty.call(input, "cursor")) {
      if (typeof input.cursor !== "string") return modelAdminInputInvalid();
      page = await query.list({ filter: input.filter, limit: input.limit, cursor: input.cursor });
    } else {
      page = await query.list({ filter: input.filter, limit: input.limit });
    }
    if (!purposeCatalog) return page;
    return Object.freeze({
      items: page.items,
      snapshotDigest: page.snapshotDigest,
    });
  };
  return Object.freeze({
    rawPort: Object.freeze({ create, update, delete: remove, get, list }),
    storedRecordCodec,
  });
}

const MODEL_DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MODEL_ADMIN_ERROR_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MODEL_ADMIN_ERROR_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const MODEL_ADMIN_ERROR_CAUSE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const MODEL_RUNTIME_ERROR_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const MODEL_MAX_REVISION = 2_147_483_647;

function modelOwnData(input: unknown, expected: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return modelContractMismatch();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) {
      return modelContractMismatch();
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return modelContractMismatch();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return modelContractMismatch();
      }
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return modelContractMismatch();
  }
}

function modelAdapterRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return modelContractMismatch();
  return Object.freeze({ ...decoded.value });
}

function modelAdapterDigest(input: unknown): `sha256:${string}` {
  if (typeof input !== "string" || !MODEL_DIGEST_PATTERN.test(input)) return modelContractMismatch();
  return input as `sha256:${string}`;
}

function modelClosedDataArray(input: unknown): readonly unknown[] {
  try {
    if (
      !Array.isArray(input) ||
      Object.getPrototypeOf(input) !== Array.prototype ||
      !Object.isFrozen(input)
    ) return modelContractMismatch();
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor || !("value" in lengthDescriptor) ||
      !Number.isSafeInteger(lengthDescriptor.value) || lengthDescriptor.value < 0 ||
      lengthDescriptor.enumerable !== false ||
      lengthDescriptor.configurable !== false || lengthDescriptor.writable !== false
    ) return modelContractMismatch();
    const length = lengthDescriptor.value as number;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1 || !keys.includes("length")) return modelContractMismatch();
    const output: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      if (!keys.includes(key)) return modelContractMismatch();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true ||
        descriptor.configurable !== false || descriptor.writable !== false
      ) return modelContractMismatch();
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return modelContractMismatch();
  }
}

export function projectModelCatalogPortSnapshot(input: unknown): ModelCatalogSnapshot {
  const values = modelOwnData(input, [
    "ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs",
  ]);
  const owner = modelOwnData(values.owner, ["appId", "ownerSubjectId"]);
  if (
    typeof owner.appId !== "string" || typeof owner.ownerSubjectId !== "string" ||
    (values.state !== "active" && values.state !== "disabled") ||
    !Number.isSafeInteger(values.createdAtMs) || !Number.isSafeInteger(values.updatedAtMs) ||
    (values.createdAtMs as number) < 0 || (values.updatedAtMs as number) < (values.createdAtMs as number)
  ) return modelContractMismatch();
  return Object.freeze({
    ref: modelAdapterRef(values.ref, "model"),
    value: parseModelCatalogDefinition(values.value),
    fingerprint: modelAdapterDigest(values.fingerprint),
    createdAtMs: values.createdAtMs as number,
    updatedAtMs: values.updatedAtMs as number,
  });
}

function projectModelCatalogPortMutation(input: unknown): ModelCatalogMutationReceipt {
  const values = modelOwnData(input, [
    "receiptRef", "ref", "snapshot", "commandFingerprint", "changedFieldsDigest",
  ]);
  const ref = modelAdapterRef(values.ref, "model");
  const snapshot = projectModelCatalogPortSnapshot(values.snapshot);
  if (snapshot.ref.id !== ref.id || snapshot.ref.revision !== ref.revision) return modelContractMismatch();
  return Object.freeze({
    receiptRef: modelAdapterRef(values.receiptRef, "admin-mutation-receipt"),
    ref,
    snapshot,
    commandFingerprint: modelAdapterDigest(values.commandFingerprint),
    changedFieldsDigest: modelAdapterDigest(values.changedFieldsDigest),
  });
}

function projectModelCatalogPortDelete(input: unknown): ModelCatalogDeleteReceipt {
  const values = modelOwnData(input, [
    "previousRef", "tombstoneRef", "policy", "referenceCountAtCommit",
    "commandFingerprint", "mutationReceiptRef",
  ]);
  if (
    values.policy !== MODEL_DELETE_POLICY ||
    !Number.isSafeInteger(values.referenceCountAtCommit) ||
    (values.referenceCountAtCommit as number) < 0
  ) return modelContractMismatch();
  return Object.freeze({
    previousRef: modelAdapterRef(values.previousRef, "model"),
    tombstoneRef: modelAdapterRef(values.tombstoneRef, "model"),
    commandFingerprint: modelAdapterDigest(values.commandFingerprint),
    mutationReceiptRef: modelAdapterRef(values.mutationReceiptRef, "admin-mutation-receipt"),
  });
}

export function projectModelCatalogAdminAdapterPage(input: unknown): ModelCatalogPage {
  if (typeof input !== "object" || input === null) return modelContractMismatch();
  const hasCursor = Object.prototype.hasOwnProperty.call(input, "nextCursor");
  const values = modelOwnData(input, hasCursor
    ? ["items", "snapshotDigest", "nextCursor"]
    : ["items", "snapshotDigest"]);
  const rawItems = modelClosedDataArray(values.items);
  const items = Object.freeze(rawItems.map((item) => parseModelCatalogSummary(item)));
  const output: {
    items: readonly ModelCatalogSummaryV1[];
    snapshotDigest: `sha256:${string}`;
    nextCursor?: string;
  } = {
    items,
    snapshotDigest: modelAdapterDigest(values.snapshotDigest),
  };
  if (hasCursor) {
    if (
      typeof values.nextCursor !== "string" || values.nextCursor.length < 1 ||
      MODEL_TEXT_ENCODER.encode(values.nextCursor).byteLength > 4_096
    ) return modelContractMismatch();
    output.nextCursor = values.nextCursor;
  }
  return Object.freeze(output);
}

const MODEL_ADMIN_ERROR_POLICY: Readonly<Partial<Record<AdminErrorCode, readonly [string, string]>>> = Object.freeze({
  ADMIN_INPUT_INVALID: Object.freeze(["never", "fix_input"] as const),
  QUERY_INVALID: Object.freeze(["never", "fix_input"] as const),
  RESOURCE_ALREADY_EXISTS: Object.freeze(["never", "fix_input"] as const),
  RESOURCE_NOT_FOUND: Object.freeze(["after_refresh", "refresh_ref"] as const),
  RESOURCE_TOMBSTONED: Object.freeze(["never", "refresh_ref"] as const),
  RESOURCE_REVOKED: Object.freeze(["never", "refresh_ref"] as const),
  REVISION_CONFLICT: Object.freeze(["after_refresh", "refresh_ref"] as const),
  REF_STALE: Object.freeze(["after_refresh", "refresh_ref"] as const),
  FINGERPRINT_MISMATCH: Object.freeze(["after_refresh", "refresh_ref"] as const),
  RESOURCE_DISABLED: Object.freeze(["after_refresh", "refresh_ref"] as const),
  RESOLUTION_DENIED: Object.freeze(["after_refresh", "refresh_ref"] as const),
  ATTACHMENT_MISSING: Object.freeze(["after_refresh", "reattach"] as const),
  ATTACHMENT_MISMATCH: Object.freeze(["after_refresh", "reattach"] as const),
  ATTACHMENT_DUPLICATE: Object.freeze(["never", "reattach"] as const),
  IDEMPOTENCY_CONFLICT: Object.freeze(["never", "fix_input"] as const),
  CURSOR_INVALID: Object.freeze(["after_refresh", "refresh_ref"] as const),
  CONTRACT_MISMATCH: Object.freeze(["never", "contract_review"] as const),
  RESOURCE_IN_USE: Object.freeze(["after_refresh", "remove_references"] as const),
  DELETE_NOT_ALLOWED: Object.freeze(["never", "fix_input"] as const),
  CONFORMANCE_SETUP_INVALID: Object.freeze(["never", "fix_input"] as const),
  SECURITY_CLAIM_INVALID: Object.freeze(["never", "contract_review"] as const),
});

function modelErrorDescriptor(input: object, key: PropertyKey, expected: unknown, enumerable: boolean): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return !!descriptor && "value" in descriptor && descriptor.value === expected &&
    descriptor.enumerable === enumerable && descriptor.configurable === false && descriptor.writable === false;
}

function modelAdapterInteger(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input >= minimum && input <= maximum;
}

function modelAdapterUtf8(input: unknown, minimum: number, maximum: number, pattern: RegExp): input is string {
  return typeof input === "string" && MODEL_TEXT_ENCODER.encode(input).byteLength >= minimum &&
    MODEL_TEXT_ENCODER.encode(input).byteLength <= maximum && pattern.test(input);
}

function modelAcceptedErrorObject(input: unknown): input is Error {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Error.prototype && Object.isFrozen(input);
  } catch {
    return false;
  }
}

function modelAcceptedAdminErrorRef(input: unknown): input is ExactRef<string> {
  if (typeof input !== "object" || input === null) return false;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return false;
    if (Reflect.ownKeys(input).length !== 3) return false;
    const kind = Object.getOwnPropertyDescriptor(input, "kind")?.value;
    const id = Object.getOwnPropertyDescriptor(input, "id")?.value;
    const revision = Object.getOwnPropertyDescriptor(input, "revision")?.value;
    return modelAdapterUtf8(kind, 1, 64, MODEL_ADMIN_ERROR_KIND_PATTERN) &&
      modelAdapterUtf8(id, 1, 256, MODEL_ADMIN_ERROR_ID_PATTERN) &&
      modelAdapterInteger(revision, 1, MODEL_MAX_REVISION) &&
      modelErrorDescriptor(input, "kind", kind, true) &&
      modelErrorDescriptor(input, "id", id, true) &&
      modelErrorDescriptor(input, "revision", revision, true);
  } catch {
    return false;
  }
}

function isIgnorableJscEngineErrorKey(input: object, key: PropertyKey): boolean {
  if (key !== "line" && key !== "column" && key !== "sourceURL") return false;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable === false);
  } catch {
    return false;
  }
}

function acceptedModelAdminErrorCode(input: unknown): AdminErrorCode | undefined {
  if (!modelAcceptedErrorObject(input)) return undefined;
  try {
    const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
    if (typeof code !== "string") return undefined;
    const policy = MODEL_ADMIN_ERROR_POLICY[code as AdminErrorCode];
    if (!policy) return undefined;
    const allowed = ["message", "stack", "code", "retry", "recovery", "kind", "ref", "currentRevision", "causeRef"];
    if (Reflect.ownKeys(input).some((key) => !isIgnorableJscEngineErrorKey(input, key) &&
      (typeof key !== "string" || !allowed.includes(key)))) return undefined;
    if (
      !modelErrorDescriptor(input, "code", code, true) ||
      !modelErrorDescriptor(input, "retry", policy[0], true) ||
      !modelErrorDescriptor(input, "recovery", policy[1], true) ||
      !modelErrorDescriptor(input, "message", code, false) ||
      !modelErrorDescriptor(input, "stack", undefined, false)
    ) return undefined;
    let kind: string | undefined;
    if (Object.hasOwn(input, "kind")) {
      const value = Object.getOwnPropertyDescriptor(input, "kind")?.value;
      if (!modelAdapterUtf8(value, 1, 64, MODEL_ADMIN_ERROR_KIND_PATTERN) ||
        !modelErrorDescriptor(input, "kind", value, true)) return undefined;
      kind = value;
    }
    if (Object.hasOwn(input, "ref")) {
      const value = Object.getOwnPropertyDescriptor(input, "ref")?.value;
      if (!modelAcceptedAdminErrorRef(value) || !modelErrorDescriptor(input, "ref", value, true) ||
        (kind !== undefined && value.kind !== kind)) return undefined;
    }
    if (Object.hasOwn(input, "currentRevision")) {
      const value = Object.getOwnPropertyDescriptor(input, "currentRevision")?.value;
      if (code !== "REVISION_CONFLICT" || !modelAdapterInteger(value, 1, MODEL_MAX_REVISION) ||
        !modelErrorDescriptor(input, "currentRevision", value, true)) return undefined;
    }
    if (Object.hasOwn(input, "causeRef")) {
      const value = Object.getOwnPropertyDescriptor(input, "causeRef")?.value;
      if (code !== "CONTRACT_MISMATCH" ||
        !modelAdapterUtf8(value, 1, 256, MODEL_ADMIN_ERROR_CAUSE_REF_PATTERN) ||
        !modelErrorDescriptor(input, "causeRef", value, true)) return undefined;
    }
    return code as AdminErrorCode;
  } catch {
    return undefined;
  }
}

function acceptedModelRuntimeErrorCode(input: unknown): RuntimeHostErrorCode | undefined {
  if (!modelAcceptedErrorObject(input)) return undefined;
  try {
    const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
    if (typeof code !== "string") return undefined;
    const allowed = ["name", "message", "stack", "code", "retry", "recovery", "safeRef", "causeRef", "currentRevision"];
    if (Reflect.ownKeys(input).some((key) => typeof key !== "string" || !allowed.includes(key))) return undefined;
    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    for (const key of ["safeRef", "causeRef"] as const) {
      if (!Object.hasOwn(input, key)) continue;
      const value = Object.getOwnPropertyDescriptor(input, key)?.value;
      if (!modelAdapterUtf8(value, 1, 256, MODEL_RUNTIME_ERROR_REF_PATTERN) ||
        !modelErrorDescriptor(input, key, value, true)) return undefined;
      context[key] = value;
    }
    const hasCurrentRevision = Object.hasOwn(input, "currentRevision");
    if (hasCurrentRevision !== (code === "REVISION_CONFLICT")) return undefined;
    if (hasCurrentRevision) {
      const value = Object.getOwnPropertyDescriptor(input, "currentRevision")?.value;
      if (!modelAdapterInteger(value, 0, MODEL_MAX_REVISION) ||
        !modelErrorDescriptor(input, "currentRevision", value, true)) return undefined;
      context.currentRevision = value;
    }
    const rebuilt = createRuntimeHostError(
      code as RuntimeHostErrorCode,
      Reflect.ownKeys(context).length === 0 ? undefined : Object.freeze(context),
    );
    if (rebuilt.code !== code) return undefined;
    const rebuiltKeys = Reflect.ownKeys(rebuilt);
    const inputKeys = Reflect.ownKeys(input);
    if (rebuiltKeys.length !== inputKeys.length || rebuiltKeys.some((key) => !inputKeys.includes(key))) return undefined;
    for (const key of rebuiltKeys) {
      const expected = Object.getOwnPropertyDescriptor(rebuilt, key);
      const actual = Object.getOwnPropertyDescriptor(input, key);
      if (
        !expected || !actual || !("value" in expected) || !("value" in actual) ||
        expected.value !== actual.value || expected.enumerable !== actual.enumerable ||
        expected.configurable !== actual.configurable || expected.writable !== actual.writable
      ) return undefined;
    }
    return code as RuntimeHostErrorCode;
  } catch {
    return undefined;
  }
}

export type ModelAdapterDependencyError =
  | Readonly<{ source: "admin"; code: AdminErrorCode }>
  | Readonly<{ source: "runtime"; code: RuntimeHostErrorCode }>;

/** Strict tagged decoder shared only by sibling Model adapters. */
export function decodeModelAdapterDependencyError(error: unknown): ModelAdapterDependencyError | undefined {
  const admin = acceptedModelAdminErrorCode(error);
  if (admin !== undefined) return Object.freeze({ source: "admin" as const, code: admin });
  const runtime = acceptedModelRuntimeErrorCode(error);
  if (runtime !== undefined) return Object.freeze({ source: "runtime" as const, code: runtime });
  return undefined;
}

export function mapModelCatalogAdminAdapterError(error: unknown) {
  const decoded = decodeModelAdapterDependencyError(error);
  const admin = decoded?.source === "admin" ? decoded.code : undefined;
  if (admin === "ADMIN_INPUT_INVALID" || admin === "QUERY_INVALID") return createModelAdminError("MODEL_INPUT_INVALID");
  if (admin === "RESOURCE_ALREADY_EXISTS") return createModelAdminError("MODEL_ALREADY_EXISTS");
  if (admin === "RESOURCE_NOT_FOUND" || admin === "RESOURCE_TOMBSTONED") return createModelAdminError("MODEL_NOT_FOUND");
  if (admin === "REVISION_CONFLICT" || admin === "REF_STALE" || admin === "FINGERPRINT_MISMATCH") {
    return createModelAdminError("MODEL_REVISION_CONFLICT");
  }
  if (admin === "IDEMPOTENCY_CONFLICT") return createModelAdminError("IDEMPOTENCY_CONFLICT");
  if (admin === "CURSOR_INVALID") return createModelAdminError("CURSOR_INVALID");
  if (admin !== undefined) return createModelAdminError("RECONCILIATION_REQUIRED");
  const runtime = decoded?.source === "runtime" ? decoded.code : undefined;
  if (runtime === "RUNTIME_OPTIONS_INVALID") return createModelAdminError("MODEL_INPUT_INVALID");
  if (runtime === "NOT_FOUND") return createModelAdminError("MODEL_NOT_FOUND");
  if (runtime === "REVISION_CONFLICT") return createModelAdminError("MODEL_REVISION_CONFLICT");
  if (runtime === "IDEMPOTENCY_CONFLICT") return createModelAdminError("IDEMPOTENCY_CONFLICT");
  if (runtime === "CURSOR_INVALID") return createModelAdminError("CURSOR_INVALID");
  if (runtime === "STORAGE_UNAVAILABLE" || runtime === "CLOCK_UNSAFE" || runtime === "HOST_TRANSPORT_UNAVAILABLE") {
    return createModelAdminError("MODEL_ADMIN_UNAVAILABLE");
  }
  return mapModelAdminError(error);
}

function createModelCatalogAdminAdapter(raw: RawModelCatalogAdminPort): ModelCatalogAdminPort {
  const adapter: ModelCatalogAdminPort = Object.freeze({
    async create(input: Parameters<ModelCatalogAdminPort["create"]>[0]) {
      try { return projectModelCatalogPortMutation(await raw.create(input)); }
      catch (error) { throw mapModelCatalogAdminAdapterError(error); }
    },
    async update(input: Parameters<ModelCatalogAdminPort["update"]>[0]) {
      try { return projectModelCatalogPortMutation(await raw.update(input)); }
      catch (error) { throw mapModelCatalogAdminAdapterError(error); }
    },
    async delete(input: Parameters<ModelCatalogAdminPort["delete"]>[0]) {
      try { return projectModelCatalogPortDelete(await raw.delete(input)); }
      catch (error) { throw mapModelCatalogAdminAdapterError(error); }
    },
    async get(ref: Parameters<ModelCatalogAdminPort["get"]>[0]) {
      try { return projectModelCatalogPortSnapshot(await raw.get(ref)); }
      catch (error) { throw mapModelCatalogAdminAdapterError(error); }
    },
    async list(input: Parameters<ModelCatalogAdminPort["list"]>[0]) {
      try { return projectModelCatalogAdminAdapterPage(await raw.list(input)); }
      catch (error) { throw mapModelCatalogAdminAdapterError(error); }
    },
  });
  return adapter;
}

export function createModelAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelCatalogAdminPort {
  const raw = createModelAdminComposition(input).rawPort;
  return createModelCatalogAdminAdapter(raw);
}
