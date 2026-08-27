import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import type { OwnerScope } from "../kernel/identity.js";
import type { SchemaMigrationHostPort } from "../kernel/store.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import type { RuntimeHostError, RuntimeHostErrorCode } from "../kernel/runtime-error.js";

type CatalogStep = Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>;

type VerifiedStepReceipt = Readonly<{
  stepId: string;
  state: "verified";
  digest: string;
}>;

type MigrationResult = Readonly<{
  currentVersion: number;
  targetVersion: number;
  stepReceipts: readonly VerifiedStepReceipt[];
}>;

type CapturedMigrationHost = Readonly<{
  inspect: SchemaMigrationHostPort["inspect"];
  apply: SchemaMigrationHostPort["apply"];
}>;

type InvocationSnapshot = Readonly<{
  owner: OwnerScope;
  namespace: string;
  targetVersion: number;
  leaseFence: bigint;
  idempotencyKey: string;
}>;

const FACTORY_KEYS = ["host", "catalog"] as const;
const HOST_KEYS = ["inspect", "apply"] as const;
const CATALOG_STEP_KEYS = ["stepId", "fromVersion", "toVersion"] as const;
const INVOCATION_KEYS = ["owner", "namespace", "targetVersion", "leaseFence", "idempotencyKey"] as const;
const OWNER_SCOPE_KEYS = ["appId", "ownerSubjectId"] as const;
const INSPECT_RECEIPT_KEYS = ["currentVersion", "integrityDigest"] as const;
const APPLY_RECEIPT_KEYS = ["currentVersion", "targetVersion", "stepReceipts"] as const;
const STEP_RECEIPT_KEYS = ["stepId", "state", "digest"] as const;

const CURRENT_RUNTIME_MIGRATION_CATALOG = Object.freeze([
  Object.freeze({
    stepId: "runtime-schema.compat-epoch:0-1",
    fromVersion: 0,
    toVersion: 1,
  }),
] as const);

const MAX_SCHEMA_VERSION = 2_147_483_647;
const MAX_FENCE = 18_446_744_073_709_551_615n;
const MIGRATION_SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CANONICAL_DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ERROR_REF = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function rejectPath(): never {
  throw createRuntimeHostError("SCHEMA_PATH_UNAVAILABLE");
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }

    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }

    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArrayDataValues(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }

    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }

    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }

    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }

    for (const ownKey of ownKeys) {
      if (ownKey === "length") {
        continue;
      }
      if (typeof ownKey !== "string") {
        return undefined;
      }
      const index = Number(ownKey);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= length ||
        String(index) !== ownKey
      ) {
        return undefined;
      }
    }

    return values;
  } catch {
    return undefined;
  }
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isMigrationSafeId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    MIGRATION_SAFE_ID.test(value);
}

function isCanonicalDigest(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_DIGEST.test(value);
}

function isSchemaVersion(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_SCHEMA_VERSION;
}

function isTargetVersion(value: unknown): value is number {
  return isSchemaVersion(value) && value >= 1;
}

function isFence(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= MAX_FENCE;
}

function snapshotCatalog(input: unknown): readonly CatalogStep[] {
  const rowInputs = readDenseArrayDataValues(input);
  if (!rowInputs) {
    return rejectPath();
  }

  const stepIds = new Set<string>();
  const fromVersions = new Set<number>();
  const edges = new Set<string>();
  const rows: CatalogStep[] = [];

  for (const rowInput of rowInputs) {
    const values = readExactDataValues(rowInput, CATALOG_STEP_KEYS);
    if (!values) {
      return rejectPath();
    }

    const stepId = values[0];
    const fromVersion = values[1];
    const toVersion = values[2];
    if (
      !isMigrationSafeId(stepId) ||
      !isSchemaVersion(fromVersion) ||
      !isSchemaVersion(toVersion) ||
      fromVersion === MAX_SCHEMA_VERSION ||
      toVersion !== fromVersion + 1
    ) {
      return rejectPath();
    }

    const edge = `${fromVersion}:${toVersion}`;
    if (stepIds.has(stepId) || fromVersions.has(fromVersion) || edges.has(edge)) {
      return rejectPath();
    }

    stepIds.add(stepId);
    fromVersions.add(fromVersion);
    edges.add(edge);
    rows.push(Object.freeze({ stepId, fromVersion, toVersion }));
  }

  rows.sort((left, right) => left.fromVersion - right.fromVersion);
  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1];
    const current = rows[index];
    if (!previous || !current || previous.toVersion !== current.fromVersion) {
      return rejectPath();
    }
  }

  return Object.freeze(rows);
}

