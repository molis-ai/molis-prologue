import type { ClockPort } from "../../kernel/clock.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import {
  createAdminFreezeService,
  type AdminFreezeService,
} from "../../admin/core/index.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import {
  assertFrozenCommandKeyRelation,
  createModelResolutionError,
  parseModelResolutionCommandKeyInput,
} from "../core/domain/resolution.js";
import type { ModelCatalogDefinitionV1 } from "../core/domain/model.js";
import type { ModelCatalogSnapshot } from "../core/ports/model-admin.js";
import type {
  ModelResolutionFreezeInput,
  ModelResolutionFreezePort,
  ModelResolutionFrozenReceipt,
  ModelResolutionFrozenUse,
  ModelResolutionReadBundleInput,
  ModelResolutionReadByCommandKeyInput,
  ModelResolutionReadByCommandKeyResult,
  ModelResolutionResolveForUseInput,
} from "../core/ports/model-resolution.js";
import {
  createModelCatalogStoredRecordCodec,
  decodeModelAdapterDependencyError,
  projectModelCatalogPortSnapshot,
} from "./model-catalog-admin-registration.js";

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

function reconcile(): never {
  throw createModelResolutionError("RECONCILIATION_REQUIRED");
}

function inputInvalid(): never {
  throw createModelResolutionError("MODEL_INPUT_INVALID");
}

function ownData(
  input: unknown,
  expected: readonly string[],
  frozen: boolean,
): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return reconcile();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || (frozen && !Object.isFrozen(input))) {
      return reconcile();
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return reconcile();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true ||
        (frozen && (descriptor.configurable !== false || descriptor.writable !== false))
      ) return reconcile();
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return reconcile();
  }
}

function factoryData(input: unknown, expected: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return inputInvalid();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.value === undefined || descriptor.enumerable !== true) {
        return inputInvalid();
      }
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return inputInvalid();
  }
}

function inputData(input: unknown, expected: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return inputInvalid();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return inputInvalid();
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return inputInvalid();
  }
}

function inputArray(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || !Object.isFrozen(input)) return inputInvalid();
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 1 ||
      length.enumerable !== false || length.configurable !== false || length.writable !== false
    ) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length.value + 1 || !keys.includes("length")) return inputInvalid();
    const output: unknown[] = [];
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return inputInvalid();
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return inputInvalid();
  }
}

function denseFrozenArray(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) return reconcile();
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || !Object.isFrozen(input)) return reconcile();
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0 ||
      length.enumerable !== false || length.configurable !== false || length.writable !== false
    ) return reconcile();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length.value + 1 || !keys.includes("length")) return reconcile();
    const output: unknown[] = [];
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return reconcile();
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return reconcile();
  }
}

function exactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  ownData(input, ["kind", "id", "revision"], true);
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return reconcile();
  return decoded.value;
}

function inputRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  inputData(input, ["kind", "id", "revision"]);
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return inputInvalid();
  return Object.freeze({ kind, id: decoded.value.id, revision: decoded.value.revision });
}

function digest(input: unknown): `sha256:${string}` {
  if (typeof input !== "string" || !DIGEST_PATTERN.test(input)) return reconcile();
  return input as `sha256:${string}`;
}

function inputDigest(input: unknown): `sha256:${string}` {
  if (typeof input !== "string" || !DIGEST_PATTERN.test(input)) return inputInvalid();
  return input as `sha256:${string}`;
}

function safeInteger(input: unknown): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 0 || Object.is(input, -0)) {
    return reconcile();
  }
  return input;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameOptionalRef<K extends string>(left: ExactRef<K> | undefined, right: ExactRef<K> | undefined): boolean {
  return left === undefined ? right === undefined : right !== undefined && sameRef(left, right);
}

function hasOwn(input: object, key: string): boolean {
  try {
    return Object.hasOwn(input, key);
  } catch {
    return inputInvalid();
  }
}

function rawHasOwn(input: unknown, key: string): boolean {
  if (typeof input !== "object" || input === null) return reconcile();
  try {
    return Object.hasOwn(input, key);
  } catch {
    return reconcile();
  }
}

