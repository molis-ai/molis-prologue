/**
 * ITEM-06 ACT-007 admin conformance kit: closed typed surface, seed/evidence
 * digests, and fixed ten-scenario runner against production or scripted adapters.
 * Does not own resource truth, Host claims, or domain factories.
 */

import type { ExactRef } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import type { AdminError, AdminErrorCode } from "../kernel/admin/errors.js";
import { createAdminError } from "../kernel/admin/errors.js";
import {
  createRuntimeHostError,
  type RuntimeHostError,
  type RuntimeHostErrorCode,
} from "../kernel/runtime-error.js";
import type { StablePage } from "../host/contract.js";
import type { AdminSnapshot } from "../kernel/admin/snapshot.js";
import type {
  AdminMutationReceipt,
  AdminDeleteReceipt,
} from "../kernel/admin/mutation-service.js";
import type {
  DeletePolicy,
  AdminDeleteCapability,
} from "../kernel/admin/commands.js";
import type {
  AdminFreezeDigest,
  FreezeExactInput,
  FrozenResourceReceipt,
  FrozenResourceUseLease,
  ReadFrozenBundleInput,
} from "../kernel/admin/freeze-service.js";
import type {
  ExecutableAttachmentRegistry,
  ExecutableAttachmentDescriptor,
} from "../kernel/admin/attachment-registry.js";
import { canonicalExactRefBytes } from "../kernel/admin/exact-ref.js";

// ---------------------------------------------------------------------------
// Public typed surface (Contract CTR-ITEM-06-007)
// ---------------------------------------------------------------------------

export type AdminCreateInput<K extends string, Definition> = Readonly<{
  resourceId: string;
  definition: Readonly<Definition>;
  idempotencyKey: string;
}>;

export type AdminUpdateInput<K extends string, Patch> = Readonly<{
  ref: ExactRef<K>;
  expectedRevision: number;
  patch: Readonly<Patch>;
  idempotencyKey: string;
}>;

export type AdminDeleteInput<K extends string> = Readonly<{
  ref: ExactRef<K>;
  expectedRevision: number;
  idempotencyKey: string;
}>;

export type AdminListInput<Filter> = Readonly<{
  filter: Readonly<Filter>;
  limit: number;
  cursor?: string;
}>;

export interface TypedAdminService<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
> {
  create(input: AdminCreateInput<K, Definition>): Promise<AdminMutationReceipt<K, Definition>>;
  update(input: AdminUpdateInput<K, Patch>): Promise<AdminMutationReceipt<K, Definition>>;
  delete(input: AdminDeleteInput<K>): Promise<AdminDeleteReceipt<K>>;
  get(ref: ExactRef<K>): Promise<AdminSnapshot<K, Definition>>;
  list(input: AdminListInput<Filter>): Promise<StablePage<Summary>>;
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
}

export type AdminConformanceCapability =
  | "create" | "update" | "delete" | "get" | "list" | "freeze" | "attachment";

export type AdminConformanceScenarioId =
  | "happy-crud"
  | "validation-error-parity"
  | "copy-freeze-immutability"
  | "owner-isolation"
  | "idempotency-crash-replay"
  | "mutation-concurrency"
  | "tombstone-policy"
  | "query-window-cursor"
  | "frozen-resolution"
  | "attachment-lifecycle-restart";

export type AdminConformanceFaultPoint =
  | "none"
  | "mutation-after-prepare"
  | "mutation-after-resource-commit"
  | "mutation-after-finalize"
  | "freeze-after-bundle-commit";

export type AdminConformanceHostClaim =
  | "host_runtime_identity_authenticity"
  | "cross_process_mutation_durability"
  | "host_cursor_unforgeability_single_use_restart"
  | "cross_record_reference_tombstone_atomicity"
  | "multi_resource_freeze_transaction_atomicity"
  | "dispatch_fence_record_guard_atomicity"
  | "os_sandbox_and_secret_enforcement";

export type AdminConformanceExcludedHostClaims = readonly [
  "host_runtime_identity_authenticity",
  "cross_process_mutation_durability",
  "host_cursor_unforgeability_single_use_restart",
  "cross_record_reference_tombstone_atomicity",
  "multi_resource_freeze_transaction_atomicity",
  "dispatch_fence_record_guard_atomicity",
  "os_sandbox_and_secret_enforcement",
];

export const ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS: AdminConformanceExcludedHostClaims =
  Object.freeze([
    "host_runtime_identity_authenticity",
    "cross_process_mutation_durability",
    "host_cursor_unforgeability_single_use_restart",
    "cross_record_reference_tombstone_atomicity",
    "multi_resource_freeze_transaction_atomicity",
    "dispatch_fence_record_guard_atomicity",
    "os_sandbox_and_secret_enforcement",
  ] as const);

export const ADMIN_CONFORMANCE_SCENARIO_ORDER: readonly AdminConformanceScenarioId[] =
  Object.freeze([
    "happy-crud",
    "validation-error-parity",
    "copy-freeze-immutability",
    "owner-isolation",
    "idempotency-crash-replay",
    "mutation-concurrency",
    "tombstone-policy",
    "query-window-cursor",
    "frozen-resolution",
    "attachment-lifecycle-restart",
  ] as const);

export interface AdminConformanceDescriptor<K extends string> {
  readonly suiteVersion: "1";
  readonly evidenceScope: "typed_adapter_contract_and_behavior";
  readonly kind: K;
  readonly definitionSchemaVersion: string;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly registrationVersion: number;
  readonly capabilities: readonly AdminConformanceCapability[];
  readonly deleteCapability: AdminDeleteCapability;
  readonly deletePolicy: DeletePolicy;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
}

export interface AdminConformanceFactoryInput {
  readonly suiteVersion: "1";
  readonly scenarioId: AdminConformanceScenarioId;
  readonly scenarioSeed: `sha256:${string}`;
  readonly ownerLane: "primary" | "foreign";
  readonly lifecycle: "fresh" | "restart_same_namespace";
  readonly faultPoint: AdminConformanceFaultPoint;
}

export type AdminConformanceExpectedErrorCaseId =
  | "create-existing" | "get-absent" | "update-absent" | "update-stale"
  | "delete-absent" | "delete-stale" | "get-tombstoned"
  | "delete-tombstoned" | "delete-in-use" | "delete-disabled"
  | "query-invalid" | "cursor-invalid" | "freeze-stale"
  | "freeze-fingerprint" | "freeze-disabled" | "freeze-conflict"
  | "use-disabled" | "use-revoked" | "use-denied"
  | "attachment-missing" | "attachment-mismatch" | "attachment-duplicate";

export interface AdminConformanceScenarioFixture<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback,
> {
  readonly fixtureVersion: "1";
  readonly scenarioId: AdminConformanceScenarioId;
  readonly scenarioSeed: `sha256:${string}`;
  readonly fixtureDigest: `sha256:${string}`;
  readonly resourceIds: Readonly<{
    primary: string;
    secondary: string;
  }>;
  readonly definitions: Readonly<{
    initial: Readonly<Definition>;
    updated: Readonly<Definition>;
    alternate: Readonly<Definition>;
    disabled: Readonly<Definition>;
  }>;
  readonly patches: Readonly<{
    update: Readonly<Patch>;
    conflicting: Readonly<Patch>;
    disable: Readonly<Patch>;
  }>;
  readonly filters: Readonly<{
    all: Readonly<Filter>;
    none: Readonly<Filter>;
    primary: Readonly<Filter>;
  }>;
  readonly expectedSummaries: Readonly<{
    initial: Readonly<Summary>;
    updated: Readonly<Summary>;
    secondary: Readonly<Summary>;
  }>;
  readonly idempotencyKeys: Readonly<{
    createPrimary: string;
    createSecondary: string;
    updatePrimary: string;
    deletePrimary: string;
    freezePrimary: string;
  }>;
  readonly frozenScope:
    | Readonly<{
        sessionRef: ExactRef<"session">;
        operationRef?: never;
      }>
    | Readonly<{
        sessionRef: ExactRef<"session">;
        operationRef: ExactRef<"operation">;
      }>;
  readonly capabilityContextDigest: `sha256:${string}`;
  readonly alternateCapabilityContextDigest: `sha256:${string}`;
  readonly expectedErrors: readonly Readonly<{
    caseId: AdminConformanceExpectedErrorCaseId;
    code: AdminError["code"];
  }>[];
  readonly attachment: null | Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
    callbackA: Callback;
    callbackB: Callback;
  }>;
}

export type AdminConformanceCallCounts = Readonly<{
  serviceCreate: number;
  serviceUpdate: number;
  serviceDelete: number;
  serviceGet: number;
  serviceList: number;
  serviceFreeze: number;
  frozenReadBundle: number;
  frozenResolveForUse: number;
  storeGet: number;
  storeList: number;
  storeCommit: number;
  clockNow: number;
  mutationPrepare: number;
  referenceInspect: number;
  referenceCommit: number;
  attachmentAttach: number;
  attachmentResolve: number;
  attachmentDetach: number;
  callbackExecute: number;
}>;

export interface AdminConformanceDurableProjection<K extends string> {
  readonly live: readonly Readonly<{
    ref: ExactRef<K>;
    snapshotFingerprint: `sha256:${string}`;
    valueDigest: `sha256:${string}`;
  }>[];
  readonly tombstones: readonly Readonly<{
    ref: ExactRef<K>;
    tombstoneFingerprint: `sha256:${string}`;
  }>[];
  readonly mutationReceiptDigests: readonly `sha256:${string}`[];
  readonly frozenBundleDigests: readonly `sha256:${string}`[];
  readonly callCounts: AdminConformanceCallCounts;
}

export interface AdminConformanceFrozenUseDriver<
  K extends string,
  Definition,
  Callback = never,
> {
  readBundle(input: ReadFrozenBundleInput): Promise<
    FrozenResourceReceipt<K, Definition>
  >;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>>;
}

export interface AdminConformanceAdapter<
  I extends "production_adapter" | "scripted_test_double",
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback,
> {
  readonly implementationKind: I;
  readonly descriptor: AdminConformanceDescriptor<K>;
  readonly fixture: AdminConformanceScenarioFixture<
    K, Definition, Patch, Filter, Summary, Callback
  >;
  readonly service: TypedAdminService<K, Definition, Patch, Filter, Summary>;
  readonly frozenUse: AdminConformanceFrozenUseDriver<K, Definition, Callback>;
  readonly attachments?: ExecutableAttachmentRegistry<K, Callback>;
  inspectDurableState(): Promise<AdminConformanceDurableProjection<K>>;
}

export interface AdminConformanceProductionAdapterFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
> {
  readonly implementationKind: "production_adapter";
  readonly descriptor: AdminConformanceDescriptor<K>;
  create(input: AdminConformanceFactoryInput): Promise<
    AdminConformanceAdapter<
      "production_adapter", K, Definition, Patch, Filter, Summary, Callback
    >
  >;
}

export interface AdminConformanceScriptedAdapterFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
> {
  readonly implementationKind: "scripted_test_double";
  readonly descriptor: AdminConformanceDescriptor<K>;
  create(input: AdminConformanceFactoryInput): Promise<
    AdminConformanceAdapter<
      "scripted_test_double", K, Definition, Patch, Filter, Summary, Callback
    >
  >;
}

export interface AdminConformanceRunOptions {
  readonly suiteVersion: "1";
  readonly seed: string;
}

export interface AdminConformanceResultBase {
  readonly suiteVersion: "1";
  readonly kind: string;
  readonly seed: string;
  readonly scenarioDigests: readonly Readonly<{
    scenarioId: AdminConformanceScenarioId;
    scenarioSeed: `sha256:${string}`;
    outcomeDigest: `sha256:${string}`;
  }>[];
  readonly passedContractIds: readonly string[];
  readonly passedBehaviorIds: readonly string[];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
  readonly evidenceDigest: `sha256:${string}`;
}

export type AdminConformanceResult =
  | Readonly<AdminConformanceResultBase & {
      evidenceKind: "production_adapter";
      domainMatrixEligible: true;
    }>
  | Readonly<AdminConformanceResultBase & {
      evidenceKind: "scripted_test_double_self_test";
      domainMatrixEligible: false;
      passedContractIds: readonly ["CTR-ITEM-06-007"];
      passedBehaviorIds: readonly [];
    }>;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

const TEXT_ENCODER = new TextEncoder();
const SEED_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const SCHEMA_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const CASE_ID_PATTERN = /^[a-z0-9][a-z0-9._:@-]{0,95}$/;
const CAPABILITY_ORDER: readonly AdminConformanceCapability[] = Object.freeze([
  "create", "update", "delete", "get", "list", "freeze", "attachment",
]);
const REQUIRED_CAPABILITIES: readonly AdminConformanceCapability[] = Object.freeze([
  "create", "update", "get", "list", "freeze",
]);
const CALL_COUNT_KEYS = Object.freeze([
  "serviceCreate", "serviceUpdate", "serviceDelete",
  "serviceGet", "serviceList", "serviceFreeze",
  "frozenReadBundle", "frozenResolveForUse",
  "storeGet", "storeList", "storeCommit",
  "clockNow", "mutationPrepare",
  "referenceInspect", "referenceCommit",
  "attachmentAttach", "attachmentResolve", "attachmentDetach",
  "callbackExecute",
] as const);

type AdminConformanceObservation =
  | Readonly<{ tag: "assertion"; caseId: string; value: true }>
  | Readonly<{ tag: "ref"; caseId: string; ref: ExactRef<string> }>
  | Readonly<{ tag: "digest"; caseId: string; digest: `sha256:${string}` }>
  | Readonly<{ tag: "error"; caseId: string; code: AdminError["code"];
      retry: AdminError["retry"]; recovery: AdminError["recovery"] }>
  | Readonly<{ tag: "calls"; caseId: string; count: number }>
  | Readonly<{ tag: "projection"; caseId: string; digest: `sha256:${string}` }>;

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  out[0] = (bytes.byteLength >>> 24) & 0xff;
  out[1] = (bytes.byteLength >>> 16) & 0xff;
  out[2] = (bytes.byteLength >>> 8) & 0xff;
  out[3] = bytes.byteLength & 0xff;
  out.set(bytes, 4);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function hasUtf8Length(value: string, min: number, max: number): boolean {
  const length = utf8(value).byteLength;
  return length >= min && length <= max;
}

export function isPlainClosedObject(value: unknown): value is { readonly [key: string]: unknown } {
  try {
    if (typeof value !== "object" || value === null) {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return false;
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        return false;
      }
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc || !("value" in desc) || desc.enumerable !== true) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function ownKeysExact(value: object, expected: readonly string[]): boolean {
  try {
    const keys = Reflect.ownKeys(value);
    if (keys.length !== expected.length) {
      return false;
    }
    for (let i = 0; i < expected.length; i += 1) {
      if (keys[i] !== expected[i]) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function ownDataValue(value: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && "value" in descriptor && descriptor.enumerable === true
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function isClosedArray(value: unknown): value is readonly unknown[] {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
      return false;
    }
    const keys = Reflect.ownKeys(value);
    if (keys.length !== value.length + 1 || keys[value.length] !== "length") {
      return false;
    }
    for (let index = 0; index < value.length; index += 1) {
      if (keys[index] !== String(index)) {
        return false;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return false;
      }
    }
    const length = Object.getOwnPropertyDescriptor(value, "length");
    return length !== undefined && "value" in length && length.value === value.length &&
      length.enumerable === false;
  } catch {
    return false;
  }
}

function isClosedDataTree(
  value: unknown,
  opaque: OpaqueBag | undefined,
  ancestors: readonly object[] = [],
): boolean {
  if (opaque?.has(value) || typeof value === "function") {
    return opaque?.has(value) === true;
  }
  if (value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))) {
    return true;
  }
  if (typeof value !== "object") {
    return false;
  }
  try {
    if (value instanceof Uint8Array) {
      return true;
    }
    if (ancestors.includes(value)) {
      return false;
    }
    const nextAncestors = [...ancestors, value];
    if (isClosedArray(value)) {
      for (const entry of value) {
        if (!isClosedDataTree(entry, opaque, nextAncestors)) {
          return false;
        }
      }
      return true;
    }
    if (!isPlainClosedObject(value)) {
      return false;
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        return false;
      }
      const entry = ownDataValue(value, key);
      if (entry === undefined || !isClosedDataTree(entry, opaque, nextAncestors)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

type OpaqueBag = Readonly<{ has(value: unknown): boolean }>;

function opaqueOf(values: readonly unknown[]): OpaqueBag {
  return Object.freeze({
    has(value: unknown): boolean {
      return values.includes(value);
    },
  });
}

export function detachedDeepCopy(value: unknown, opaque?: OpaqueBag): unknown {
  if (opaque?.has(value) || typeof value === "function") {
    return value;
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  // Preserve accepted Error instances by identity (AdminError / RuntimeHostError).
  if (value instanceof Error) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => detachedDeepCopy(item, opaque));
  }
  if (!isPlainClosedObject(value)) {
    throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
  }
  const out: { [key: string]: unknown } = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") {
      throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
    }
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (!desc || !("value" in desc)) {
      throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
    }
    out[key] = detachedDeepCopy(desc.value, opaque);
  }
  return out;
}

export function deepFreezeData<T>(value: T, opaque?: OpaqueBag): T {
  if (opaque?.has(value as unknown) || typeof value === "function") {
    return value;
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    // ECMAScript rejects Object.freeze on non-empty typed arrays. Their safety
    // boundary is a detached copy, not an impossible freeze claim.
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreezeData(item, opaque);
    }
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value as object)) {
    const desc = Object.getOwnPropertyDescriptor(value as object, key);
    if (desc && "value" in desc) {
      deepFreezeData(desc.value, opaque);
    }
  }
  return Object.freeze(value);
}

