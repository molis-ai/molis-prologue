import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

const NO_ACTIVE_TRACE = vi.hoisted((): {
  calls: null | { referenceInspect: number; referenceCommit: number };
} => ({ calls: null }));

vi.mock("../../src/admin/core/application/no-active-reference.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/admin/core/application/no-active-reference.js")>();
  const createWrapped = ((options: Parameters<typeof actual.createNoActiveReferenceTruthAdapter>[0]) => {
    const adapter = actual.createNoActiveReferenceTruthAdapter(options);
    return Object.freeze({
      async inspect(input: Parameters<typeof adapter.inspect>[0]) {
        if (NO_ACTIVE_TRACE.calls !== null) NO_ACTIVE_TRACE.calls.referenceInspect += 1;
        return adapter.inspect(input);
      },
      async commitTombstone(input: Parameters<typeof adapter.commitTombstone>[0]) {
        if (NO_ACTIVE_TRACE.calls !== null) NO_ACTIVE_TRACE.calls.referenceCommit += 1;
        return adapter.commitTombstone(input);
      },
    });
  }) as typeof actual.createNoActiveReferenceTruthAdapter;
  return { ...actual, createNoActiveReferenceTruthAdapter: createWrapped };
});

import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import { createAdminError } from "../../src/admin/core/domain/errors.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import {
  MODEL_NO_ACTIVE_REFERENCE_DECLARATION,
  createModelAdminRegistration,
  mapModelCatalogAdminAdapterError,
  projectModelCatalogAdminAdapterPage,
} from "../../src/model/adapters/model-catalog-admin-registration.js";
import {
  createModelAdminService,
  type ModelAdminService,
} from "../../src/model/core/index.js";
import type { ModelCatalogAdminPort } from "../../src/model/core/index.js";
import {
  canonicalModelCatalogDefinitionBytes,
  canonicalModelCatalogPatchBytes,
  createModelAdminError,
  mapModelAdminError,
  mapModelLookupError,
  mapPurposeLookupError,
  modelCatalogDefinitionDigest,
  modelPatchTypedPayloadFingerprint,
  parseModelCatalogDefinition,
  purposeBindingFingerprint,
  type ModelAdminError,
  type ModelAdminErrorCode,
  type ModelCatalogDefinitionV1,
  type ModelCatalogSummaryV1,
  type ModelDefinition,
  type ModelDeleteReceipt,
  type ModelMutationReceipt,
  type ModelPurposeBindingReceipt,
  type ModelSnapshot,
} from "../../src/model/core/index.js";
import {
  canonicalProviderAdapterDescriptorBytes,
  createProviderAdapterBinding,
  type ProviderAdapterDescriptor,
} from "../../src/model/core/index.js";

const CASE_IDS = [
  "ADM-01-binding-construct",
  "ADM-02-binding-drift",
  "ADM-03-model-create",
  "ADM-04-model-create-replay",
  "ADM-05-model-create-key-conflict",
  "ADM-06-model-create-existing",
  "ADM-07-model-get-isolation",
  "ADM-08-model-list-filter",
  "ADM-09-model-list-sparse",
  "ADM-10-model-update",
  "ADM-11-model-update-invalid",
  "ADM-12-model-update-race",
  "ADM-13-purpose-first-bind",
  "ADM-14-purpose-bind-replay",
  "ADM-15-purpose-bind-conflict",
  "ADM-16-purpose-bind-race",
  "ADM-17-purpose-get-clear-rebind",
  "ADM-18-purpose-boundary",
  "ADM-19-model-delete",
  "ADM-20-delete-bind-race",
  "ADM-21-crash-replay",
  "ADM-22-restart-redaction",
] as const;

const COMPLEX_IDS = new Map<string, readonly string[]>([
  ["ADM-11-model-update-invalid", [
    "ADM-11-A-model-id-change",
    "ADM-11-B-capability-expansion",
    "ADM-11-C-new-key-no-op",
    "ADM-11-D-bad-ref",
    "ADM-11-E-explicit-undefined",
    "ADM-11-F-extra-field",
  ]],
  ["ADM-18-purpose-boundary", [
    "ADM-18-A-purpose-64",
    "ADM-18-B-purpose-empty",
    "ADM-18-C-purpose-65",
    "ADM-18-D-bindings-128",
    "ADM-18-E-bindings-129",
    "ADM-18-F-bindings-duplicate",
    "ADM-18-G-bindings-unsorted",
  ]],
  ["ADM-21-crash-replay", [
    "ADM-21-A-after-ledger-prepare",
    "ADM-21-B-after-resource-commit",
    "ADM-21-C-after-receipt-finalize",
  ]],
  ["ADM-22-restart-redaction", [
    "ADM-22-A-same-owner-restart",
    "ADM-22-B-redaction",
    "ADM-22-C-registry-absence",
  ]],
]);

const SUBCASE_CONSTRUCTOR_TUPLES = new Map<string, unknown>([
  ["ADM-11-A-model-id-change", { kind: "model_id_change", path: "replacement.modelId", value: "different-model" }],
  ["ADM-11-B-capability-expansion", { kind: "capability_expansion", path: "replacement.capabilities.options.temperature.max", value: 3 }],
  ["ADM-11-C-new-key-no-op", null],
  ["ADM-11-D-bad-ref", null],
  ["ADM-11-E-explicit-undefined", { kind: "explicit_undefined", path: "replacement.pricing" }],
  ["ADM-11-F-extra-field", { kind: "extra_field", path: "command.extra", value: true }],
  ["ADM-18-A-purpose-64", { kind: "purpose_value", utf8Bytes: 64, fill: "a" }],
  ["ADM-18-B-purpose-empty", { kind: "purpose_value", utf8Bytes: 0, fill: "a" }],
  ["ADM-18-C-purpose-65", { kind: "purpose_value", utf8Bytes: 65, fill: "a" }],
  ["ADM-18-D-bindings-128", { kind: "purpose_catalog_entries", count: 128, order: "strict", purposePrefix: "p", modelSeedId: "model-a" }],
  ["ADM-18-E-bindings-129", { kind: "purpose_catalog_entries", count: 129, order: "strict", purposePrefix: "p", modelSeedId: "model-a" }],
  ["ADM-18-F-bindings-duplicate", { kind: "purpose_catalog_entries", count: 128, order: "duplicate_last", purposePrefix: "p", modelSeedId: "model-a" }],
  ["ADM-18-G-bindings-unsorted", { kind: "purpose_catalog_entries", count: 128, order: "reverse", purposePrefix: "p", modelSeedId: "model-a" }],
  ["ADM-21-A-after-ledger-prepare", null],
  ["ADM-21-B-after-resource-commit", null],
  ["ADM-21-C-after-receipt-finalize", null],
  ["ADM-22-A-same-owner-restart", null],
  ["ADM-22-B-redaction", null],
  ["ADM-22-C-registry-absence", null],
]);

const SUBCASE_STEP_KIND_TUPLES = new Map<string, readonly string[]>([
  ["ADM-11-A-model-id-change", ["update_model_constructed"]],
  ["ADM-11-B-capability-expansion", ["update_model_constructed"]],
  ["ADM-11-C-new-key-no-op", ["update_model"]],
  ["ADM-11-D-bad-ref", ["update_model"]],
  ["ADM-11-E-explicit-undefined", ["update_model_constructed"]],
  ["ADM-11-F-extra-field", ["update_model_constructed"]],
  ["ADM-18-A-purpose-64", ["bind_purpose_constructed"]],
  ["ADM-18-B-purpose-empty", ["bind_purpose_constructed"]],
  ["ADM-18-C-purpose-65", ["bind_purpose_constructed"]],
  ["ADM-18-D-bindings-128", ["parse_purpose_catalog_constructed"]],
  ["ADM-18-E-bindings-129", ["parse_purpose_catalog_constructed"]],
  ["ADM-18-F-bindings-duplicate", ["parse_purpose_catalog_constructed"]],
  ["ADM-18-G-bindings-unsorted", ["parse_purpose_catalog_constructed"]],
  ["ADM-21-A-after-ledger-prepare", ["arm_fault", "create_model", "create_model", "create_model"]],
  ["ADM-21-B-after-resource-commit", ["arm_fault", "create_model", "create_model", "create_model"]],
  ["ADM-21-C-after-receipt-finalize", ["arm_fault", "create_model", "create_model", "create_model"]],
  ["ADM-22-A-same-owner-restart", ["create_model", "bind_purpose", "restart_same_owner", "create_model", "bind_purpose", "get_model", "list_models"]],
  ["ADM-22-B-redaction", ["get_model", "get_model", "scan_redaction", "scan_redaction", "scan_redaction"]],
  ["ADM-22-C-registry-absence", ["assert_registry_absent"]],
]);

const CRASH_POINT_TUPLES = new Map<string, "after_ledger_prepare" | "after_resource_commit" | "after_receipt_finalize">([
  ["ADM-21-A-after-ledger-prepare", "after_ledger_prepare"],
  ["ADM-21-B-after-resource-commit", "after_resource_commit"],
  ["ADM-21-C-after-receipt-finalize", "after_receipt_finalize"],
]);

type JsonRecord = Record<string, unknown>;
type ModelRef = ExactRef<"model">;
type ProviderRef = ExactRef<"provider-adapter">;

interface ProviderSeed {
  readonly seedId: "provider-a" | "provider-b";
  readonly descriptor: ProviderAdapterDescriptor;
  readonly binding: ModelDefinition["provider"];
  readonly descriptorCanonicalJson: string;
}

interface ModelSeed {
  readonly seedId: "model-a" | "model-b" | "model-disabled" | "model-stale-credential";
  readonly resourceId: string;
  readonly definition: ModelDefinition;
  readonly canonicalJson: string;
  readonly domainDefinitionDigest: `sha256:${string}`;
  readonly expectedRevision: 1;
}

interface Initial {
  readonly primaryModelSeedIds: readonly ModelSeed["seedId"][];
  readonly foreignModelSeedIds: readonly ModelSeed["seedId"][];
  readonly purposeCatalogOwner: "absent" | "primary" | "foreign";
}

interface Calls {
  create: number;
  update: number;
  delete: number;
  get: number;
  list: number;
  ledgerRead: number;
  resourceRead: number;
  rawPageRead: number;
  ledgerCommit: number;
  resourceCommit: number;
  clockNow: number;
  referenceInspect: number;
  referenceCommit: number;
  registryResolve: 0;
  freeze: 0;
  networkDispatch: 0;
}