function copyScopeInput(
  input: unknown,
  baseKeys: readonly string[],
): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  const operation = hasOwn(input, "operationRef");
  return inputData(input, operation ? [...baseKeys, "operationRef"] : baseKeys);
}

function copyFreezeInput(input: ModelResolutionFreezeInput): ModelResolutionFreezeInput {
  const values = copyScopeInput(
    input,
    ["sessionRef", "resources", "capabilityContextDigest", "idempotencyKey"],
  );
  if (
    typeof values.idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(values.idempotencyKey) ||
    new TextEncoder().encode(values.idempotencyKey).byteLength > 256
  ) return inputInvalid();
  const resources = inputArray(values.resources).map((resource) => {
    const entry = inputData(resource, ["ref", "expectedFingerprint"]);
    return Object.freeze({
      ref: inputRef(entry.ref, "model"),
      expectedFingerprint: inputDigest(entry.expectedFingerprint),
    });
  });
  const base = {
    sessionRef: inputRef(values.sessionRef, "session"),
    resources: Object.freeze(resources),
    capabilityContextDigest: inputDigest(values.capabilityContextDigest),
    idempotencyKey: values.idempotencyKey,
  };
  return Object.hasOwn(values, "operationRef")
    ? Object.freeze({ ...base, operationRef: inputRef(values.operationRef, "operation") })
    : Object.freeze(base);
}

function copyReadInput(input: ModelResolutionReadBundleInput): ModelResolutionReadBundleInput {
  const values = copyScopeInput(
    input,
    ["bundleRef", "expectedReceiptDigest", "sessionRef", "capabilityContextDigest"],
  );
  const base = {
    bundleRef: inputRef(values.bundleRef, "frozen-resource-bundle"),
    expectedReceiptDigest: inputDigest(values.expectedReceiptDigest),
    sessionRef: inputRef(values.sessionRef, "session"),
    capabilityContextDigest: inputDigest(values.capabilityContextDigest),
  };
  return Object.hasOwn(values, "operationRef")
    ? Object.freeze({ ...base, operationRef: inputRef(values.operationRef, "operation") })
    : Object.freeze(base);
}

function copyUseInput(input: ModelResolutionResolveForUseInput): ModelResolutionResolveForUseInput {
  const values = copyScopeInput(
    input,
    ["bundleRef", "expectedReceiptDigest", "sessionRef", "resourceRef", "capabilityContextDigest"],
  );
  const base = {
    bundleRef: inputRef(values.bundleRef, "frozen-resource-bundle"),
    expectedReceiptDigest: inputDigest(values.expectedReceiptDigest),
    sessionRef: inputRef(values.sessionRef, "session"),
    resourceRef: inputRef(values.resourceRef, "model"),
    capabilityContextDigest: inputDigest(values.capabilityContextDigest),
  };
  return Object.hasOwn(values, "operationRef")
    ? Object.freeze({ ...base, operationRef: inputRef(values.operationRef, "operation") })
    : Object.freeze(base);
}

function copyCommandKeyInput(
  input: ModelResolutionReadByCommandKeyInput,
): ReturnType<typeof parseModelResolutionCommandKeyInput> {
  inputData(input, ["sessionRef", "operationRef", "selection", "requiredCapabilities", "idempotencyKey"]);
  return parseModelResolutionCommandKeyInput(input);
}

function copyOwner(input: unknown): OwnerScope {
  const values = factoryData(input, ["appId", "ownerSubjectId"]);
  if (typeof values.appId !== "string" || typeof values.ownerSubjectId !== "string") return inputInvalid();
  return Object.freeze({ appId: values.appId, ownerSubjectId: values.ownerSubjectId });
}

function sameOwner(input: unknown, expected: OwnerScope): void {
  const values = ownData(input, ["appId", "ownerSubjectId"], true);
  if (values.appId !== expected.appId || values.ownerSubjectId !== expected.ownerSubjectId) return reconcile();
}