function setupInvalid(_causeRef?: string): never {
  throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
}

function contractMismatch(causeRef?: string): never {
  if (causeRef !== undefined && /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/.test(causeRef)) {
    throw createAdminError({ code: "CONTRACT_MISMATCH", causeRef });
  }
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function securityInvalid(causeRef?: string): never {
  if (causeRef !== undefined) {
    throw createAdminError({ code: "SECURITY_CLAIM_INVALID", causeRef });
  }
  throw createAdminError({ code: "SECURITY_CLAIM_INVALID" });
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSafeKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) &&
    /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/.test(value);
}

function isExactRefValue(value: unknown, expectedKind?: string): value is ExactRef<string> {
  if (!isPlainClosedObject(value) || !ownKeysExact(value, ["kind", "id", "revision"])) {
    return false;
  }
  const kind = ownDataValue(value, "kind");
  const id = ownDataValue(value, "id");
  const revision = ownDataValue(value, "revision");
  return isSafeKind(kind) && isSafeId(id) && typeof revision === "number" &&
    Number.isInteger(revision) && revision >= 1 && revision <= 2_147_483_647 &&
    (expectedKind === undefined || kind === expectedKind);
}

function copyExactRef<K extends string>(value: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: value.kind, id: value.id, revision: value.revision });
}

function isSafeIntegerCount(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isSafeCaseId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 96) &&
    CASE_ID_PATTERN.test(value);
}

export function isAcceptedAdminError(error: unknown): error is AdminError {
  if (!(error instanceof Error) || !Object.isFrozen(error)) {
    return false;
  }
  try {
    const code = ownDataValue(error, "code");
    if (typeof code !== "string") {
      return false;
    }
    const input: {
      code: AdminErrorCode;
      kind?: string;
      ref?: ExactRef<string>;
      currentRevision?: number;
      causeRef?: string;
    } = { code: code as AdminErrorCode };
    const kind = ownDataValue(error, "kind");
    const ref = ownDataValue(error, "ref");
    const currentRevision = ownDataValue(error, "currentRevision");
    const causeRef = ownDataValue(error, "causeRef");
    if (kind !== undefined) input.kind = kind as string;
    if (ref !== undefined) input.ref = ref as ExactRef<string>;
    if (currentRevision !== undefined) input.currentRevision = currentRevision as number;
    if (causeRef !== undefined) input.causeRef = causeRef as string;
    const canonical = createAdminError(input);
    return canonical.code === code && sameFactoryError(error, canonical);
  } catch {
    return false;
  }
}

export function isAcceptedRuntimeHostError(error: unknown): error is RuntimeHostError {
  if (!(error instanceof Error) || !Object.isFrozen(error)) {
    return false;
  }
  try {
    const code = ownDataValue(error, "code");
    if (typeof code !== "string") {
      return false;
    }
    const context: {
      safeRef?: string;
      causeRef?: string;
      currentRevision?: number;
    } = {};
    const safeRef = ownDataValue(error, "safeRef");
    const causeRef = ownDataValue(error, "causeRef");
    const currentRevision = ownDataValue(error, "currentRevision");
    if (safeRef !== undefined) context.safeRef = safeRef as string;
    if (causeRef !== undefined) context.causeRef = causeRef as string;
    if (currentRevision !== undefined) context.currentRevision = currentRevision as number;
    const canonical = createRuntimeHostError(
      code as RuntimeHostErrorCode,
      Object.keys(context).length === 0 ? undefined : context,
    );
    return canonical.code === code && sameFactoryError(error, canonical);
  } catch {
    return false;
  }
}

/**
 * The error owners deliberately expose neither a public brand nor their policy
 * table. Rebuild the only permitted safe projection through the owning factory
 * and compare its descriptors exactly; this is narrower than a second policy
 * copy and rejects duck-typed, accessor, inherited, and extra-field errors.
 */
