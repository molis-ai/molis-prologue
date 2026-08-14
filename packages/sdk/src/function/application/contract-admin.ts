import type { ExactRef } from "../../kernel/identity.js";
import type {
  ContractSchemaError,
  ContractSchemaIssueCode,
  ContractDefinition,
} from "../domain/contract.js";
import { compileContractDefinitionV1 } from "../domain/contract.js";
import type { ContractRepositoryPortV1 } from "../ports/contract-repository.js";

type ContractAdminListPage = Awaited<
  ReturnType<ContractRepositoryPortV1["list"]>
>;

declare const contractType: unique symbol;

export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly state: "active";
  readonly [contractType]?: T;
}

export interface DefinitionMutationReceipt<
  K extends "contract" | "product-function",
> {
  readonly previousRef: ExactRef<K>;
  readonly ref: ExactRef<K>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly state: "tombstoned";
}

export interface ContractCreateInput<T> {
  readonly definition: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractUpdateInput<T> {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly replacement: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractDeleteInput {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ContractListInput {
  readonly direction?: "input" | "output";
  readonly limit: number;
  readonly cursor?: string;
}

export type ContractAdminErrorCode =
  | "CONTRACT_INVALID"
  | "CONTRACT_ALREADY_EXISTS"
  | "CONTRACT_NOT_FOUND"
  | "CONTRACT_REVISION_CONFLICT"
  | "CONTRACT_IN_USE"
  | "IDEMPOTENCY_CONFLICT"
  | "CURSOR_INVALID"
  | "CONTRACT_ADMIN_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export type ContractAdminRetry = "never";
export type ContractAdminRecovery =
  | "fix_input"
  | "refresh_ref"
  | "remove_references"
  | "reconcile";

export interface ContractAdminError extends Error {
  readonly code: ContractAdminErrorCode;
  readonly retry: ContractAdminRetry;
  readonly recovery: ContractAdminRecovery;
  readonly contractRef?: ExactRef<"contract">;
  readonly issueRefs?: readonly Readonly<{
    code: string;
    path: string;
  }>[];
}

export interface ContractAdminServiceV1 {
  create<T>(input: ContractCreateInput<T>): Promise<ContractSnapshot<T>>;
  update<T>(input: ContractUpdateInput<T>): Promise<ContractSnapshot<T>>;
  delete(input: ContractDeleteInput): Promise<DefinitionMutationReceipt<"contract">>;
  get<T>(ref: ExactRef<"contract">): Promise<ContractSnapshot<T>>;
  list(input: ContractListInput): Promise<ContractAdminListPage>;
}

const CREATE_KEYS = Object.freeze(["definition", "idempotencyKey"] as const);
const UPDATE_KEYS = Object.freeze([
  "ref",
  "expectedRevision",
  "replacement",
  "idempotencyKey",
] as const);
const DELETE_KEYS = Object.freeze(["ref", "expectedRevision", "idempotencyKey"] as const);
const LIST_REQUIRED = Object.freeze(["limit"] as const);
const LIST_OPTIONAL = Object.freeze(["direction", "cursor"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const SERVICE_KEYS = Object.freeze(["repository"] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "definition",
  "schemaFingerprint",
  "limitsFingerprint",
  "definitionFingerprint",
  "state",
] as const);
const WRITE_RESULT_KEYS = Object.freeze([
  "snapshot",
  "commandFingerprint",
  "changedFieldsDigest",
  "mutationReceiptRef",
] as const);
const DELETE_RESULT_KEYS = Object.freeze([
  "previousRef",
  "tombstoneRef",
  "commandFingerprint",
  "mutationReceiptRef",
] as const);
const PAGE_REQUIRED_KEYS = Object.freeze(["items", "snapshotDigest"] as const);
const PAGE_OPTIONAL_KEYS = Object.freeze(["nextCursor"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const textEncoder = new TextEncoder();

type ErrorPolicy = Readonly<{
  retry: ContractAdminRetry;
  recovery: ContractAdminRecovery;
}>;

const ERROR_POLICY = Object.freeze({
  CONTRACT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }) satisfies ErrorPolicy,
  CONTRACT_ALREADY_EXISTS: Object.freeze({ retry: "never", recovery: "fix_input" }) satisfies ErrorPolicy,
  CONTRACT_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }) satisfies ErrorPolicy,
  CONTRACT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "refresh_ref" }) satisfies ErrorPolicy,
  CONTRACT_IN_USE: Object.freeze({ retry: "never", recovery: "remove_references" }) satisfies ErrorPolicy,
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }) satisfies ErrorPolicy,
  CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "refresh_ref" }) satisfies ErrorPolicy,
  CONTRACT_ADMIN_UNAVAILABLE: Object.freeze({ retry: "never", recovery: "reconcile" }) satisfies ErrorPolicy,
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }) satisfies ErrorPolicy,
} as const);