function mapDependencyError(error: unknown): never {
  const decoded = decodeModelAdapterDependencyError(error);
  if (decoded?.source === "runtime") {
    if (decoded.code === "RUNTIME_OPTIONS_INVALID") {
      throw createModelResolutionError("MODEL_INPUT_INVALID");
    }
    return reconcile();
  }
  if (decoded?.source !== "admin") return reconcile();
  switch (decoded.code) {
    case "ADMIN_INPUT_INVALID":
      throw createModelResolutionError("MODEL_INPUT_INVALID");
    case "IDEMPOTENCY_CONFLICT":
      throw createModelResolutionError("IDEMPOTENCY_CONFLICT");
    case "REF_STALE":
    case "RESOURCE_TOMBSTONED":
    case "FINGERPRINT_MISMATCH":
    case "RESOURCE_REVOKED":
      throw createModelResolutionError("MODEL_REF_STALE");
    case "RESOURCE_DISABLED":
    case "RESOLUTION_DENIED":
      throw createModelResolutionError("MODEL_RESOLUTION_DENIED");
    case "ATTACHMENT_MISSING":
      throw createModelResolutionError("ATTACHMENT_MISSING");
    case "ATTACHMENT_MISMATCH":
    case "ATTACHMENT_DUPLICATE":
      throw createModelResolutionError("ATTACHMENT_MISMATCH");
    default:
      return reconcile();
  }
}

function rawSnapshot(
  input: unknown,
  owner: OwnerScope,
  expectedRef?: ExactRef<"model">,
  expectedFingerprint?: `sha256:${string}`,
): ModelCatalogSnapshot {
  const values = ownData(
    input,
    ["ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs"],
    true,
  );
  sameOwner(values.owner, owner);
  if (values.state !== "active") return reconcile();
  const ref = exactRef(values.ref, "model");
  const fingerprint = digest(values.fingerprint);
  if (expectedRef !== undefined && !sameRef(ref, expectedRef)) return reconcile();
  if (expectedFingerprint !== undefined && fingerprint !== expectedFingerprint) return reconcile();
  safeInteger(values.createdAtMs);
  safeInteger(values.updatedAtMs);
  if ((values.updatedAtMs as number) < (values.createdAtMs as number)) return reconcile();
  try {
    return projectModelCatalogPortSnapshot(input);
  } catch {
    return reconcile();
  }
}

function receiptOperation(values: Readonly<Record<string, unknown>>): ExactRef<"operation"> | undefined {
  return Object.hasOwn(values, "operationRef") ? exactRef(values.operationRef, "operation") : undefined;
}

function projectRawReceipt(
  input: unknown,
  request: ModelResolutionFreezeInput | ModelResolutionReadBundleInput,
  owner: OwnerScope,
  expectedResources?: ModelResolutionFreezeInput["resources"],
): ModelResolutionFrozenReceipt {
  const hasOperation = rawHasOwn(input, "operationRef");
  const values = ownData(input, hasOperation
    ? [
        "bundleRef", "sessionRef", "operationRef", "resources", "capabilityContextDigest",
        "issuedAtMs", "commandFingerprint", "receiptDigest",
      ]
    : [
        "bundleRef", "sessionRef", "resources", "capabilityContextDigest",
        "issuedAtMs", "commandFingerprint", "receiptDigest",
      ], true);
  const bundleRef = exactRef(values.bundleRef, "frozen-resource-bundle");
  const sessionRef = exactRef(values.sessionRef, "session");
  const operationRef = receiptOperation(values);
  const requestOperation = Object.hasOwn(request, "operationRef") ? request.operationRef : undefined;
  if (!sameRef(sessionRef, request.sessionRef) || !sameOptionalRef(operationRef, requestOperation)) return reconcile();
  if (values.capabilityContextDigest !== request.capabilityContextDigest) return reconcile();
  const receiptDigest = digest(values.receiptDigest);
  digest(values.commandFingerprint);
  safeInteger(values.issuedAtMs);
  if ("bundleRef" in request) {
    if (!sameRef(bundleRef, request.bundleRef) || receiptDigest !== request.expectedReceiptDigest) return reconcile();
  }
  const rawResources = denseFrozenArray(values.resources);
  if (expectedResources !== undefined && rawResources.length !== expectedResources.length) return reconcile();
  const seen = new Set<string>();
  const resources = rawResources.map((entry, index) => {
    const entryValues = ownData(entry, ["snapshot", "deletePolicy"], true);
    if (entryValues.deletePolicy !== "preserve_frozen_snapshot") return reconcile();
    const expected = expectedResources?.[index];
    const snapshot = rawSnapshot(entryValues.snapshot, owner, expected?.ref, expected?.expectedFingerprint);
    const identity = `${snapshot.ref.id}\0${snapshot.ref.revision}`;
    if (seen.has(identity)) return reconcile();
    seen.add(identity);
    return Object.freeze({ snapshot });
  });
  return Object.freeze({ bundleRef, resources: Object.freeze(resources), receiptDigest });
}