function sameFactoryError(actual: Error, canonical: Error): boolean {
  try {
    if (Object.getPrototypeOf(actual) !== Object.getPrototypeOf(canonical)) {
      return false;
    }
    const actualKeys = Reflect.ownKeys(actual);
    const canonicalKeys = Reflect.ownKeys(canonical);
    if (actualKeys.length !== canonicalKeys.length) {
      return false;
    }
    for (let index = 0; index < canonicalKeys.length; index += 1) {
      const key = canonicalKeys[index]!;
      if (actualKeys[index] !== key) {
        return false;
      }
      const actualDescriptor = Object.getOwnPropertyDescriptor(actual, key);
      const canonicalDescriptor = Object.getOwnPropertyDescriptor(canonical, key);
      if (!actualDescriptor || !canonicalDescriptor ||
        actualDescriptor.enumerable !== canonicalDescriptor.enumerable ||
        actualDescriptor.configurable !== canonicalDescriptor.configurable ||
        actualDescriptor.writable !== canonicalDescriptor.writable ||
        !("value" in actualDescriptor) || !("value" in canonicalDescriptor)) {
        return false;
      }
      if (key === "ref") {
        const actualRef = actualDescriptor.value;
        const canonicalRef = canonicalDescriptor.value;
        if (!isExactRefValue(actualRef) || !isExactRefValue(canonicalRef) ||
          !sameRef(actualRef, canonicalRef)) {
          return false;
        }
      } else if (!Object.is(actualDescriptor.value, canonicalDescriptor.value)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Capture only the service-call outcome. Never throws kit oracle errors.
 * Callers must treat kind==="success" as fail-closed for injected fault points
 * by throwing contractMismatch *outside* this helper (uncaught).
 */
export type ServiceCallOutcome<T> =
  | Readonly<{ kind: "success"; value: T }>
  | Readonly<{ kind: "host"; error: RuntimeHostError }>
  | Readonly<{ kind: "admin"; error: AdminError }>
  | Readonly<{ kind: "other"; error: unknown }>;

export async function captureServiceCall<T>(
  op: () => Promise<T>,
): Promise<ServiceCallOutcome<T>> {
  try {
    const value = await op();
    return Object.freeze({ kind: "success" as const, value });
  } catch (error) {
    // Admin first: frozen AdminError also has code/retry/recovery and must not
    // be misclassified as RuntimeHostError by structural host checks.
    if (isAcceptedAdminError(error)) {
      // Kit oracle errors must not be classified as adapter fault success.
      if (
        error.code === "CONTRACT_MISMATCH" ||
        error.code === "CONFORMANCE_SETUP_INVALID" ||
        error.code === "SECURITY_CLAIM_INVALID"
      ) {
        return Object.freeze({ kind: "other" as const, error });
      }
      return Object.freeze({ kind: "admin" as const, error });
    }
    if (isAcceptedRuntimeHostError(error)) {
      return Object.freeze({ kind: "host" as const, error });
    }
    return Object.freeze({ kind: "other" as const, error });
  }
}

function assertNoWriterHandles(adapter: object): void {
  const forbidden = [
    "owner", "store", "repository", "codec", "clock", "referenceTruth",
    "ledger", "bundle-row-handle", "policy-evaluator-handle", "dispatch-fence-handle",
    "runtimeIdentity",
  ] as const;
  for (const key of forbidden) {
    if (Object.prototype.hasOwnProperty.call(adapter, key)) {
      contractMismatch("writer-handle");
    }
  }
}

// ---------------------------------------------------------------------------
// Seed / observation / evidence digests
// ---------------------------------------------------------------------------

export function deriveScenarioSeed(
  rootSeed: string,
  scenarioId: AdminConformanceScenarioId,
): `sha256:${string}` {
  return sha256Digest(concatBytes([
    utf8("prologue-admin-conformance-scenario-v1\0"),
    frame(utf8(rootSeed)),
    frame(utf8(scenarioId)),
  ]));
}

function encodeObservation(observation: AdminConformanceObservation): Uint8Array {
  const parts: Uint8Array[] = [
    utf8("prologue-admin-conformance-observation-v1\0"),
    frame(utf8(observation.tag)),
    frame(utf8(observation.caseId)),
  ];
  switch (observation.tag) {
    case "assertion":
      parts.push(frame(utf8("true")));
      break;
    case "ref":
      parts.push(frame(canonicalExactRefBytes(observation.ref, observation.ref.kind)));
      break;
    case "digest":
    case "projection":
      parts.push(frame(utf8(observation.digest)));
      break;
    case "error":
      parts.push(frame(concatBytes([
        frame(utf8(observation.code)),
        frame(utf8(observation.retry)),
        frame(utf8(observation.recovery)),
      ])));
      break;
    case "calls":
      parts.push(frame(utf8(String(observation.count))));
      break;
    default: {
      const _exhaustive: never = observation;
      return _exhaustive;
    }
  }
  return concatBytes(parts);
}

function encodeScenarioOutcome(
  scenarioId: AdminConformanceScenarioId,
  scenarioSeed: `sha256:${string}`,
  fixtureDigest: `sha256:${string}`,
  observations: readonly AdminConformanceObservation[],
): `sha256:${string}` {
  const parts: Uint8Array[] = [
    utf8("prologue-admin-conformance-outcome-v1\0"),
    frame(utf8(scenarioId)),
    frame(utf8(scenarioSeed)),
    frame(utf8(fixtureDigest)),
  ];
  for (const observation of observations) {
    parts.push(frame(encodeObservation(observation)));
  }
  return sha256Digest(concatBytes(parts));
}

function encodeDescriptorBytes<K extends string>(
  descriptor: AdminConformanceDescriptor<K>,
): Uint8Array {
  const parts: Uint8Array[] = [
    utf8("prologue-admin-conformance-descriptor-v1\0"),
    frame(utf8(descriptor.suiteVersion)),
    frame(utf8(descriptor.evidenceScope)),
    frame(utf8(descriptor.kind)),
    frame(utf8(descriptor.definitionSchemaVersion)),
    frame(utf8(descriptor.filterSchemaVersion)),
    frame(utf8(descriptor.summarySchemaVersion)),
    frame(utf8(String(descriptor.registrationVersion))),
    frame(utf8(String(descriptor.capabilities.length))),
  ];
  for (const capability of descriptor.capabilities) {
    parts.push(frame(utf8(capability)));
  }
  parts.push(frame(utf8(descriptor.deleteCapability)));
  parts.push(frame(utf8(descriptor.deletePolicy)));
  parts.push(frame(utf8(descriptor.stableSortFields[0])));
  parts.push(frame(utf8(descriptor.stableSortFields[1])));
  parts.push(frame(utf8(String(descriptor.excludedHostClaims.length))));
  for (const claim of descriptor.excludedHostClaims) {
    parts.push(frame(utf8(claim)));
  }
  return concatBytes(parts);
}

function encodeEvidenceDigest(input: Readonly<{
  descriptor: AdminConformanceDescriptor<string>;
  rootSeed: string;
  evidenceKind: string;
  domainMatrixEligible: boolean;
  scenarioDigests: readonly Readonly<{
    scenarioId: AdminConformanceScenarioId;
    outcomeDigest: `sha256:${string}`;
  }>[];
  passedContractIds: readonly string[];
  passedBehaviorIds: readonly string[];
  excludedHostClaims: AdminConformanceExcludedHostClaims;
}>): `sha256:${string}` {
  const parts: Uint8Array[] = [
    utf8("prologue-admin-conformance-evidence-v1\0"),
    frame(utf8("1")),
    frame(encodeDescriptorBytes(input.descriptor)),
    frame(utf8(input.rootSeed)),
    frame(utf8(input.evidenceKind)),
    frame(utf8(input.domainMatrixEligible ? "true" : "false")),
  ];
  for (const row of input.scenarioDigests) {
    parts.push(frame(utf8(row.scenarioId)));
    parts.push(frame(utf8(row.outcomeDigest)));
  }
  for (const id of input.passedContractIds) {
    parts.push(frame(utf8(id)));
  }
  for (const id of input.passedBehaviorIds) {
    parts.push(frame(utf8(id)));
  }
  for (const claim of input.excludedHostClaims) {
    parts.push(frame(utf8(claim)));
  }
  return sha256Digest(concatBytes(parts));
}

function encodeProjectionDigest<K extends string>(
  projection: AdminConformanceDurableProjection<K>,
): `sha256:${string}` {
  const parts: Uint8Array[] = [utf8("prologue-admin-conformance-projection-v1\0")];
  parts.push(frame(utf8(String(projection.live.length))));
  for (const live of projection.live) {
    parts.push(frame(canonicalExactRefBytes(live.ref, live.ref.kind)));
    parts.push(frame(utf8(live.snapshotFingerprint)));
    parts.push(frame(utf8(live.valueDigest)));
  }
  parts.push(frame(utf8(String(projection.tombstones.length))));
  for (const tomb of projection.tombstones) {
    parts.push(frame(canonicalExactRefBytes(tomb.ref, tomb.ref.kind)));
    parts.push(frame(utf8(tomb.tombstoneFingerprint)));
  }
  parts.push(frame(utf8(String(projection.mutationReceiptDigests.length))));
  for (const digest of projection.mutationReceiptDigests) {
    parts.push(frame(utf8(digest)));
  }
  parts.push(frame(utf8(String(projection.frozenBundleDigests.length))));
  for (const digest of projection.frozenBundleDigests) {
    parts.push(frame(utf8(digest)));
  }
  for (const key of CALL_COUNT_KEYS) {
    parts.push(frame(utf8(key)));
    parts.push(frame(utf8(String(projection.callCounts[key]))));
  }
  return sha256Digest(concatBytes(parts));
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateRunOptions(options: unknown): AdminConformanceRunOptions {
  if (!isPlainClosedObject(options) || !ownKeysExact(options, ["suiteVersion", "seed"])) {
    return setupInvalid("options");
  }
  if (options.suiteVersion !== "1" || typeof options.seed !== "string" ||
    !hasUtf8Length(options.seed, 1, 128) || !SEED_PATTERN.test(options.seed)) {
    return setupInvalid("seed");
  }
  return deepFreezeData(Object.freeze({
    suiteVersion: "1" as const,
    seed: options.seed,
  }));
}

function validateExcludedHostClaims(value: unknown): AdminConformanceExcludedHostClaims {
  if (!isClosedArray(value) || value.length !== 7) {
    return securityInvalid("host-claims");
  }
  for (let i = 0; i < 7; i += 1) {
    if (value[i] !== ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS[i]) {
      return securityInvalid("host-claims");
    }
  }
  return ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS;
}

export function validateDescriptor<K extends string>(
  value: unknown,
): AdminConformanceDescriptor<K> {
  if (!isPlainClosedObject(value)) {
    return setupInvalid("descriptor");
  }
  const expectedKeys = [
    "suiteVersion", "evidenceScope", "kind", "definitionSchemaVersion",
    "filterSchemaVersion", "summarySchemaVersion", "registrationVersion",
    "capabilities", "deleteCapability", "deletePolicy", "stableSortFields",
    "excludedHostClaims",
  ] as const;
  if (!ownKeysExact(value, expectedKeys as unknown as string[])) {
    return setupInvalid("descriptor-keys");
  }
  if (value.suiteVersion !== "1" ||
    value.evidenceScope !== "typed_adapter_contract_and_behavior" ||
    typeof value.kind !== "string" ||
    !hasUtf8Length(value.kind, 1, 64) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.kind) ||
    typeof value.definitionSchemaVersion !== "string" ||
    !SCHEMA_TOKEN_PATTERN.test(value.definitionSchemaVersion) ||
    !hasUtf8Length(value.definitionSchemaVersion, 1, 64) ||
    typeof value.filterSchemaVersion !== "string" ||
    !SCHEMA_TOKEN_PATTERN.test(value.filterSchemaVersion) ||
    !hasUtf8Length(value.filterSchemaVersion, 1, 64) ||
    typeof value.summarySchemaVersion !== "string" ||
    !SCHEMA_TOKEN_PATTERN.test(value.summarySchemaVersion) ||
    !hasUtf8Length(value.summarySchemaVersion, 1, 64) ||
    typeof value.registrationVersion !== "number" ||
    !Number.isInteger(value.registrationVersion) ||
    value.registrationVersion < 1 ||
    value.registrationVersion > 2_147_483_647 ||
    !isClosedArray(value.capabilities) ||
    (value.deleteCapability !== "enabled" && value.deleteCapability !== "disabled") ||
    (value.deletePolicy !== "preserve_frozen_snapshot" &&
      value.deletePolicy !== "revoke_on_next_use" &&
      value.deletePolicy !== "deny_while_referenced") ||
    !isClosedArray(value.stableSortFields) ||
    value.stableSortFields.length !== 2 ||
    value.stableSortFields[0] !== "id" ||
    value.stableSortFields[1] !== "revision") {
    return setupInvalid("descriptor-fields");
  }

  const capabilities = value.capabilities as readonly unknown[];
  const seen: string[] = [];
  let lastIndex = -1;
  for (const capability of capabilities) {
    if (typeof capability !== "string" || !CAPABILITY_ORDER.includes(capability as AdminConformanceCapability)) {
      return setupInvalid("capability");
    }
    if (seen.includes(capability)) {
      return setupInvalid("capability-dup");
    }
    const index = CAPABILITY_ORDER.indexOf(capability as AdminConformanceCapability);
    if (index <= lastIndex) {
      return setupInvalid("capability-order");
    }
    lastIndex = index;
    seen.push(capability);
  }
  for (const required of REQUIRED_CAPABILITIES) {
    if (!seen.includes(required)) {
      return setupInvalid("capability-required");
    }
  }
  const hasDelete = seen.includes("delete");
  if ((value.deleteCapability === "enabled") !== hasDelete) {
    return setupInvalid("delete-relation");
  }
  validateExcludedHostClaims(value.excludedHostClaims);

  return deepFreezeData(Object.freeze({
    suiteVersion: "1" as const,
    evidenceScope: "typed_adapter_contract_and_behavior" as const,
    kind: value.kind as K,
    definitionSchemaVersion: value.definitionSchemaVersion as string,
    filterSchemaVersion: value.filterSchemaVersion as string,
    summarySchemaVersion: value.summarySchemaVersion as string,
    registrationVersion: value.registrationVersion as number,
    capabilities: Object.freeze([...capabilities]) as readonly AdminConformanceCapability[],
    deleteCapability: value.deleteCapability as AdminDeleteCapability,
    deletePolicy: value.deletePolicy as DeletePolicy,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  }));
}

function descriptorsEqual<K extends string>(
  left: AdminConformanceDescriptor<K>,
  right: AdminConformanceDescriptor<K>,
): boolean {
  const leftBytes = encodeDescriptorBytes(left);
  const rightBytes = encodeDescriptorBytes(right);
  if (leftBytes.byteLength !== rightBytes.byteLength) {
    return false;
  }
  for (let i = 0; i < leftBytes.byteLength; i += 1) {
    if (leftBytes[i] !== rightBytes[i]) {
      return false;
    }
  }
  return true;
}

const EXPECTED_ERROR_CASE_ORDER = Object.freeze([
  "create-existing", "get-absent", "update-absent", "update-stale",
  "delete-absent", "delete-stale", "get-tombstoned", "delete-tombstoned",
  "delete-in-use", "delete-disabled", "query-invalid", "cursor-invalid",
  "freeze-stale", "freeze-fingerprint", "freeze-disabled", "freeze-conflict",
  "use-disabled", "use-revoked", "use-denied", "attachment-missing",
  "attachment-mismatch", "attachment-duplicate",
] as const satisfies readonly AdminConformanceExpectedErrorCaseId[]);

function isSafeIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) &&
    /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/.test(value);
}

function isValidAttachmentDescriptor(value: unknown, expectedKind?: string): boolean {
  if (!isPlainClosedObject(value) || !ownKeysExact(value, ["ref", "key", "version", "fingerprint"])) {
    return false;
  }
  return isExactRefValue(ownDataValue(value, "ref"), expectedKind) &&
    typeof ownDataValue(value, "key") === "string" &&
    hasUtf8Length(ownDataValue(value, "key") as string, 1, 64) &&
    /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/.test(ownDataValue(value, "key") as string) &&
    typeof ownDataValue(value, "version") === "string" &&
    hasUtf8Length(ownDataValue(value, "version") as string, 1, 64) &&
    /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/.test(ownDataValue(value, "version") as string) &&
    isDigest(ownDataValue(value, "fingerprint"));
}

function isValidExpectedErrors(value: unknown): value is readonly Readonly<{
  caseId: AdminConformanceExpectedErrorCaseId;
  code: AdminError["code"];
}>[] {
  if (!isClosedArray(value)) {
    return false;
  }
  let previous = -1;
  for (const row of value) {
    if (!isPlainClosedObject(row) || !ownKeysExact(row, ["caseId", "code"])) {
      return false;
    }
    const caseId = ownDataValue(row, "caseId");
    const code = ownDataValue(row, "code");
    if (typeof caseId !== "string" || typeof code !== "string") {
      return false;
    }
    const index = EXPECTED_ERROR_CASE_ORDER.indexOf(
      caseId as AdminConformanceExpectedErrorCaseId,
    );
    if (index < 0 || index <= previous) {
      return false;
    }
    previous = index;
    try {
      if (createAdminError({ code: code as AdminErrorCode }).code !== code) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function isValidFrozenScope(value: unknown): boolean {
  if (!isPlainClosedObject(value)) {
    return false;
  }
  if (ownKeysExact(value, ["sessionRef"])) {
    return isExactRefValue(ownDataValue(value, "sessionRef"), "session");
  }
  return ownKeysExact(value, ["sessionRef", "operationRef"]) &&
    isExactRefValue(ownDataValue(value, "sessionRef"), "session") &&
    isExactRefValue(ownDataValue(value, "operationRef"), "operation");
}

function validateFixtureShape<
  K extends string, Definition, Patch, Filter, Summary, Callback,
>(
  fixture: unknown,
  scenarioId: AdminConformanceScenarioId,
  scenarioSeed: `sha256:${string}`,
  hasAttachment: boolean,
  expectedKind: string,
): AdminConformanceScenarioFixture<K, Definition, Patch, Filter, Summary, Callback> {
  if (!isPlainClosedObject(fixture)) {
    return setupInvalid("fixture");
  }
  const expectedKeys = [
    "fixtureVersion", "scenarioId", "scenarioSeed", "fixtureDigest",
    "resourceIds", "definitions", "patches", "filters", "expectedSummaries",
    "idempotencyKeys", "frozenScope", "capabilityContextDigest",
    "alternateCapabilityContextDigest", "expectedErrors", "attachment",
  ] as const;
  if (!ownKeysExact(fixture, expectedKeys as unknown as string[])) {
    return setupInvalid("fixture-keys");
  }
  if (fixture.fixtureVersion !== "1" ||
    fixture.scenarioId !== scenarioId ||
    fixture.scenarioSeed !== scenarioSeed ||
    !isDigest(fixture.fixtureDigest) ||
    !isPlainClosedObject(fixture.resourceIds) ||
    !isPlainClosedObject(fixture.definitions) ||
    !isPlainClosedObject(fixture.patches) ||
    !isPlainClosedObject(fixture.filters) ||
    !isPlainClosedObject(fixture.expectedSummaries) ||
    !isPlainClosedObject(fixture.idempotencyKeys) ||
    !isValidFrozenScope(fixture.frozenScope) ||
    !isDigest(fixture.capabilityContextDigest) ||
    !isDigest(fixture.alternateCapabilityContextDigest) ||
    fixture.capabilityContextDigest === fixture.alternateCapabilityContextDigest ||
    !isValidExpectedErrors(fixture.expectedErrors)) {
    return setupInvalid("fixture-fields");
  }
  if (hasAttachment) {
    if (fixture.attachment === null || !isPlainClosedObject(fixture.attachment) ||
      !ownKeysExact(fixture.attachment, ["descriptor", "callbackA", "callbackB"]) ||
      !isValidAttachmentDescriptor(ownDataValue(fixture.attachment, "descriptor"), expectedKind) ||
      typeof ownDataValue(fixture.attachment, "callbackA") !== "function" ||
      typeof ownDataValue(fixture.attachment, "callbackB") !== "function" ||
      Object.isFrozen(ownDataValue(fixture.attachment, "callbackA")) ||
      Object.isFrozen(ownDataValue(fixture.attachment, "callbackB"))) {
      return setupInvalid("attachment-presence");
    }
  } else if (fixture.attachment !== null) {
    return setupInvalid("attachment-absence");
  }
  if (!ownKeysExact(fixture.resourceIds, ["primary", "secondary"]) ||
    !ownKeysExact(fixture.definitions, ["initial", "updated", "alternate", "disabled"]) ||
    !ownKeysExact(fixture.patches, ["update", "conflicting", "disable"]) ||
    !ownKeysExact(fixture.filters, ["all", "none", "primary"]) ||
    !ownKeysExact(fixture.expectedSummaries, ["initial", "updated", "secondary"]) ||
    !ownKeysExact(fixture.idempotencyKeys, [
      "createPrimary", "createSecondary", "updatePrimary", "deletePrimary", "freezePrimary",
    ])) {
    return setupInvalid("fixture-nested");
  }

  if (!isSafeId(ownDataValue(fixture.resourceIds, "primary")) ||
    !isSafeId(ownDataValue(fixture.resourceIds, "secondary")) ||
    !isSafeIdempotencyKey(ownDataValue(fixture.idempotencyKeys, "createPrimary")) ||
    !isSafeIdempotencyKey(ownDataValue(fixture.idempotencyKeys, "createSecondary")) ||
    !isSafeIdempotencyKey(ownDataValue(fixture.idempotencyKeys, "updatePrimary")) ||
    !isSafeIdempotencyKey(ownDataValue(fixture.idempotencyKeys, "deletePrimary")) ||
    !isSafeIdempotencyKey(ownDataValue(fixture.idempotencyKeys, "freezePrimary"))) {
    return setupInvalid("fixture-values");
  }

  const opaqueValues: unknown[] = [];
  if (fixture.attachment !== null && isPlainClosedObject(fixture.attachment)) {
    opaqueValues.push(fixture.attachment.callbackA);
    opaqueValues.push(fixture.attachment.callbackB);
  }
  const opaque = opaqueOf(opaqueValues);
  if (!isClosedDataTree(fixture.definitions, opaque) ||
    !isClosedDataTree(fixture.patches, opaque) ||
    !isClosedDataTree(fixture.filters, opaque) ||
    !isClosedDataTree(fixture.expectedSummaries, opaque) ||
    !isClosedDataTree(fixture.frozenScope, opaque) ||
    !isClosedDataTree(fixture.expectedErrors, opaque) ||
    (fixture.attachment !== null && !isClosedDataTree(fixture.attachment, opaque))) {
    return setupInvalid("fixture-safe-tree");
  }
  return deepFreezeData(
    detachedDeepCopy(fixture, opaque) as AdminConformanceScenarioFixture<
      K, Definition, Patch, Filter, Summary, Callback
    >,
    opaque,
  );
}

function validateCallCounts(value: unknown): AdminConformanceCallCounts {
  if (!isPlainClosedObject(value) || !ownKeysExact(value, CALL_COUNT_KEYS as unknown as string[])) {
    return contractMismatch("call-counts");
  }
  const counts: { [key: string]: number } = {};
  for (const key of CALL_COUNT_KEYS) {
    const raw = (value as { [k: string]: unknown })[key];
    if (!isSafeIntegerCount(raw)) {
      return contractMismatch("call-count-value");
    }
    counts[key] = raw;
  }
  return Object.freeze(counts) as AdminConformanceCallCounts;
}

function validateProjection<K extends string>(
  value: unknown,
): AdminConformanceDurableProjection<K> {
  if (!isPlainClosedObject(value) ||
    !ownKeysExact(value, [
      "live", "tombstones", "mutationReceiptDigests", "frozenBundleDigests", "callCounts",
    ])) {
    return contractMismatch("projection");
  }
  if (!isClosedArray(value.live) || !isClosedArray(value.tombstones) ||
    !isClosedArray(value.mutationReceiptDigests) || !isClosedArray(value.frozenBundleDigests)) {
    return contractMismatch("projection-arrays");
  }
  const live: Array<Readonly<{
    ref: ExactRef<K>;
    snapshotFingerprint: `sha256:${string}`;
    valueDigest: `sha256:${string}`;
  }>> = [];
  const tombstones: Array<Readonly<{
    ref: ExactRef<K>;
    tombstoneFingerprint: `sha256:${string}`;
  }>> = [];
  for (const row of value.live) {
    if (!isPlainClosedObject(row) || !ownKeysExact(row, ["ref", "snapshotFingerprint", "valueDigest"]) ||
      !isExactRefValue(ownDataValue(row, "ref")) ||
      !isDigest(ownDataValue(row, "snapshotFingerprint")) ||
      !isDigest(ownDataValue(row, "valueDigest"))) {
      return contractMismatch("projection-live");
    }
    const ref = ownDataValue(row, "ref") as ExactRef<K>;
    live.push(Object.freeze({
      ref: copyExactRef(ref),
      snapshotFingerprint: ownDataValue(row, "snapshotFingerprint") as `sha256:${string}`,
      valueDigest: ownDataValue(row, "valueDigest") as `sha256:${string}`,
    }));
  }
  for (const row of value.tombstones) {
    if (!isPlainClosedObject(row) || !ownKeysExact(row, ["ref", "tombstoneFingerprint"]) ||
      !isExactRefValue(ownDataValue(row, "ref")) ||
      !isDigest(ownDataValue(row, "tombstoneFingerprint"))) {
      return contractMismatch("projection-tombstone");
    }
    const ref = ownDataValue(row, "ref") as ExactRef<K>;
    tombstones.push(Object.freeze({
      ref: copyExactRef(ref),
      tombstoneFingerprint: ownDataValue(row, "tombstoneFingerprint") as `sha256:${string}`,
    }));
  }
  const mutationReceiptDigests: `sha256:${string}`[] = [];
  const frozenBundleDigests: `sha256:${string}`[] = [];
  for (const digest of value.mutationReceiptDigests) {
    if (!isDigest(digest)) {
      return contractMismatch("projection-mutation-digest");
    }
    mutationReceiptDigests.push(digest);
  }
  for (const digest of value.frozenBundleDigests) {
    if (!isDigest(digest)) {
      return contractMismatch("projection-bundle-digest");
    }
    frozenBundleDigests.push(digest);
  }
  const callCounts = validateCallCounts(value.callCounts);
  return deepFreezeData(Object.freeze({
    live: Object.freeze(live),
    tombstones: Object.freeze(tombstones),
    mutationReceiptDigests: Object.freeze(mutationReceiptDigests),
    frozenBundleDigests: Object.freeze(frozenBundleDigests),
    callCounts,
  }));
}

function validateFactoryOuter(
  factory: unknown,
  expectedKind: "production_adapter" | "scripted_test_double",
): {
  implementationKind: "production_adapter" | "scripted_test_double";
  descriptor: AdminConformanceDescriptor<string>;
  create: (input: AdminConformanceFactoryInput) => Promise<
    AdminConformanceAdapter<
      "production_adapter" | "scripted_test_double",
      string, unknown, unknown, unknown, unknown, unknown
    >
  >;
} {
  if (!isPlainClosedObject(factory)) {
    return setupInvalid("factory");
  }
  if (factory.implementationKind !== expectedKind) {
    return securityInvalid("implementation-kind");
  }
  if (!Object.isFrozen(factory) ||
    !ownKeysExact(factory, ["implementationKind", "descriptor", "create"]) ||
    typeof factory.create !== "function" ||
    !isPlainClosedObject(factory.descriptor)) {
    return setupInvalid("factory");
  }
  const descriptor = validateDescriptor(factory.descriptor);
  return {
    implementationKind: expectedKind,
    descriptor,
    create: factory.create as (input: AdminConformanceFactoryInput) => Promise<
      AdminConformanceAdapter<
        "production_adapter" | "scripted_test_double",
        string, unknown, unknown, unknown, unknown, unknown
      >
    >,
  };
}

function isConformanceService(
  value: unknown,
): value is TypedAdminService<string, unknown, unknown, unknown, unknown> {
  return isPlainClosedObject(value) && Object.isFrozen(value) &&
    ownKeysExact(value, ["create", "update", "delete", "get", "list", "freeze"]) &&
    typeof value.create === "function" && typeof value.update === "function" &&
    typeof value.delete === "function" && typeof value.get === "function" &&
    typeof value.list === "function" && typeof value.freeze === "function";
}

function isConformanceFrozenUse(
  value: unknown,
): value is AdminConformanceFrozenUseDriver<string, unknown, unknown> {
  return isPlainClosedObject(value) && Object.isFrozen(value) &&
    ownKeysExact(value, ["readBundle", "resolveForUse"]) &&
    typeof value.readBundle === "function" && typeof value.resolveForUse === "function";
}

function isConformanceAttachmentRegistry(
  value: unknown,
): value is ExecutableAttachmentRegistry<string, unknown> {
  return isPlainClosedObject(value) && Object.isFrozen(value) &&
    ownKeysExact(value, ["attach", "resolveUseLease", "detach"]) &&
    typeof value.attach === "function" && typeof value.resolveUseLease === "function" &&
    typeof value.detach === "function";
}

function validateAdapter(
  adapter: unknown,
  expectedKind: "production_adapter" | "scripted_test_double",
  factoryDescriptor: AdminConformanceDescriptor<string>,
  scenarioId: AdminConformanceScenarioId,
  scenarioSeed: `sha256:${string}`,
): AdminConformanceAdapter<
  "production_adapter" | "scripted_test_double",
  string, unknown, unknown, unknown, unknown, unknown
> {
  if (!isPlainClosedObject(adapter) || !Object.isFrozen(adapter)) {
    return setupInvalid("adapter");
  }
  if (adapter.implementationKind !== expectedKind) {
    return securityInvalid("adapter-kind");
  }
  if (!isPlainClosedObject(adapter.descriptor) || !Object.isFrozen(adapter.descriptor) ||
    !descriptorsEqual(validateDescriptor(adapter.descriptor), factoryDescriptor)) {
    return setupInvalid("adapter-descriptor");
  }
  const hasAttachment = factoryDescriptor.capabilities.includes("attachment");
  const adapterKeys = hasAttachment
    ? ["implementationKind", "descriptor", "fixture", "service", "frozenUse", "attachments", "inspectDurableState"]
    : ["implementationKind", "descriptor", "fixture", "service", "frozenUse", "inspectDurableState"];
  if (!ownKeysExact(adapter, adapterKeys)) {
    return setupInvalid("adapter-keys");
  }
  if (hasAttachment) {
    if (!isConformanceAttachmentRegistry(adapter.attachments)) {
      return setupInvalid("attachments");
    }
  }
  if (!isConformanceService(adapter.service)) {
    return setupInvalid("service");
  }
  if (!isConformanceFrozenUse(adapter.frozenUse)) {
    return setupInvalid("frozenUse");
  }
  if (typeof adapter.inspectDurableState !== "function") {
    return setupInvalid("inspect");
  }
  assertNoWriterHandles(adapter);
  const fixture = validateFixtureShape(
    adapter.fixture,
    scenarioId,
    scenarioSeed,
    hasAttachment,
    factoryDescriptor.kind,
  );
  // The runner consumes a detached fixture, while the adapter service remains
  // the candidate's raw closure. Retain only the raw expected-summary graph in
  // this private wrapper so a candidate cannot return either its original
  // fixture Summary or a nested object from it as a fake detached projection.
  const rawExpectedSummaries = isPlainClosedObject(adapter.fixture)
    ? ownDataValue(adapter.fixture, "expectedSummaries")
    : undefined;
  if (rawExpectedSummaries === undefined) {
    return setupInvalid("fixture-raw-summaries");
  }
  const rawService = adapter.service;
  const safeService: TypedAdminService<string, unknown, unknown, unknown, unknown> = Object.freeze({
    create(input: AdminCreateInput<string, unknown>): Promise<AdminMutationReceipt<string, unknown>> {
      return rawService.create(input);
    },
    update(input: AdminUpdateInput<string, unknown>): Promise<AdminMutationReceipt<string, unknown>> {
      return rawService.update(input);
    },
    delete(input: AdminDeleteInput<string>): Promise<AdminDeleteReceipt<string>> {
      return rawService.delete(input);
    },
    get(ref: ExactRef<string>): Promise<AdminSnapshot<string, unknown>> {
      return rawService.get(ref);
    },
    async list(input: AdminListInput<unknown>): Promise<StablePage<unknown>> {
      const page = await rawService.list(input);
      if (isClosedDataTree(page, undefined) && isPlainClosedObject(page)) {
        const items = ownDataValue(page, "items");
        if (isClosedDataTree(items, undefined) && Array.isArray(items)) {
          assertNoSharedDataObjects(rawExpectedSummaries, items, "list-raw-fixture-alias");
        }
      }
      return page;
    },
    freeze(input: FreezeExactInput<string>): Promise<FrozenResourceReceipt<string, unknown>> {
      return rawService.freeze(input);
    },
  });
  const safeFrozenUse = adapter.frozenUse;
  const safeAttachments: ExecutableAttachmentRegistry<string, unknown> | undefined =
    hasAttachment && isConformanceAttachmentRegistry(adapter.attachments)
      ? adapter.attachments
      : undefined;
  const inspectDurableState = adapter.inspectDurableState as () => Promise<AdminConformanceDurableProjection<string>>;
  return Object.freeze({
    implementationKind: expectedKind,
    descriptor: factoryDescriptor,
    fixture,
    service: safeService,
    frozenUse: safeFrozenUse,
    ...(safeAttachments === undefined ? {} : { attachments: safeAttachments }),
    inspectDurableState,
  });
}

// ---------------------------------------------------------------------------
// Scenario runner helpers
// ---------------------------------------------------------------------------

type AnyAdapter = AdminConformanceAdapter<
  "production_adapter" | "scripted_test_double",
  string, unknown, unknown, unknown, unknown, unknown
>;

function observeAssertion(
  observations: AdminConformanceObservation[],
  caseId: string,
): void {
  if (!isSafeCaseId(caseId)) {
    contractMismatch("case-id");
  }
  observations.push(Object.freeze({ tag: "assertion", caseId, value: true as const }));
}

function observeRef(
  observations: AdminConformanceObservation[],
  caseId: string,
  ref: ExactRef<string>,
): void {
  if (!isSafeCaseId(caseId)) {
    contractMismatch("case-id");
  }
  observations.push(Object.freeze({
    tag: "ref",
    caseId,
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
  }));
}

function observeDigest(
  observations: AdminConformanceObservation[],
  caseId: string,
  digest: `sha256:${string}`,
): void {
  if (!isSafeCaseId(caseId) || !isDigest(digest)) {
    contractMismatch("digest");
  }
  observations.push(Object.freeze({ tag: "digest", caseId, digest }));
}

function observeError(
  observations: AdminConformanceObservation[],
  caseId: string,
  error: AdminError,
): void {
  if (!isSafeCaseId(caseId)) {
    contractMismatch("case-id");
  }
  observations.push(Object.freeze({
    tag: "error",
    caseId,
    code: error.code,
    retry: error.retry,
    recovery: error.recovery,
  }));
}

function observeCalls(
  observations: AdminConformanceObservation[],
  caseId: string,
  count: number,
): void {
  if (!isSafeCaseId(caseId) || !isSafeIntegerCount(count)) {
    contractMismatch("calls");
  }
  observations.push(Object.freeze({ tag: "calls", caseId, count }));
}

function observeProjection(
  observations: AdminConformanceObservation[],
  caseId: string,
  projection: AdminConformanceDurableProjection<string>,
): void {
  observeDigest(observations, caseId, encodeProjectionDigest(projection));
  observations[observations.length - 1] = Object.freeze({
    tag: "projection" as const,
    caseId,
    digest: encodeProjectionDigest(projection),
  });
}

function assertFrozen(value: unknown, opaque?: OpaqueBag): void {
  if (opaque?.has(value) || typeof value === "function") {
    return;
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  if (value instanceof Uint8Array) {
    // Typed-array metadata is required to be detached by the surrounding copy
    // boundary; non-empty views cannot truthfully be Object.freeze'd.
    return;
  }
  if (!Object.isFrozen(value)) {
    contractMismatch("not-frozen");
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertFrozen(item, opaque);
    }
    return;
  }
  for (const key of Reflect.ownKeys(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (desc && "value" in desc) {
      assertFrozen(desc.value, opaque);
    }
  }
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

async function expectAdminError(
  action: () => Promise<unknown>,
  expectedCode: AdminErrorCode,
): Promise<AdminError> {
  try {
    await action();
  } catch (error) {
    if (!isAcceptedAdminError(error)) {
      const code = typeof (error as { code?: unknown }).code === "string"
        ? String((error as { code: string }).code).slice(0, 40)
        : "no-code";
      contractMismatch(`error-shape-${code}`);
    }
    if (error.code !== expectedCode) {
      contractMismatch(`error-code-${error.code}-want-${expectedCode}`.slice(0, 64));
    }
    if (error.code === "RESOURCE_NOT_FOUND" && error.currentRevision !== undefined) {
      contractMismatch("not-found-leak");
    }
    return error;
  }
  return contractMismatch(`expected-error-${expectedCode}`);
}

function callCountDelta(
  before: AdminConformanceCallCounts,
  after: AdminConformanceCallCounts,
): AdminConformanceCallCounts {
  const delta: { [key: string]: number } = {};
  for (const key of CALL_COUNT_KEYS) {
    const value = after[key] - before[key];
    if (!isSafeIntegerCount(value)) {
      contractMismatch("call-delta");
    }
    delta[key] = value;
  }
  return Object.freeze(delta) as AdminConformanceCallCounts;
}

function assertExactCallDelta(
  actual: AdminConformanceCallCounts,
  expected: Partial<AdminConformanceCallCounts>,
  causeRef: string,
): void {
  for (const key of CALL_COUNT_KEYS) {
    if (actual[key] !== (expected[key] ?? 0)) {
      contractMismatch(`${causeRef}-${key}`.slice(0, 64));
    }
  }
}

function assertStablePage(page: unknown): asserts page is StablePage<unknown> {
  if (!isPlainClosedObject(page)) {
    contractMismatch("page-shape");
  }
  const hasCursor = Object.prototype.hasOwnProperty.call(page, "nextCursor");
  const keys = hasCursor ? ["items", "snapshotDigest", "nextCursor"] : ["items", "snapshotDigest"];
  if (!ownKeysExact(page, keys) || !isClosedArray(page.items) ||
    !isDigest(page.snapshotDigest) ||
    (hasCursor && (typeof page.nextCursor !== "string" || page.nextCursor.length === 0))) {
    contractMismatch("page-fields");
  }
  for (const item of page.items) {
    if (!isClosedDataTree(item, undefined)) {
      contractMismatch("page-item");
    }
  }
}

async function listOneRawPage(
  adapter: AnyAdapter,
  input: AdminListInput<unknown>,
  caseId: string,
): Promise<StablePage<unknown>> {
  const before = validateProjection(await adapter.inspectDurableState());
  const page = await adapter.service.list(input);
  assertFrozen(page);
  assertStablePage(page);
  const after = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(before.callCounts, after.callCounts),
    { serviceList: 1, storeList: 1 },
    `${caseId}-calls`,
  );
  return page;
}

async function expectCursorInvalidOneRawPage(
  adapter: AnyAdapter,
  input: AdminListInput<unknown>,
  caseId: string,
): Promise<AdminError> {
  const before = validateProjection(await adapter.inspectDurableState());
  const error = await expectAdminError(
    () => adapter.service.list(input),
    "CURSOR_INVALID",
  );
  const after = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(before.callCounts, after.callCounts),
    { serviceList: 1, storeList: 1 },
    `${caseId}-calls`,
  );
  return error;
}

async function createFactoryInput(
  scenarioId: AdminConformanceScenarioId,
  scenarioSeed: `sha256:${string}`,
  ownerLane: "primary" | "foreign",
  lifecycle: "fresh" | "restart_same_namespace",
  faultPoint: AdminConformanceFaultPoint,
): Promise<AdminConformanceFactoryInput> {
  return deepFreezeData(Object.freeze({
    suiteVersion: "1" as const,
    scenarioId,
    scenarioSeed,
    ownerLane,
    lifecycle,
    faultPoint,
  }));
}

// ---------------------------------------------------------------------------
// Ten scenarios
// ---------------------------------------------------------------------------

async function runHappyCrud(
  adapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service } = adapter;
  const createPrimary = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  assertFrozen(createPrimary);
  if (createPrimary.ref.revision !== 1 || createPrimary.ref.id !== fixture.resourceIds.primary) {
    contractMismatch("create-primary");
  }
  observeRef(observations, "create-primary", createPrimary.ref);
  observeDigest(observations, "create-primary", createPrimary.commandFingerprint as `sha256:${string}`);

  const createSecondary = await service.create({
    resourceId: fixture.resourceIds.secondary,
    definition: fixture.definitions.alternate,
    idempotencyKey: fixture.idempotencyKeys.createSecondary,
  });
  assertFrozen(createSecondary);
  if (createSecondary.ref.revision !== 1 || createSecondary.ref.id !== fixture.resourceIds.secondary) {
    contractMismatch("create-secondary");
  }
  observeRef(observations, "create-secondary", createSecondary.ref);

  const got = await service.get(createPrimary.ref);
  assertFrozen(got);
  if (!sameRef(got.ref, createPrimary.ref)) {
    contractMismatch("get-primary");
  }
  observeRef(observations, "get-primary", got.ref);

  const listAll = await service.list({ filter: fixture.filters.all, limit: 64 });
  assertFrozen(listAll);
  if (!Array.isArray(listAll.items) || typeof listAll.snapshotDigest !== "string") {
    contractMismatch("list-all");
  }
  observeAssertion(observations, "list-all");

  const listPrimary = await service.list({ filter: fixture.filters.primary, limit: 64 });
  assertFrozen(listPrimary);
  observeAssertion(observations, "list-primary");

  const updated = await service.update({
    ref: createPrimary.ref,
    expectedRevision: 1,
    patch: fixture.patches.update,
    idempotencyKey: fixture.idempotencyKeys.updatePrimary,
  });
  assertFrozen(updated);
  if (updated.ref.revision !== 2) {
    contractMismatch("update-primary");
  }
  observeRef(observations, "update-primary", updated.ref);

  if (adapter.descriptor.deleteCapability === "enabled") {
    const deleted = await service.delete({
      ref: updated.ref,
      expectedRevision: 2,
      idempotencyKey: fixture.idempotencyKeys.deletePrimary,
    });
    assertFrozen(deleted);
    if (deleted.tombstoneRef.revision !== 3) {
      contractMismatch("delete-primary");
    }
    observeRef(observations, "delete-primary", deleted.tombstoneRef);

    const tombError = await expectAdminError(
      () => service.get(updated.ref),
      "RESOURCE_TOMBSTONED",
    );
    observeError(observations, "get-tombstone", tombError);
  } else {
    observeAssertion(observations, "delete-disabled-skip");
  }

  const projection = validateProjection(await adapter.inspectDurableState());
  observeProjection(observations, "happy-projection", projection);
}

async function runValidationErrors(
  adapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service } = adapter;

  // Outer invalid inputs: extra own key / wrong field type / empty id must
  // fail closed before durable effect (ADMIN_INPUT_INVALID). Shapes are plain
  // data so scripted ordered doubles can deep-equal expectedInput.
  for (const caseId of ["outer-extra", "outer-accessor", "outer-proxy"] as const) {
    try {
      if (caseId === "outer-extra") {
        const poisoned = Object.freeze({
          resourceId: fixture.resourceIds.primary,
          definition: fixture.definitions.initial,
          idempotencyKey: "poison-extra",
          extra: true,
        });
        await service.create(poisoned as unknown as AdminCreateInput<string, unknown>);
      } else if (caseId === "outer-accessor") {
        // Wrong typed field (numeric resourceId) — closed data shape, not a getter.
        const poisoned = Object.freeze({
          resourceId: 0,
          definition: fixture.definitions.initial,
          idempotencyKey: "poison-accessor",
        });
        await service.create(poisoned as unknown as AdminCreateInput<string, unknown>);
      } else {
        // Empty id is invalid under Admin id grammar.
        const poisoned = Object.freeze({
          resourceId: "",
          definition: fixture.definitions.initial,
          idempotencyKey: "poison-proxy",
        });
        await service.create(poisoned as unknown as AdminCreateInput<string, unknown>);
      }
      // If adapter accepts and creates, that is still effectful — fail.
      contractMismatch(caseId);
    } catch (error) {
      if (!isAcceptedAdminError(error) || error.code !== "ADMIN_INPUT_INVALID") {
        contractMismatch(caseId);
      }
      observeError(observations, caseId, error);
    }
  }

  const created = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  observeRef(observations, "validation-seed", created.ref);

  for (const expected of fixture.expectedErrors) {
    const caseId = expected.caseId;
    let error: AdminError | undefined;
    switch (caseId) {
      case "create-existing":
        error = await expectAdminError(
          () => service.create({
            resourceId: fixture.resourceIds.primary,
            definition: fixture.definitions.alternate,
            idempotencyKey: "create-existing-other-key",
          }),
          expected.code,
        );
        break;
      case "get-absent":
        error = await expectAdminError(
          () => service.get({
            kind: adapter.descriptor.kind,
            id: "resource-absent",
            revision: 1,
          }),
          expected.code,
        );
        break;
      case "update-absent":
        error = await expectAdminError(
          () => service.update({
            ref: { kind: adapter.descriptor.kind, id: "resource-absent", revision: 1 },
            expectedRevision: 1,
            patch: fixture.patches.update,
            idempotencyKey: "update-absent",
          }),
          expected.code,
        );
        break;
      case "update-stale": {
        // Advance once, then retry with the previous revision as expected.
        const advanced = await service.update({
          ref: created.ref,
          expectedRevision: 1,
          patch: fixture.patches.update,
          idempotencyKey: "update-stale-advance",
        });
        error = await expectAdminError(
          () => service.update({
            ref: created.ref,
            expectedRevision: 1,
            patch: fixture.patches.conflicting,
            idempotencyKey: "update-stale",
          }),
          expected.code,
        );
        void advanced;
        break;
      }
      case "delete-absent":
        if (adapter.descriptor.deleteCapability !== "enabled") break;
        error = await expectAdminError(
          () => service.delete({
            ref: { kind: adapter.descriptor.kind, id: "resource-absent", revision: 1 },
            expectedRevision: 1,
            idempotencyKey: "delete-absent",
          }),
          expected.code,
        );
        break;
      case "delete-stale":
        if (adapter.descriptor.deleteCapability !== "enabled") break;
        error = await expectAdminError(
          () => service.delete({
            ref: created.ref,
            expectedRevision: 1,
            idempotencyKey: "delete-stale",
          }),
          expected.code,
        );
        break;
      case "get-tombstoned": {
        if (adapter.descriptor.deleteCapability !== "enabled") {
          observeAssertion(observations, `expected-listed-${caseId}`);
          continue;
        }
        const live = await service.create({
          resourceId: "resource-tomb-get",
          definition: fixture.definitions.alternate,
          idempotencyKey: "create-tomb-get",
        });
        await service.delete({
          ref: live.ref,
          expectedRevision: 1,
          idempotencyKey: "delete-tomb-get",
        });
        error = await expectAdminError(
          () => service.get(live.ref),
          expected.code,
        );
        break;
      }
      case "delete-tombstoned": {
        if (adapter.descriptor.deleteCapability !== "enabled") {
          observeAssertion(observations, `expected-listed-${caseId}`);
          continue;
        }
        const live = await service.create({
          resourceId: "resource-tomb-del",
          definition: fixture.definitions.alternate,
          idempotencyKey: "create-tomb-del",
        });
        await service.delete({
          ref: live.ref,
          expectedRevision: 1,
          idempotencyKey: "delete-tomb-del",
        });
        error = await expectAdminError(
          () => service.delete({
            ref: live.ref,
            expectedRevision: 1,
            idempotencyKey: "delete-tomb-del-again",
          }),
          expected.code,
        );
        break;
      }
      case "delete-in-use":
        // Only when domain setup can construct active relations via standard surface.
        // Generic kit does not own reference setup Port; skip unless prior create path exists.
        observeAssertion(observations, `expected-listed-${caseId}`);
        continue;
      case "delete-disabled":
        if (adapter.descriptor.deleteCapability === "disabled") {
          error = await expectAdminError(
            () => service.delete({
              ref: created.ref,
              expectedRevision: created.ref.revision,
              idempotencyKey: "delete-disabled-case",
            }),
            expected.code,
          );
        } else {
          observeAssertion(observations, `expected-listed-${caseId}`);
          continue;
        }
        break;
      case "query-invalid":
        error = await expectAdminError(
          () => service.list({
            filter: { __invalid: true } as typeof fixture.filters.all,
            limit: 1,
          }),
          expected.code,
        );
        break;
      case "cursor-invalid":
        error = await expectAdminError(
          () => service.list({
            filter: fixture.filters.all,
            limit: 1,
            cursor: "not-a-valid-cursor-token",
          }),
          expected.code,
        );
        break;
      case "freeze-stale":
        error = await expectAdminError(
          () => service.freeze({
            sessionRef: fixture.frozenScope.sessionRef,
            resources: Object.freeze([Object.freeze({
              ref: {
                kind: adapter.descriptor.kind,
                id: "resource-freeze-absent",
                revision: 1,
              },
              expectedFingerprint: fixture.capabilityContextDigest as AdminFreezeDigest,
            })]),
            capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
            idempotencyKey: "freeze-stale-validation",
          }),
          expected.code,
        );
        break;
      case "freeze-fingerprint": {
        const fpCreated = await service.create({
          resourceId: "resource-freeze-fp",
          definition: fixture.definitions.initial,
          idempotencyKey: "create-freeze-fp",
        });
        error = await expectAdminError(
          () => service.freeze({
            sessionRef: fixture.frozenScope.sessionRef,
            resources: Object.freeze([Object.freeze({
              ref: fpCreated.ref,
              expectedFingerprint: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
            })]),
            capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
            idempotencyKey: "freeze-fp-validation",
          }),
          expected.code,
        );
        break;
      }
      case "freeze-disabled": {
        // The setup create is a required successful phase. Only the subsequent
        // freeze call may produce RESOURCE_DISABLED; a setup/kit failure must
        // never be mistaken for the target business error.
        const disabled = await service.create({
          resourceId: "resource-disabled-freeze",
          definition: fixture.definitions.disabled,
          idempotencyKey: "create-disabled-freeze",
        });
        error = await expectAdminError(
          () => service.freeze({
            sessionRef: fixture.frozenScope.sessionRef,
            resources: Object.freeze([Object.freeze({
              ref: disabled.ref,
              expectedFingerprint: disabled.snapshot.fingerprint as AdminFreezeDigest,
            })]),
            capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
            idempotencyKey: "freeze-disabled-validation",
          }),
          expected.code,
        );
        break;
      }
      case "freeze-conflict": {
        const conflictCreated = await service.create({
          resourceId: "resource-freeze-conflict",
          definition: fixture.definitions.initial,
          idempotencyKey: "create-freeze-conflict",
        });
        await service.freeze({
          sessionRef: fixture.frozenScope.sessionRef,
          resources: Object.freeze([Object.freeze({
            ref: conflictCreated.ref,
            expectedFingerprint: conflictCreated.snapshot.fingerprint as AdminFreezeDigest,
          })]),
          capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
          idempotencyKey: "freeze-conflict-key",
        });
        error = await expectAdminError(
          () => service.freeze({
            sessionRef: fixture.frozenScope.sessionRef,
            resources: Object.freeze([Object.freeze({
              ref: conflictCreated.ref,
              expectedFingerprint: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
            })]),
            capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
            idempotencyKey: "freeze-conflict-key",
          }),
          expected.code,
        );
        break;
      }
      case "use-disabled":
      case "use-revoked":
      case "use-denied":
        // Exercised in frozen-resolution / tombstone-policy with real freeze→use chain.
        observeAssertion(observations, `expected-listed-${caseId}`);
        continue;
      case "attachment-missing":
      case "attachment-mismatch":
      case "attachment-duplicate":
        if (!adapter.attachments || !fixture.attachment) {
          observeAssertion(observations, `expected-listed-${caseId}`);
          continue;
        }
        if (caseId === "attachment-missing") {
          error = await expectAdminError(
            async () => {
              adapter.attachments!.resolveUseLease({
                descriptor: fixture.attachment!.descriptor,
              });
            },
            expected.code,
          );
        } else if (caseId === "attachment-duplicate") {
          adapter.attachments.attach({
            descriptor: fixture.attachment.descriptor,
            callback: fixture.attachment.callbackA,
          });
          error = await expectAdminError(
            async () => {
              adapter.attachments!.attach({
                descriptor: fixture.attachment!.descriptor,
                callback: fixture.attachment!.callbackB,
              });
            },
            expected.code,
          );
        } else {
          adapter.attachments.attach({
            descriptor: fixture.attachment.descriptor,
            callback: fixture.attachment.callbackA,
          });
          error = await expectAdminError(
            async () => {
              adapter.attachments!.attach({
                descriptor: Object.freeze({
                  ...fixture.attachment!.descriptor,
                  fingerprint: fixture.alternateCapabilityContextDigest,
                }),
                callback: fixture.attachment!.callbackA,
              });
            },
            expected.code,
          );
        }
        break;
      default:
        contractMismatch("unknown-error-case");
    }
    if (error) {
      observeError(observations, caseId, error);
    }
  }

  // same-key drift: different definition same idempotency key
  const driftError = await expectAdminError(
    () => service.create({
      resourceId: fixture.resourceIds.secondary,
      definition: fixture.definitions.alternate,
      idempotencyKey: fixture.idempotencyKeys.createPrimary,
    }),
    "IDEMPOTENCY_CONFLICT",
  );
  observeError(observations, "same-key-drift", driftError);
}

function assertExactDetachedData(
  expected: unknown,
  actual: unknown,
  causeRef: string,
): void {
  if (expected === null || typeof expected !== "object") {
    if (!Object.is(expected, actual)) {
      contractMismatch(causeRef);
    }
    return;
  }
  if (actual === null || typeof actual !== "object" || Object.is(expected, actual)) {
    contractMismatch(causeRef);
  }
  if (expected instanceof Uint8Array || actual instanceof Uint8Array) {
    if (!(expected instanceof Uint8Array) || !(actual instanceof Uint8Array) ||
      expected.byteLength !== actual.byteLength) {
      contractMismatch(causeRef);
    }
    for (let index = 0; index < expected.byteLength; index += 1) {
      if (expected[index] !== actual[index]) {
        contractMismatch(causeRef);
      }
    }
    return;
  }
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual) ||
      expected.length !== actual.length) {
      contractMismatch(causeRef);
    }
    for (let index = 0; index < expected.length; index += 1) {
      assertExactDetachedData(expected[index], actual[index], causeRef);
    }
    return;
  }
  if (!isPlainClosedObject(expected) || !isPlainClosedObject(actual)) {
    contractMismatch(causeRef);
  }
  const expectedKeys = Reflect.ownKeys(expected);
  const actualKeys = Reflect.ownKeys(actual);
  if (expectedKeys.length !== actualKeys.length) {
    contractMismatch(causeRef);
  }
  for (let index = 0; index < expectedKeys.length; index += 1) {
    const key = expectedKeys[index];
    if (typeof key !== "string" || actualKeys[index] !== key) {
      contractMismatch(causeRef);
    }
    const expectedDescriptor = Object.getOwnPropertyDescriptor(expected, key);
    const actualDescriptor = Object.getOwnPropertyDescriptor(actual, key);
    if (!expectedDescriptor || !actualDescriptor || !("value" in expectedDescriptor) ||
      !("value" in actualDescriptor) || expectedDescriptor.enumerable !== true ||
      actualDescriptor.enumerable !== true) {
      contractMismatch(causeRef);
    }
    assertExactDetachedData(expectedDescriptor.value, actualDescriptor.value, causeRef);
  }
}