type AtomicStep =
  | Readonly<{ kind: "create_model"; modelSeedId: ModelSeed["seedId"]; key: string }>
  | Readonly<{ kind: "get_model"; ref: ModelRef }>
  | Readonly<{ kind: "list_models"; enabled: boolean | null; providerId: string | null; adapterRef: ProviderRef | null; limit: number; cursor: string | null }>
  | Readonly<{ kind: "update_model"; ref: ModelRef; expectedRevision: number; replacementSeedId: ModelSeed["seedId"]; key: string }>
  | Readonly<{ kind: "delete_model"; ref: ModelRef; expectedRevision: number; key: string }>
  | Readonly<{ kind: "get_purpose"; purpose: string }>
  | Readonly<{ kind: "bind_purpose"; purpose: string; modelRef: ModelRef; expectedBindingRevision: number; key: string }>
  | Readonly<{ kind: "clear_purpose"; purpose: string; expectedBindingRevision: number; key: string }>
  | Readonly<{ kind: "restart_same_owner" }>
  | Readonly<{ kind: "tamper_binding"; seedId: ProviderSeed["seedId"]; field: "adapterRef" | "descriptor" | "descriptorDigest" | "extra" }>;

type AdminStep = AtomicStep | Readonly<{ kind: "race"; left: AtomicStep; right: AtomicStep }>;

type ConstructorRecipe =
  | Readonly<{ kind: "model_id_change"; path: "replacement.modelId"; value: "different-model" }>
  | Readonly<{ kind: "capability_expansion"; path: "replacement.capabilities.options.temperature.max"; value: 3 }>
  | Readonly<{ kind: "explicit_undefined"; path: "replacement.pricing" }>
  | Readonly<{ kind: "extra_field"; path: "command.extra"; value: true }>
  | Readonly<{ kind: "purpose_value"; utf8Bytes: 0 | 64 | 65; fill: "a" }>
  | Readonly<{ kind: "purpose_catalog_entries"; count: 128 | 129; order: "strict" | "duplicate_last" | "reverse"; purposePrefix: "p"; modelSeedId: "model-a" }>;

type ComplexStep =
  | AdminStep
  | Readonly<{ kind: "update_model_constructed"; constructedFrom: string; ref: ModelRef; expectedRevision: number; replacementSeedId: ModelSeed["seedId"]; key: string }>
  | Readonly<{ kind: "bind_purpose_constructed"; constructedFrom: string; modelRef: ModelRef; expectedBindingRevision: number; key: string }>
  | Readonly<{ kind: "parse_purpose_catalog_constructed"; constructedFrom: string }>
  | Readonly<{ kind: "arm_fault"; point: FaultPoint }>
  | Readonly<{ kind: "scan_redaction"; source: "snapshot" | "error" | "fixture" }>
  | Readonly<{ kind: "assert_registry_absent" }>;

interface FinalOracle {
  readonly liveRows: readonly unknown[];
  readonly tombstones: readonly unknown[];
  readonly receipts: readonly unknown[];
  readonly pages: readonly unknown[];
  readonly digests: readonly unknown[];
  readonly calls: Calls;
  readonly observations: readonly unknown[];
}

interface ExpectedExecution {
  readonly stepOutcomes: readonly unknown[];
  readonly final: FinalOracle;
}

interface NormalCase {
  readonly caseId: string;
  readonly category: string;
  readonly matrixKind: "normal";
  readonly initial: Initial;
  readonly steps: readonly AdminStep[];
  readonly expected: ExpectedExecution;
}

interface ComplexSubcase {
  readonly subcaseId: string;
  readonly initial: Initial;
  readonly constructor: ConstructorRecipe | null;
  readonly steps: readonly ComplexStep[];
  readonly expected: ExpectedExecution;
}

interface ComplexCase {
  readonly caseId: string;
  readonly category: string;
  readonly matrixKind: "submatrix";
  readonly subcases: readonly ComplexSubcase[];
}

type FixtureCase = NormalCase | ComplexCase;

interface Fixture {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-005";
  readonly providers: readonly ProviderSeed[];
  readonly credentials: readonly Readonly<{ seedId: string; providerId: string; ref: ExactRef<"credential"> }>[];
  readonly models: readonly ModelSeed[];
  readonly purposeCatalog: Readonly<{
    resourceId: "model-purpose-bindings";
    bindings: readonly Readonly<{ purpose: string; modelRef: ModelRef }>[];
    canonicalJson: string;
    domainDefinitionDigest: `sha256:${string}`;
  }>;
  readonly cases: readonly FixtureCase[];
}

const fixtureUrl = new URL("../fixtures/item-03/model-resolution-v1.json", import.meta.url);
const fixtureText = readFileSync(fixtureUrl, "utf8");
const fixture = JSON.parse(fixtureText) as Fixture;

const PRIMARY_OWNER: OwnerScope = Object.freeze({ appId: "model.test", ownerSubjectId: "primary" });
const FOREIGN_OWNER: OwnerScope = Object.freeze({ appId: "model.test", ownerSubjectId: "foreign" });
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const CALL_KEYS = [
  "create", "update", "delete", "get", "list", "ledgerRead", "resourceRead",
  "rawPageRead", "ledgerCommit", "resourceCommit", "clockNow", "referenceInspect",
  "referenceCommit", "registryResolve", "freeze", "networkDispatch",
] as const;

type FaultPoint = "after_ledger_prepare" | "after_resource_commit" | "after_receipt_finalize";

function nodeDigestBytes(value: Uint8Array | string): `sha256:${string}` {
  return ("sha256:" + createHash("sha256").update(value).digest("hex")) as `sha256:${string}`;
}

function exactKeys(value: unknown, expected: readonly string[], label: string): JsonRecord {
  expect(typeof value, label).toBe("object");
  expect(value, label).not.toBeNull();
  expect(Array.isArray(value), label).toBe(false);
  expect(Object.getPrototypeOf(value as object), label).toBe(Object.prototype);
  const record = value as JsonRecord;
  expect(Reflect.ownKeys(record).sort(), label).toEqual([...expected].sort());
  for (const key of expected) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    expect(descriptor?.enumerable, `${label}.${key}`).toBe(true);
    expect(descriptor !== undefined && "value" in descriptor, `${label}.${key}`).toBe(true);
  }
  return record;
}

function assertNoUndefined(value: unknown, label: string): void {
  expect(value, label).not.toBeUndefined();
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) assertNoUndefined(item, `${label}.${index}`);
  } else if (typeof value === "object" && value !== null) {
    for (const key of Reflect.ownKeys(value)) {
      expect(typeof key, label).toBe("string");
      assertNoUndefined((value as JsonRecord)[key as string], `${label}.${String(key)}`);
    }
  }
}

function assertRef(value: unknown, kind: string, label: string): void {
  const ref = exactKeys(value, ["kind", "id", "revision"], label);
  expect(ref.kind, label).toBe(kind);
  expect(typeof ref.id, label).toBe("string");
  expect(Number.isInteger(ref.revision), label).toBe(true);
}

function assertAtomicStep(value: unknown, label: string): void {
  const step = exactKeys(value, stepKeys(value), label);
  switch (step.kind) {
    case "get_model":
    case "update_model":
    case "delete_model":
      assertRef(step.ref, "model", `${label}.ref`);
      break;
    case "list_models":
      if (step.adapterRef !== null) assertRef(step.adapterRef, "provider-adapter", `${label}.adapterRef`);
      break;
    case "bind_purpose":
      assertRef(step.modelRef, "model", `${label}.modelRef`);
      break;
    default:
      break;
  }
}

function stepKeys(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) throw new Error("fixture step must be object");
  const kind = (value as { kind?: unknown }).kind;
  switch (kind) {
    case "create_model": return ["kind", "modelSeedId", "key"];
    case "get_model": return ["kind", "ref"];
    case "list_models": return ["kind", "enabled", "providerId", "adapterRef", "limit", "cursor"];
    case "update_model": return ["kind", "ref", "expectedRevision", "replacementSeedId", "key"];
    case "delete_model": return ["kind", "ref", "expectedRevision", "key"];
    case "get_purpose": return ["kind", "purpose"];
    case "bind_purpose": return ["kind", "purpose", "modelRef", "expectedBindingRevision", "key"];
    case "clear_purpose": return ["kind", "purpose", "expectedBindingRevision", "key"];
    case "restart_same_owner": return ["kind"];
    case "tamper_binding": return ["kind", "seedId", "field"];
    case "race": return ["kind", "left", "right"];
    case "update_model_constructed": return ["kind", "constructedFrom", "ref", "expectedRevision", "replacementSeedId", "key"];
    case "bind_purpose_constructed": return ["kind", "constructedFrom", "modelRef", "expectedBindingRevision", "key"];
    case "parse_purpose_catalog_constructed": return ["kind", "constructedFrom"];
    case "arm_fault": return ["kind", "point"];
    case "scan_redaction": return ["kind", "source"];
    case "assert_registry_absent": return ["kind"];
    default: throw new Error("unknown fixture step: " + String(kind));
  }
}

function assertStep(value: unknown, complex: boolean, label: string): void {
  const step = exactKeys(value, stepKeys(value), label);
  if (step.kind === "race") {
    assertAtomicStep(step.left, `${label}.left`);
    assertAtomicStep(step.right, `${label}.right`);
    return;
  }
  if (!complex || [
    "create_model", "get_model", "list_models", "update_model", "delete_model",
    "get_purpose", "bind_purpose", "clear_purpose", "restart_same_owner", "tamper_binding",
  ].includes(String(step.kind))) {
    assertAtomicStep(step, label);
    return;
  }
  if (step.kind === "update_model_constructed") assertRef(step.ref, "model", `${label}.ref`);
  if (step.kind === "bind_purpose_constructed") assertRef(step.modelRef, "model", `${label}.modelRef`);
}

function assertConstructor(value: unknown, subcaseId: string): void {
  if (value === null) return;
  const recipe = exactKeys(value, constructorKeys(value), `${subcaseId}.constructor`);
  expect(typeof recipe.kind).toBe("string");
}

function constructorKeys(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) throw new Error("constructor must be object");
  switch ((value as { kind?: unknown }).kind) {
    case "model_id_change": return ["kind", "path", "value"];
    case "capability_expansion": return ["kind", "path", "value"];
    case "explicit_undefined": return ["kind", "path"];
    case "extra_field": return ["kind", "path", "value"];
    case "purpose_value": return ["kind", "utf8Bytes", "fill"];
    case "purpose_catalog_entries": return ["kind", "count", "order", "purposePrefix", "modelSeedId"];
    default: throw new Error("unknown constructor");
  }
}