function captureHost(input: unknown): CapturedMigrationHost {
  const values = readExactDataValues(input, HOST_KEYS);
  if (!values || typeof values[0] !== "function" || typeof values[1] !== "function") {
    return rejectOptions();
  }

  try {
    const inspect = Function.prototype.bind.call(
      values[0] as SchemaMigrationHostPort["inspect"],
      input,
    ) as SchemaMigrationHostPort["inspect"];
    const apply = Function.prototype.bind.call(
      values[1] as SchemaMigrationHostPort["apply"],
      input,
    ) as SchemaMigrationHostPort["apply"];
    return Object.freeze({ inspect, apply });
  } catch {
    return rejectOptions();
  }
}

function snapshotInvocation(input: unknown): InvocationSnapshot {
  const values = readExactDataValues(input, INVOCATION_KEYS);
  if (!values) {
    return rejectOptions();
  }

  const ownerValues = readExactDataValues(values[0], OWNER_SCOPE_KEYS);
  if (!ownerValues || typeof ownerValues[0] !== "string" || typeof ownerValues[1] !== "string") {
    return rejectOptions();
  }

  const owner = Object.freeze({
    appId: ownerValues[0],
    ownerSubjectId: ownerValues[1],
  });
  let derivedNamespace: string;
  try {
    derivedNamespace = deriveOwnerNamespaceDigest(owner);
  } catch {
    return rejectOptions();
  }

  const namespace = values[1];
  const targetVersion = values[2];
  const leaseFence = values[3];
  const idempotencyKey = values[4];
  if (
    !isCanonicalDigest(namespace) ||
    namespace !== derivedNamespace ||
    !isTargetVersion(targetVersion) ||
    !isFence(leaseFence) ||
    !isMigrationSafeId(idempotencyKey)
  ) {
    return rejectOptions();
  }

  return Object.freeze({
    owner,
    namespace,
    targetVersion,
    leaseFence,
    idempotencyKey,
  });
}

function planPath(
  catalog: readonly CatalogStep[],
  currentVersion: number,
  targetVersion: number,
): readonly string[] | undefined {
  const stepIds: string[] = [];
  let version = currentVersion;

  while (version < targetVersion) {
    let step: CatalogStep | undefined;
    for (const candidate of catalog) {
      if (candidate.fromVersion === version) {
        step = candidate;
        break;
      }
    }

    if (!step || step.toVersion !== version + 1 || version === MAX_SCHEMA_VERSION) {
      return undefined;
    }
    stepIds.push(step.stepId);
    version = step.toVersion;
  }

  return Object.freeze(stepIds);
}

function createResult(
  targetVersion: number,
  stepReceipts: readonly VerifiedStepReceipt[],
): MigrationResult {
  return Object.freeze({
    currentVersion: targetVersion,
    targetVersion,
    stepReceipts: Object.freeze([...stepReceipts]),
  });
}

function projectApplyResponse(
  response: unknown,
  command: Readonly<{
    owner: OwnerScope;
    namespace: string;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
    leaseFence: bigint;
    idempotencyKey: string;
  }>,
): MigrationResult {
  const values = readExactDataValues(response, APPLY_RECEIPT_KEYS);
  if (!values) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }

  const currentVersion = values[0];
  const targetVersion = values[1];
  const receiptInputs = readDenseArrayDataValues(values[2]);
  if (
    !isSchemaVersion(currentVersion) ||
    !isTargetVersion(targetVersion) ||
    currentVersion !== command.targetVersion ||
    targetVersion !== command.targetVersion ||
    !receiptInputs ||
    receiptInputs.length !== command.stepIds.length
  ) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }

  const receipts: VerifiedStepReceipt[] = [];
  for (let index = 0; index < receiptInputs.length; index += 1) {
    const values = readExactDataValues(receiptInputs[index], STEP_RECEIPT_KEYS);
    const expectedStepId = command.stepIds[index];
    if (
      !values ||
      expectedStepId === undefined ||
      values[0] !== expectedStepId ||
      values[1] !== "verified" ||
      !isCanonicalDigest(values[2])
    ) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    receipts.push(Object.freeze({
      stepId: expectedStepId,
      state: "verified",
      digest: values[2],
    }));
  }

  return createResult(command.targetVersion, Object.freeze(receipts));
}