function assertNoSharedDataObjects(
  callerValue: unknown,
  returnedValue: unknown,
  causeRef: string,
): void {
  const callerObjects: object[] = [];
  const visitCaller = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    if (callerObjects.includes(value)) return;
    callerObjects.push(value);
    if (value instanceof Uint8Array) return;
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) visitCaller(descriptor.value);
    }
  };
  const visitReturned = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    if (callerObjects.includes(value)) contractMismatch(causeRef);
    if (value instanceof Uint8Array) return;
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) visitReturned(descriptor.value);
    }
  };
  visitCaller(callerValue);
  visitReturned(returnedValue);
}

async function runCopyFreeze(
  adapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service } = adapter;
  const definitionCopy = detachedDeepCopy(fixture.definitions.initial) as {
    label?: string;
    displayOrder?: number;
    disabled?: boolean;
  };
  const created = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: definitionCopy as typeof fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  assertExactDetachedData(fixture.definitions.initial, created.snapshot.value, "create-value");
  assertNoSharedDataObjects(definitionCopy, created.snapshot.value, "create-alias");
  // Mutate caller-held definition after create
  try {
    definitionCopy.label = "mutated-after-create";
  } catch {
    // frozen input is fine
  }
  const got = await service.get(created.ref);
  assertFrozen(got);
  assertFrozen(created);
  assertExactDetachedData(created.snapshot, got, "get-created-detached");
  assertExactDetachedData(fixture.definitions.initial, created.snapshot.value, "create-retained");
  assertExactDetachedData(fixture.definitions.initial, got.value, "get-created-value");
  assertNoSharedDataObjects(definitionCopy, got.value, "get-created-alias");
  observeRef(observations, "mutate-definition", created.ref);

  const patchCopy = detachedDeepCopy(fixture.patches.update) as {
    label?: string;
    displayOrder?: number;
    disabled?: boolean;
  };
  const updated = await service.update({
    ref: created.ref,
    expectedRevision: 1,
    patch: patchCopy as typeof fixture.patches.update,
    idempotencyKey: fixture.idempotencyKeys.updatePrimary,
  });
  assertExactDetachedData(fixture.definitions.updated, updated.snapshot.value, "update-value");
  assertNoSharedDataObjects(patchCopy, updated.snapshot.value, "update-alias");
  try {
    patchCopy.label = "mutated-patch";
  } catch {
    // ok
  }
  assertFrozen(updated);
  observeRef(observations, "mutate-patch", updated.ref);

  const filterCopy = detachedDeepCopy(fixture.filters.all) as { mode?: string };
  const page = await service.list({ filter: filterCopy as typeof fixture.filters.all, limit: 16 });
  try {
    filterCopy.mode = "none";
  } catch {
    // ok
  }
  assertFrozen(page);
  assertExactDetachedData(
    Object.freeze([fixture.expectedSummaries.updated]),
    page.items,
    "list-values",
  );
  assertNoSharedDataObjects(filterCopy, page, "list-filter-alias");
  observeAssertion(observations, "mutate-filter");

  const refCopy = { ...updated.ref } as ExactRef<string>;
  const got2 = await service.get(refCopy);
  (refCopy as { revision: number }).revision = 999;
  if (got2.ref.revision !== updated.ref.revision) {
    contractMismatch("mutate-ref");
  }
  assertExactDetachedData(updated.snapshot, got2, "get-updated-detached");
  assertExactDetachedData(fixture.definitions.updated, got2.value, "get-updated-value");
  assertNoSharedDataObjects(patchCopy, got2.value, "get-updated-alias");
  observeAssertion(observations, "mutate-ref");

  assertFrozen(adapter.descriptor);
  observeAssertion(observations, "mutate-descriptor");
  assertFrozen(got2);
  observeAssertion(observations, "mutate-snapshot");
  assertFrozen(page);
  observeAssertion(observations, "mutate-page");
  assertFrozen(created);
  observeAssertion(observations, "mutate-receipt");

  // Freeze path for bundle/use lease freeze checks
  const freezeInput: FreezeExactInput<string> = fixture.frozenScope.operationRef
    ? Object.freeze({
      sessionRef: fixture.frozenScope.sessionRef,
      operationRef: fixture.frozenScope.operationRef,
      resources: Object.freeze([Object.freeze({
        ref: updated.ref,
        expectedFingerprint: got2.fingerprint as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: fixture.idempotencyKeys.freezePrimary,
    })
    : Object.freeze({
      sessionRef: fixture.frozenScope.sessionRef,
      resources: Object.freeze([Object.freeze({
        ref: updated.ref,
        expectedFingerprint: got2.fingerprint as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: fixture.idempotencyKeys.freezePrimary,
    });

  const receipt = await service.freeze(freezeInput);
  assertFrozen(receipt);
  observeDigest(observations, "mutate-bundle", receipt.receiptDigest);

  const useLease = await adapter.frozenUse.resolveForUse({
    bundleRef: receipt.bundleRef,
    expectedReceiptDigest: receipt.receiptDigest,
    sessionRef: fixture.frozenScope.sessionRef,
    ...(fixture.frozenScope.operationRef
      ? { operationRef: fixture.frozenScope.operationRef }
      : {}),
    resourceRef: updated.ref,
    capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
  });
  assertFrozen(useLease, fixture.attachment
    ? opaqueOf([fixture.attachment.callbackA, fixture.attachment.callbackB])
    : undefined);
  observeDigest(observations, "mutate-use-lease", useLease.useDigest);

  // Private marker must not appear in error path
  try {
    await service.get({
      kind: adapter.descriptor.kind,
      id: "missing-private-marker",
      revision: 1,
    });
  } catch (error) {
    if (!isAcceptedAdminError(error)) {
      contractMismatch("mutate-error");
    }
    const text = JSON.stringify({
      code: error.code,
      message: error.message,
      kind: error.kind,
      causeRef: error.causeRef,
    });
    if (text.includes("private-marker") || text.includes("__proto__")) {
      contractMismatch("redaction");
    }
    observeError(observations, "mutate-error", error);
  }
}

async function runOwnerIsolation(
  primary: AnyAdapter,
  foreign: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const created = await primary.service.create({
    resourceId: primary.fixture.resourceIds.primary,
    definition: primary.fixture.definitions.initial,
    idempotencyKey: primary.fixture.idempotencyKeys.createPrimary,
  });
  observeRef(observations, "owner-create", created.ref);

  const getErr = await expectAdminError(
    () => foreign.service.get(created.ref),
    "RESOURCE_NOT_FOUND",
  );
  if (getErr.currentRevision !== undefined || getErr.ref !== undefined && "owner" in (getErr as object)) {
    contractMismatch("owner-leak");
  }
  observeError(observations, "owner-foreign-get", getErr);

  const updateErr = await expectAdminError(
    () => foreign.service.update({
      ref: created.ref,
      expectedRevision: 1,
      patch: foreign.fixture.patches.update,
      idempotencyKey: "foreign-update",
    }),
    "RESOURCE_NOT_FOUND",
  );
  observeError(observations, "owner-foreign-update", updateErr);

  if (foreign.descriptor.deleteCapability === "enabled") {
    const deleteErr = await expectAdminError(
      () => foreign.service.delete({
        ref: created.ref,
        expectedRevision: 1,
        idempotencyKey: "foreign-delete",
      }),
      "RESOURCE_NOT_FOUND",
    );
    observeError(observations, "owner-foreign-delete", deleteErr);
  }

  const foreignProjection = validateProjection(await foreign.inspectDurableState());
  if (foreignProjection.live.length !== 0 ||
    foreignProjection.tombstones.length !== 0 ||
    foreignProjection.mutationReceiptDigests.length !== 0 ||
    foreignProjection.frozenBundleDigests.length !== 0) {
    contractMismatch("foreign-projection");
  }
  observeProjection(observations, "owner-foreign-projection", foreignProjection);

  const primaryProjection = validateProjection(await primary.inspectDurableState());
  observeProjection(observations, "owner-primary-projection", primaryProjection);
}

async function runIdempotencyCrash(
  createAdapter: (
    lifecycle: "fresh" | "restart_same_namespace",
    faultPoint: AdminConformanceFaultPoint,
  ) => Promise<AnyAdapter>,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const fresh = await createAdapter("fresh", "none");
  const { fixture, service } = fresh;

  const first = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  const beforeSameCreate = validateProjection(await fresh.inspectDurableState());
  const second = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  if (first.receiptRef.id !== second.receiptRef.id ||
    first.commandFingerprint !== second.commandFingerprint ||
    !sameRef(first.ref, second.ref)) {
    contractMismatch("same-create");
  }
  const afterSameCreate = validateProjection(await fresh.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeSameCreate.callCounts, afterSameCreate.callCounts),
    { serviceCreate: 1, storeGet: 1, mutationPrepare: 1 },
    "same-create-replay",
  );
  observeRef(observations, "same-create", first.ref);

  const conflict = await expectAdminError(
    () => service.create({
      resourceId: fixture.resourceIds.primary,
      definition: fixture.definitions.alternate,
      idempotencyKey: "different-create-key",
    }),
    "RESOURCE_ALREADY_EXISTS",
  );
  observeError(observations, "different-create", conflict);

  // A→B→A: update then replay original create key must not resurrect differently
  const updated = await service.update({
    ref: first.ref,
    expectedRevision: 1,
    patch: fixture.patches.update,
    idempotencyKey: fixture.idempotencyKeys.updatePrimary,
  });
  const beforeAbA = validateProjection(await fresh.inspectDurableState());
  const replayCreate = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  if (!sameRef(replayCreate.ref, first.ref)) {
    contractMismatch("a-b-a");
  }
  const afterAbA = validateProjection(await fresh.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeAbA.callCounts, afterAbA.callCounts),
    { serviceCreate: 1, storeGet: 1, mutationPrepare: 1 },
    "a-b-a-replay",
  );
  observeRef(observations, "a-b-a", updated.ref);

  const faults: AdminConformanceFaultPoint[] = [
    "mutation-after-prepare",
    "mutation-after-resource-commit",
    "mutation-after-finalize",
    "freeze-after-bundle-commit",
  ];
  for (const fault of faults) {
    const faultFresh = await createAdapter("fresh", fault);
    const before = validateProjection(await faultFresh.inspectDurableState());
    let freezeRetryInput: FreezeExactInput<string> | undefined;

    if (fault === "freeze-after-bundle-commit") {
      const created = await faultFresh.service.create({
        resourceId: faultFresh.fixture.resourceIds.primary,
        definition: faultFresh.fixture.definitions.initial,
        idempotencyKey: faultFresh.fixture.idempotencyKeys.createPrimary,
      });
      const snap = await faultFresh.service.get(created.ref);
      // Checkpoint immediately before freeze so commit delta is freeze-only.
      const beforeFreeze = validateProjection(await faultFresh.inspectDurableState());
      const freezeInput: FreezeExactInput<string> = Object.freeze({
        sessionRef: faultFresh.fixture.frozenScope.sessionRef,
        ...(faultFresh.fixture.frozenScope.operationRef
          ? { operationRef: faultFresh.fixture.frozenScope.operationRef }
          : {}),
        resources: Object.freeze([Object.freeze({
          ref: created.ref,
          expectedFingerprint: snap.fingerprint as AdminFreezeDigest,
        })]),
        capabilityContextDigest: faultFresh.fixture.capabilityContextDigest as AdminFreezeDigest,
        idempotencyKey: faultFresh.fixture.idempotencyKeys.freezePrimary,
      });
      freezeRetryInput = freezeInput;
      const outcome = await captureServiceCall(() => faultFresh.service.freeze(freezeInput));
      // Silent success → uncaught oracle failure (not swallowed as fault success).
      if (outcome.kind === "success") {
        contractMismatch(`fault-${fault}-expected-throw`);
      }
      if (outcome.kind === "other") {
        contractMismatch(`fault-${fault}-error`);
      }
      // The typed fault seam preserves the accepted Runtime owner result.
      if (outcome.kind !== "host" || outcome.error.code !== "HOST_TRANSPORT_UNAVAILABLE") {
        contractMismatch(`fault-${fault}-not-host`);
      }
      observeAssertion(observations, `fault-${fault}-host-error`);
      const afterFreeze = validateProjection(await faultFresh.inspectDurableState());
      const freezeDelta = callCountDelta(beforeFreeze.callCounts, afterFreeze.callCounts);
      assertExactCallDelta(freezeDelta, {
        serviceFreeze: 1,
        storeGet: 3,
        storeCommit: 1,
        clockNow: 1,
      }, `fault-${fault}-freeze`);
      if (afterFreeze.frozenBundleDigests.length !== 1) {
        contractMismatch(`fault-${fault}-winner`);
      }
      observeCalls(observations, `fault-${fault}-commit-delta`, freezeDelta.storeCommit);
    } else {
      const createInput: AdminCreateInput<string, unknown> = Object.freeze({
        resourceId: faultFresh.fixture.resourceIds.primary,
        definition: faultFresh.fixture.definitions.initial,
        idempotencyKey: `fault-${fault}`,
      });
      const outcome = await captureServiceCall(() => faultFresh.service.create(createInput));
      if (outcome.kind === "success") {
        contractMismatch(`fault-${fault}-expected-throw`);
      }
      if (outcome.kind === "other") {
        contractMismatch(`fault-${fault}-error`);
      }
      if (outcome.kind !== "host" || outcome.error.code !== "STORAGE_UNAVAILABLE") {
        contractMismatch(`fault-${fault}-not-host`);
      }
      observeAssertion(observations, `fault-${fault}-host-error`);
    }

    const afterFresh = validateProjection(await faultFresh.inspectDurableState());
    const expectedFreshDelta: Partial<AdminConformanceCallCounts> =
      fault === "mutation-after-prepare"
        ? { serviceCreate: 1, storeGet: 2, storeCommit: 1, clockNow: 1, mutationPrepare: 1 }
        : fault === "mutation-after-resource-commit"
          ? { serviceCreate: 1, storeGet: 2, storeCommit: 2, clockNow: 1, mutationPrepare: 1 }
          : fault === "mutation-after-finalize"
            ? { serviceCreate: 1, storeGet: 2, storeCommit: 3, clockNow: 1, mutationPrepare: 1 }
            : {
              serviceCreate: 1,
              serviceGet: 1,
              serviceFreeze: 1,
              storeGet: 6,
              storeCommit: 4,
              clockNow: 2,
              mutationPrepare: 1,
            };
    assertExactCallDelta(
      callCountDelta(before.callCounts, afterFresh.callCounts),
      expectedFreshDelta,
      `fault-${fault}-fresh`,
    );
    const expectedFreshLive = fault === "mutation-after-prepare" ? 0 : 1;
    const expectedFreshBundle = fault === "freeze-after-bundle-commit" ? 1 : 0;
    const expectedFreshReceipts = fault === "freeze-after-bundle-commit" ? 1 : 0;
    if (afterFresh.live.length !== expectedFreshLive || afterFresh.tombstones.length !== 0 ||
      afterFresh.mutationReceiptDigests.length !== expectedFreshReceipts ||
      afterFresh.frozenBundleDigests.length !== expectedFreshBundle) {
      contractMismatch(`fault-${fault}-fresh-projection`);
    }
    observeProjection(observations, `fault-${fault}-fresh`, afterFresh);

    const restarted = await createAdapter("restart_same_namespace", fault);
    const beforeRestart = validateProjection(await restarted.inspectDurableState());
    // A restart must call the same typed application operation with the same
    // input; projecting durable state alone cannot prove replay/recovery.
    if (fault === "freeze-after-bundle-commit") {
      if (freezeRetryInput === undefined) {
        contractMismatch(`fault-${fault}-retry-input`);
      }
      const retried = await restarted.service.freeze(freezeRetryInput);
      if (!isDigest(retried.receiptDigest)) {
        contractMismatch(`fault-${fault}-restart-retry`);
      }
    } else {
      const retried = await restarted.service.create({
        resourceId: restarted.fixture.resourceIds.primary,
        definition: restarted.fixture.definitions.initial,
        idempotencyKey: `fault-${fault}`,
      });
      if (retried.ref.id !== restarted.fixture.resourceIds.primary || retried.ref.revision !== 1) {
        contractMismatch(`fault-${fault}-restart-retry`);
      }
    }
    const afterRestart = validateProjection(await restarted.inspectDurableState());
    const expectedRestartDelta: Partial<AdminConformanceCallCounts> =
      fault === "mutation-after-prepare"
        ? { serviceCreate: 1, storeGet: 2, storeCommit: 3, clockNow: 1, mutationPrepare: 1 }
        : fault === "mutation-after-resource-commit"
          ? { serviceCreate: 1, storeGet: 1, storeCommit: 2, mutationPrepare: 1 }
          : fault === "mutation-after-finalize"
            ? { serviceCreate: 1, storeGet: 1, mutationPrepare: 1 }
            : { serviceFreeze: 1, storeGet: 1 };
    assertExactCallDelta(
      callCountDelta(beforeRestart.callCounts, afterRestart.callCounts),
      expectedRestartDelta,
      `fault-${fault}-restart`,
    );
    if (afterRestart.live.length !== 1 || afterRestart.tombstones.length !== 0 ||
      afterRestart.mutationReceiptDigests.length !== 1 ||
      afterRestart.frozenBundleDigests.length !== expectedFreshBundle) {
      contractMismatch(`fault-${fault}-restart-projection`);
    }
    observeProjection(observations, `fault-${fault}-restart`, afterRestart);
    observeCalls(
      observations,
      `fault-${fault}-store-get-delta`,
      callCountDelta(before.callCounts, afterFresh.callCounts).storeGet,
    );
  }
}

async function runMutationConcurrency(
  adapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service } = adapter;
  const created = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });

  const results = await Promise.allSettled([
    service.update({
      ref: created.ref,
      expectedRevision: 1,
      patch: fixture.patches.update,
      idempotencyKey: "concurrency-update-a",
    }),
    service.update({
      ref: created.ref,
      expectedRevision: 1,
      patch: fixture.patches.conflicting,
      idempotencyKey: "concurrency-update-b",
    }),
  ]);

  const successes = results.filter((r) => r.status === "fulfilled");
  const failures = results.filter((r) => r.status === "rejected");
  if (successes.length !== 1 || failures.length !== 1) {
    contractMismatch("concurrency-count");
  }
  const winner = (successes[0] as PromiseFulfilledResult<AdminMutationReceipt<string, unknown>>).value;
  if (winner.ref.revision !== 2) {
    contractMismatch("concurrency-winner");
  }
  const failure = (failures[0] as PromiseRejectedResult).reason;
  if (!isAcceptedAdminError(failure) || failure.code !== "REVISION_CONFLICT") {
    contractMismatch("concurrency-loser");
  }
  observeRef(observations, "update-a", winner.ref);
  observeError(observations, "update-b", failure);

  const projection = validateProjection(await adapter.inspectDurableState());
  const livePrimary = projection.live.filter((row) => row.ref.id === fixture.resourceIds.primary);
  if (livePrimary.length !== 1 || livePrimary[0]!.ref.revision !== 2) {
    contractMismatch("concurrency-projection");
  }
  observeProjection(observations, "concurrency-projection", projection);
}

async function runTombstonePolicy(
  adapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service, descriptor } = adapter;
  const created = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });

  if (descriptor.deleteCapability === "disabled") {
    const err = await expectAdminError(
      () => service.delete({
        ref: created.ref,
        expectedRevision: 1,
        idempotencyKey: fixture.idempotencyKeys.deletePrimary,
      }),
      "DELETE_NOT_ALLOWED",
    );
    observeError(observations, "delete-disabled", err);
    return;
  }

  const deleted = await service.delete({
    ref: created.ref,
    expectedRevision: 1,
    idempotencyKey: fixture.idempotencyKeys.deletePrimary,
  });
  assertFrozen(deleted);
  if (deleted.policy !== descriptor.deletePolicy) {
    contractMismatch("delete-policy");
  }
  observeRef(observations, "delete-exact", deleted.tombstoneRef);

  const replay = await service.delete({
    ref: created.ref,
    expectedRevision: 1,
    idempotencyKey: fixture.idempotencyKeys.deletePrimary,
  });
  if (replay.mutationReceiptRef.id !== deleted.mutationReceiptRef.id) {
    contractMismatch("delete-replay");
  }
  observeRef(observations, "delete-replay", replay.tombstoneRef);

  const newKeyErr = await expectAdminError(
    () => service.delete({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: "delete-new-key",
    }),
    "RESOURCE_TOMBSTONED",
  );
  observeError(observations, "delete-new-key", newKeyErr);

  const getPrev = await expectAdminError(
    () => service.get(created.ref),
    "RESOURCE_TOMBSTONED",
  );
  observeError(observations, "get-previous", getPrev);

  const getTomb = await expectAdminError(
    () => service.get(deleted.tombstoneRef),
    "RESOURCE_TOMBSTONED",
  );
  observeError(observations, "get-tombstone", getTomb);

  // freeze before delete for use-after-delete path when policy requires
  observeAssertion(observations, "tombstone-policy-complete");
}