function assertProjection(value: unknown, label: string): void {
  const record = value as { kind?: unknown };
  if (record.kind === "none") {
    exactKeys(value, ["kind"], label);
    return;
  }
  exactKeys(value, ["kind", "value"], label);
  switch (record.kind) {
    case "model_snapshot": assertModelSnapshot((value as { value: unknown }).value, `${label}.value`); break;
    case "model_mutation_receipt": assertModelMutationReceipt((value as { value: unknown }).value, `${label}.value`); break;
    case "model_delete_receipt": assertModelDeleteReceipt((value as { value: unknown }).value, `${label}.value`); break;
    case "model_page": {
      const page = exactKeys((value as { value: unknown }).value, ["items", "nextCursor", "snapshotDigest"], `${label}.value`);
      expect(Array.isArray(page.items)).toBe(true);
      for (const [index, item] of (page.items as unknown[]).entries()) assertModelSnapshot(item, `${label}.items.${index}`);
      expect(page.snapshotDigest).toMatch(SHA_PATTERN);
      break;
    }
    case "purpose_snapshot": assertPurposeSnapshot((value as { value: unknown }).value, `${label}.value`, false); break;
    case "purpose_receipt": assertPurposeSnapshot((value as { value: unknown }).value, `${label}.value`, true); break;
    default: throw new Error("unknown fixture projection");
  }
}

function assertResult(value: unknown, label: string): void {
  const result = exactKeys(value, ["outcome", "errorCode", "projection"], label);
  expect(result.outcome === "success" || result.outcome === "error").toBe(true);
  if (result.outcome === "success") expect(result.errorCode).toBeNull();
  else expect(typeof result.errorCode).toBe("string");
  assertProjection(result.projection, `${label}.projection`);
}

function assertObservation(value: unknown, label: string): void {
  if (typeof value !== "object" || value === null) throw new Error("observation must be object");
  switch ((value as { kind?: unknown }).kind) {
    case "constructor_consumed": {
      const observation = exactKeys(value, ["kind", "constructedFrom", "count"], label);
      expect(observation.count).toBe(1);
      break;
    }
    case "fault_replay": {
      const observation = exactKeys(value, ["kind", "point", "replayUsesOriginalKey", "newKeyCount", "additionalResourceCommits"], label);
      expect(observation.replayUsesOriginalKey).toBe(true);
      expect(observation.newKeyCount).toBe(0);
      expect(observation.additionalResourceCommits).toBe(0);
      break;
    }
    case "restart_recovered": {
      const observation = exactKeys(value, ["kind", "sameOwner", "durableRowsRecovered", "durableLedgerRecovered"], label);
      expect(observation).toMatchObject({ sameOwner: true, durableRowsRecovered: true, durableLedgerRecovered: true });
      break;
    }
    case "redaction_scan": {
      const observation = exactKeys(value, ["kind", "source", "forbiddenLiterals", "matchCount"], label);
      expect(Array.isArray(observation.forbiddenLiterals)).toBe(true);
      expect((observation.forbiddenLiterals as unknown[]).length).toBeGreaterThanOrEqual(1);
      expect((observation.forbiddenLiterals as unknown[]).length).toBeLessThanOrEqual(16);
      for (const literal of observation.forbiddenLiterals as unknown[]) expect(typeof literal).toBe("string");
      expect(observation.matchCount).toBe(0);
      break;
    }
    case "registry_absence": {
      const observation = exactKeys(value, ["kind", "registryResolve", "freeze", "networkDispatch"], label);
      expect(observation).toMatchObject({ registryResolve: 0, freeze: 0, networkDispatch: 0 });
      break;
    }
    default: throw new Error("unknown observation");
  }
}

function assertOutcome(value: unknown, label: string): void {
  const outcome = value as { kind?: unknown };
  if (outcome.kind === "single") {
    const record = exactKeys(value, ["kind", "result"], label);
    assertResult(record.result, `${label}.result`);
  } else if (outcome.kind === "race") {
    const record = exactKeys(value, ["kind", "left", "right"], label);
    assertResult(record.left, `${label}.left`);
    assertResult(record.right, `${label}.right`);
  } else if (outcome.kind === "observation") {
    const record = exactKeys(value, ["kind", "value"], label);
    assertObservation(record.value, `${label}.value`);
  } else {
    throw new Error("unknown outcome");
  }
}

function assertModelDefinition(value: unknown, label: string): void {
  const definition = exactKeys(
    value,
    Object.prototype.hasOwnProperty.call(value, "pricing")
      ? ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled"]
      : ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "enabled"],
    label,
  );
  assertRef(definition.credentialRef, "credential", `${label}.credentialRef`);
}

function assertModelSnapshot(value: unknown, label: string): void {
  const record = exactKeys(
    value,
    Object.prototype.hasOwnProperty.call(value, "pricing")
      ? ["ref", "fingerprint", "createdAtMs", "updatedAtMs", "modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled"]
      : ["ref", "fingerprint", "createdAtMs", "updatedAtMs", "modelId", "provider", "credentialRef", "providerModelName", "capabilities", "enabled"],
    label,
  );
  assertRef(record.ref, "model", `${label}.ref`);
  expect(record.fingerprint).toMatch(SHA_PATTERN);
  const model: Record<string, unknown> = {
    modelId: record.modelId,
    provider: record.provider,
    credentialRef: record.credentialRef,
    providerModelName: record.providerModelName,
    capabilities: record.capabilities,
    enabled: record.enabled,
  };
  if (Object.prototype.hasOwnProperty.call(record, "pricing")) model.pricing = record.pricing;
  expect(parseModelCatalogDefinition({ schemaVersion: 1, entryType: "model", model }).entryType).toBe("model");
}

function assertModelMutationReceipt(value: unknown, label: string): void {
  const record = exactKeys(value, ["ref", "snapshot", "commandFingerprint", "changedFieldsDigest", "mutationReceiptRef"], label);
  assertRef(record.ref, "model", `${label}.ref`);
  assertModelSnapshot(record.snapshot, `${label}.snapshot`);
  assertRef(record.mutationReceiptRef, "admin-mutation-receipt", `${label}.mutationReceiptRef`);
}

function assertModelDeleteReceipt(value: unknown, label: string): void {
  const record = exactKeys(value, ["previousRef", "tombstoneRef", "commandFingerprint", "mutationReceiptRef"], label);
  assertRef(record.previousRef, "model", `${label}.previousRef`);
  assertRef(record.tombstoneRef, "model", `${label}.tombstoneRef`);
  assertRef(record.mutationReceiptRef, "admin-mutation-receipt", `${label}.mutationReceiptRef`);
}

function assertPurposeSnapshot(value: unknown, label: string, receipt: boolean): void {
  const record = value as { state?: unknown };
  const unbound = receipt && record.state === "unbound";
  const keys = unbound
    ? ["purpose", "state", "bindingRevision", "catalogFingerprint", "createdAtMs", "updatedAtMs", "commandFingerprint", "changedFieldsDigest", "mutationReceiptRef"]
    : ["purpose", ...(receipt ? ["state"] : []), "modelRef", "bindingRevision", "bindingFingerprint", "catalogFingerprint", "createdAtMs", "updatedAtMs", ...(receipt ? ["commandFingerprint", "changedFieldsDigest", "mutationReceiptRef"] : [])];
  const parsed = exactKeys(value, keys, label);
  if (!unbound) assertRef(parsed.modelRef, "model", `${label}.modelRef`);
  if (receipt) assertRef(parsed.mutationReceiptRef, "admin-mutation-receipt", `${label}.mutationReceiptRef`);
}

function assertFinal(value: unknown, label: string): void {
  const final = exactKeys(value, ["liveRows", "tombstones", "receipts", "pages", "digests", "calls", "observations"], label);
  expect(Array.isArray(final.liveRows)).toBe(true);
  for (const [index, row] of (final.liveRows as unknown[]).entries()) {
    const item = exactKeys(row, ["id", "revision", "entryType", "domainDefinitionDigest"], `${label}.liveRows.${index}`);
    expect(typeof item.id).toBe("string");
    expect(Number.isInteger(item.revision)).toBe(true);
    expect(item.entryType === "model" || item.entryType === "purpose_catalog").toBe(true);
    expect(item.domainDefinitionDigest).toMatch(SHA_PATTERN);
  }
  expect(Array.isArray(final.tombstones)).toBe(true);
  for (const [index, row] of (final.tombstones as unknown[]).entries()) {
    const item = exactKeys(row, ["id", "revision", "tombstoneFingerprint"], `${label}.tombstones.${index}`);
    expect(typeof item.id).toBe("string");
    expect(Number.isInteger(item.revision)).toBe(true);
    expect(item.tombstoneFingerprint).toMatch(SHA_PATTERN);
  }
  expect(Array.isArray(final.receipts)).toBe(true);
  for (const [index, receipt] of (final.receipts as unknown[]).entries()) {
    const item = exactKeys(receipt, ["observationId", "kind", "value"], `${label}.receipts.${index}`);
    if (item.kind === "model_mutation") assertModelMutationReceipt(item.value, `${label}.receipts.${index}.value`);
    else if (item.kind === "model_delete") assertModelDeleteReceipt(item.value, `${label}.receipts.${index}.value`);
    else if (item.kind === "purpose_mutation") assertPurposeSnapshot(item.value, `${label}.receipts.${index}.value`, true);
    else throw new Error("unknown receipt kind");
  }
  expect(Array.isArray(final.pages)).toBe(true);
  for (const [index, page] of (final.pages as unknown[]).entries()) {
    const item = exactKeys(page, ["observationId", "items", "nextCursor", "snapshotDigest"], `${label}.pages.${index}`);
    expect(item.snapshotDigest).toMatch(SHA_PATTERN);
    expect(Array.isArray(item.items)).toBe(true);
    for (const [itemIndex, snapshot] of (item.items as unknown[]).entries()) {
      assertModelSnapshot(snapshot, `${label}.pages.${index}.items.${itemIndex}`);
    }
  }
  expect(Array.isArray(final.digests)).toBe(true);
  for (const [index, digest] of (final.digests as unknown[]).entries()) {
    const item = exactKeys(digest, ["observationId", "kind", "value"], `${label}.digests.${index}`);
    expect(["definition", "patch", "changed_fields", "binding", "command", "receipt", "page"]).toContain(item.kind);
    expect(item.value).toMatch(SHA_PATTERN);
  }
  const calls = exactKeys(final.calls, CALL_KEYS, `${label}.calls`);
  for (const key of CALL_KEYS) expect(Number.isInteger(calls[key]), `${label}.calls.${key}`).toBe(true);
  expect(calls.registryResolve).toBe(0);
  expect(calls.freeze).toBe(0);
  expect(calls.networkDispatch).toBe(0);
  expect(Array.isArray(final.observations)).toBe(true);
  for (const [index, observation] of (final.observations as unknown[]).entries()) assertObservation(observation, `${label}.observations.${index}`);
}