function readOwnDataProperty(input: unknown, key: string): PropertyDescriptor | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }

  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor)) {
      return undefined;
    }
    return descriptor;
  } catch {
    return undefined;
  }
}

function isSafeErrorRef(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    SAFE_ERROR_REF.test(value);
}

function isForwardedHostCode(value: unknown): value is RuntimeHostErrorCode {
  return value === "HOST_TRANSPORT_UNAVAILABLE" ||
    value === "HOST_RESPONSE_INVALID" ||
    value === "STORAGE_UNAVAILABLE" ||
    value === "STORAGE_CORRUPT" ||
    value === "MIGRATION_LEASE_LOST" ||
    value === "MIGRATION_STEP_FAILED" ||
    value === "IDEMPOTENCY_CONFLICT";
}

function readSafeErrorContext(input: unknown): Readonly<{ safeRef?: string; causeRef?: string }> | undefined {
  const safeRefDescriptor = readOwnDataProperty(input, "safeRef");
  const causeRefDescriptor = readOwnDataProperty(input, "causeRef");
  if (
    (safeRefDescriptor !== undefined && !isSafeErrorRef(safeRefDescriptor.value)) ||
    (causeRefDescriptor !== undefined && !isSafeErrorRef(causeRefDescriptor.value))
  ) {
    return undefined;
  }

  const context: { safeRef?: string; causeRef?: string } = {};
  if (safeRefDescriptor !== undefined) {
    context.safeRef = safeRefDescriptor.value as string;
  }
  if (causeRefDescriptor !== undefined) {
    context.causeRef = causeRefDescriptor.value as string;
  }
  return Object.freeze(context);
}

function normalizeHostFailure(error: unknown): RuntimeHostError {
  const codeDescriptor = readOwnDataProperty(error, "code");
  if (!codeDescriptor || !isForwardedHostCode(codeDescriptor.value)) {
    return createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }

  const context = readSafeErrorContext(error);
  return createRuntimeHostError(codeDescriptor.value, context);
}

export function getCurrentRuntimeMigrationCatalog(): readonly Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>[] {
  const step = CURRENT_RUNTIME_MIGRATION_CATALOG[0];
  return Object.freeze([
    Object.freeze({
      stepId: step.stepId,
      fromVersion: step.fromVersion,
      toVersion: step.toVersion,
    }),
  ]);
}

export function snapshotSchemaApplyInput(
  input: unknown,
  form: "mutation" | "inspection",
): Readonly<{
  form: "inspection";
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  namespace: string;
  currentVersion: number;
  targetVersion: number;
  stepIds: readonly string[];
  idempotencyKey: string;
}> | Readonly<{
  form: "mutation";
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  namespace: string;
  currentVersion: number;
  targetVersion: number;
  stepIds: readonly string[];
  leaseFence: bigint;
  idempotencyKey: string;
}> {
  if (form !== "mutation" && form !== "inspection") {
    return rejectOptions();
  }
  const expectedKeys = form === "mutation"
    ? [
      "owner",
      "namespace",
      "currentVersion",
      "targetVersion",
      "stepIds",
      "leaseFence",
      "idempotencyKey",
    ] as const
    : [
      "owner",
      "namespace",
      "currentVersion",
      "targetVersion",
      "stepIds",
      "idempotencyKey",
    ] as const;
  const values = readExactDataValues(input, expectedKeys);
  if (!values) {
    return rejectOptions();
  }
  const ownerValues = readExactDataValues(values[0], OWNER_SCOPE_KEYS);
  if (!ownerValues || typeof ownerValues[0] !== "string" || typeof ownerValues[1] !== "string") {
    return rejectOptions();
  }
  const owner = Object.freeze({
    appId: ownerValues[0],
    ownerSubjectId: ownerValues[1],
  });
  let ownerDigest: string;
  try {
    ownerDigest = deriveOwnerNamespaceDigest(owner);
  } catch {
    return rejectOptions();
  }
  const namespace = values[1];
  const currentVersion = values[2];
  const targetVersion = values[3];
  const rawStepIds = readDenseArrayDataValues(values[4]);
  const leaseFence = form === "mutation" ? values[5] : undefined;
  const idempotencyKey = values[form === "mutation" ? 6 : 5];
  if (
    !isCanonicalDigest(ownerDigest) ||
    namespace !== ownerDigest ||
    !isSchemaVersion(currentVersion) ||
    currentVersion >= MAX_SCHEMA_VERSION ||
    !isTargetVersion(targetVersion) ||
    targetVersion <= currentVersion ||
    !rawStepIds ||
    rawStepIds.length !== targetVersion - currentVersion ||
    (form === "mutation" && !isFence(leaseFence)) ||
    !isMigrationSafeId(idempotencyKey)
  ) {
    return rejectOptions();
  }
  const stepIds: string[] = [];
  const seen = new Set<string>();
  for (const stepId of rawStepIds) {
    if (!isMigrationSafeId(stepId) || seen.has(stepId)) {
      return rejectOptions();
    }
    seen.add(stepId);
    stepIds.push(stepId);
  }
  const frozenSteps = Object.freeze(stepIds);
  if (form === "mutation") {
    return Object.freeze({
      form,
      owner,
      ownerDigest: ownerDigest as `sha256:${string}`,
      namespace,
      currentVersion,
      targetVersion,
      stepIds: frozenSteps,
      leaseFence: leaseFence as bigint,
      idempotencyKey,
    });
  }
  return Object.freeze({
    form,
    owner,
    ownerDigest: ownerDigest as `sha256:${string}`,
    namespace,
    currentVersion,
    targetVersion,
    stepIds: frozenSteps,
    idempotencyKey,
  });
}