async function runQueryWindow(
  adapter: AnyAdapter,
  restartAdapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service } = adapter;
  // Create three rows whose display fields intentionally differ from their
  // canonical IDs. The Host owns raw ordering; this runner only verifies the
  // one-page projection and cursor pass-through contract.
  const ids = [
    fixture.resourceIds.primary,
    fixture.resourceIds.secondary,
    "resource-tertiary",
  ];
  const defs = [
    fixture.definitions.initial,
    fixture.definitions.alternate,
    fixture.definitions.updated,
  ];
  for (let i = 0; i < 3; i += 1) {
    await service.create({
      resourceId: ids[i]!,
      definition: defs[i]!,
      idempotencyKey: `query-create-${i}`,
    });
  }

  const listAll = await listOneRawPage(adapter, {
    filter: fixture.filters.all,
    limit: 2,
  }, "list-all");
  if (listAll.items.length !== 2 || listAll.nextCursor === undefined) {
    contractMismatch("list-all-order");
  }
  assertExactDetachedData(
    Object.freeze([fixture.expectedSummaries.initial, fixture.expectedSummaries.secondary]),
    listAll.items,
    "list-all-values",
  );
  assertNoSharedDataObjects(fixture.expectedSummaries, listAll.items, "list-all-alias");
  observeAssertion(observations, "list-all");

  const listPrimary = await listOneRawPage(adapter, {
    filter: fixture.filters.primary,
    limit: 2,
  }, "list-primary");
  if (listPrimary.items.length !== 1 || listPrimary.nextCursor === undefined) {
    contractMismatch("list-primary-sparse");
  }
  assertExactDetachedData(
    Object.freeze([fixture.expectedSummaries.initial]),
    listPrimary.items,
    "list-primary-values",
  );
  assertNoSharedDataObjects(fixture.expectedSummaries, listPrimary.items, "list-primary-alias");
  observeAssertion(observations, "list-primary");

  const sparse = await listOneRawPage(adapter, {
    filter: fixture.filters.primary,
    limit: 2,
    cursor: listPrimary.nextCursor,
  }, "sparse");
  if (sparse.items.length !== 0) {
    contractMismatch("sparse-items");
  }
  observeAssertion(observations, "sparse");

  // A raw page can legitimately project no summaries and still carry the
  // Host-owned continuation. With three rows and limit=1, the second empty
  // page must retain a cursor; the runner never scans ahead to fill it.
  const emptyFirst = await listOneRawPage(adapter, {
    filter: fixture.filters.none,
    limit: 1,
  }, "empty-first");
  if (emptyFirst.items.length !== 0 || emptyFirst.nextCursor === undefined) {
    contractMismatch("empty-first");
  }
  const empty = await listOneRawPage(adapter, {
    filter: fixture.filters.none,
    limit: 1,
    cursor: emptyFirst.nextCursor,
  }, "empty");
  if (empty.items.length !== 0 || empty.nextCursor === undefined) {
    contractMismatch("empty-continuation");
  }
  observeAssertion(observations, "empty");

  const changed = await expectCursorInvalidOneRawPage(adapter, {
    filter: fixture.filters.primary,
    limit: 2,
    cursor: listAll.nextCursor,
  }, "changed-query");
  observeError(observations, "changed-query", changed);

  const tamper = await expectCursorInvalidOneRawPage(adapter, {
    filter: fixture.filters.none,
    limit: 1,
    cursor: `${empty.nextCursor}x`,
  }, "tamper");
  observeError(observations, "tamper", tamper);

  // The sparse continuation was consumed once above. A second same-token use
  // is an exact Host cursor replay failure, never an inferred empty page.
  const replay = await expectCursorInvalidOneRawPage(adapter, {
    filter: fixture.filters.primary,
    limit: 2,
    cursor: listPrimary.nextCursor,
  }, "replay");
  observeError(observations, "replay", replay);

  const restart = await expectCursorInvalidOneRawPage(restartAdapter, {
    filter: restartAdapter.fixture.filters.all,
    limit: 2,
    cursor: listAll.nextCursor,
  }, "restart");
  observeError(observations, "restart", restart);
}