function assertLiteralPatchOracle(
  step: AtomicStep,
  result: unknown,
  observationId: string,
  expected: ExpectedExecution,
): void {
  if (step.kind !== "update_model") return;
  if ((result as { outcome?: unknown }).outcome !== "success") return;
  const seed = modelSeed(step.replacementSeedId);
  const patchJson = seed.canonicalJson.replace(
    "{\"schemaVersion\":1,\"entryType\":\"model\",\"model\":",
    "{\"schemaVersion\":1,\"entryType\":\"model\",\"replacement\":",
  );
  const literalBytes = new TextEncoder().encode("prologue-model-catalog-patch-v1\u0000" + patchJson);
  const patch = { schemaVersion: 1, entryType: "model", replacement: seed.definition } as const;
  expect(canonicalModelCatalogPatchBytes(patch)).toEqual(literalBytes);
  const literalDigest = nodeDigestBytes(literalBytes);
  expect(modelPatchTypedPayloadFingerprint(patch)).toBe(literalDigest);
  const declared = expected.final.digests.find((candidate) => {
    const item = candidate as { observationId?: unknown; kind?: unknown };
    return item.observationId === observationId + ":patch" && item.kind === "patch";
  }) as { value?: unknown } | undefined;
  expect(declared?.value).toBe(literalDigest);
}

function assertLiteralPatchOracles(
  steps: readonly ComplexStep[],
  expected: ExpectedExecution,
): void {
  for (const [index, step] of steps.entries()) {
    const outcome = expected.stepOutcomes[index] as {
      kind?: unknown;
      result?: unknown;
      left?: unknown;
      right?: unknown;
    };
    const observationId = "step-" + String(index + 1);
    if (step.kind === "race") {
      assertLiteralPatchOracle(step.left, outcome.left, observationId + "-left", expected);
      assertLiteralPatchOracle(step.right, outcome.right, observationId + "-right", expected);
    } else if ([
      "create_model", "get_model", "list_models", "update_model", "delete_model",
      "get_purpose", "bind_purpose", "clear_purpose", "restart_same_owner", "tamper_binding",
    ].includes(step.kind)) {
      assertLiteralPatchOracle(step as AtomicStep, outcome.result, observationId, expected);
    }
  }
}

function assertExecution(
  initialValue: unknown,
  stepsValue: unknown,
  expectedValue: unknown,
  constructorValue: unknown,
  label: string,
  complex: boolean,
): void {
  const initial = exactKeys(initialValue, ["primaryModelSeedIds", "foreignModelSeedIds", "purposeCatalogOwner"], `${label}.initial`);
  const seedOrder = fixture.models.map((seed) => seed.seedId);
  const primary = initial.primaryModelSeedIds as string[];
  const foreign = initial.foreignModelSeedIds as string[];
  expect(primary).toEqual([...primary].sort((left, right) => seedOrder.indexOf(left as ModelSeed["seedId"]) - seedOrder.indexOf(right as ModelSeed["seedId"])));
  expect(foreign).toEqual([...foreign].sort((left, right) => seedOrder.indexOf(left as ModelSeed["seedId"]) - seedOrder.indexOf(right as ModelSeed["seedId"])));
  expect(new Set([...primary, ...foreign]).size).toBe(primary.length + foreign.length);
  expect(Array.isArray(stepsValue)).toBe(true);
  const steps = stepsValue as unknown[];
  expect(steps.length).toBeGreaterThanOrEqual(1);
  expect(steps.length).toBeLessThanOrEqual(8);
  for (const [index, step] of steps.entries()) assertStep(step, complex, `${label}.steps.${index}`);
  if (complex) assertConstructor(constructorValue, label);
  const expected = exactKeys(expectedValue, ["stepOutcomes", "final"], `${label}.expected`);
  expect(expected.stepOutcomes).toHaveLength(steps.length);
  for (const [index, outcome] of (expected.stepOutcomes as unknown[]).entries()) assertOutcome(outcome, `${label}.expected.stepOutcomes.${index}`);
  assertFinal(expected.final, `${label}.expected.final`);
  assertLiteralPatchOracles(steps as ComplexStep[], expected as unknown as ExpectedExecution);
}

function assertFixture(): void {
  assertNoUndefined(fixture, "fixture");
  exactKeys(fixture, ["schemaVersion", "fixtureId", "providers", "credentials", "models", "purposeCatalog", "cases"], "fixture");
  expect(fixture.schemaVersion).toBe(1);
  expect(fixture.fixtureId).toBe("FX-ITEM-03-005");
  expect(fixture.providers).toHaveLength(2);
  expect(fixture.credentials).toHaveLength(3);
  expect(fixture.models).toHaveLength(4);
  expect(fixture.cases.map((entry) => entry.caseId)).toEqual(CASE_IDS);
  const exactSubcaseIds = [...COMPLEX_IDS.values()].flat();
  expect([...SUBCASE_CONSTRUCTOR_TUPLES.keys()]).toEqual(exactSubcaseIds);
  expect([...SUBCASE_STEP_KIND_TUPLES.keys()]).toEqual(exactSubcaseIds);
  for (const provider of fixture.providers) {
    exactKeys(provider, ["seedId", "descriptor", "binding", "descriptorCanonicalJson"], `provider.${provider.seedId}`);
    const bytes = canonicalProviderAdapterDescriptorBytes(provider.descriptor);
    expect(new TextDecoder().decode(bytes)).toBe(provider.descriptorCanonicalJson);
    const binding = createProviderAdapterBinding(provider.descriptor);
    expect(binding).toEqual(provider.binding);
    expect(binding).not.toBe(provider.binding);
    expect(binding.descriptor).not.toBe(provider.descriptor);
    expect(Object.isFrozen(binding)).toBe(true);
    expect(Object.isFrozen(binding.descriptor)).toBe(true);
    expect(Object.isFrozen(binding.descriptor.capabilities)).toBe(true);
    expect(binding.descriptorDigest).toBe(nodeDigestBytes(
      "prologue-provider-adapter-descriptor-v1\u0000" + provider.descriptorCanonicalJson,
    ));
    expect(binding.adapterRef.id).toBe(
      "provider-adapter:" + nodeDigestBytes(
        "prologue-provider-adapter-ref-v1\u0000" +
          provider.descriptor.providerId + "\u0000" + provider.descriptor.semanticVersion,
      ).slice("sha256:".length),
    );
  }
  for (const credential of fixture.credentials) {
    exactKeys(credential, ["seedId", "providerId", "ref"], `credential.${credential.seedId}`);
    assertRef(credential.ref, "credential", `credential.${credential.seedId}.ref`);
  }
  for (const seed of fixture.models) {
    exactKeys(seed, ["seedId", "resourceId", "definition", "canonicalJson", "domainDefinitionDigest", "expectedRevision"], `model.${seed.seedId}`);
    assertModelDefinition(seed.definition, `model.${seed.seedId}.definition`);
    const definition = { schemaVersion: 1, entryType: "model", model: seed.definition } as const;
    const literalBytes = new TextEncoder().encode("prologue-model-catalog-definition-v1\u0000" + seed.canonicalJson);
    expect(canonicalModelCatalogDefinitionBytes(definition)).toEqual(literalBytes);
    expect(nodeDigestBytes(literalBytes)).toBe(seed.domainDefinitionDigest);
    expect(modelCatalogDefinitionDigest(definition)).toBe(seed.domainDefinitionDigest);
  }
  exactKeys(fixture.purposeCatalog, ["resourceId", "bindings", "canonicalJson", "domainDefinitionDigest"], "purposeCatalog");
  const purposeDefinition = { schemaVersion: 1, entryType: "purpose_catalog", bindings: fixture.purposeCatalog.bindings } as const;
  const purposeBytes = new TextEncoder().encode("prologue-model-catalog-definition-v1\u0000" + fixture.purposeCatalog.canonicalJson);
  expect(canonicalModelCatalogDefinitionBytes(purposeDefinition)).toEqual(purposeBytes);
  expect(nodeDigestBytes(purposeBytes)).toBe(fixture.purposeCatalog.domainDefinitionDigest);
  for (const entry of fixture.cases) {
    if (entry.matrixKind === "normal") {
      exactKeys(entry, ["caseId", "category", "matrixKind", "initial", "steps", "expected"], entry.caseId);
      expect(COMPLEX_IDS.has(entry.caseId)).toBe(false);
      assertExecution(entry.initial, entry.steps, entry.expected, null, entry.caseId, false);
    } else {
      exactKeys(entry, ["caseId", "category", "matrixKind", "subcases"], entry.caseId);
      const subcaseIds = COMPLEX_IDS.get(entry.caseId);
      expect(entry.subcases.map((subcase) => subcase.subcaseId)).toEqual(subcaseIds);
      for (const subcase of entry.subcases) {
        exactKeys(subcase, ["subcaseId", "initial", "constructor", "steps", "expected"], subcase.subcaseId);
        expect(SUBCASE_CONSTRUCTOR_TUPLES.has(subcase.subcaseId)).toBe(true);
        expect(subcase.constructor, subcase.subcaseId).toEqual(
          SUBCASE_CONSTRUCTOR_TUPLES.get(subcase.subcaseId),
        );
        expect(subcase.steps.map((step) => step.kind), subcase.subcaseId).toEqual(
          SUBCASE_STEP_KIND_TUPLES.get(subcase.subcaseId),
        );
        const expectedFault = CRASH_POINT_TUPLES.get(subcase.subcaseId);
        if (expectedFault !== undefined) {
          expect(subcase.steps[0]).toEqual({ kind: "arm_fault", point: expectedFault });
        }
        if (subcase.constructor !== null) {
          const consumers = subcase.steps.filter(
            (step) => "constructedFrom" in step && step.constructedFrom === subcase.subcaseId,
          );
          expect(consumers, subcase.subcaseId).toHaveLength(1);
        }
        assertExecution(subcase.initial, subcase.steps, subcase.expected, subcase.constructor, subcase.subcaseId, true);
      }
    }
  }
  expect(JSON.stringify(fixture)).not.toMatch(/ownerSubjectId|secret|prompt|endpoint|header|absolutePath|callback|runtimeInstanceId/i);
}