const ADMIN_SOURCE_POLICY: Readonly<Record<string, Readonly<{
  retry: string;
  recovery: string;
}>>> = Object.freeze({
  ADMIN_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RESOURCE_ALREADY_EXISTS: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RESOURCE_NOT_FOUND: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  REVISION_CONFLICT: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  RESOURCE_TOMBSTONED: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  RESOURCE_IN_USE: Object.freeze({ retry: "after_refresh", recovery: "remove_references" }),
  DELETE_NOT_ALLOWED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  QUERY_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CURSOR_INVALID: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  REF_STALE: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  FINGERPRINT_MISMATCH: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CONTRACT_MISMATCH: Object.freeze({ retry: "never", recovery: "contract_review" }),
});

const RUNTIME_SOURCE_POLICY: Readonly<Record<string, Readonly<{
  retry: string;
  recovery: string;
}>>> = Object.freeze({
  RUNTIME_OPTIONS_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  HOST_TRANSPORT_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  NOT_FOUND: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  STORAGE_CORRUPT: Object.freeze({ retry: "never", recovery: "manual_storage_repair" }),
  STORAGE_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  CLOCK_UNSAFE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
});

const CONTRACT_SCHEMA_ISSUE_CODES = Object.freeze([
  "CONTRACT_SHAPE_INVALID",
  "CONTRACT_ID_INVALID",
  "CONTRACT_DIRECTION_INVALID",
  "CONTRACT_DIALECT_UNSUPPORTED",
  "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID",
  "CONTRACT_LIMIT_INVALID",
  "SCHEMA_SHAPE_INVALID",
  "SCHEMA_UNSUPPORTED_KEYWORD",
  "SCHEMA_KEYWORD_INVALID",
  "SCHEMA_CONSTRAINT_INVALID",
  "SCHEMA_REFERENCE_INVALID",
  "SCHEMA_REFERENCE_MISSING",
  "SCHEMA_REFERENCE_CYCLE",
  "SCHEMA_LIMIT_EXCEEDED",
] as const);

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function hasExactStringKeys(
  keys: readonly PropertyKey[],
  expected: readonly string[],
): boolean {
  if (keys.length !== expected.length) {
    return false;
  }
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) {
      return false;
    }
  }
  return true;
}

function readClosedDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (!hasExactStringKeys(ownKeys, expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): Readonly<{ values: Record<string, unknown>; present: Record<string, boolean> }> | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    const allowed = new Set<string>([...required, ...optional]);
    if (ownKeys.length < required.length || ownKeys.length > required.length + optional.length) {
      return undefined;
    }
    const values: Record<string, unknown> = {};
    const present: Record<string, boolean> = {};
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowed.has(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values[key] = descriptor.value;
      present[key] = true;
    }
    for (const key of required) {
      if (!present[key]) {
        return undefined;
      }
    }
    return Object.freeze({ values, present });
  } catch {
    return undefined;
  }
}

function freezeRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function deepFreezeJson(value: unknown): unknown {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => deepFreezeJson(item)));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      out[key] = deepFreezeJson((value as Record<string, unknown>)[key]);
    }
    return Object.freeze(out);
  }
  return value;
}

function deepFreezeDefinition(definition: ContractDefinition): ContractDefinition {
  const limits = Object.freeze({ ...definition.limits });
  const schema = deepFreezeJson(definition.schema) as ContractDefinition["schema"];
  if (definition.semanticValidator !== undefined) {
    return Object.freeze({
      contractId: definition.contractId,
      direction: definition.direction,
      schemaDialect: definition.schemaDialect,
      schema,
      semanticValidator: Object.freeze({ ...definition.semanticValidator }),
      limits,
    });
  }
  return Object.freeze({
    contractId: definition.contractId,
    direction: definition.direction,
    schemaDialect: definition.schemaDialect,
    schema,
    limits,
  });
}

