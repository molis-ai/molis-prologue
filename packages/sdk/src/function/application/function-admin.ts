import type { ExactRef } from "../../kernel/identity.js";
import type { DefinitionMutationReceipt } from "./contract-admin.js";
import {
  compileProductFunctionDefinitionV1,
  productFunctionContractReferenceDigestV1,
  type CompiledProductFunctionDefinitionV1,
  type ProductFunctionContractReferenceV1,
  type ProductFunctionDefinition,
  type ProductFunctionDefinitionIssueCodeV1,
} from "../domain/product-function.js";
import type { ProductFunctionRepositoryPortV1 } from "../ports/function-repository.js";

type ProductFunctionAdminListPage = Awaited<
  ReturnType<ProductFunctionRepositoryPortV1["list"]>
>;

export interface ProductFunctionSnapshot {
  readonly ref: ExactRef<"product-function">;
  readonly definition: ProductFunctionDefinition;
  readonly fingerprint: `sha256:${string}`;
  readonly state: "active";
}

export interface ProductFunctionCreateInput {
  readonly definition: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionUpdateInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly replacement: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionDeleteInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ProductFunctionListInput {
  readonly inputContractRef?: ExactRef<"contract">;
  readonly outputContractRef?: ExactRef<"contract">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ProductFunctionAdminServiceV1 {
  create(input: ProductFunctionCreateInput): Promise<ProductFunctionSnapshot>;
  update(input: ProductFunctionUpdateInput): Promise<ProductFunctionSnapshot>;
  delete(input: ProductFunctionDeleteInput): Promise<DefinitionMutationReceipt<"product-function">>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: ProductFunctionListInput): Promise<ProductFunctionAdminListPage>;
}

type FunctionAdminErrorCode =
  | "FUNCTION_INVALID"
  | "FUNCTION_NOT_FOUND"
  | "FUNCTION_REVISION_CONFLICT"
  | "FUNCTION_IN_USE"
  | "IDEMPOTENCY_CONFLICT"
  | "CURSOR_INVALID"
  | "RECONCILIATION_REQUIRED"
  | "CONTRACT_MISMATCH";

type FunctionAdminRecovery = "fix_input" | "refresh_ref" | "remove_references" | "reconcile" | "contract_review";

type FunctionAdminError = Error & Readonly<{
  code: FunctionAdminErrorCode;
  retry: "never";
  recovery: FunctionAdminRecovery;
  functionRef?: ExactRef<"product-function">;
  issueRefs?: readonly Readonly<{ code: string; path: string }>[];
}>;

type AdminSourceError = Readonly<{
  code: string;
  ref: ExactRef<string> | undefined;
}>;

type RuntimeSourceError = Readonly<{
  code: string;
}>;

type ContractGuardSourceError = Readonly<{
  code:
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH";
  role: "input" | "output";
  contractRef: ExactRef<"contract">;
}>;

type ErrorContext = Readonly<{
  functionRef?: ExactRef<"product-function">;
  inputContractRef?: ExactRef<"contract">;
  outputContractRef?: ExactRef<"contract">;
  cursor?: boolean;
  replacement?: boolean;
}>;

const CREATE_KEYS = Object.freeze(["definition", "idempotencyKey"] as const);
const UPDATE_KEYS = Object.freeze(["ref", "expectedRevision", "replacement", "idempotencyKey"] as const);
const DELETE_KEYS = Object.freeze(["ref", "expectedRevision", "idempotencyKey"] as const);
const LIST_REQUIRED_KEYS = Object.freeze(["limit"] as const);
const LIST_OPTIONAL_KEYS = Object.freeze(["inputContractRef", "outputContractRef", "cursor"] as const);
const SERVICE_KEYS = Object.freeze(["repository"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const SNAPSHOT_KEYS = Object.freeze(["ref", "definition", "fingerprint", "state"] as const);
const WRITE_RESULT_KEYS = Object.freeze([
  "snapshot",
  "commandFingerprint",
  "changedFieldsDigest",
  "mutationReceiptRef",
  "contractReferenceDigest",
] as const);
const DELETE_RESULT_KEYS = Object.freeze([
  "previousRef",
  "tombstoneRef",
  "commandFingerprint",
  "mutationReceiptRef",
  "removedContractReferences",
  "contractReferenceDigest",
] as const);
const PAGE_REQUIRED_KEYS = Object.freeze(["items", "snapshotDigest"] as const);
const PAGE_OPTIONAL_KEYS = Object.freeze(["nextCursor"] as const);
const CONTRACT_GUARD_ERROR_KEYS = Object.freeze([
  "message",
  "stack",
  "code",
  "role",
  "contractRef",
  "retry",
  "recovery",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/;
const MAX_REVISION = 2_147_483_647;
const FUNCTION_ISSUE_CODES = Object.freeze([
  "FUNCTION_DEFINITION_INVALID",
  "FUNCTION_ID_INVALID",
  "FUNCTION_INPUT_CONTRACT_REF_INVALID",
  "FUNCTION_OUTPUT_CONTRACT_REF_INVALID",
  "PROMPT_BUILDER_DESCRIPTOR_INVALID",
  "FUNCTION_MODEL_SELECTION_INVALID",
  "FUNCTION_STRUCTURED_MODE_INVALID",
  "FUNCTION_STRUCTURED_OUTPUT_CONTRACT_MISMATCH",
  "FUNCTION_TIMEOUT_INVALID",
  "FUNCTION_BUDGET_INVALID",
  "FUNCTION_RESULT_POLICY_INVALID",
  "FUNCTION_RETRY_OVERRIDE_INVALID",
  "FUNCTION_DEFINITION_TOO_LARGE",
] as const satisfies readonly ProductFunctionDefinitionIssueCodeV1[]);
const ERROR_POLICY = Object.freeze({
  FUNCTION_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  FUNCTION_NOT_FOUND: Object.freeze({ retry: "never" as const, recovery: "refresh_ref" as const }),
  FUNCTION_REVISION_CONFLICT: Object.freeze({ retry: "never" as const, recovery: "refresh_ref" as const }),
  FUNCTION_IN_USE: Object.freeze({ retry: "never" as const, recovery: "remove_references" as const }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  CURSOR_INVALID: Object.freeze({ retry: "never" as const, recovery: "refresh_ref" as const }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never" as const, recovery: "reconcile" as const }),
  CONTRACT_MISMATCH: Object.freeze({ retry: "never" as const, recovery: "contract_review" as const }),
} satisfies Readonly<{ [Code in FunctionAdminErrorCode]: Readonly<{ retry: "never"; recovery: FunctionAdminRecovery }> }>);
const ADMIN_SOURCE_POLICY = Object.freeze({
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
const RUNTIME_SOURCE_POLICY = Object.freeze({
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
const encoder = new TextEncoder();

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function safeIsFrozen(value: object): boolean {
  try {
    return Object.isFrozen(value);
  } catch {
    return false;
  }
}

function safeIsArray(value: unknown): value is unknown[] {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

function hasExactKeys(input: object, expected: readonly string[]): boolean {
  try {
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length) {
      return false;
    }
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function readClosedDataValues(input: unknown, expected: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !hasExactKeys(input, expected)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): Readonly<{ has: (key: string) => boolean; value: (key: string) => unknown }> | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) {
      return undefined;
    }
    const allowed = [...required, ...optional];
    const entries: Array<readonly [string, unknown]> = [];
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      entries.push(Object.freeze([key, descriptor.value] as const));
    }
    const has = (key: string): boolean => entries.some((entry) => entry[0] === key);
    if (required.some((key) => !has(key))) {
      return undefined;
    }
    const value = (key: string): unknown => {
      for (const entry of entries) {
        if (entry[0] === key) {
          return entry[1];
        }
      }
      return undefined;
    };
    return Object.freeze({ has, value });
  } catch {
    return undefined;
  }
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isCursor(value: unknown): value is string {
  return typeof value === "string" &&
    !hasUnpairedSurrogate(value) &&
    encoder.encode(value).byteLength >= 1 &&
    encoder.encode(value).byteLength <= 4_096;
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" &&
    !hasUnpairedSurrogate(value) &&
    encoder.encode(value).byteLength >= 1 &&
    encoder.encode(value).byteLength <= 256 &&
    IDEMPOTENCY_KEY_PATTERN.test(value);
}

function freezeRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedDataValues(input, REF_KEYS);
  if (
    !values ||
    values[0] !== expectedKind ||
    typeof values[1] !== "string" ||
    hasUnpairedSurrogate(values[1]) ||
    encoder.encode(values[1]).byteLength < 1 ||
    encoder.encode(values[1]).byteLength > 256 ||
    !REF_ID_PATTERN.test(values[1]) ||
    !isRevision(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id: values[1], revision: values[2] });
}

function readAnyRef(input: unknown): ExactRef<string> | undefined {
  const values = readClosedDataValues(input, REF_KEYS);
  if (
    !values ||
    typeof values[0] !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values[0]) ||
    typeof values[1] !== "string" ||
    hasUnpairedSurrogate(values[1]) ||
    encoder.encode(values[1]).byteLength < 1 ||
    encoder.encode(values[1]).byteLength > 256 ||
    !REF_ID_PATTERN.test(values[1]) ||
    !isRevision(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({ kind: values[0], id: values[1], revision: values[2] });
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function makeError(input: Readonly<{
  code: FunctionAdminErrorCode;
  functionRef?: ExactRef<"product-function">;
  issueRefs?: readonly Readonly<{ code: string; path: string }>[];
}>): FunctionAdminError {
  const policy = ERROR_POLICY[input.code];
  const copiedIssueRefs: Readonly<{ code: string; path: string }>[] = [];
  if (input.issueRefs !== undefined) {
    for (const issue of input.issueRefs) {
      copiedIssueRefs.push(Object.freeze({ code: issue.code, path: issue.path }));
    }
  }
  const descriptors: PropertyDescriptorMap = {
    name: { value: "FunctionAdminError", enumerable: false, configurable: false, writable: false },
    message: { value: input.code, enumerable: false, configurable: false, writable: false },
    stack: { value: undefined, enumerable: false, configurable: false, writable: false },
    code: { value: input.code, enumerable: true, configurable: false, writable: false },
    retry: { value: policy.retry, enumerable: true, configurable: false, writable: false },
    recovery: { value: policy.recovery, enumerable: true, configurable: false, writable: false },
  };
  if (input.functionRef !== undefined) {
    descriptors.functionRef = {
      value: freezeRef(input.functionRef),
      enumerable: true,
      configurable: false,
      writable: false,
    };
  }
  if (input.issueRefs !== undefined) {
    descriptors.issueRefs = {
      value: Object.freeze(copiedIssueRefs),
      enumerable: true,
      configurable: false,
      writable: false,
    };
  }
  const error = new Error(input.code) as FunctionAdminError;
  Object.defineProperties(error, descriptors);
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

function invalid(path: string): never {
  throw makeError({
    code: "FUNCTION_INVALID",
    issueRefs: Object.freeze([Object.freeze({ code: "FUNCTION_ADMIN_INPUT_INVALID", path })]),
  });
}

function compilerIssue(error: unknown): Readonly<{ code: string; path: string }> | undefined {
  if (typeof error !== "object" || error === null || !safeIsFrozen(error)) {
    return undefined;
  }
  try {
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !hasExactKeys(error, ["name", "message", "stack", "code", "retry", "recovery", "issueRefs"])
    ) {
      return undefined;
    }
    const read = (key: string, enumerable: boolean): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return descriptor && "value" in descriptor && descriptor.enumerable === enumerable &&
        descriptor.configurable === false && descriptor.writable === false
        ? descriptor.value
        : undefined;
    };
    if (
      read("name", false) !== "Error" ||
      read("message", false) !== "FUNCTION_INVALID" ||
      read("stack", false) !== undefined ||
      read("code", true) !== "FUNCTION_INVALID" ||
      read("retry", true) !== "never" ||
      read("recovery", true) !== "fix_input"
    ) {
      return undefined;
    }
    const issueRefs = read("issueRefs", true);
    if (!safeIsArray(issueRefs) || issueRefs.length !== 1 || !safeIsFrozen(issueRefs)) {
      return undefined;
    }
    const issue = issueRefs[0];
    if (typeof issue !== "object" || issue === null || !safeIsFrozen(issue) || !hasExactKeys(issue, ["code", "path"])) {
      return undefined;
    }
    const code = Object.getOwnPropertyDescriptor(issue, "code");
    const path = Object.getOwnPropertyDescriptor(issue, "path");
    if (
      !code || !("value" in code) || code.enumerable !== true || code.configurable !== false || code.writable !== false ||
      !path || !("value" in path) || path.enumerable !== true || path.configurable !== false || path.writable !== false ||
      typeof code.value !== "string" ||
      typeof path.value !== "string" ||
      !(FUNCTION_ISSUE_CODES as readonly string[]).includes(code.value)
    ) {
      return undefined;
    }
    return Object.freeze({ code: code.value, path: path.value });
  } catch {
    return undefined;
  }
}

function compilerSourceInvariant(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !safeIsFrozen(error)) {
    return false;
  }
  try {
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !hasExactKeys(error, ["name", "message", "stack", "code", "retry", "recovery"])
    ) {
      return false;
    }
    const read = (key: string, enumerable: boolean): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return descriptor && "value" in descriptor && descriptor.enumerable === enumerable &&
        descriptor.configurable === false && descriptor.writable === false
        ? descriptor.value
        : undefined;
    };
    return read("name", false) === "ProductFunctionSourceInvariantError" &&
      read("message", false) === "CONTRACT_MISMATCH" &&
      read("stack", false) === undefined &&
      read("code", true) === "CONTRACT_MISMATCH" &&
      read("retry", true) === "never" &&
      read("recovery", true) === "contract_review";
  } catch {
    return false;
  }
}

function compileDefinition(input: unknown): CompiledProductFunctionDefinitionV1 {
  try {
    return compileProductFunctionDefinitionV1(input);
  } catch (error) {
    if (compilerSourceInvariant(error)) {
      throw makeError({ code: "CONTRACT_MISMATCH" });
    }
    const issue = compilerIssue(error);
    if (!issue) {
      throw makeError({ code: "RECONCILIATION_REQUIRED" });
    }
    throw makeError({
      code: "FUNCTION_INVALID",
      issueRefs: Object.freeze([issue]),
    });
  }
}

function readFrozenData(input: object, key: string, enumerable: boolean): unknown | undefined {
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

function readContractGuardSourceError(error: unknown): ContractGuardSourceError | undefined {
  if (typeof error !== "object" || error === null || !safeIsFrozen(error)) {
    return undefined;
  }
  try {
    if (
      Object.getPrototypeOf(error) !== Error.prototype ||
      !hasExactKeys(error, CONTRACT_GUARD_ERROR_KEYS)
    ) {
      return undefined;
    }
    const message = Object.getOwnPropertyDescriptor(error, "message");
    const stack = Object.getOwnPropertyDescriptor(error, "stack");
    const code = Object.getOwnPropertyDescriptor(error, "code");
    const role = Object.getOwnPropertyDescriptor(error, "role");
    const rawRef = Object.getOwnPropertyDescriptor(error, "contractRef");
    const retry = Object.getOwnPropertyDescriptor(error, "retry");
    const recovery = Object.getOwnPropertyDescriptor(error, "recovery");
    const validDescriptor = (descriptor: PropertyDescriptor | undefined, enumerable: boolean): descriptor is PropertyDescriptor & { value: unknown } =>
      descriptor !== undefined && "value" in descriptor &&
      descriptor.enumerable === enumerable && descriptor.configurable === false && descriptor.writable === false;
    if (
      !validDescriptor(message, false) ||
      !validDescriptor(stack, false) ||
      !validDescriptor(code, true) ||
      !validDescriptor(role, true) ||
      !validDescriptor(rawRef, true) ||
      !validDescriptor(retry, true) ||
      !validDescriptor(recovery, true) ||
      (code.value !== "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE" &&
        code.value !== "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH") ||
      message.value !== code.value ||
      stack.value !== undefined ||
      (role.value !== "input" && role.value !== "output") ||
      retry.value !== "never" ||
      recovery.value !== "fix_input" ||
      typeof rawRef.value !== "object" ||
      rawRef.value === null ||
      !safeIsFrozen(rawRef.value)
    ) {
      return undefined;
    }
    const contractRef = readRef(rawRef.value, "contract");
    if (!contractRef) {
      return undefined;
    }
    return Object.freeze({ code: code.value, role: role.value, contractRef });
  } catch {
    return undefined;
  }
}

function readAdminSourceError(error: unknown): AdminSourceError | undefined {
  if (typeof error !== "object" || error === null || !safeIsFrozen(error)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype) {
      return undefined;
    }
    const allowed = ["message", "stack", "code", "retry", "recovery", "kind", "ref", "currentRevision", "causeRef"];
    const keys = Reflect.ownKeys(error);
    if (
      keys.some((key) => typeof key !== "string" || !allowed.includes(key)) ||
      !["message", "stack", "code", "retry", "recovery"].every((key) => keys.includes(key))
    ) {
      return undefined;
    }
    const code = readFrozenData(error, "code", true);
    const retry = readFrozenData(error, "retry", true);
    const recovery = readFrozenData(error, "recovery", true);
    if (typeof code !== "string" || !Object.hasOwn(ADMIN_SOURCE_POLICY, code)) {
      return undefined;
    }
    const policy = ADMIN_SOURCE_POLICY[code as keyof typeof ADMIN_SOURCE_POLICY];
    if (
      readFrozenData(error, "message", false) !== code ||
      readFrozenData(error, "stack", false) !== undefined ||
      retry !== policy.retry ||
      recovery !== policy.recovery
    ) {
      return undefined;
    }
    const kind = readFrozenData(error, "kind", true);
    const rawRef = readFrozenData(error, "ref", true);
    const currentRevision = readFrozenData(error, "currentRevision", true);
    const causeRef = readFrozenData(error, "causeRef", true);
    if (
      (Object.hasOwn(error, "kind") && typeof kind !== "string") ||
      (Object.hasOwn(error, "ref") && rawRef === undefined) ||
      (Object.hasOwn(error, "currentRevision") &&
        (code !== "REVISION_CONFLICT" || !isRevision(currentRevision))) ||
      (Object.hasOwn(error, "causeRef") &&
        (code !== "CONTRACT_MISMATCH" || typeof causeRef !== "string"))
    ) {
      return undefined;
    }
    const ref = rawRef === undefined ? undefined : readAnyRef(rawRef);
    if (rawRef !== undefined && !ref) {
      return undefined;
    }
    if (kind !== undefined && (ref === undefined || kind !== ref.kind)) {
      return undefined;
    }
    return Object.freeze({ code, ref });
  } catch {
    return undefined;
  }
}

function readRuntimeSourceError(error: unknown): RuntimeSourceError | undefined {
  if (typeof error !== "object" || error === null || !safeIsFrozen(error)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype) {
      return undefined;
    }
    const allowed = ["name", "message", "stack", "code", "retry", "recovery", "safeRef", "causeRef", "currentRevision"];
    const keys = Reflect.ownKeys(error);
    if (
      keys.some((key) => typeof key !== "string" || !allowed.includes(key)) ||
      !["name", "message", "stack", "code", "retry", "recovery"].every((key) => keys.includes(key))
    ) {
      return undefined;
    }
    const code = readFrozenData(error, "code", true);
    const retry = readFrozenData(error, "retry", true);
    const recovery = readFrozenData(error, "recovery", true);
    if (typeof code !== "string" || !Object.hasOwn(RUNTIME_SOURCE_POLICY, code)) {
      return undefined;
    }
    const policy = RUNTIME_SOURCE_POLICY[code as keyof typeof RUNTIME_SOURCE_POLICY];
    if (
      readFrozenData(error, "name", false) !== "RuntimeHostError" ||
      readFrozenData(error, "message", false) !== code ||
      readFrozenData(error, "stack", false) !== undefined ||
      retry !== policy.retry ||
      recovery !== policy.recovery
    ) {
      return undefined;
    }
    const safeRef = readFrozenData(error, "safeRef", true);
    const causeRef = readFrozenData(error, "causeRef", true);
    const currentRevision = readFrozenData(error, "currentRevision", true);
    if (
      (Object.hasOwn(error, "safeRef") && typeof safeRef !== "string") ||
      (Object.hasOwn(error, "causeRef") && typeof causeRef !== "string") ||
      (Object.hasOwn(error, "currentRevision") &&
        (code !== "REVISION_CONFLICT" || !isRevision(currentRevision)))
    ) {
      return undefined;
    }
    return Object.freeze({ code });
  } catch {
    return undefined;
  }
}

function mapRepositoryError(error: unknown, context: ErrorContext): never {
  const guard = readContractGuardSourceError(error);
  if (guard) {
    const expectedRef = guard.role === "input" ? context.inputContractRef : context.outputContractRef;
    if (expectedRef === undefined || !sameRef(guard.contractRef, expectedRef)) {
      throw makeError({ code: "RECONCILIATION_REQUIRED" });
    }
    const issue = guard.role === "input"
      ? Object.freeze({
          code: guard.code === "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
            ? "FUNCTION_INPUT_CONTRACT_UNAVAILABLE"
            : "FUNCTION_INPUT_CONTRACT_DIRECTION_MISMATCH",
          path: "/inputContractRef",
        })
      : Object.freeze({
          code: guard.code === "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
            ? "FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE"
            : "FUNCTION_OUTPUT_CONTRACT_DIRECTION_MISMATCH",
          path: "/outputContractRef",
        });
    throw makeError({ code: "FUNCTION_INVALID", issueRefs: Object.freeze([issue]) });
  }
  const source = readAdminSourceError(error);
  if (source) {
    if (
      source.ref?.kind === "contract" &&
      source.code !== "REVISION_CONFLICT" &&
      source.code !== "REF_STALE" &&
      source.code !== "FINGERPRINT_MISMATCH"
    ) {
      throw makeError({ code: "RECONCILIATION_REQUIRED" });
    }
    switch (source.code) {
      case "ADMIN_INPUT_INVALID":
        if (context.replacement !== true || source.ref !== undefined) {
          throw makeError({ code: "RECONCILIATION_REQUIRED" });
        }
        throw makeError({
          code: "FUNCTION_INVALID",
          issueRefs: Object.freeze([
            Object.freeze({ code: "FUNCTION_ADMIN_INPUT_INVALID", path: "/replacement" }),
          ]),
        });
      case "RESOURCE_ALREADY_EXISTS":
      case "DELETE_NOT_ALLOWED":
        throw makeError({ code: "FUNCTION_INVALID" });
      case "RESOURCE_NOT_FOUND":
      case "RESOURCE_TOMBSTONED":
        throw makeError({
          code: "FUNCTION_NOT_FOUND",
          ...(context.functionRef === undefined ? {} : { functionRef: context.functionRef }),
        });
      case "REVISION_CONFLICT":
      case "REF_STALE":
      case "FINGERPRINT_MISMATCH":
        throw makeError({
          code: "FUNCTION_REVISION_CONFLICT",
          ...(context.functionRef === undefined ? {} : { functionRef: context.functionRef }),
        });
      case "RESOURCE_IN_USE":
        throw makeError({
          code: "FUNCTION_IN_USE",
          ...(context.functionRef === undefined ? {} : { functionRef: context.functionRef }),
        });
      case "IDEMPOTENCY_CONFLICT":
        throw makeError({ code: "IDEMPOTENCY_CONFLICT" });
      case "CURSOR_INVALID":
      case "QUERY_INVALID":
        throw makeError({ code: "CURSOR_INVALID" });
      case "CONTRACT_MISMATCH":
        throw makeError({ code: "CONTRACT_MISMATCH" });
      default:
        throw makeError({ code: "RECONCILIATION_REQUIRED" });
    }
  }
  const runtime = readRuntimeSourceError(error);
  if (runtime) {
    switch (runtime.code) {
      case "NOT_FOUND":
        throw makeError({
          code: "FUNCTION_NOT_FOUND",
          ...(context.functionRef === undefined ? {} : { functionRef: context.functionRef }),
        });
      case "REVISION_CONFLICT":
        throw makeError({
          code: "FUNCTION_REVISION_CONFLICT",
          ...(context.functionRef === undefined ? {} : { functionRef: context.functionRef }),
        });
      case "CURSOR_INVALID":
        throw makeError({ code: "CURSOR_INVALID" });
      case "IDEMPOTENCY_CONFLICT":
        throw makeError({ code: "IDEMPOTENCY_CONFLICT" });
      default:
        throw makeError({ code: "RECONCILIATION_REQUIRED" });
    }
  }
  throw makeError({ code: "RECONCILIATION_REQUIRED" });
}

function detachSnapshot(
  compiled: CompiledProductFunctionDefinitionV1,
  ref: ExactRef<"product-function">,
): ProductFunctionSnapshot {
  return Object.freeze({
    ref: freezeRef(ref),
    definition: compiled.definition,
    fingerprint: compiled.definitionFingerprint,
    state: "active" as const,
  });
}

function validateSnapshot(
  raw: unknown,
  expectedRef?: ExactRef<"product-function">,
): Readonly<{ snapshot: ProductFunctionSnapshot; compiled: CompiledProductFunctionDefinitionV1 }> | undefined {
  if (typeof raw !== "object" || raw === null || !safeIsFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, SNAPSHOT_KEYS);
  if (!values) {
    return undefined;
  }
  const ref = readRef(values[0], "product-function");
  const fingerprint = values[2];
  if (!ref || values[3] !== "active" || !isDigest(fingerprint) ||
    (expectedRef !== undefined && !sameRef(ref, expectedRef))) {
    return undefined;
  }
  let compiled: CompiledProductFunctionDefinitionV1;
  try {
    compiled = compileProductFunctionDefinitionV1(values[1]);
  } catch (error) {
    if (compilerSourceInvariant(error)) {
      throw error;
    }
    return undefined;
  }
  if (compiled.definition.functionId !== ref.id || compiled.definitionFingerprint !== fingerprint) {
    return undefined;
  }
  return Object.freeze({ snapshot: detachSnapshot(compiled, ref), compiled });
}

function receiptRef(raw: unknown): ExactRef<"admin-mutation-receipt"> | undefined {
  const ref = readRef(raw, "admin-mutation-receipt");
  if (!ref || ref.revision !== 2 || !isDigest(ref.id)) {
    return undefined;
  }
  return ref;
}

function validateWriteResult(
  raw: unknown,
  expectedRef: ExactRef<"product-function">,
  replacement: CompiledProductFunctionDefinitionV1,
): ProductFunctionSnapshot | undefined {
  if (typeof raw !== "object" || raw === null || !safeIsFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, WRITE_RESULT_KEYS);
  if (!values || !isDigest(values[1]) || !isDigest(values[2]) || !receiptRef(values[3]) ||
    values[4] !== replacement.contractReferenceDigest) {
    return undefined;
  }
  const validated = validateSnapshot(values[0], expectedRef);
  if (!validated || validated.compiled.definitionFingerprint !== replacement.definitionFingerprint ||
    validated.compiled.contractReferenceDigest !== replacement.contractReferenceDigest) {
    return undefined;
  }
  return validated.snapshot;
}

function readFrozenDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!safeIsArray(input) || !safeIsFrozen(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const length = input.length;
    if (!Number.isSafeInteger(length) || length < 0) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.value !== length ||
      lengthDescriptor.enumerable !== false ||
      lengthDescriptor.configurable !== false ||
      lengthDescriptor.writable !== false
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.configurable !== false ||
        descriptor.writable !== false ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function compareContractRefs(left: ExactRef<"contract">, right: ExactRef<"contract">): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return left.revision - right.revision;
}

function normalizedRemovedContractReferences(
  raw: unknown,
): readonly ProductFunctionContractReferenceV1[] | undefined {
  const entries = readFrozenDenseArray(raw);
  if (!entries || entries.length < 1 || entries.length > 2) {
    return undefined;
  }
  let previous: ExactRef<"contract"> | undefined;
  let inputRoles = 0;
  let outputRoles = 0;
  const normalized: ProductFunctionContractReferenceV1[] = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null || !safeIsFrozen(entry)) {
      return undefined;
    }
    const values = readClosedDataValues(entry, ["contractRef", "roles"]);
    if (!values) {
      return undefined;
    }
    const contractRef = readRef(values[0], "contract");
    const roles = readFrozenDenseArray(values[1]);
    if (!contractRef || !roles || roles.length < 1 || roles.length > 2) {
      return undefined;
    }
    if (previous !== undefined && compareContractRefs(previous, contractRef) >= 0) {
      return undefined;
    }
    previous = contractRef;
    if (roles.length === 2) {
      if (roles[0] !== "input" || roles[1] !== "output") {
        return undefined;
      }
      inputRoles += 1;
      outputRoles += 1;
    } else if (roles[0] === "input") {
      inputRoles += 1;
    } else if (roles[0] === "output") {
      outputRoles += 1;
    } else {
      return undefined;
    }
    normalized.push(Object.freeze({
      contractRef: freezeRef(contractRef),
      roles: Object.freeze(roles.slice()) as readonly ("input" | "output")[],
    }));
  }
  return inputRoles === 1 && outputRoles === 1 ? Object.freeze(normalized) : undefined;
}

function validateDeleteResult(
  raw: unknown,
  expectedRef: ExactRef<"product-function">,
): DefinitionMutationReceipt<"product-function"> | undefined {
  if (typeof raw !== "object" || raw === null || !safeIsFrozen(raw)) {
    return undefined;
  }
  const values = readClosedDataValues(raw, DELETE_RESULT_KEYS);
  if (!values || !isDigest(values[2]) || !receiptRef(values[3]) || !isDigest(values[5])) {
    return undefined;
  }
  const previousRef = readRef(values[0], "product-function");
  const tombstoneRef = readRef(values[1], "product-function");
  const removedContractReferences = normalizedRemovedContractReferences(values[4]);
  if (
    !previousRef ||
    !tombstoneRef ||
    !sameRef(previousRef, expectedRef) ||
    tombstoneRef.id !== expectedRef.id ||
    tombstoneRef.revision !== expectedRef.revision + 1 ||
    !removedContractReferences ||
    productFunctionContractReferenceDigestV1(removedContractReferences) !== values[5]
  ) {
    return undefined;
  }
  return Object.freeze({
    previousRef: freezeRef(previousRef),
    ref: freezeRef(tombstoneRef),
    commandFingerprint: values[2],
    mutationReceiptRef: receiptRef(values[3])!,
    state: "tombstoned" as const,
  });
}

function validatePage(raw: unknown, limit: number): ProductFunctionAdminListPage | undefined {
  if (typeof raw !== "object" || raw === null || !safeIsFrozen(raw)) {
    return undefined;
  }
  const parsed = readClosedOptional(raw, PAGE_REQUIRED_KEYS, PAGE_OPTIONAL_KEYS);
  if (!parsed) {
    return undefined;
  }
  const rawItems = readFrozenDenseArray(parsed.value("items"));
  const snapshotDigest = parsed.value("snapshotDigest");
  if (!rawItems || rawItems.length > limit || !isDigest(snapshotDigest)) {
    return undefined;
  }
  const seen = new Set<string>();
  const items: ProductFunctionSnapshot[] = [];
  for (const rawItem of rawItems) {
    const validated = validateSnapshot(rawItem);
    if (!validated) {
      return undefined;
    }
    const key = `${validated.snapshot.ref.id}${String.fromCharCode(0)}${validated.snapshot.ref.revision}`;
    if (seen.has(key)) {
      return undefined;
    }
    seen.add(key);
    items.push(validated.snapshot);
  }
  const output: {
    items: readonly ProductFunctionSnapshot[];
    snapshotDigest: string;
    nextCursor?: string;
  } = {
    items: Object.freeze(items),
    snapshotDigest,
  };
  if (parsed.has("nextCursor")) {
    const nextCursor = parsed.value("nextCursor");
    if (!isCursor(nextCursor)) {
      return undefined;
    }
    output.nextCursor = nextCursor;
  }
  return Object.freeze(output);
}

function requireRepositoryProjection<T>(projection: () => T | undefined): T {
  let result: T | undefined;
  try {
    result = projection();
  } catch (error) {
    if (compilerSourceInvariant(error)) {
      throw makeError({ code: "CONTRACT_MISMATCH" });
    }
    throw makeError({ code: "RECONCILIATION_REQUIRED" });
  }
  if (result === undefined) {
    throw makeError({ code: "RECONCILIATION_REQUIRED" });
  }
  return result;
}

export function createProductFunctionAdminServiceV1(input: Readonly<{
  repository: ProductFunctionRepositoryPortV1;
}>): ProductFunctionAdminServiceV1 {
  const factoryValues = readClosedDataValues(input, SERVICE_KEYS);
  if (!factoryValues) {
    return invalid("");
  }
  const repository = factoryValues[0] as ProductFunctionRepositoryPortV1;
  try {
    if (
      typeof repository !== "object" ||
      repository === null ||
      typeof repository.create !== "function" ||
      typeof repository.update !== "function" ||
      typeof repository.delete !== "function" ||
      typeof repository.get !== "function" ||
      typeof repository.list !== "function" ||
      typeof repository.inspect !== "function" ||
      typeof repository.commitTombstone !== "function"
    ) {
      return invalid("");
    }
  } catch {
    return invalid("");
  }

  const create = async (raw: ProductFunctionCreateInput): Promise<ProductFunctionSnapshot> => {
    const values = readClosedDataValues(raw, CREATE_KEYS);
    if (!values) {
      return invalid("");
    }
    const compiled = compileDefinition(values[0]);
    const idempotencyKey = values[1];
    if (!isIdempotencyKey(idempotencyKey)) {
      return invalid("/idempotencyKey");
    }
    const expectedRef = Object.freeze({
      kind: "product-function" as const,
      id: compiled.definition.functionId,
      revision: 1,
    });
    let rawResult: unknown;
    try {
      rawResult = await repository.create(Object.freeze({
        resourceId: compiled.definition.functionId,
        compiled,
        idempotencyKey,
      }));
    } catch (error) {
      return mapRepositoryError(error, {
        inputContractRef: compiled.definition.inputContractRef,
        outputContractRef: compiled.definition.outputContractRef,
      });
    }
    return requireRepositoryProjection(() => validateWriteResult(rawResult, expectedRef, compiled));
  };

  const update = async (raw: ProductFunctionUpdateInput): Promise<ProductFunctionSnapshot> => {
    const values = readClosedDataValues(raw, UPDATE_KEYS);
    if (!values) {
      return invalid("");
    }
    const ref = readRef(values[0], "product-function");
    if (!ref) {
      return invalid("/ref");
    }
    const expectedRevision = values[1];
    if (!isRevision(expectedRevision) || expectedRevision !== ref.revision) {
      return invalid("/expectedRevision");
    }
    if (expectedRevision > MAX_REVISION - 1) {
      return invalid("/expectedRevision");
    }
    const replacement = compileDefinition(values[2]);
    if (replacement.definition.functionId !== ref.id) {
      throw makeError({
        code: "FUNCTION_INVALID",
        issueRefs: Object.freeze([Object.freeze({ code: "FUNCTION_ID_INVALID", path: "/replacement/functionId" })]),
      });
    }
    const idempotencyKey = values[3];
    if (!isIdempotencyKey(idempotencyKey)) {
      return invalid("/idempotencyKey");
    }
    const expectedRef = Object.freeze({
      kind: "product-function" as const,
      id: ref.id,
      revision: expectedRevision + 1,
    });
    let rawResult: unknown;
    try {
      rawResult = await repository.update(Object.freeze({
        ref,
        expectedRevision,
        replacement,
        idempotencyKey,
      }));
    } catch (error) {
      return mapRepositoryError(error, {
        functionRef: ref,
        inputContractRef: replacement.definition.inputContractRef,
        outputContractRef: replacement.definition.outputContractRef,
        replacement: true,
      });
    }
    return requireRepositoryProjection(() => validateWriteResult(rawResult, expectedRef, replacement));
  };

  const deleteMethod = async (
    raw: ProductFunctionDeleteInput,
  ): Promise<DefinitionMutationReceipt<"product-function">> => {
    const values = readClosedDataValues(raw, DELETE_KEYS);
    if (!values) {
      return invalid("");
    }
    const ref = readRef(values[0], "product-function");
    if (!ref) {
      return invalid("/ref");
    }
    const expectedRevision = values[1];
    if (!isRevision(expectedRevision) || expectedRevision !== ref.revision) {
      return invalid("/expectedRevision");
    }
    if (expectedRevision > MAX_REVISION - 1) {
      return invalid("/expectedRevision");
    }
    const idempotencyKey = values[2];
    if (!isIdempotencyKey(idempotencyKey)) {
      return invalid("/idempotencyKey");
    }
    let rawResult: unknown;
    try {
      rawResult = await repository.delete(Object.freeze({ ref, expectedRevision, idempotencyKey }));
    } catch (error) {
      return mapRepositoryError(error, { functionRef: ref });
    }
    return requireRepositoryProjection(() => validateDeleteResult(rawResult, ref));
  };

  const get = async (raw: ExactRef<"product-function">): Promise<ProductFunctionSnapshot> => {
    const ref = readRef(raw, "product-function");
    if (!ref) {
      return invalid("");
    }
    let rawSnapshot: unknown;
    try {
      rawSnapshot = await repository.get(ref);
    } catch (error) {
      return mapRepositoryError(error, { functionRef: ref });
    }
    return requireRepositoryProjection(() => validateSnapshot(rawSnapshot, ref))!.snapshot;
  };

  const list = async (raw: ProductFunctionListInput): Promise<ProductFunctionAdminListPage> => {
    const values = readClosedOptional(raw, LIST_REQUIRED_KEYS, LIST_OPTIONAL_KEYS);
    if (!values) {
      return invalid("");
    }
    const limit = values.value("limit");
    if (!isRevision(limit) || limit > 200) {
      return invalid("/limit");
    }
    let inputContractRef: ExactRef<"contract"> | null = null;
    if (values.has("inputContractRef")) {
      const ref = readRef(values.value("inputContractRef"), "contract");
      if (!ref) {
        return invalid("/inputContractRef");
      }
      inputContractRef = ref;
    }
    let outputContractRef: ExactRef<"contract"> | null = null;
    if (values.has("outputContractRef")) {
      const ref = readRef(values.value("outputContractRef"), "contract");
      if (!ref) {
        return invalid("/outputContractRef");
      }
      outputContractRef = ref;
    }
    let cursor: string | undefined;
    if (values.has("cursor")) {
      const rawCursor = values.value("cursor");
      if (!isCursor(rawCursor)) {
        return invalid("/cursor");
      }
      cursor = rawCursor;
    }
    const filter = Object.freeze({ schemaVersion: 1 as const, inputContractRef, outputContractRef });
    const request: {
      filter: Readonly<{
        schemaVersion: 1;
        inputContractRef: ExactRef<"contract"> | null;
        outputContractRef: ExactRef<"contract"> | null;
      }>;
      limit: number;
      cursor?: string;
    } = { filter, limit };
    if (cursor !== undefined) {
      request.cursor = cursor;
    }
    let rawPage: unknown;
    try {
      rawPage = await repository.list(Object.freeze(request));
    } catch (error) {
      return mapRepositoryError(error, { cursor: cursor !== undefined });
    }
    return requireRepositoryProjection(() => validatePage(rawPage, limit));
  };

  return Object.freeze({ create, update, delete: deleteMethod, get, list });
}