function modelSeed(seedId: ModelSeed["seedId"]): ModelSeed {
  const seed = fixture.models.find((candidate) => candidate.seedId === seedId);
  if (!seed) throw new Error("missing model seed");
  return seed;
}

function providerSeed(seedId: ProviderSeed["seedId"]): ProviderSeed {
  const seed = fixture.providers.find((candidate) => candidate.seedId === seedId);
  if (!seed) throw new Error("missing provider seed");
  return seed;
}

function ownerKey(owner: OwnerScope): string {
  return owner.appId + "\u0000" + owner.ownerSubjectId;
}

function freshCalls(): Calls {
  return {
    create: 0, update: 0, delete: 0, get: 0, list: 0,
    ledgerRead: 0, resourceRead: 0, rawPageRead: 0,
    ledgerCommit: 0, resourceCommit: 0, clockNow: 0,
    referenceInspect: 0, referenceCommit: 0,
    registryResolve: 0, freeze: 0, networkDispatch: 0,
  };
}

interface Harness {
  readonly calls: Calls;
  readonly rows: Map<string, Readonly<CanonicalStoreData> | null>;
  readonly resourceEffects: Set<string>;
  makeService(owner: OwnerScope): ModelAdminService;
  armFault(point: FaultPoint): void;
  resetObservable(): void;
}

function createHarness(): Harness {
  const raw = createAtomicStoreKernel({ cursorEpoch: nodeDigestBytes("model-admin-fixture-cursor-v1") });
  const calls = freshCalls();
  const rows = new Map<string, Readonly<CanonicalStoreData> | null>();
  const resourceEffects = new Set<string>();
  let tick = 0;
  let fault: FaultPoint | undefined;
  NO_ACTIVE_TRACE.calls = calls;
  const store: AtomicStorePort = Object.freeze({
    async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      if (input.kind === "admin-mutation-receipt") calls.ledgerRead += 1;
      else if (input.kind === "model") calls.resourceRead += 1;
      return raw.get(input);
    },
    async list<T extends CanonicalStoreData>(input: StoreList<T>) {
      if (input.kind === "model") calls.rawPageRead += 1;
      return raw.list(input);
    },
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      if (input.kind === "admin-mutation-receipt") calls.ledgerCommit += 1;
      else if (input.kind === "model") calls.resourceCommit += 1;
      const prepared = fault === "after_ledger_prepare" && input.kind === "admin-mutation-receipt" && input.expectedRevision === 0;
      const resource = fault === "after_resource_commit" && input.kind === "model";
      const finalized = fault === "after_receipt_finalize" && input.kind === "admin-mutation-receipt" && input.expectedRevision === 1;
      const receipt = await raw.commit(input);
      if (input.kind === "model") {
        const rowKey = ownerKey(input.owner) + "\u0000" + input.id;
        rows.set(rowKey, input.value);
        resourceEffects.add(rowKey + "\u0000" + String(receipt.revision));
      }
      if (fault !== undefined && (prepared || resource || finalized)) {
        fault = undefined;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return receipt;
    },
  });
  const clock: ClockPort = Object.freeze({
    now() {
      calls.clockNow += 1;
      tick += 1;
      return Object.freeze({
        wallTimeMs: 1_700_000_000_000 + tick,
        monotonicMs: 50_000 + tick,
        clockFingerprint: "model-admin-fixture-clock-v1",
      });
    },
  });
  const makeService = (owner: OwnerScope): ModelAdminService => {
    const port = createModelAdminRegistration({ owner, store, clock });
    const traced: ModelCatalogAdminPort = Object.freeze({
      async create(input: Parameters<ModelCatalogAdminPort["create"]>[0]) { calls.create += 1; return port.create(input); },
      async update(input: Parameters<ModelCatalogAdminPort["update"]>[0]) { calls.update += 1; return port.update(input); },
      async delete(input: Parameters<ModelCatalogAdminPort["delete"]>[0]) { calls.delete += 1; return port.delete(input); },
      async get(input: Parameters<ModelCatalogAdminPort["get"]>[0]) { calls.get += 1; return port.get(input); },
      async list(input: Parameters<ModelCatalogAdminPort["list"]>[0]) { calls.list += 1; return port.list(input); },
    });
    return createModelAdminService({ admin: traced });
  };
  return {
    calls,
    rows,
    resourceEffects,
    makeService,
    armFault(point) { fault = point; },
    resetObservable() {
      Object.assign(calls, freshCalls());
      resourceEffects.clear();
    },
  };
}

const ERROR_POLICY: Readonly<Record<ModelAdminErrorCode, Readonly<{
  retry: ModelAdminError["retry"];
  recovery: ModelAdminError["recovery"];
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_ALREADY_EXISTS: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_ADMIN_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});

function assertExactError(error: unknown): asserts error is ModelAdminError {
  expect(typeof error).toBe("object");
  expect(error).not.toBeNull();
  expect(Object.getPrototypeOf(error as object)).toBe(Error.prototype);
  expect(Object.isFrozen(error)).toBe(true);
  expect(Reflect.ownKeys(error as object).sort()).toEqual(["name", "message", "stack", "code", "retry", "recovery"].sort());
  expect(Object.keys(error as object).sort()).toEqual(["name", "code", "retry", "recovery"].sort());
  const candidate = error as ModelAdminError;
  expect(candidate.name).toBe("ModelDomainError");
  expect(candidate.message).toBe(candidate.code);
  expect(candidate.stack).toBeUndefined();
  expect(candidate.retry).toBe(ERROR_POLICY[candidate.code].retry);
  expect(candidate.recovery).toBe(ERROR_POLICY[candidate.code].recovery);
  for (const key of ["name", "message", "stack", "code", "retry", "recovery"] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(candidate, key);
    expect(descriptor !== undefined && "value" in descriptor).toBe(true);
    expect(descriptor?.configurable).toBe(false);
    expect((descriptor as PropertyDescriptor).writable).toBe(false);
  }
  const serialized = JSON.stringify(candidate);
  expect(serialized).toBe(JSON.stringify({
    name: "ModelDomainError",
    code: candidate.code,
    retry: candidate.retry,
    recovery: candidate.recovery,
  }));
  expect(serialized).not.toMatch(/model:|credential:|provider-adapter:|owner|cursor|currentRevision|cause|path/i);
}

function frozenData(value: unknown, enumerable: boolean): PropertyDescriptor {
  return { configurable: false, enumerable, value, writable: false };
}

function cloneAcceptedError(
  source: Error,
  input: Readonly<{
    overrides?: Readonly<Record<string, PropertyDescriptor>>;
    omit?: readonly string[];
    extras?: readonly (readonly [PropertyKey, PropertyDescriptor])[];
  }> = {},
): Error {
  const descriptors: Record<string, PropertyDescriptor> = Object.getOwnPropertyDescriptors(source);
  for (const key of input.omit ?? []) delete descriptors[key];
  for (const [key, descriptor] of Object.entries(input.overrides ?? {})) descriptors[key] = descriptor;
  const clone = new Error(source.message);
  Object.defineProperties(clone, descriptors);
  for (const [key, descriptor] of input.extras ?? []) Object.defineProperty(clone, key, descriptor);
  return Object.freeze(clone);
}

function plainErrorSpoof(source: Error): object {
  const spoof = Object.create(Object.prototype) as object;
  Object.defineProperties(spoof, Object.getOwnPropertyDescriptors(source));
  return Object.freeze(spoof);
}

function assertErrorMapperAdversarialBoundary(): void {
  const model = createModelAdminError("MODEL_NOT_FOUND");
  const admin = createAdminError({
    code: "RESOURCE_NOT_FOUND",
    kind: "model",
    ref: { kind: "model", id: "model:gpt-4", revision: 1 },
  });
  const adminRevision = createAdminError({ code: "REVISION_CONFLICT", currentRevision: 2 });
  const adminCause = createAdminError({ code: "CONTRACT_MISMATCH", causeRef: "cause:1" });
  const runtime = createRuntimeHostError("NOT_FOUND", { safeRef: "model:gpt-4", causeRef: "cause/1" });
  const runtimeRevision = createRuntimeHostError("REVISION_CONFLICT", { currentRevision: 2 });

  expect(mapModelAdminError(model).code).toBe("MODEL_NOT_FOUND");
  expect(mapModelCatalogAdminAdapterError(admin).code).toBe("MODEL_NOT_FOUND");
  expect(mapModelCatalogAdminAdapterError(runtime).code).toBe("MODEL_NOT_FOUND");
  expect(mapModelAdminError(admin).code).toBe("RECONCILIATION_REQUIRED");
  expect(mapModelAdminError(runtime).code).toBe("RECONCILIATION_REQUIRED");

  const jscEngineKeys = Object.freeze([
    ["line", frozenData(2, false)],
    ["column", frozenData(7770, false)],
    ["sourceURL", frozenData("tauri://localhost/assets/main.js", false)],
  ] as const);
  const jscModel = cloneAcceptedError(model, { extras: jscEngineKeys });
  const jscAdmin = cloneAcceptedError(admin, { extras: jscEngineKeys });
  expect(mapModelAdminError(jscModel).code).toBe("MODEL_NOT_FOUND");
  expect(mapModelCatalogAdminAdapterError(jscAdmin).code).toBe("MODEL_NOT_FOUND");
  try {
    mapPurposeLookupError(jscModel);
    throw new Error("expected MODEL_RESOLUTION_AMBIGUOUS");
  } catch (error) {
    expect(error).toMatchObject({ name: "ModelDomainError", code: "MODEL_RESOLUTION_AMBIGUOUS" });
  }
  try {
    mapModelLookupError(jscModel);
    throw new Error("expected MODEL_REF_STALE");
  } catch (error) {
    expect(error).toMatchObject({ name: "ModelDomainError", code: "MODEL_REF_STALE" });
  }
  try {
    mapModelLookupError(mapModelCatalogAdminAdapterError(jscAdmin));
    throw new Error("expected MODEL_REF_STALE");
  } catch (error) {
    expect(error).toMatchObject({ name: "ModelDomainError", code: "MODEL_REF_STALE" });
  }
  expect(mapModelAdminError(cloneAcceptedError(model, {
    extras: [["line", frozenData(2, true)]],
  })).code).toBe("RECONCILIATION_REQUIRED");
  expect(mapModelCatalogAdminAdapterError(cloneAcceptedError(admin, {
    extras: [["line", frozenData(2, true)]],
  })).code).toBe("RECONCILIATION_REQUIRED");

  const adversarial = [
    plainErrorSpoof(model),
    plainErrorSpoof(admin),
    plainErrorSpoof(runtime),
    new Proxy(model, { getPrototypeOf() { throw new Error("prototype trap"); } }),
    cloneAcceptedError(model, {
      extras: [["hiddenContext", frozenData("not-safe", false)]],
    }),
    cloneAcceptedError(model, {
      overrides: {
        code: { configurable: false, enumerable: true, get() { return "MODEL_NOT_FOUND"; } },
      },
    }),
    cloneAcceptedError(admin, {
      extras: [[Symbol("forged-error-context"), frozenData("not-safe", false)]],
    }),
    cloneAcceptedError(admin, {
      overrides: { code: frozenData("RESOURCE_NOT_FOUND", false) },
    }),
    cloneAcceptedError(admin, {
      overrides: {
        ref: frozenData(Object.freeze({ kind: "model", id: "bad id", revision: 1 }), true),
      },
    }),
    cloneAcceptedError(adminRevision, {
      overrides: { currentRevision: frozenData(0, true) },
    }),
    cloneAcceptedError(admin, {
      extras: [["currentRevision", frozenData(2, true)]],
    }),
    cloneAcceptedError(admin, {
      extras: [["causeRef", frozenData("cause:1", true)]],
    }),
    cloneAcceptedError(adminCause, {
      overrides: { causeRef: frozenData("bad/ref", true) },
    }),
    cloneAcceptedError(admin, {
      overrides: { kind: frozenData("model", false) },
    }),
    cloneAcceptedError(runtime, {
      overrides: { safeRef: frozenData("bad value", true) },
    }),
    cloneAcceptedError(runtime, {
      overrides: { name: frozenData("RuntimeHostError", true) },
    }),
    cloneAcceptedError(runtime, {
      overrides: { safeRef: frozenData("model:gpt-4", false) },
    }),
    cloneAcceptedError(runtimeRevision, { omit: ["currentRevision"] }),
    cloneAcceptedError(runtime, {
      overrides: { currentRevision: frozenData(2, true) },
    }),
  ];

  for (const candidate of adversarial) {
    const mapped = mapModelCatalogAdminAdapterError(candidate);
    assertExactError(mapped);
    expect(mapped.code).toBe("RECONCILIATION_REQUIRED");
  }
}