function projectCommandKeyReceipt(
  input: unknown,
  owner: OwnerScope,
): Readonly<{
  bundle: ModelResolutionFrozenReceipt;
  historicalSessionRef: ExactRef<"session">;
  historicalOperationRef: ExactRef<"operation">;
  capabilityContextDigest: `sha256:${string}`;
}> {
  const values = ownData(input, [
    "bundleRef", "sessionRef", "operationRef", "resources", "capabilityContextDigest",
    "issuedAtMs", "commandFingerprint", "receiptDigest",
  ], true);
  const bundleRef = exactRef(values.bundleRef, "frozen-resource-bundle");
  const historicalSessionRef = exactRef(values.sessionRef, "session");
  const historicalOperationRef = exactRef(values.operationRef, "operation");
  const capabilityContextDigest = digest(values.capabilityContextDigest);
  const receiptDigest = digest(values.receiptDigest);
  digest(values.commandFingerprint);
  safeInteger(values.issuedAtMs);
  const rawResources = denseFrozenArray(values.resources);
  const seen = new Set<string>();
  const resources = rawResources.map((entry) => {
    const entryValues = ownData(entry, ["snapshot", "deletePolicy"], true);
    if (entryValues.deletePolicy !== "preserve_frozen_snapshot") return reconcile();
    const snapshot = rawSnapshot(entryValues.snapshot, owner);
    const identity = `${snapshot.ref.id}\0${snapshot.ref.revision}`;
    if (seen.has(identity)) return reconcile();
    seen.add(identity);
    return Object.freeze({ snapshot });
  });
  return Object.freeze({
    bundle: Object.freeze({
      bundleRef,
      resources: Object.freeze(resources),
      receiptDigest,
    }),
    historicalSessionRef,
    historicalOperationRef,
    capabilityContextDigest,
  });
}

function projectCommandKeyResult(
  input: unknown,
  command: ReturnType<typeof parseModelResolutionCommandKeyInput>,
  owner: OwnerScope,
): ModelResolutionReadByCommandKeyResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return reconcile();
  let kind: unknown;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return reconcile();
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (
      !kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true ||
      kindDescriptor.configurable !== false || kindDescriptor.writable !== false
    ) return reconcile();
    kind = kindDescriptor.value;
  } catch {
    return reconcile();
  }
  if (kind === "absent") {
    ownData(input, ["kind"], true);
    return Object.freeze({ kind: "absent" as const });
  }
  if (kind !== "present") return reconcile();
  const values = ownData(input, ["kind", "receipt"], true);
  const projected = projectCommandKeyReceipt(values.receipt, owner);
  const present = Object.freeze({
    kind: "present" as const,
    bundle: projected.bundle,
    historicalSessionRef: projected.historicalSessionRef,
    historicalOperationRef: projected.historicalOperationRef,
    capabilityContextDigest: projected.capabilityContextDigest,
  });
  assertFrozenCommandKeyRelation(command, present, "IDEMPOTENCY_CONFLICT");
  return present;
}