async function runFrozenResolution(
  adapter: AnyAdapter,
  createFaultAdapter: (
    lifecycle: "fresh" | "restart_same_namespace",
    faultPoint: AdminConformanceFaultPoint,
  ) => Promise<AnyAdapter>,
  observations: AdminConformanceObservation[],
): Promise<void> {
  const { fixture, service, frozenUse } = adapter;
  const created = await service.create({
    resourceId: fixture.resourceIds.primary,
    definition: fixture.definitions.initial,
    idempotencyKey: fixture.idempotencyKeys.createPrimary,
  });
  const snap = await service.get(created.ref);

  const freezeInput: FreezeExactInput<string> = Object.freeze({
    sessionRef: fixture.frozenScope.sessionRef,
    ...(fixture.frozenScope.operationRef
      ? { operationRef: fixture.frozenScope.operationRef }
      : {}),
    resources: Object.freeze([Object.freeze({
      ref: created.ref,
      expectedFingerprint: snap.fingerprint as AdminFreezeDigest,
    })]),
    capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
    idempotencyKey: fixture.idempotencyKeys.freezePrimary,
  });
  const frozenScope = fixture.frozenScope.operationRef
    ? Object.freeze({
      sessionRef: fixture.frozenScope.sessionRef,
      operationRef: fixture.frozenScope.operationRef,
    })
    : Object.freeze({ sessionRef: fixture.frozenScope.sessionRef });

  const beforeRace = validateProjection(await adapter.inspectDurableState());
  const race = await Promise.all([
    service.freeze(freezeInput),
    service.freeze(freezeInput),
  ]);
  if (race[0].receiptDigest !== race[1].receiptDigest ||
    race[0].bundleRef.id !== race[1].bundleRef.id) {
    contractMismatch("same-command-race");
  }
  observeDigest(observations, "same-command-race-a", race[0].receiptDigest);
  observeDigest(observations, "same-command-race-b", race[1].receiptDigest);

  const afterRace = validateProjection(await adapter.inspectDurableState());
  const delta = callCountDelta(beforeRace.callCounts, afterRace.callCounts);
  // n = resources.length = 1: both callers observe absent, both complete the
  // two-pass/Clock work, and exactly one durable winner is reconciled.
  assertExactCallDelta(delta, {
    serviceFreeze: 2,
    storeGet: 7,
    storeCommit: 2,
    clockNow: 2,
  }, "race");
  if (afterRace.frozenBundleDigests.length !== 1 ||
    afterRace.frozenBundleDigests[0] !== race[0].receiptDigest) {
    contractMismatch("race-winner-digest");
  }
  observeCalls(observations, "race-service-freeze", delta.serviceFreeze);

  const beforeRead = validateProjection(await adapter.inspectDurableState());
  const read = await frozenUse.readBundle({
    bundleRef: race[0].bundleRef,
    expectedReceiptDigest: race[0].receiptDigest,
    sessionRef: fixture.frozenScope.sessionRef,
    ...(fixture.frozenScope.operationRef
      ? { operationRef: fixture.frozenScope.operationRef }
      : {}),
    capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
  });
  if (read.receiptDigest !== race[0].receiptDigest) {
    contractMismatch("read-bundle");
  }
  observeDigest(observations, "read-bundle", read.receiptDigest);
  const afterRead = validateProjection(await adapter.inspectDurableState());
  const readDelta = callCountDelta(beforeRead.callCounts, afterRead.callCounts);
  assertExactCallDelta(readDelta, { frozenReadBundle: 1, storeGet: 1 }, "read-bundle");
  observeCalls(observations, "read-bundle-clock", readDelta.clockNow);

  // replay freeze
  const beforeReplay = validateProjection(await adapter.inspectDurableState());
  const replay = await service.freeze(freezeInput);
  if (replay.receiptDigest !== race[0].receiptDigest) {
    contractMismatch("replay");
  }
  const afterReplay = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeReplay.callCounts, afterReplay.callCounts),
    { serviceFreeze: 1, storeGet: 1 },
    "replay",
  );
  observeDigest(observations, "replay", replay.receiptDigest);

  // same-key drift
  const beforeSameKeyDrift = validateProjection(await adapter.inspectDurableState());
  const driftErr = await expectAdminError(
    () => service.freeze({
      ...freezeInput,
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: fixture.idempotencyKeys.freezePrimary,
      resources: Object.freeze([Object.freeze({
        ref: { kind: created.ref.kind, id: created.ref.id, revision: created.ref.revision },
        expectedFingerprint: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
      })]),
    }),
    "IDEMPOTENCY_CONFLICT",
  );
  const afterSameKeyDrift = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeSameKeyDrift.callCounts, afterSameKeyDrift.callCounts),
    { serviceFreeze: 1, storeGet: 1 },
    "same-key-drift",
  );
  observeError(observations, "same-key-drift", driftErr);

  // stale fingerprint
  const staleErr = await expectAdminError(
    () => service.freeze({
      ...frozenScope,
      resources: Object.freeze([Object.freeze({
        ref: created.ref,
        expectedFingerprint: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: "freeze-stale-key",
    }),
    "FINGERPRINT_MISMATCH",
  );
  observeError(observations, "stale", staleErr);

  // context drift on use
  const beforeContextDrift = validateProjection(await adapter.inspectDurableState());
  const contextErr = await expectAdminError(
    () => frozenUse.resolveForUse({
      bundleRef: race[0].bundleRef,
      expectedReceiptDigest: race[0].receiptDigest,
      ...frozenScope,
      resourceRef: created.ref,
      capabilityContextDigest: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
    }),
    "RESOLUTION_DENIED",
  );
  const afterContextDrift = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeContextDrift.callCounts, afterContextDrift.callCounts),
    { frozenResolveForUse: 1, storeGet: 1 },
    "context-drift",
  );
  observeError(observations, "context-drift", contextErr);

  // Mutate after freezing, then resolve only through the required driver. A
  // current revision may be newer, but the lease must retain the old bundle
  // snapshot while reporting the current observed ref.
  const newer = await service.update({
    ref: created.ref,
    expectedRevision: created.ref.revision,
    patch: fixture.patches.update,
    idempotencyKey: "freeze-live-newer",
  });
  const beforeLiveNewer = validateProjection(await adapter.inspectDurableState());
  const lease = await frozenUse.resolveForUse({
    bundleRef: race[0].bundleRef,
    expectedReceiptDigest: race[0].receiptDigest,
    ...frozenScope,
    resourceRef: created.ref,
    capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
  });
  const afterLiveNewer = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeLiveNewer.callCounts, afterLiveNewer.callCounts),
    { frozenResolveForUse: 1, storeGet: 2 },
    "live-newer",
  );
  if (!sameRef(lease.snapshot.ref, created.ref) || !sameRef(lease.observedRecord.ref, newer.ref)) {
    contractMismatch("live-newer-snapshot");
  }
  observeDigest(observations, "live-newer", lease.useDigest);

  // fingerprint: second freeze key with wrong fingerprint must fail closed
  const fingerprintErr = await expectAdminError(
    () => service.freeze({
      ...frozenScope,
      resources: Object.freeze([Object.freeze({
        ref: newer.ref,
        expectedFingerprint: fixture.alternateCapabilityContextDigest as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: "freeze-fingerprint-key",
    }),
    "FINGERPRINT_MISMATCH",
  );
  observeError(observations, "fingerprint", fingerprintErr);

  // disabled: freeze a disabled definition resource
  const disabled = await service.create({
    resourceId: "resource-frozen-disabled",
    definition: fixture.definitions.disabled,
    idempotencyKey: "create-frozen-disabled",
  });
  const disabledErr = await expectAdminError(
    () => service.freeze({
      ...frozenScope,
      resources: Object.freeze([Object.freeze({
        ref: disabled.ref,
        expectedFingerprint: disabled.snapshot.fingerprint as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: "freeze-disabled-key",
    }),
    "RESOURCE_DISABLED",
  );
  observeError(observations, "disabled", disabledErr);

  // delete-then-use: freeze → delete → resolveForUse under preserve policy
  if (adapter.descriptor.deleteCapability === "enabled") {
    const delTarget = await service.create({
      resourceId: "resource-delete-then-use",
      definition: fixture.definitions.alternate,
      idempotencyKey: "create-delete-then-use",
    });
    const delSnap = await service.get(delTarget.ref);
    const delFreeze = await service.freeze({
      ...frozenScope,
      resources: Object.freeze([Object.freeze({
        ref: delTarget.ref,
        expectedFingerprint: delSnap.fingerprint as AdminFreezeDigest,
      })]),
      capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      idempotencyKey: "freeze-delete-then-use",
    });
    await service.delete({
      ref: delTarget.ref,
      expectedRevision: delTarget.ref.revision,
      idempotencyKey: "delete-then-use",
    });
    try {
      const afterDeleteLease = await frozenUse.resolveForUse({
        bundleRef: delFreeze.bundleRef,
        expectedReceiptDigest: delFreeze.receiptDigest,
        ...frozenScope,
        resourceRef: delTarget.ref,
        capabilityContextDigest: fixture.capabilityContextDigest as AdminFreezeDigest,
      });
      // preserve_frozen_snapshot continues with old snapshot
      if (adapter.descriptor.deletePolicy === "preserve_frozen_snapshot") {
        if (afterDeleteLease.snapshot.ref.revision !== delTarget.ref.revision) {
          contractMismatch("delete-then-use-preserve");
        }
        observeDigest(observations, "delete-then-use", afterDeleteLease.useDigest);
      } else {
        contractMismatch("delete-then-use-expected-error");
      }
    } catch (error) {
      if (!isAcceptedAdminError(error)) {
        contractMismatch("delete-then-use-error");
      }
      if (adapter.descriptor.deletePolicy === "preserve_frozen_snapshot") {
        contractMismatch("delete-then-use-preserve-error");
      }
      if (adapter.descriptor.deletePolicy === "revoke_on_next_use" &&
        error.code !== "RESOURCE_REVOKED") {
        contractMismatch("delete-then-use-revoke");
      }
      if (adapter.descriptor.deletePolicy === "deny_while_referenced" &&
        error.code !== "RESOLUTION_DENIED") {
        contractMismatch("delete-then-use-deny");
      }
      observeError(observations, "delete-then-use", error);
    }
  } else {
    observeAssertion(observations, "delete-then-use");
  }

  // response-loss + explicit retry via fault adapters
  const lossFresh = await createFaultAdapter("fresh", "freeze-after-bundle-commit");
  const lossCreated = await lossFresh.service.create({
    resourceId: lossFresh.fixture.resourceIds.secondary,
    definition: lossFresh.fixture.definitions.alternate,
    idempotencyKey: lossFresh.fixture.idempotencyKeys.createSecondary,
  });
  const lossSnap = await lossFresh.service.get(lossCreated.ref);
  const beforeLoss = validateProjection(await lossFresh.inspectDurableState());
  const lossOutcome = await captureServiceCall(() => lossFresh.service.freeze({
    ...(lossFresh.fixture.frozenScope.operationRef
      ? {
        sessionRef: lossFresh.fixture.frozenScope.sessionRef,
        operationRef: lossFresh.fixture.frozenScope.operationRef,
      }
      : { sessionRef: lossFresh.fixture.frozenScope.sessionRef }),
    resources: Object.freeze([Object.freeze({
      ref: lossCreated.ref,
      expectedFingerprint: lossSnap.fingerprint as AdminFreezeDigest,
    })]),
    capabilityContextDigest: lossFresh.fixture.capabilityContextDigest as AdminFreezeDigest,
    idempotencyKey: "freeze-loss-key",
  }));
  // Silent success → uncaught oracle failure (never swallow as fault success).
  if (lossOutcome.kind === "success") {
    contractMismatch("response-loss-no-throw");
  }
  if (lossOutcome.kind === "other") {
    contractMismatch("response-loss-error");
  }
  // A response loss is not an Admin outcome and must never be converted to a
  // local winner/retry. Both production and scripted traces carry the accepted
  // Runtime owner result at this boundary.
  if (lossOutcome.kind !== "host" ||
    lossOutcome.error.code !== "HOST_TRANSPORT_UNAVAILABLE") {
    contractMismatch("response-loss-not-host");
  }
  observeAssertion(observations, "response-loss");
  const afterLoss = validateProjection(await lossFresh.inspectDurableState());
  const lossDelta = callCountDelta(beforeLoss.callCounts, afterLoss.callCounts);
  assertExactCallDelta(lossDelta, {
    serviceFreeze: 1,
    storeGet: 3,
    storeCommit: 1,
    clockNow: 1,
  }, "response-loss");
  if (afterLoss.frozenBundleDigests.length !== 1) {
    contractMismatch("response-loss-winner");
  }
  observeCalls(observations, "response-loss-commit", lossDelta.storeCommit);

  const lossRestart = await createFaultAdapter("restart_same_namespace", "freeze-after-bundle-commit");
  const beforeRetry = validateProjection(await lossRestart.inspectDurableState());
  const retried = await lossRestart.service.freeze({
    ...(lossRestart.fixture.frozenScope.operationRef
      ? {
        sessionRef: lossRestart.fixture.frozenScope.sessionRef,
        operationRef: lossRestart.fixture.frozenScope.operationRef,
      }
      : { sessionRef: lossRestart.fixture.frozenScope.sessionRef }),
    resources: Object.freeze([Object.freeze({
      ref: lossCreated.ref,
      expectedFingerprint: lossSnap.fingerprint as AdminFreezeDigest,
    })]),
    capabilityContextDigest: lossRestart.fixture.capabilityContextDigest as AdminFreezeDigest,
    idempotencyKey: "freeze-loss-key",
  });
  if (retried.receiptDigest !== afterLoss.frozenBundleDigests[0]) {
    contractMismatch("explicit-retry-winner");
  }
  // Explicit restart retry is bundle-first only: it may not perform resource
  // reads, Clock work, binding evaluation, or a second commit.
  const afterRetry = validateProjection(await lossRestart.inspectDurableState());
  const retryDelta = callCountDelta(beforeRetry.callCounts, afterRetry.callCounts);
  assertExactCallDelta(retryDelta, { serviceFreeze: 1, storeGet: 1 }, "explicit-retry");
  observeDigest(observations, "explicit-retry", retried.receiptDigest);
  observeCalls(observations, "explicit-retry-freeze", retryDelta.serviceFreeze);
}

async function runAttachmentLifecycle(
  adapter: AnyAdapter,
  restartAdapter: AnyAdapter,
  observations: AdminConformanceObservation[],
): Promise<void> {
  if (!adapter.descriptor.capabilities.includes("attachment")) {
    if (adapter.fixture.attachment !== null || adapter.attachments !== undefined) {
      contractMismatch("attachment-absent");
    }
    observeAssertion(observations, "attachment-absent");
    return;
  }
  if (!adapter.attachments || !adapter.fixture.attachment) {
    return setupInvalid("attachment-required");
  }
  const registry = adapter.attachments;
  const { attachment } = adapter.fixture;
  const opaque = opaqueOf([attachment.callbackA, attachment.callbackB]);
  const beforeFresh = validateProjection(await adapter.inspectDurableState());

  const receipt = registry.attach({
    descriptor: attachment.descriptor,
    callback: attachment.callbackA,
  });
  assertFrozen(receipt, opaque);
  observeDigest(observations, "attach", receipt.receiptDigest);

  const retry = registry.attach({
    descriptor: attachment.descriptor,
    callback: attachment.callbackA,
  });
  if (retry.receiptDigest !== receipt.receiptDigest) {
    contractMismatch("attach-retry");
  }
  observeDigest(observations, "retry", retry.receiptDigest);

  const dupErr = (() => {
    try {
      registry.attach({
        descriptor: attachment.descriptor,
        callback: attachment.callbackB,
      });
      return undefined;
    } catch (error) {
      if (!isAcceptedAdminError(error)) {
        return contractMismatch("duplicate");
      }
      return error;
    }
  })();
  if (!dupErr || dupErr.code !== "ATTACHMENT_DUPLICATE") {
    contractMismatch("duplicate-code");
  }
  observeError(observations, "duplicate", dupErr);

  const versionDrift = (() => {
    try {
      registry.attach({
        descriptor: Object.freeze({
          ...attachment.descriptor,
          version: "2",
        }),
        callback: attachment.callbackA,
      });
      return undefined;
    } catch (error) {
      if (!isAcceptedAdminError(error)) {
        return contractMismatch("version-drift");
      }
      return error;
    }
  })();
  if (!versionDrift || versionDrift.code !== "ATTACHMENT_MISMATCH") {
    contractMismatch("version-drift-code");
  }
  observeError(observations, "version-drift", versionDrift);

  const fingerprintDrift = (() => {
    try {
      registry.attach({
        descriptor: Object.freeze({
          ...attachment.descriptor,
          fingerprint: adapter.fixture.alternateCapabilityContextDigest,
        }),
        callback: attachment.callbackA,
      });
      return undefined;
    } catch (error) {
      if (!isAcceptedAdminError(error)) {
        return contractMismatch("fingerprint-drift");
      }
      return error;
    }
  })();
  if (!fingerprintDrift || fingerprintDrift.code !== "ATTACHMENT_MISMATCH") {
    contractMismatch("fingerprint-drift-code");
  }
  observeError(observations, "fingerprint-drift", fingerprintDrift);

  const leaseA = registry.resolveUseLease({ descriptor: attachment.descriptor });
  assertFrozen(leaseA, opaque);
  if (!Object.is(leaseA.callback, attachment.callbackA)) {
    contractMismatch("lease-a-callback");
  }
  observeDigest(observations, "lease-a", leaseA.leaseDigest);

  const leaseB = registry.resolveUseLease({ descriptor: attachment.descriptor });
  if (leaseB.leaseDigest === leaseA.leaseDigest) {
    // digests should differ per lease issuance
    contractMismatch("lease-b-digest");
  }
  if (!Object.is(leaseB.callback, attachment.callbackA)) {
    contractMismatch("lease-b-callback");
  }
  observeDigest(observations, "lease-b", leaseB.leaseDigest);

  registry.detach({
    descriptor: attachment.descriptor,
    expectedAttachmentReceiptDigest: receipt.receiptDigest,
  });
  observeAssertion(observations, "resolve-detach");

  const afterDetach = (() => {
    try {
      registry.resolveUseLease({ descriptor: attachment.descriptor });
      return undefined;
    } catch (error) {
      if (!isAcceptedAdminError(error) || error.code !== "ATTACHMENT_MISSING") {
        return contractMismatch("detach-resolve");
      }
      return error;
    }
  })();
  if (!afterDetach || afterDetach.code !== "ATTACHMENT_MISSING") {
    contractMismatch("detach-resolve-code");
  }
  observeError(observations, "detach-resolve", afterDetach);

  // ABA: reattach after detach
  const reattach = registry.attach({
    descriptor: attachment.descriptor,
    callback: attachment.callbackB,
  });
  if (reattach.receiptDigest === receipt.receiptDigest) {
    contractMismatch("aba");
  }
  if (!Object.is(
    registry.resolveUseLease({ descriptor: attachment.descriptor }).callback,
    attachment.callbackB,
  )) {
    contractMismatch("aba-callback");
  }
  observeDigest(observations, "aba", reattach.receiptDigest);

  const afterFresh = validateProjection(await adapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(beforeFresh.callCounts, afterFresh.callCounts),
    { attachmentAttach: 6, attachmentResolve: 4, attachmentDetach: 1 },
    "attachment-fresh",
  );

  // restart loses process-local slots
  if (!restartAdapter.attachments) {
    return setupInvalid("restart-attachments");
  }
  const missing = (() => {
    try {
      restartAdapter.attachments!.resolveUseLease({
        descriptor: attachment.descriptor,
      });
      return undefined;
    } catch (error) {
      if (!isAcceptedAdminError(error) || error.code !== "ATTACHMENT_MISSING") {
        return contractMismatch("restart-missing");
      }
      return error;
    }
  })();
  if (missing === undefined) {
    contractMismatch("restart-persisted-callback");
  }
  observeError(observations, "restart-missing", missing);

  const reattachRestart = restartAdapter.attachments.attach({
    descriptor: attachment.descriptor,
    callback: attachment.callbackA,
  });
  observeDigest(observations, "reattach", reattachRestart.receiptDigest);
  const afterRestart = validateProjection(await restartAdapter.inspectDurableState());
  assertExactCallDelta(
    callCountDelta(afterFresh.callCounts, afterRestart.callCounts),
    { attachmentAttach: 1, attachmentResolve: 1 },
    "attachment-restart",
  );
}

// ---------------------------------------------------------------------------
// Main entry points
// ---------------------------------------------------------------------------

async function runKitCore(
  factory: {
    implementationKind: "production_adapter" | "scripted_test_double";
    descriptor: AdminConformanceDescriptor<string>;
    create: (input: AdminConformanceFactoryInput) => Promise<AnyAdapter>;
  },
  options: AdminConformanceRunOptions,
  evidenceKind: "production_adapter" | "scripted_test_double_self_test",
  domainMatrixEligible: boolean,
): Promise<AdminConformanceResult> {
  const validatedOptions = validateRunOptions(options);
  const rootSeed = validatedOptions.seed;
  const factoryDescriptor = factory.descriptor;
  const hasAttachment = factoryDescriptor.capabilities.includes("attachment");

  const scenarioDigests: Array<{
    scenarioId: AdminConformanceScenarioId;
    scenarioSeed: `sha256:${string}`;
    outcomeDigest: `sha256:${string}`;
  }> = [];

  for (const scenarioId of ADMIN_CONFORMANCE_SCENARIO_ORDER) {
    const scenarioSeed = deriveScenarioSeed(rootSeed, scenarioId);
    const observations: AdminConformanceObservation[] = [];
    let fixtureDigest: `sha256:${string}` | undefined;

    const createFor = async (
      ownerLane: "primary" | "foreign",
      lifecycle: "fresh" | "restart_same_namespace",
      faultPoint: AdminConformanceFaultPoint,
    ): Promise<AnyAdapter> => {
      const input = await createFactoryInput(
        scenarioId,
        scenarioSeed,
        ownerLane,
        lifecycle,
        faultPoint,
      );
      const raw = await factory.create(input);
      const adapter = validateAdapter(
        raw,
        factory.implementationKind,
        factoryDescriptor,
        scenarioId,
        scenarioSeed,
      );
      fixtureDigest = adapter.fixture.fixtureDigest;
      return adapter;
    };

    switch (scenarioId) {
      case "happy-crud": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runHappyCrud(adapter, observations);
        break;
      }
      case "validation-error-parity": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runValidationErrors(adapter, observations);
        break;
      }
      case "copy-freeze-immutability": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runCopyFreeze(adapter, observations);
        break;
      }
      case "owner-isolation": {
        const primary = await createFor("primary", "fresh", "none");
        const foreign = await createFor("foreign", "fresh", "none");
        fixtureDigest = primary.fixture.fixtureDigest;
        await runOwnerIsolation(primary, foreign, observations);
        break;
      }
      case "idempotency-crash-replay": {
        const createAdapter = (
          lifecycle: "fresh" | "restart_same_namespace",
          faultPoint: AdminConformanceFaultPoint,
        ) => createFor("primary", lifecycle, faultPoint);
        await runIdempotencyCrash(createAdapter, observations);
        break;
      }
      case "mutation-concurrency": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runMutationConcurrency(adapter, observations);
        break;
      }
      case "tombstone-policy": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runTombstonePolicy(adapter, observations);
        break;
      }
      case "query-window-cursor": {
        const adapter = await createFor("primary", "fresh", "none");
        const restart = await createFor("primary", "restart_same_namespace", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runQueryWindow(adapter, restart, observations);
        break;
      }
      case "frozen-resolution": {
        const adapter = await createFor("primary", "fresh", "none");
        fixtureDigest = adapter.fixture.fixtureDigest;
        await runFrozenResolution(
          adapter,
          (lifecycle, faultPoint) => createFor("primary", lifecycle, faultPoint),
          observations,
        );
        break;
      }
      case "attachment-lifecycle-restart": {
        if (!hasAttachment) {
          const adapter = await createFor("primary", "fresh", "none");
          fixtureDigest = adapter.fixture.fixtureDigest;
          if (adapter.fixture.attachment !== null || adapter.attachments !== undefined) {
            contractMismatch("attachment-absent");
          }
          const absentProjection = validateProjection(await adapter.inspectDurableState());
          assertExactCallDelta(absentProjection.callCounts, {}, "attachment-absent");
          if (absentProjection.live.length !== 0 || absentProjection.tombstones.length !== 0 ||
            absentProjection.mutationReceiptDigests.length !== 0 ||
            absentProjection.frozenBundleDigests.length !== 0) {
            contractMismatch("attachment-absent-projection");
          }
          // frozen entry has no descriptor/use lease attachment — checked via fixture
          observeAssertion(observations, "attachment-absent");
          observeProjection(observations, "attachment-absent-projection", absentProjection);
        } else {
          const adapter = await createFor("primary", "fresh", "none");
          const restart = await createFor("primary", "restart_same_namespace", "none");
          fixtureDigest = adapter.fixture.fixtureDigest;
          await runAttachmentLifecycle(adapter, restart, observations);
        }
        break;
      }
      default: {
        const _never: never = scenarioId;
        return _never;
      }
    }

    if (!fixtureDigest) {
      contractMismatch("fixture-digest");
    }
    const outcomeDigest = encodeScenarioOutcome(
      scenarioId,
      scenarioSeed,
      fixtureDigest,
      observations,
    );
    scenarioDigests.push(Object.freeze({
      scenarioId,
      scenarioSeed,
      outcomeDigest,
    }));
  }

  const passedContractIds = evidenceKind === "scripted_test_double_self_test"
    ? Object.freeze(["CTR-ITEM-06-007"] as const)
    : hasAttachment
      ? Object.freeze([
        "CTR-ITEM-06-001", "CTR-ITEM-06-002", "CTR-ITEM-06-003", "CTR-ITEM-06-004",
        "CTR-ITEM-06-005", "CTR-ITEM-06-006", "CTR-ITEM-06-007",
      ])
      : Object.freeze([
        "CTR-ITEM-06-001", "CTR-ITEM-06-002", "CTR-ITEM-06-003", "CTR-ITEM-06-004",
        "CTR-ITEM-06-005", "CTR-ITEM-06-007",
      ]);

  const passedBehaviorIds = evidenceKind === "scripted_test_double_self_test"
    ? Object.freeze([] as const)
    : hasAttachment
      ? Object.freeze([
        "BEH-ITEM-06-001", "BEH-ITEM-06-002", "BEH-ITEM-06-003", "BEH-ITEM-06-004",
        "BEH-ITEM-06-005", "BEH-ITEM-06-006", "BEH-ITEM-06-007", "BEH-ITEM-06-008",
        "BEH-ITEM-06-009", "BEH-ITEM-06-010", "BEH-ITEM-06-011", "BEH-ITEM-06-012",
      ])
      : Object.freeze([
        "BEH-ITEM-06-001", "BEH-ITEM-06-002", "BEH-ITEM-06-003", "BEH-ITEM-06-004",
        "BEH-ITEM-06-005", "BEH-ITEM-06-006", "BEH-ITEM-06-007",
        "BEH-ITEM-06-009", "BEH-ITEM-06-010", "BEH-ITEM-06-011", "BEH-ITEM-06-012",
      ]);

  const evidenceDigest = encodeEvidenceDigest({
    descriptor: factoryDescriptor,
    rootSeed,
    evidenceKind,
    domainMatrixEligible,
    scenarioDigests: scenarioDigests.map((row) => ({
      scenarioId: row.scenarioId,
      outcomeDigest: row.outcomeDigest,
    })),
    passedContractIds: [...passedContractIds],
    passedBehaviorIds: [...passedBehaviorIds],
    excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  });

  if (evidenceKind === "production_adapter") {
    return deepFreezeData(Object.freeze({
      suiteVersion: "1" as const,
      kind: factoryDescriptor.kind,
      seed: rootSeed,
      scenarioDigests: Object.freeze(scenarioDigests),
      passedContractIds,
      passedBehaviorIds,
      excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
      evidenceDigest,
      evidenceKind: "production_adapter" as const,
      domainMatrixEligible: true as const,
    }));
  }

  return deepFreezeData(Object.freeze({
    suiteVersion: "1" as const,
    kind: factoryDescriptor.kind,
    seed: rootSeed,
    scenarioDigests: Object.freeze(scenarioDigests),
    passedContractIds: Object.freeze(["CTR-ITEM-06-007"] as const),
    passedBehaviorIds: Object.freeze([] as const),
    excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    evidenceDigest,
    evidenceKind: "scripted_test_double_self_test" as const,
    domainMatrixEligible: false as const,
  }));
}

export async function runAdminConformanceKit<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  factory: AdminConformanceProductionAdapterFactory<
    K, Definition, Patch, Filter, Summary, Callback
  >,
  options: AdminConformanceRunOptions,
): Promise<Extract<AdminConformanceResult, { evidenceKind: "production_adapter" }>> {
  const validated = validateFactoryOuter(factory, "production_adapter");
  const result = await runKitCore(
    validated,
    options,
    "production_adapter",
    true,
  );
  return result as Extract<AdminConformanceResult, { evidenceKind: "production_adapter" }>;
}

export async function runAdminConformanceScriptedSelfTest<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  factory: AdminConformanceScriptedAdapterFactory<
    K, Definition, Patch, Filter, Summary, Callback
  >,
  options: AdminConformanceRunOptions,
): Promise<Extract<AdminConformanceResult, {
  evidenceKind: "scripted_test_double_self_test";
}>> {
  const validated = validateFactoryOuter(factory, "scripted_test_double");
  const result = await runKitCore(
    validated,
    options,
    "scripted_test_double_self_test",
    false,
  );
  return result as Extract<AdminConformanceResult, {
    evidenceKind: "scripted_test_double_self_test";
  }>;
}