function assertAdminPageDecoderBoundary(): void {
  const summary: ModelCatalogSummaryV1 = Object.freeze({
    schemaVersion: 1,
    entryType: "purpose_catalog",
    purposeCatalog: Object.freeze({
      ref: Object.freeze({ kind: "model", id: "model-purpose-bindings", revision: 1 }),
      fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      bindings: Object.freeze([]),
      createdAtMs: 1,
      updatedAtMs: 1,
    }),
  });
  const digest = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const validItems = Object.freeze([summary]);
  const validPage = Object.freeze({ items: validItems, snapshotDigest: digest });
  expect(projectModelCatalogAdminAdapterPage(validPage)).toEqual(validPage);

  const expectRejected = (items: unknown): void => {
    let mapped: ModelAdminError | undefined;
    try {
      projectModelCatalogAdminAdapterPage(Object.freeze({ items, snapshotDigest: digest }));
    } catch (error) {
      mapped = mapModelCatalogAdminAdapterError(error);
    }
    expect(mapped).toBeDefined();
    assertExactError(mapped);
    expect(mapped?.code).toBe("RECONCILIATION_REQUIRED");
  };

  let accessorCalls = 0;
  const accessorItems: unknown[] = [];
  Object.defineProperty(accessorItems, "0", {
    configurable: false,
    enumerable: true,
    get() {
      accessorCalls += 1;
      return summary;
    },
  });
  Object.freeze(accessorItems);
  expectRejected(accessorItems);
  expect(accessorCalls).toBe(0);

  const extraItems: unknown[] = [summary];
  Object.defineProperty(extraItems, "extra", frozenData("forbidden", true));
  expectRejected(Object.freeze(extraItems));
  expectRejected(Object.freeze(new Array<unknown>(1)));
  expectRejected([summary]);
  expectRejected(new Proxy(validItems, {
    ownKeys() { throw new Error("ownKeys trap"); },
  }));
}

async function assertPurposePageCursorBoundary(): Promise<void> {
  const calls = { create: 0, update: 0, delete: 0, get: 0, list: 0 };
  const summary: ModelCatalogSummaryV1 = Object.freeze({
    schemaVersion: 1,
    entryType: "purpose_catalog",
    purposeCatalog: Object.freeze({
      ref: Object.freeze({ kind: "model", id: "model-purpose-bindings", revision: 1 }),
      fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      bindings: Object.freeze(fixture.purposeCatalog.bindings.map((binding) => Object.freeze({
        purpose: binding.purpose,
        modelRef: Object.freeze({ ...binding.modelRef }),
      }))),
      createdAtMs: 1,
      updatedAtMs: 1,
    }),
  });
  const admin: ModelCatalogAdminPort = Object.freeze({
    async create() { calls.create += 1; throw new Error("unexpected mutation"); },
    async update() { calls.update += 1; throw new Error("unexpected mutation"); },
    async delete() { calls.delete += 1; throw new Error("unexpected mutation"); },
    async get() { calls.get += 1; throw new Error("unexpected read"); },
    async list() {
      calls.list += 1;
      return Object.freeze({
        items: Object.freeze([summary]),
        nextCursor: "opaque-next-page",
        snapshotDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      });
    },
  });

  let caught: unknown;
  try {
    await createModelAdminService({ admin }).getPurposeBinding("chat");
  } catch (error) {
    caught = error;
  }
  assertExactError(caught);
  expect(caught.code).toBe("RECONCILIATION_REQUIRED");
  expect(calls).toEqual({ create: 0, update: 0, delete: 0, get: 0, list: 1 });
}

type SuccessProjection =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "model_snapshot"; value: ModelSnapshot }>
  | Readonly<{ kind: "model_mutation_receipt"; value: ModelMutationReceipt }>
  | Readonly<{ kind: "model_delete_receipt"; value: ModelDeleteReceipt }>
  | Readonly<{ kind: "model_page"; value: Readonly<{ items: readonly ModelSnapshot[]; nextCursor: string | null; snapshotDigest: string }> }>
  | Readonly<{ kind: "purpose_snapshot"; value: Awaited<ReturnType<ModelAdminService["getPurposeBinding"]>> }>
  | Readonly<{ kind: "purpose_receipt"; value: ModelPurposeBindingReceipt }>;

type ActualResult =
  | Readonly<{ outcome: "success"; errorCode: null; projection: SuccessProjection }>
  | Readonly<{ outcome: "error"; errorCode: ModelAdminErrorCode; projection: Readonly<{ kind: "none" }> }>;

interface ActualState {
  service: ModelAdminService;
  readonly harness: Harness;
  readonly receipts: unknown[];
  readonly pages: unknown[];
  readonly digests: unknown[];
  readonly observations: unknown[];
  readonly snapshots: unknown[];
  readonly errors: ModelAdminError[];
  readonly declaredObservations: readonly unknown[];
  readonly recipe: ConstructorRecipe | null;
  readonly subcaseId?: string;
  faultTracker?: {
    readonly observation: {
      kind: "fault_replay";
      point: FaultPoint;
      replayUsesOriginalKey: boolean;
      newKeyCount: number;
      additionalResourceCommits: number;
    };
    readonly baselineEffects: number;
    readonly keys: string[];
  };
  restartTracker?: {
    readonly observation: {
      kind: "restart_recovered";
      sameOwner: boolean;
      durableRowsRecovered: boolean;
      durableLedgerRecovered: boolean;
    };
    readonly rowKeys: readonly string[];
    readonly receiptsBefore: readonly unknown[];
  };
  constructorUses: number;
}

async function capture(
  state: ActualState,
  observationId: string,
  action: () => Promise<SuccessProjection>,
): Promise<ActualResult> {
  try {
    const projection = await action();
    recordProjection(state, observationId, projection);
    return Object.freeze({ outcome: "success" as const, errorCode: null, projection });
  } catch (error) {
    assertExactError(error);
    state.errors.push(error);
    return Object.freeze({
      outcome: "error" as const,
      errorCode: error.code,
      projection: Object.freeze({ kind: "none" as const }),
    });
  }
}

function captureSync(state: ActualState, action: () => void): ActualResult {
  try {
    action();
    return Object.freeze({ outcome: "success" as const, errorCode: null, projection: Object.freeze({ kind: "none" as const }) });
  } catch (error) {
    assertExactError(error);
    state.errors.push(error);
    return Object.freeze({ outcome: "error" as const, errorCode: error.code, projection: Object.freeze({ kind: "none" as const }) });
  }
}

function recordProjection(state: ActualState, observationId: string, projection: SuccessProjection): void {
  if (projection.kind === "model_mutation_receipt") {
    state.receipts.push({ observationId, kind: "model_mutation", value: projection.value });
    const snapshot = projection.value.snapshot;
    const model: Record<string, unknown> = {
      modelId: snapshot.modelId,
      provider: snapshot.provider,
      credentialRef: snapshot.credentialRef,
      providerModelName: snapshot.providerModelName,
      capabilities: snapshot.capabilities,
      enabled: snapshot.enabled,
    };
    if (Object.prototype.hasOwnProperty.call(snapshot, "pricing")) model.pricing = snapshot.pricing;
    state.digests.push({
      observationId: observationId + ":definition",
      kind: "definition",
      value: modelCatalogDefinitionDigest({
        schemaVersion: 1,
        entryType: "model",
        model,
      }),
    });
    state.digests.push({ observationId: observationId + ":changed", kind: "changed_fields", value: projection.value.changedFieldsDigest });
    state.digests.push({ observationId: observationId + ":command", kind: "command", value: projection.value.commandFingerprint });
  } else if (projection.kind === "model_delete_receipt") {
    state.receipts.push({ observationId, kind: "model_delete", value: projection.value });
    state.digests.push({ observationId: observationId + ":command", kind: "command", value: projection.value.commandFingerprint });
  } else if (projection.kind === "purpose_receipt") {
    state.receipts.push({ observationId, kind: "purpose_mutation", value: projection.value });
    state.digests.push({ observationId: observationId + ":changed", kind: "changed_fields", value: projection.value.changedFieldsDigest });
    state.digests.push({ observationId: observationId + ":command", kind: "command", value: projection.value.commandFingerprint });
    if (projection.value.state === "bound") {
      state.digests.push({ observationId: observationId + ":binding", kind: "binding", value: projection.value.bindingFingerprint });
    }
  } else if (projection.kind === "model_page") {
    state.pages.push({ observationId, ...projection.value });
    state.digests.push({ observationId: observationId + ":page", kind: "page", value: projection.value.snapshotDigest });
    state.snapshots.push(projection.value);
  } else if (projection.kind === "model_snapshot" || projection.kind === "purpose_snapshot") {
    state.snapshots.push(projection.value);
  }
}