function detachSnapshot<T>(snapshot: ContractSnapshot<unknown>): ContractSnapshot<T> {
  return Object.freeze({
    ref: freezeRef(snapshot.ref),
    definition: deepFreezeDefinition(snapshot.definition),
    schemaFingerprint: snapshot.schemaFingerprint,
    limitsFingerprint: snapshot.limitsFingerprint,
    definitionFingerprint: snapshot.definitionFingerprint,
    state: "active" as const,
  }) as ContractSnapshot<T>;
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const bytes = textEncoder.encode(value).byteLength;
  return bytes >= 1 && bytes <= 64 && /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isCursor(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const bytes = textEncoder.encode(value).byteLength;
  return bytes >= 1 && bytes <= 4096;
}

function readContractRef(input: unknown): ExactRef<"contract"> | undefined {
  const values = readClosedDataValues(input, REF_KEYS);
  if (
    !values ||
    values[0] !== "contract" ||
    typeof values[1] !== "string" ||
    !isRevision(values[2])
  ) {
    return undefined;
  }
  return freezeRef({
    kind: "contract",
    id: values[1],
    revision: values[2],
  });
}

function createSchemaError(
  issueCode: ContractSchemaIssueCode,
  path: string,
): ContractSchemaError {
  const issueRefs = Object.freeze([
    Object.freeze({ code: issueCode, path }),
  ]);
  const error = new Error("CONTRACT_INVALID") as ContractSchemaError;
  Object.defineProperties(error, {
    name: { value: "ContractSchemaError", enumerable: false, writable: false, configurable: false },
    message: { value: "CONTRACT_INVALID", enumerable: false, writable: false, configurable: false },
    stack: { value: undefined, enumerable: false, writable: false, configurable: false },
    code: { value: "CONTRACT_INVALID", enumerable: true, writable: false, configurable: false },
    retry: { value: "never", enumerable: true, writable: false, configurable: false },
    recovery: { value: "fix_input", enumerable: true, writable: false, configurable: false },
    issueRefs: { value: issueRefs, enumerable: true, writable: false, configurable: false },
  });
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

function createAdminDomainError(input: Readonly<{
  code: ContractAdminErrorCode;
  contractRef?: ExactRef<"contract">;
  issueRefs?: readonly Readonly<{ code: string; path: string }>[];
}>): ContractAdminError {
  const policy = ERROR_POLICY[input.code];
  const error = new Error(input.code) as ContractAdminError;
  const props: PropertyDescriptorMap = {
    name: { value: "ContractAdminError", enumerable: false, writable: false, configurable: false },
    message: { value: input.code, enumerable: false, writable: false, configurable: false },
    stack: { value: undefined, enumerable: false, writable: false, configurable: false },
    code: { value: input.code, enumerable: true, writable: false, configurable: false },
    retry: { value: policy.retry, enumerable: true, writable: false, configurable: false },
    recovery: { value: policy.recovery, enumerable: true, writable: false, configurable: false },
  };
  if (input.contractRef !== undefined) {
    props.contractRef = {
      value: freezeRef(input.contractRef),
      enumerable: true,
      writable: false,
      configurable: false,
    };
  }
  if (input.issueRefs !== undefined) {
    props.issueRefs = {
      value: Object.freeze(input.issueRefs.map((issue) => Object.freeze({ ...issue }))),
      enumerable: true,
      writable: false,
      configurable: false,
    };
  }
  Object.defineProperties(error, props);
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

function inputInvalid(path: string): never {
  throw createAdminDomainError({
    code: "CONTRACT_INVALID",
    issueRefs: Object.freeze([
      Object.freeze({ code: "CONTRACT_ADMIN_INPUT_INVALID", path }),
    ]),
  });
}

function hasExactOwnStringKeys(input: object, expected: readonly string[]): boolean {
  try {
    const keys = Reflect.ownKeys(input);
    return hasExactStringKeys(keys, expected);
  } catch {
    return false;
  }
}

function readFrozenData(
  input: object,
  key: string,
  enumerable: boolean,
): unknown | undefined {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== enumerable ||
      descriptor.configurable !== false ||
      descriptor.writable !== false
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function hasCanonicalErrorBase(error: unknown, keys: readonly string[]): error is Error {
  if (typeof error !== "object" || error === null || !Object.isFrozen(error)) {
    return false;
  }
  try {
    return Object.getPrototypeOf(error) === Error.prototype && hasExactOwnStringKeys(error, keys);
  } catch {
    return false;
  }
}

function readFrozenRef(value: unknown): ExactRef<"contract"> | undefined {
  if (typeof value !== "object" || value === null || !Object.isFrozen(value)) {
    return undefined;
  }
  return readContractRef(value);
}

function readIssueRefs(
  error: Error,
  allowedCodes?: readonly string[],
): readonly Readonly<{ code: string; path: string }>[] | undefined {
  const raw = readFrozenData(error, "issueRefs", true);
  if (!Array.isArray(raw) || raw.length !== 1 || !Object.isFrozen(raw)) {
    return undefined;
  }
  const issue = raw[0];
  if (typeof issue !== "object" || issue === null || !Object.isFrozen(issue)) {
    return undefined;
  }
  if (!hasExactOwnStringKeys(issue, ["code", "path"])) {
    return undefined;
  }
  const code = readFrozenData(issue, "code", true);
  const path = readFrozenData(issue, "path", true);
  if (
    typeof code !== "string" ||
    typeof path !== "string" ||
    (allowedCodes !== undefined && !allowedCodes.includes(code))
  ) {
    return undefined;
  }
  return Object.freeze([Object.freeze({ code, path })]);
}

function isSchemaCompilerError(error: unknown): error is ContractSchemaError {
  if (!hasCanonicalErrorBase(error, ["name", "message", "stack", "code", "retry", "recovery", "issueRefs"])) {
    return false;
  }
  return readFrozenData(error, "name", false) === "Error" &&
    readFrozenData(error, "message", false) === "CONTRACT_INVALID" &&
    readFrozenData(error, "stack", false) === undefined &&
    readFrozenData(error, "code", true) === "CONTRACT_INVALID" &&
    readFrozenData(error, "retry", true) === "never" &&
    readFrozenData(error, "recovery", true) === "fix_input" &&
    readIssueRefs(error, CONTRACT_SCHEMA_ISSUE_CODES) !== undefined;
}

type CanonicalUpstreamError = Readonly<{
  code: string;
  ref?: ExactRef<"contract">;
  issueRefs?: readonly Readonly<{ code: string; path: string }>[];
}>;

function readCanonicalAdminSourceError(error: unknown): CanonicalUpstreamError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const optional = ["kind", "ref", "currentRevision", "causeRef"];
  const keys = ["message", "stack", "code", "retry", "recovery"];
  try {
    const ownKeys = Reflect.ownKeys(error);
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !Object.isFrozen(error) ||
      ownKeys.some((key) => typeof key !== "string" || !keys.includes(key) && !optional.includes(key)) ||
      !keys.every((key) => ownKeys.includes(key))
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const frozen = error as Error;
  const code = readFrozenData(frozen, "code", true);
  const retry = readFrozenData(frozen, "retry", true);
  const recovery = readFrozenData(frozen, "recovery", true);
  if (typeof code !== "string") {
    return undefined;
  }
  const policy = ADMIN_SOURCE_POLICY[code];
  if (
    !policy ||
    readFrozenData(frozen, "message", false) !== code ||
    readFrozenData(frozen, "stack", false) !== undefined ||
    retry !== policy.retry ||
    recovery !== policy.recovery
  ) {
    return undefined;
  }
  const kind = readFrozenData(frozen, "kind", true);
  const rawRef = readFrozenData(frozen, "ref", true);
  const rawCurrentRevision = readFrozenData(frozen, "currentRevision", true);
  const rawCauseRef = readFrozenData(frozen, "causeRef", true);
  if (
    (kind !== undefined && kind !== "contract") ||
    (Object.hasOwn(frozen, "kind") && kind === undefined) ||
    (Object.hasOwn(frozen, "ref") && rawRef === undefined) ||
    (Object.hasOwn(frozen, "currentRevision") && rawCurrentRevision === undefined) ||
    (Object.hasOwn(frozen, "causeRef") && rawCauseRef === undefined) ||
    (rawRef !== undefined && readFrozenRef(rawRef) === undefined) ||
    (rawCurrentRevision !== undefined &&
      (code !== "REVISION_CONFLICT" || !isRevision(rawCurrentRevision))) ||
    (rawCauseRef !== undefined &&
      (code !== "CONTRACT_MISMATCH" || typeof rawCauseRef !== "string"))
  ) {
    return undefined;
  }
  const ref = rawRef === undefined ? undefined : readFrozenRef(rawRef);
  return Object.freeze({ ...(ref !== undefined ? { ref } : {}), code });
}

function readCanonicalRuntimeSourceError(error: unknown): CanonicalUpstreamError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const required = ["name", "message", "stack", "code", "retry", "recovery"];
  const optional = ["safeRef", "causeRef", "currentRevision"];
  try {
    const ownKeys = Reflect.ownKeys(error);
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !Object.isFrozen(error) ||
      ownKeys.some((key) => typeof key !== "string" || !required.includes(key) && !optional.includes(key)) ||
      !required.every((key) => ownKeys.includes(key))
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const frozen = error as Error;
  const code = readFrozenData(frozen, "code", true);
  const retry = readFrozenData(frozen, "retry", true);
  const recovery = readFrozenData(frozen, "recovery", true);
  if (typeof code !== "string") {
    return undefined;
  }
  const policy = RUNTIME_SOURCE_POLICY[code];
  if (
    !policy ||
    readFrozenData(frozen, "name", false) !== "RuntimeHostError" ||
    readFrozenData(frozen, "message", false) !== code ||
    readFrozenData(frozen, "stack", false) !== undefined ||
    retry !== policy.retry ||
    recovery !== policy.recovery
  ) {
    return undefined;
  }
  const safeRef = readFrozenData(frozen, "safeRef", true);
  const causeRef = readFrozenData(frozen, "causeRef", true);
  const currentRevision = readFrozenData(frozen, "currentRevision", true);
  if (
    (Object.hasOwn(frozen, "safeRef") && typeof safeRef !== "string") ||
    (Object.hasOwn(frozen, "causeRef") && typeof causeRef !== "string") ||
    (Object.hasOwn(frozen, "currentRevision") &&
      (code !== "REVISION_CONFLICT" || !isRevision(currentRevision)))
  ) {
    return undefined;
  }
  return Object.freeze({ code });
}

function readCanonicalContractDomainError(error: unknown): CanonicalUpstreamError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const required = ["name", "message", "stack", "code", "retry", "recovery"];
  const optional = ["contractRef", "issueRefs"];
  try {
    const ownKeys = Reflect.ownKeys(error);
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !Object.isFrozen(error) ||
      ownKeys.some((key) => typeof key !== "string" || !required.includes(key) && !optional.includes(key)) ||
      !required.every((key) => ownKeys.includes(key))
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const frozen = error as Error;
  const code = readFrozenData(frozen, "code", true);
  const retry = readFrozenData(frozen, "retry", true);
  const recovery = readFrozenData(frozen, "recovery", true);
  if (typeof code !== "string" || !(code in ERROR_POLICY)) {
    return undefined;
  }
  const policy = ERROR_POLICY[code as ContractAdminErrorCode];
  if (
    !policy ||
    readFrozenData(frozen, "name", false) !== "ContractAdminError" ||
    readFrozenData(frozen, "message", false) !== code ||
    readFrozenData(frozen, "stack", false) !== undefined ||
    retry !== policy.retry ||
    recovery !== policy.recovery
  ) {
    return undefined;
  }
  const rawRef = readFrozenData(frozen, "contractRef", true);
  const issueRefs = Object.hasOwn(frozen, "issueRefs") ? readIssueRefs(frozen) : undefined;
  if (
    (Object.hasOwn(frozen, "contractRef") && readFrozenRef(rawRef) === undefined) ||
    (Object.hasOwn(frozen, "issueRefs") && issueRefs === undefined)
  ) {
    return undefined;
  }
  const ref = rawRef === undefined ? undefined : readFrozenRef(rawRef);
  return Object.freeze({
    ...(ref !== undefined ? { ref } : {}),
    ...(issueRefs !== undefined ? { issueRefs } : {}),
    code,
  });
}

function rethrowCompilerError(error: unknown): never {
  if (!isSchemaCompilerError(error)) {
    throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
  }
  const issues = readIssueRefs(error);
  if (!issues) {
    throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
  }
  // Rebuild exact closed ContractSchemaError shape.
  const rebuilt = createSchemaError(
    issues[0]!.code as ContractSchemaIssueCode,
    issues[0]!.path,
  );
  throw rebuilt;
}

function mapUpstreamError(
  error: unknown,
  context: Readonly<{
    contractRef?: ExactRef<"contract">;
    cursorPath?: boolean;
    invalidPath?: string;
  }>,
): never {
  // Preserve compiler errors with exact issue codes.
  if (isSchemaCompilerError(error)) {
    return rethrowCompilerError(error);
  }
  const source =
    readCanonicalContractDomainError(error) ??
    readCanonicalAdminSourceError(error) ??
    readCanonicalRuntimeSourceError(error);
  if (!source) {
    throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
  }
  const { code } = source;

  // A canonical Contract domain error can only be reconstructed, never leaked.
  if (
    code === "CONTRACT_INVALID" ||
    code === "CONTRACT_ALREADY_EXISTS" ||
    code === "CONTRACT_NOT_FOUND" ||
    code === "CONTRACT_REVISION_CONFLICT" ||
    code === "CONTRACT_IN_USE" ||
    code === "IDEMPOTENCY_CONFLICT" ||
    code === "CURSOR_INVALID" ||
    code === "CONTRACT_ADMIN_UNAVAILABLE" ||
    code === "RECONCILIATION_REQUIRED"
  ) {
    if (code === "CURSOR_INVALID") {
      throw createAdminDomainError({
        code: "CURSOR_INVALID",
        issueRefs: Object.freeze([
          Object.freeze({ code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/cursor" }),
        ]),
      });
    }
    if (code === "CONTRACT_INVALID") {
      const issues = source.issueRefs;
      if (issues) {
        throw createAdminDomainError({ code: "CONTRACT_INVALID", issueRefs: issues });
      }
      throw createAdminDomainError({
        code: "CONTRACT_INVALID",
        issueRefs: Object.freeze([
          Object.freeze({ code: "CONTRACT_ADMIN_INPUT_INVALID", path: "" }),
        ]),
      });
    }
    const withRef =
      code === "CONTRACT_NOT_FOUND" ||
      code === "CONTRACT_REVISION_CONFLICT" ||
      code === "CONTRACT_IN_USE"
        ? context.contractRef
        : undefined;
    throw createAdminDomainError({
      code,
      ...(withRef !== undefined ? { contractRef: withRef } : {}),
    });
  }

  switch (code) {
    case "ADMIN_INPUT_INVALID":
    case "QUERY_INVALID":
    case "RUNTIME_OPTIONS_INVALID":
      if (context.cursorPath || context.invalidPath !== undefined) {
        throw createAdminDomainError({
          code: "CONTRACT_INVALID",
          issueRefs: Object.freeze([
            Object.freeze({
              code: "CONTRACT_ADMIN_INPUT_INVALID",
              path: context.invalidPath ?? "/cursor",
            }),
          ]),
        });
      }
      throw createAdminDomainError({
        code: "CONTRACT_INVALID",
        issueRefs: Object.freeze([
          Object.freeze({ code: "CONTRACT_ADMIN_INPUT_INVALID", path: "" }),
        ]),
      });
    case "RESOURCE_ALREADY_EXISTS":
      throw createAdminDomainError({ code: "CONTRACT_ALREADY_EXISTS" });
    case "RESOURCE_NOT_FOUND":
    case "RESOURCE_TOMBSTONED":
    case "NOT_FOUND": {
      const ref = context.contractRef ?? source.ref;
      throw createAdminDomainError({
        code: "CONTRACT_NOT_FOUND",
        ...(ref !== undefined ? { contractRef: ref } : {}),
      });
    }
    case "REVISION_CONFLICT":
    case "REF_STALE":
    case "FINGERPRINT_MISMATCH": {
      const ref = context.contractRef ?? source.ref;
      throw createAdminDomainError({
        code: "CONTRACT_REVISION_CONFLICT",
        ...(ref !== undefined ? { contractRef: ref } : {}),
      });
    }
    case "RESOURCE_IN_USE": {
      const ref = context.contractRef ?? source.ref;
      throw createAdminDomainError({
        code: "CONTRACT_IN_USE",
        ...(ref !== undefined ? { contractRef: ref } : {}),
      });
    }
    case "IDEMPOTENCY_CONFLICT":
      throw createAdminDomainError({ code: "IDEMPOTENCY_CONFLICT" });
    case "CURSOR_INVALID":
      throw createAdminDomainError({
        code: "CURSOR_INVALID",
        issueRefs: Object.freeze([
          Object.freeze({ code: "CONTRACT_ADMIN_INPUT_INVALID", path: "/cursor" }),
        ]),
      });
    case "STORAGE_UNAVAILABLE":
    case "CLOCK_UNSAFE":
    case "HOST_TRANSPORT_UNAVAILABLE":
      throw createAdminDomainError({ code: "CONTRACT_ADMIN_UNAVAILABLE" });
    default:
      throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
  }
}

function sameRef(
  left: ExactRef<"contract">,
  right: ExactRef<"contract">,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function validateSnapshot(
  raw: unknown,
  expectedRef?: ExactRef<"contract">,
): ContractSnapshot<unknown> | undefined {
  if (typeof raw !== "object" || raw === null || !Object.isFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, SNAPSHOT_KEYS);
  if (!values) {
    return undefined;
  }
  const ref = readFrozenRef(values[0]);
  const definition = values[1];
  const schemaFingerprint = values[2];
  const limitsFingerprint = values[3];
  const definitionFingerprint = values[4];
  const state = values[5];
  if (
    ref === undefined ||
    state !== "active" ||
    !isDigest(schemaFingerprint) ||
    !isDigest(limitsFingerprint) ||
    !isDigest(definitionFingerprint) ||
    (expectedRef !== undefined && !sameRef(ref, expectedRef))
  ) {
    return undefined;
  }
  let compiled;
  try {
    compiled = compileContractDefinitionV1(definition);
  } catch {
    return undefined;
  }
  if (
    compiled.definition.contractId !== ref.id ||
    compiled.compiledSchema.schemaFingerprint !== schemaFingerprint ||
    compiled.limitsFingerprint !== limitsFingerprint ||
    compiled.definitionFingerprint !== definitionFingerprint
  ) {
    return undefined;
  }
  return Object.freeze({
    ref,
    definition: deepFreezeDefinition(compiled.definition),
    schemaFingerprint,
    limitsFingerprint,
    definitionFingerprint,
    state: "active" as const,
  });
}

function validateReceiptRef(raw: unknown): ExactRef<"admin-mutation-receipt"> | undefined {
  if (typeof raw !== "object" || raw === null || !Object.isFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, REF_KEYS);
  if (
    !values ||
    values[0] !== "admin-mutation-receipt" ||
    !isDigest(values[1]) ||
    values[2] !== 2
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "admin-mutation-receipt" as const,
    id: values[1],
    revision: 2 as const,
  });
}

function validateWriteResult(
  raw: unknown,
  expectedRef: ExactRef<"contract">,
): ContractSnapshot<unknown> | undefined {
  if (typeof raw !== "object" || raw === null || !Object.isFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, WRITE_RESULT_KEYS);
  if (!values || !isDigest(values[1]) || !isDigest(values[2]) || !validateReceiptRef(values[3])) {
    return undefined;
  }
  return validateSnapshot(values[0], expectedRef);
}

function validateDeleteResult(
  raw: unknown,
  expectedPreviousRef: ExactRef<"contract">,
): DefinitionMutationReceipt<"contract"> | undefined {
  if (typeof raw !== "object" || raw === null || !Object.isFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, DELETE_RESULT_KEYS);
  if (!values || !isDigest(values[2])) {
    return undefined;
  }
  const previousRef = readFrozenRef(values[0]);
  const tombstoneRef = readFrozenRef(values[1]);
  const mutationReceiptRef = validateReceiptRef(values[3]);
  if (
    previousRef === undefined ||
    tombstoneRef === undefined ||
    mutationReceiptRef === undefined ||
    !sameRef(previousRef, expectedPreviousRef) ||
    tombstoneRef.id !== expectedPreviousRef.id ||
    tombstoneRef.revision !== expectedPreviousRef.revision + 1
  ) {
    return undefined;
  }
  return Object.freeze({
    previousRef,
    ref: tombstoneRef,
    commandFingerprint: values[2],
    mutationReceiptRef,
    state: "tombstoned" as const,
  });
}

function validatePage(
  raw: unknown,
  limit: number,
): ContractAdminListPage | undefined {
  if (typeof raw !== "object" || raw === null || !Object.isFrozen(raw)) {
    return undefined;
  }
  const parsed = readClosedOptional(raw, PAGE_REQUIRED_KEYS, PAGE_OPTIONAL_KEYS);
  if (!parsed || !Array.isArray(parsed.values.items) || !Object.isFrozen(parsed.values.items)) {
    return undefined;
  }
  const rawItems = parsed.values.items;
  if (rawItems.length > limit) {
    return undefined;
  }
  const items: ContractSnapshot<unknown>[] = [];
  const seenRefs = new Set<string>();
  for (const item of rawItems) {
    const snapshot = validateSnapshot(item);
    if (!snapshot) {
      return undefined;
    }
    const key = `${snapshot.ref.id}\u0000${snapshot.ref.revision}`;
    if (seenRefs.has(key)) {
      return undefined;
    }
    seenRefs.add(key);
    items.push(snapshot);
  }
  const snapshotDigest = parsed.values.snapshotDigest;
  if (!isDigest(snapshotDigest)) {
    return undefined;
  }
  const output: {
    items: readonly ContractSnapshot<unknown>[];
    snapshotDigest: `sha256:${string}`;
    nextCursor?: string;
  } = {
    items: Object.freeze(items),
    snapshotDigest,
  };
  if (parsed.present.nextCursor) {
    const nextCursor = parsed.values.nextCursor;
    if (!isCursor(nextCursor)) {
      return undefined;
    }
    output.nextCursor = nextCursor;
  }
  return Object.freeze(output);
}

export function createContractAdminServiceV1(input: Readonly<{
  repository: ContractRepositoryPortV1;
}>): ContractAdminServiceV1 {
  const values = readClosedDataValues(input, SERVICE_KEYS);
  if (!values) {
    return inputInvalid("");
  }
  const repository = values[0] as ContractRepositoryPortV1;
  if (
    typeof repository !== "object" ||
    repository === null ||
    typeof repository.create !== "function" ||
    typeof repository.update !== "function" ||
    typeof repository.delete !== "function" ||
    typeof repository.get !== "function" ||
    typeof repository.list !== "function"
  ) {
    return inputInvalid("");
  }

  const create = async <T>(raw: ContractCreateInput<T>): Promise<ContractSnapshot<T>> => {
    const parsed = readClosedDataValues(raw, CREATE_KEYS);
    if (!parsed) {
      return inputInvalid("");
    }
    const definition = parsed[0];
    const idempotencyKey = parsed[1];
    if (!isIdempotencyKey(idempotencyKey)) {
      // Compiler-first when both illegal: compile before key check only if definition is object.
      // WO: definition与key同时非法时compiler issue优先
      try {
        compileContractDefinitionV1(definition);
      } catch (error) {
        return rethrowCompilerError(error);
      }
      return inputInvalid("/idempotencyKey");
    }
    let compiled;
    try {
      compiled = compileContractDefinitionV1(definition);
    } catch (error) {
      return rethrowCompilerError(error);
    }
    try {
      const result = await repository.create({
        resourceId: compiled.definition.contractId,
        compiled,
        idempotencyKey,
      });
      const snapshot = validateWriteResult(
        result,
        Object.freeze({
          kind: "contract" as const,
          id: compiled.definition.contractId,
          revision: 1,
        }),
      );
      if (!snapshot) {
        throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
      }
      return detachSnapshot<T>(snapshot);
    } catch (error) {
      return mapUpstreamError(error, {});
    }
  };

  const update = async <T>(raw: ContractUpdateInput<T>): Promise<ContractSnapshot<T>> => {
    const parsed = readClosedDataValues(raw, UPDATE_KEYS);
    if (!parsed) {
      return inputInvalid("");
    }
    const ref = readContractRef(parsed[0]);
    const expectedRevision = parsed[1];
    const replacement = parsed[2];
    const idempotencyKey = parsed[3];
    if (ref === undefined) {
      return inputInvalid("/ref");
    }
    if (!isRevision(expectedRevision) || ref.revision !== expectedRevision) {
      return inputInvalid("/expectedRevision");
    }
    if (expectedRevision > 2_147_483_646) {
      throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
    }
    if (!isIdempotencyKey(idempotencyKey)) {
      try {
        compileContractDefinitionV1(replacement);
      } catch (error) {
        return rethrowCompilerError(error);
      }
      return inputInvalid("/idempotencyKey");
    }
    let compiled;
    try {
      compiled = compileContractDefinitionV1(replacement);
    } catch (error) {
      return rethrowCompilerError(error);
    }
    // Rename forbidden before any Admin mutation.
    if (compiled.definition.contractId !== ref.id) {
      throw createSchemaError("CONTRACT_ID_INVALID", "/replacement/contractId");
    }
    try {
      const result = await repository.update({
        ref,
        expectedRevision,
        replacement: compiled,
        idempotencyKey,
      });
      const snapshot = validateWriteResult(
        result,
        Object.freeze({
          kind: "contract" as const,
          id: ref.id,
          revision: expectedRevision + 1,
        }),
      );
      if (!snapshot) {
        throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
      }
      return detachSnapshot<T>(snapshot);
    } catch (error) {
      return mapUpstreamError(error, {
        contractRef: ref,
        invalidPath: "/replacement",
      });
    }
  };

  const deleteMethod = async (
    raw: ContractDeleteInput,
  ): Promise<DefinitionMutationReceipt<"contract">> => {
    const parsed = readClosedDataValues(raw, DELETE_KEYS);
    if (!parsed) {
      return inputInvalid("");
    }
    const ref = readContractRef(parsed[0]);
    const expectedRevision = parsed[1];
    const idempotencyKey = parsed[2];
    if (ref === undefined) {
      return inputInvalid("/ref");
    }
    if (!isRevision(expectedRevision) || ref.revision !== expectedRevision) {
      return inputInvalid("/expectedRevision");
    }
    if (expectedRevision > 2_147_483_646) {
      throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
    }
    if (!isIdempotencyKey(idempotencyKey)) {
      return inputInvalid("/idempotencyKey");
    }
    try {
      const result = await repository.delete({
        ref,
        expectedRevision,
        idempotencyKey,
      });
      const receipt = validateDeleteResult(result, ref);
      if (!receipt) {
        throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
      }
      return receipt;
    } catch (error) {
      return mapUpstreamError(error, { contractRef: ref });
    }
  };

  const get = async <T>(raw: ExactRef<"contract">): Promise<ContractSnapshot<T>> => {
    const ref = readContractRef(raw);
    if (ref === undefined) {
      return inputInvalid("");
    }
    try {
      const snapshot = await repository.get(ref);
      const validated = validateSnapshot(snapshot, ref);
      if (!validated) {
        throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
      }
      return detachSnapshot<T>(validated);
    } catch (error) {
      return mapUpstreamError(error, { contractRef: ref });
    }
  };

  const list = async (
    raw: ContractListInput,
  ): Promise<ContractAdminListPage> => {
    const parsed = readClosedOptional(raw, LIST_REQUIRED, LIST_OPTIONAL);
    if (!parsed) {
      return inputInvalid("");
    }
    const limit = parsed.values.limit;
    if (
      typeof limit !== "number" ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 200
    ) {
      return inputInvalid("/limit");
    }
    let direction: "input" | "output" | null = null;
    if (parsed.present.direction) {
      const d = parsed.values.direction;
      if (d !== "input" && d !== "output") {
        return inputInvalid("/direction");
      }
      direction = d;
    }
    let cursor: string | undefined;
    if (parsed.present.cursor) {
      if (!isCursor(parsed.values.cursor)) {
        return inputInvalid("/cursor");
      }
      cursor = parsed.values.cursor as string;
    }
    const filter = Object.freeze({
      schemaVersion: 1 as const,
      direction,
    });
    const request: {
      filter: { schemaVersion: 1; direction: "input" | "output" | null };
      limit: number;
      cursor?: string;
    } = { filter, limit };
    if (cursor !== undefined) {
      request.cursor = cursor;
    }
    try {
      const page = await repository.list(Object.freeze(request));
      const validated = validatePage(page, limit);
      if (!validated) {
        throw createAdminDomainError({ code: "RECONCILIATION_REQUIRED" });
      }
      return validated;
    } catch (error) {
      return mapUpstreamError(error, { cursorPath: cursor !== undefined });
    }
  };

  return Object.freeze({
    create,
    update,
    delete: deleteMethod,
    get,
    list,
  });
}