function projectRawUse(
  input: unknown,
  request: ModelResolutionResolveForUseInput,
  owner: OwnerScope,
): ModelResolutionFrozenUse {
  const values = ownData(input, [
    "bundleRef", "receiptDigest", "resourceRef", "snapshot", "observedRecord",
    "capabilityContextDigest", "useDigest",
  ], true);
  const bundleRef = exactRef(values.bundleRef, "frozen-resource-bundle");
  const resourceRef = exactRef(values.resourceRef, "model");
  if (!sameRef(bundleRef, request.bundleRef) || !sameRef(resourceRef, request.resourceRef)) return reconcile();
  if (values.receiptDigest !== request.expectedReceiptDigest ||
    values.capabilityContextDigest !== request.capabilityContextDigest) return reconcile();
  const snapshot = rawSnapshot(values.snapshot, owner, request.resourceRef);
  const observed = ownData(values.observedRecord, ["ref", "valueDigest", "recordType"], true);
  const observedRef = exactRef(observed.ref, "model");
  if (
    observedRef.id !== snapshot.ref.id || observedRef.revision < snapshot.ref.revision ||
    (observed.recordType !== "live" && observed.recordType !== "tombstone")
  ) return reconcile();
  digest(observed.valueDigest);
  return Object.freeze({ snapshot, useDigest: digest(values.useDigest) });
}

function captureMethod<T extends (...args: never[]) => unknown>(input: object, key: string): T {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "function") return inputInvalid();
    return descriptor.value as T;
  } catch {
    return inputInvalid();
  }
}

export function createModelResolutionFreezeAdapter(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelResolutionFreezePort {
  const values = factoryData(input, ["owner", "store", "clock"]);
  const owner = copyOwner(values.owner);
  const raw = createAdminFreezeService({
    owner,
    resourceKind: "model",
    deletePolicy: "preserve_frozen_snapshot",
    store: values.store as AtomicStorePort,
    clock: values.clock as ClockPort,
    storedRecordCodec: createModelCatalogStoredRecordCodec(),
  });
  const freezeRaw = captureMethod<AdminFreezeService<"model", ModelCatalogDefinitionV1>["freeze"]>(raw, "freeze");
  const readRaw = captureMethod<AdminFreezeService<"model", ModelCatalogDefinitionV1>["readBundle"]>(raw, "readBundle");
  const readByKeyRaw = captureMethod<
    AdminFreezeService<"model", ModelCatalogDefinitionV1>["readBundleByCommandKey"]
  >(raw, "readBundleByCommandKey");
  const useRaw = captureMethod<AdminFreezeService<"model", ModelCatalogDefinitionV1>["resolveForUse"]>(raw, "resolveForUse");

  const freeze: ModelResolutionFreezePort["freeze"] = async (request) => {
    const copied = copyFreezeInput(request);
    let response: unknown;
    try {
      response = await Reflect.apply(freezeRaw, raw, [copied]);
    } catch (error) {
      return mapDependencyError(error);
    }
    return projectRawReceipt(response, copied, owner, copied.resources);
  };
  const readBundle: ModelResolutionFreezePort["readBundle"] = async (request) => {
    const copied = copyReadInput(request);
    let response: unknown;
    try {
      response = await Reflect.apply(readRaw, raw, [copied]);
    } catch (error) {
      return mapDependencyError(error);
    }
    projectRawReceipt(response, copied, owner);
  };
  const readByCommandKey: ModelResolutionFreezePort["readByCommandKey"] = async (request) => {
    const copied = copyCommandKeyInput(request);
    const adminInput = Object.freeze({
      sessionRef: copied.sessionRef,
      operationId: copied.operationRef.id,
      idempotencyKey: copied.idempotencyKey,
    });
    let response: unknown;
    try {
      response = await Reflect.apply(readByKeyRaw, raw, [adminInput]);
    } catch (error) {
      return mapDependencyError(error);
    }
    return projectCommandKeyResult(response, copied, owner);
  };
  const resolveForUse: ModelResolutionFreezePort["resolveForUse"] = async (request) => {
    const copied = copyUseInput(request);
    let response: unknown;
    try {
      response = await Reflect.apply(useRaw, raw, [copied]);
    } catch (error) {
      return mapDependencyError(error);
    }
    return projectRawUse(response, copied, owner);
  };
  return Object.freeze({ freeze, readBundle, readByCommandKey, resolveForUse });
}