function modelMutationProjection(value: ModelMutationReceipt): SuccessProjection {
  return Object.freeze({ kind: "model_mutation_receipt" as const, value });
}

function purposeReceiptProjection(value: ModelPurposeBindingReceipt): SuccessProjection {
  return Object.freeze({ kind: "purpose_receipt" as const, value });
}

async function executeAtomic(state: ActualState, step: AtomicStep, observationId: string): Promise<ActualResult> {
  switch (step.kind) {
    case "create_model":
      if (state.faultTracker !== undefined) state.faultTracker.keys.push(step.key);
      return capture(state, observationId, async () => modelMutationProjection(await state.service.create({
        definition: modelSeed(step.modelSeedId).definition,
        idempotencyKey: step.key,
      })));
    case "get_model":
      return capture(state, observationId, async () => Object.freeze({ kind: "model_snapshot" as const, value: await state.service.get(step.ref) }));
    case "list_models":
      return capture(state, observationId, async () => {
        const page = await state.service.list({
          ...(step.enabled === null ? {} : { enabled: step.enabled }),
          ...(step.providerId === null ? {} : { providerId: step.providerId }),
          ...(step.adapterRef === null ? {} : { adapterRef: step.adapterRef }),
          limit: step.limit,
          ...(step.cursor === null ? {} : { cursor: step.cursor }),
        });
        const hasNextCursor = Object.prototype.hasOwnProperty.call(page, "nextCursor");
        if (hasNextCursor) expect(typeof page.nextCursor).toBe("string");
        else expect("nextCursor" in page).toBe(false);
        return Object.freeze({
          kind: "model_page" as const,
          value: Object.freeze({
            items: page.items,
            nextCursor: hasNextCursor ? page.nextCursor ?? null : null,
            snapshotDigest: page.snapshotDigest,
          }),
        });
      });
    case "update_model":
      return capture(state, observationId, async () => {
        const replacement = modelSeed(step.replacementSeedId).definition;
        const patch = Object.freeze({ schemaVersion: 1 as const, entryType: "model" as const, replacement });
        const receipt = await state.service.update({
          ref: step.ref,
          expectedRevision: step.expectedRevision,
          replacement,
          idempotencyKey: step.key,
        });
        state.digests.push({ observationId: observationId + ":patch", kind: "patch", value: modelPatchTypedPayloadFingerprint(patch) });
        return modelMutationProjection(receipt);
      });
    case "delete_model":
      return capture(state, observationId, async () => Object.freeze({ kind: "model_delete_receipt" as const, value: await state.service.delete({
        ref: step.ref,
        expectedRevision: step.expectedRevision,
        idempotencyKey: step.key,
      }) }));
    case "get_purpose":
      return capture(state, observationId, async () => Object.freeze({ kind: "purpose_snapshot" as const, value: await state.service.getPurposeBinding(step.purpose) }));
    case "bind_purpose":
      return capture(state, observationId, async () => purposeReceiptProjection(await state.service.bindPurpose({
        purpose: step.purpose,
        modelRef: step.modelRef,
        expectedBindingRevision: step.expectedBindingRevision,
        idempotencyKey: step.key,
      })));
    case "clear_purpose":
      return capture(state, observationId, async () => purposeReceiptProjection(await state.service.clearPurposeBinding({
        purpose: step.purpose,
        expectedBindingRevision: step.expectedBindingRevision,
        idempotencyKey: step.key,
      })));
    case "restart_same_owner": {
      state.service = state.harness.makeService(PRIMARY_OWNER);
      const observation = {
        kind: "restart_recovered" as const,
        sameOwner: true,
        durableRowsRecovered: false,
        durableLedgerRecovered: false,
      };
      state.restartTracker = {
        observation,
        rowKeys: [...state.harness.rows.keys()].filter((key) => key.startsWith(ownerKey(PRIMARY_OWNER) + "\u0000")),
        receiptsBefore: [...state.receipts],
      };
      state.observations.push(observation);
      return Object.freeze({ outcome: "success", errorCode: null, projection: Object.freeze({ kind: "none" }) });
    }
    case "tamper_binding": {
      const provider = providerSeed(step.seedId);
      const baseSeed = fixture.models.find((candidate) => candidate.definition.provider.descriptor.providerId === provider.descriptor.providerId);
      if (!baseSeed) throw new Error("tamper model seed missing");
      const definition = structuredClone(baseSeed.definition) as unknown as JsonRecord;
      const providerRecord = definition.provider as JsonRecord;
      if (step.field === "adapterRef") {
        providerRecord.adapterRef = { kind: "provider-adapter", id: "provider-adapter:" + "0".repeat(64), revision: 1 };
      } else if (step.field === "descriptor") {
        providerRecord.descriptor = { ...(providerRecord.descriptor as object), providerId: "drifted" };
      } else if (step.field === "descriptorDigest") {
        providerRecord.descriptorDigest = "sha256:" + "0".repeat(64);
      } else {
        providerRecord.extra = true;
      }
      return capture(state, observationId, async () => modelMutationProjection(await state.service.create({
        definition: definition as unknown as ModelDefinition,
        idempotencyKey: "tamper-binding",
      })));
    }
  }
}

type Materialized =
  | Readonly<{ kind: "update"; input: Record<string, unknown> }>
  | Readonly<{ kind: "purpose"; value: string }>
  | Readonly<{ kind: "catalog"; value: ModelCatalogDefinitionV1 }>;

function consumeConstructor(state: ActualState, step: ComplexStep): Materialized {
  if (state.recipe === null || state.subcaseId === undefined || !("constructedFrom" in step) || step.constructedFrom !== state.subcaseId) {
    throw new Error("constructor binding mismatch");
  }
  state.constructorUses += 1;
  if (state.constructorUses !== 1) throw new Error("constructor reused");
  const observation = Object.freeze({ kind: "constructor_consumed", constructedFrom: state.subcaseId, count: 1 });
  state.observations.push(observation);
  const recipe = state.recipe;
  if (recipe.kind === "purpose_value") {
    return Object.freeze({ kind: "purpose" as const, value: recipe.fill.repeat(recipe.utf8Bytes) });
  }
  if (recipe.kind === "purpose_catalog_entries") {
    let bindings = Array.from({ length: recipe.count }, (_, index) => Object.freeze({
      purpose: recipe.purposePrefix + String(index).padStart(3, "0"),
      modelRef: Object.freeze({ kind: "model" as const, id: modelSeed(recipe.modelSeedId).resourceId, revision: 1 }),
    }));
    if (recipe.order === "duplicate_last") bindings[bindings.length - 1] = bindings[bindings.length - 2]!;
    if (recipe.order === "reverse") bindings = bindings.reverse();
    return Object.freeze({
      kind: "catalog" as const,
      value: { schemaVersion: 1 as const, entryType: "purpose_catalog" as const, bindings },
    });
  }
  if (step.kind !== "update_model_constructed") throw new Error("constructor/step kind mismatch");
  const replacement = structuredClone(modelSeed(step.replacementSeedId).definition) as unknown as JsonRecord;
  const command: Record<string, unknown> = {
    ref: step.ref,
    expectedRevision: step.expectedRevision,
    replacement,
    idempotencyKey: step.key,
  };
  if (recipe.kind === "model_id_change") replacement.modelId = recipe.value;
  else if (recipe.kind === "capability_expansion") {
    const capabilities = replacement.capabilities as JsonRecord;
    const options = capabilities.options as JsonRecord;
    options.temperature = { min: 0, max: recipe.value };
  } else if (recipe.kind === "explicit_undefined") {
    Object.defineProperty(replacement, "pricing", { enumerable: true, configurable: true, writable: true, value: undefined });
  } else if (recipe.kind === "extra_field") {
    command.extra = recipe.value;
  }
  return Object.freeze({ kind: "update" as const, input: command });
}

function registryAbsenceObservation(): Readonly<{ kind: "registry_absence"; registryResolve: 0; freeze: 0; networkDispatch: 0 }> {
  const registrationSource = readFileSync(
    new URL("../../src/model/adapters/model-catalog-admin-registration.ts", import.meta.url),
    "utf8",
  );
  const applicationSource = readFileSync(new URL("../../src/model/core/application/model-admin.ts", import.meta.url), "utf8");
  const marker = "// Model catalog registration (WO-ITEM-03-007)";
  const modelRegistration = registrationSource.slice(registrationSource.indexOf(marker));
  expect(modelRegistration.match(/createNoActiveReferenceTruthAdapter/g)).toHaveLength(1);
  expect(modelRegistration).toContain("referenceTruth,");
  expect(modelRegistration).not.toMatch(/createAdminFreezeService|TypedAdminService|registryResolve|networkDispatch/);
  expect(applicationSource).not.toMatch(/registryResolve|createAdminFreezeService|networkDispatch/);
  return Object.freeze({ kind: "registry_absence", registryResolve: 0, freeze: 0, networkDispatch: 0 });
}

function fixtureRedactionSource(): string {
  return JSON.stringify(fixture, (key, value: unknown) => key === "forbiddenLiterals" ? [] : value);
}