export function createSchemaMigrationCoordinator(input: Readonly<{
  host: SchemaMigrationHostPort;
  catalog: readonly Readonly<{
    stepId: string;
    fromVersion: number;
    toVersion: number;
  }>[];
}>): Readonly<{
  inspectAndMigrate(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    targetVersion: number;
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string;
      state: "verified";
      digest: string;
    }>[];
  }>>;
}> {
  const factoryValues = readExactDataValues(input, FACTORY_KEYS);
  if (!factoryValues) {
    return rejectOptions();
  }

  const host = captureHost(factoryValues[0]);
  const catalog = snapshotCatalog(factoryValues[1]);

  async function inspectAndMigrate(invocationInput: Readonly<{
    owner: OwnerScope;
    namespace: string;
    targetVersion: number;
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<MigrationResult> {
    const invocation = snapshotInvocation(invocationInput);
    const inspectCommand = Object.freeze({
      owner: invocation.owner,
      namespace: invocation.namespace,
    });

    let inspectResponse: Readonly<{ currentVersion: number; integrityDigest: string }>;
    try {
      inspectResponse = await host.inspect(inspectCommand);
    } catch (error: unknown) {
      throw normalizeHostFailure(error);
    }

    const inspectValues = readExactDataValues(inspectResponse, INSPECT_RECEIPT_KEYS);
    if (!inspectValues || !isSchemaVersion(inspectValues[0]) || !isCanonicalDigest(inspectValues[1])) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const currentVersion = inspectValues[0];

    if (currentVersion === invocation.targetVersion) {
      return createResult(invocation.targetVersion, Object.freeze([]));
    }
    if (currentVersion > invocation.targetVersion) {
      throw createRuntimeHostError("SCHEMA_NEWER_THAN_RUNTIME");
    }

    const stepIds = planPath(catalog, currentVersion, invocation.targetVersion);
    if (!stepIds) {
      throw createRuntimeHostError("SCHEMA_PATH_UNAVAILABLE");
    }

    const applySnapshot = snapshotSchemaApplyInput({
      owner: invocation.owner,
      namespace: invocation.namespace,
      currentVersion,
      targetVersion: invocation.targetVersion,
      stepIds,
      leaseFence: invocation.leaseFence,
      idempotencyKey: invocation.idempotencyKey,
    }, "mutation");
    if (applySnapshot.form !== "mutation") {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
    const applyCommand = Object.freeze({
      owner: applySnapshot.owner,
      namespace: applySnapshot.namespace,
      currentVersion: applySnapshot.currentVersion,
      targetVersion: applySnapshot.targetVersion,
      stepIds: applySnapshot.stepIds,
      leaseFence: applySnapshot.leaseFence,
      idempotencyKey: applySnapshot.idempotencyKey,
    });

    let applyResponse: Readonly<{
      currentVersion: number;
      targetVersion: number;
      stepReceipts: readonly Readonly<{
        stepId: string;
        state: "prepared" | "applied" | "verified";
        digest: string;
      }>[];
    }>;
    try {
      applyResponse = await host.apply(applyCommand);
    } catch (error: unknown) {
      throw normalizeHostFailure(error);
    }

    return projectApplyResponse(applyResponse, applyCommand);
  }

  return Object.freeze({ inspectAndMigrate });
}