async function executeComplex(state: ActualState, step: ComplexStep, observationId: string): Promise<unknown> {
  if (step.kind === "race") {
    const [left, right] = await Promise.all([
      executeAtomic(state, step.left, observationId + "-left"),
      executeAtomic(state, step.right, observationId + "-right"),
    ]);
    return Object.freeze({ kind: "race", left, right });
  }
  if ([
    "create_model", "get_model", "list_models", "update_model", "delete_model",
    "get_purpose", "bind_purpose", "clear_purpose", "restart_same_owner", "tamper_binding",
  ].includes(step.kind)) {
    return Object.freeze({ kind: "single", result: await executeAtomic(state, step as AtomicStep, observationId) });
  }
  if (step.kind === "update_model_constructed") {
    const materialized = consumeConstructor(state, step);
    if (materialized.kind !== "update") throw new Error("expected update constructor");
    return Object.freeze({ kind: "single", result: await capture(state, observationId, async () => modelMutationProjection(await state.service.update(
      materialized.input as unknown as Parameters<ModelAdminService["update"]>[0],
    ))) });
  }
  if (step.kind === "bind_purpose_constructed") {
    const materialized = consumeConstructor(state, step);
    if (materialized.kind !== "purpose") throw new Error("expected purpose constructor");
    return Object.freeze({ kind: "single", result: await capture(state, observationId, async () => purposeReceiptProjection(await state.service.bindPurpose({
      purpose: materialized.value,
      modelRef: step.modelRef,
      expectedBindingRevision: step.expectedBindingRevision,
      idempotencyKey: step.key,
    }))) });
  }
  if (step.kind === "parse_purpose_catalog_constructed") {
    const materialized = consumeConstructor(state, step);
    if (materialized.kind !== "catalog") throw new Error("expected catalog constructor");
    return Object.freeze({ kind: "single", result: captureSync(state, () => { parseModelCatalogDefinition(materialized.value); }) });
  }
  if (step.kind === "arm_fault") {
    state.harness.armFault(step.point);
    const observation = {
      kind: "fault_replay" as const,
      point: step.point,
      replayUsesOriginalKey: false,
      newKeyCount: -1,
      additionalResourceCommits: -1,
    };
    state.faultTracker = {
      observation,
      baselineEffects: state.harness.resourceEffects.size,
      keys: [],
    };
    state.observations.push(observation);
    return Object.freeze({ kind: "observation", value: observation });
  }
  if (step.kind === "scan_redaction") {
    const source = step.source === "snapshot"
      ? JSON.stringify(state.snapshots)
      : step.source === "error"
        ? JSON.stringify(state.errors)
        : fixtureRedactionSource();
    const declarations = state.declaredObservations.filter((value) => {
      if (typeof value !== "object" || value === null) return false;
      const observation = value as { kind?: unknown; source?: unknown };
      return observation.kind === "redaction_scan" && observation.source === step.source;
    });
    expect(declarations).toHaveLength(1);
    const forbiddenLiterals = (declarations[0] as { forbiddenLiterals: readonly string[] }).forbiddenLiterals;
    const matchCount = forbiddenLiterals.reduce((count, literal) => count + (source.includes(literal) ? 1 : 0), 0);
    const observation = Object.freeze({ kind: "redaction_scan", source: step.source, forbiddenLiterals, matchCount });
    state.observations.push(observation);
    return Object.freeze({ kind: "observation", value: observation });
  }
  const observation = registryAbsenceObservation();
  state.observations.push(observation);
  return Object.freeze({ kind: "observation", value: observation });
}

async function seedInitial(harness: Harness, initial: Initial): Promise<ModelAdminService> {
  const primary = harness.makeService(PRIMARY_OWNER);
  const foreign = harness.makeService(FOREIGN_OWNER);
  for (const seedId of initial.primaryModelSeedIds) {
    await primary.create({ definition: modelSeed(seedId).definition, idempotencyKey: "initial:" + seedId });
  }
  for (const seedId of initial.foreignModelSeedIds) {
    await foreign.create({ definition: modelSeed(seedId).definition, idempotencyKey: "initial:" + seedId });
  }
  const purposeOwner = initial.purposeCatalogOwner === "primary"
    ? primary
    : initial.purposeCatalogOwner === "foreign"
      ? foreign
      : undefined;
  if (purposeOwner !== undefined) {
    const binding = fixture.purposeCatalog.bindings[0];
    if (!binding) throw new Error("purpose seed missing");
    await purposeOwner.bindPurpose({
      purpose: binding.purpose,
      modelRef: binding.modelRef,
      expectedBindingRevision: 0,
      idempotencyKey: "initial:purpose-catalog",
    });
  }
  harness.resetObservable();
  return primary;
}

function finalRows(harness: Harness): Readonly<{ liveRows: unknown[]; tombstones: unknown[] }> {
  const prefix = ownerKey(PRIMARY_OWNER) + "\u0000";
  const liveRows: unknown[] = [];
  const tombstones: unknown[] = [];
  for (const [key, value] of harness.rows.entries()) {
    if (!key.startsWith(prefix) || typeof value !== "object" || value === null) continue;
    const record = value as { recordType?: unknown; snapshot?: JsonRecord; tombstone?: JsonRecord };
    if (record.recordType === "live" && record.snapshot !== undefined) {
      const ref = record.snapshot.ref as ModelRef;
      const definition = record.snapshot.value as { entryType: "model" | "purpose_catalog" };
      liveRows.push({
        id: ref.id,
        revision: ref.revision,
        entryType: definition.entryType,
        domainDefinitionDigest: modelCatalogDefinitionDigest(record.snapshot.value),
      });
    } else if (record.recordType === "tombstone" && record.tombstone !== undefined) {
      const ref = record.tombstone.ref as ModelRef;
      tombstones.push({ id: ref.id, revision: ref.revision, tombstoneFingerprint: record.tombstone.tombstoneFingerprint });
    }
  }
  const byId = (left: unknown, right: unknown): number => String((left as { id: string }).id).localeCompare(String((right as { id: string }).id));
  liveRows.sort(byId);
  tombstones.sort(byId);
  return { liveRows, tombstones };
}

async function runExecution(
  initial: Initial,
  steps: readonly ComplexStep[],
  recipe: ConstructorRecipe | null,
  expected: ExpectedExecution,
  subcaseId?: string,
): Promise<Readonly<{ stepOutcomes: unknown[]; final: FinalOracle }>> {
  const harness = createHarness();
  const service = await seedInitial(harness, initial);
  const state: ActualState = {
    service,
    harness,
    receipts: [],
    pages: [],
    digests: [],
    observations: [],
    snapshots: [],
    errors: [],
    declaredObservations: expected.final.observations,
    recipe,
    ...(subcaseId === undefined ? {} : { subcaseId }),
    constructorUses: 0,
  };
  const stepOutcomes: unknown[] = [];
  for (const [index, step] of steps.entries()) {
    stepOutcomes.push(await executeComplex(state, step, "step-" + String(index + 1)));
  }
  if (state.faultTracker !== undefined) {
    const tracker = state.faultTracker;
    const firstKey = tracker.keys[0];
    tracker.observation.replayUsesOriginalKey = firstKey !== undefined && tracker.keys[1] === firstKey;
    tracker.observation.newKeyCount = firstKey === undefined
      ? 0
      : new Set(tracker.keys.filter((key) => key !== firstKey)).size;
    const committedEffects = harness.resourceEffects.size - tracker.baselineEffects;
    tracker.observation.additionalResourceCommits = Math.max(0, committedEffects - 1);
    Object.freeze(tracker.observation);
  }
  if (state.restartTracker !== undefined) {
    const tracker = state.restartTracker;
    tracker.observation.durableRowsRecovered = tracker.rowKeys.every((key) => harness.rows.has(key));
    const receiptsAfter = state.receipts.slice(tracker.receiptsBefore.length);
    tracker.observation.durableLedgerRecovered = tracker.receiptsBefore.every((before) =>
      receiptsAfter.some((after) => {
        const left = before as { value?: unknown };
        const right = after as { value?: unknown };
        return JSON.stringify(left.value) === JSON.stringify(right.value);
      })
    );
    Object.freeze(tracker.observation);
  }
  expect(state.constructorUses).toBe(recipe === null ? 0 : 1);
  const rows = finalRows(harness);
  return Object.freeze({
    stepOutcomes,
    final: Object.freeze({
      liveRows: rows.liveRows,
      tombstones: rows.tombstones,
      receipts: state.receipts,
      pages: state.pages,
      digests: state.digests,
      calls: { ...harness.calls },
      observations: state.observations,
    }),
  });
}

function assertIndependentBindingDigest(receipt: ModelPurposeBindingReceipt): void {
  if (receipt.state !== "bound") return;
  const encoder = new TextEncoder();
  const frame = (bytes: Uint8Array): Uint8Array => {
    const output = new Uint8Array(bytes.length + 4);
    output[0] = (bytes.length >>> 24) & 0xff;
    output[1] = (bytes.length >>> 16) & 0xff;
    output[2] = (bytes.length >>> 8) & 0xff;
    output[3] = bytes.length & 0xff;
    output.set(bytes, 4);
    return output;
  };
  const exactRef = (ref: ModelRef): Uint8Array => encoder.encode(
    "prologue-exact-ref-v1\u0000" + JSON.stringify({ kind: ref.kind, id: ref.id, revision: ref.revision }),
  );
  const parts = [
    encoder.encode("prologue-model-purpose-binding-v1\u0000"),
    frame(exactRef({ kind: "model", id: "model-purpose-bindings", revision: receipt.bindingRevision })),
    frame(encoder.encode(receipt.purpose)),
    frame(exactRef(receipt.modelRef)),
  ];
  const length = parts.reduce((total, part) => total + part.length, 0);
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  expect(receipt.bindingFingerprint).toBe(nodeDigestBytes(bytes));
  expect(purposeBindingFingerprint(
    { kind: "model", id: "model-purpose-bindings", revision: receipt.bindingRevision },
    receipt.purpose,
    receipt.modelRef,
  )).toBe(receipt.bindingFingerprint);
}

beforeAll(async () => {
  assertFixture();
  expect(MODEL_NO_ACTIVE_REFERENCE_DECLARATION).toEqual({
    schemaVersion: 1,
    kind: "model",
    registrationVersion: 1,
    contractId: "CTR-ITEM-03-003",
    activeReferenceCreatePaths: "none",
  });
  expect(Object.isFrozen(MODEL_NO_ACTIVE_REFERENCE_DECLARATION)).toBe(true);
  registryAbsenceObservation();
  assertErrorMapperAdversarialBoundary();
  assertAdminPageDecoderBoundary();
  await assertPurposePageCursorBoundary();
});

describe("WO-ITEM-03-007 Model typed Admin/catalog", () => {
  for (const entry of fixture.cases) {
    it(entry.caseId, async () => {
      if (entry.matrixKind === "normal") {
        const actual = await runExecution(entry.initial, entry.steps, null, entry.expected);
        expect(actual).toEqual(entry.expected);
        for (const receipt of actual.final.receipts) {
          const candidate = receipt as { kind?: unknown; value?: unknown };
          if (candidate.kind === "purpose_mutation") assertIndependentBindingDigest(candidate.value as ModelPurposeBindingReceipt);
        }
      } else {
        for (const subcase of entry.subcases) {
          const actual = await runExecution(
            subcase.initial,
            subcase.steps,
            subcase.constructor,
            subcase.expected,
            subcase.subcaseId,
          );
          expect(actual).toEqual(subcase.expected);
          for (const receipt of actual.final.receipts) {
            const candidate = receipt as { kind?: unknown; value?: unknown };
            if (candidate.kind === "purpose_mutation") assertIndependentBindingDigest(candidate.value as ModelPurposeBindingReceipt);
          }
        }
      }
    });
  }
});
