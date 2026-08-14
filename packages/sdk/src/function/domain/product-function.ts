import { canonicalExactRefBytes, validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { StructuredMode } from "../../kernel/model-input.js";
import {
  compilePromptBuilderDescriptorV1,
  type PromptBuilderDescriptorV1,
} from "./prompt-builder.js";

export type ProductFunctionResultPolicy =
  | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
  | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;

export interface ProductFunctionDefinition {
  readonly functionId: string;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly promptBuilder: PromptBuilderDescriptorV1;
  readonly modelSelection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{
        kind: "purpose";
        purpose: string;
        requirementsFingerprint: `sha256:${string}`;
      }>;
  readonly structuredMode: StructuredMode;
  readonly timeouts: Readonly<{
    builderMs: number;
    modelTotalMs: number;
    validatorMs: number;
    operationTotalMs: number;
  }>;
  readonly budget: Readonly<{
    maxOutputTokens?: number;
    maxCostMicros?: bigint;
  }>;
  readonly resultPolicy: ProductFunctionResultPolicy;
  readonly retryOverrides: readonly ("timeouts" | "budget" | "model_selection")[];
}

export interface ProductFunctionContractReferenceV1 {
  readonly contractRef: ExactRef<"contract">;
  readonly roles: readonly ("input" | "output")[];
}

export interface CompiledProductFunctionDefinitionV1 {
  readonly definition: ProductFunctionDefinition;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly contractReferences: readonly ProductFunctionContractReferenceV1[];
  readonly contractReferenceDigest: `sha256:${string}`;
  readonly canonicalUtf8Bytes: number;
}

export type ProductFunctionDefinitionIssueCodeV1 =
  | "FUNCTION_DEFINITION_INVALID"
  | "FUNCTION_ID_INVALID"
  | "FUNCTION_INPUT_CONTRACT_REF_INVALID"
  | "FUNCTION_OUTPUT_CONTRACT_REF_INVALID"
  | "PROMPT_BUILDER_DESCRIPTOR_INVALID"
  | "FUNCTION_MODEL_SELECTION_INVALID"
  | "FUNCTION_STRUCTURED_MODE_INVALID"
  | "FUNCTION_STRUCTURED_OUTPUT_CONTRACT_MISMATCH"
  | "FUNCTION_TIMEOUT_INVALID"
  | "FUNCTION_BUDGET_INVALID"
  | "FUNCTION_RESULT_POLICY_INVALID"
  | "FUNCTION_RETRY_OVERRIDE_INVALID"
  | "FUNCTION_DEFINITION_TOO_LARGE";

export interface ProductFunctionDefinitionErrorV1 extends Error {
  readonly code: "FUNCTION_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
  readonly issueRefs: readonly [Readonly<{
    code: ProductFunctionDefinitionIssueCodeV1;
    path: string;
  }>];
}

const DEFINITION_KEYS = Object.freeze([
  "functionId",
  "inputContractRef",
  "outputContractRef",
  "promptBuilder",
  "modelSelection",
  "structuredMode",
  "timeouts",
  "budget",
  "resultPolicy",
  "retryOverrides",
] as const);
const TIMEOUT_KEYS = Object.freeze([
  "builderMs",
  "modelTotalMs",
  "validatorMs",
  "operationTotalMs",
] as const);
const BUDGET_KEYS = Object.freeze(["maxOutputTokens", "maxCostMicros"] as const);
const INLINE_RESULT_KEYS = Object.freeze(["kind", "maxEncodedBytes"] as const);
const RESOURCE_RESULT_KEYS = Object.freeze(["kind", "mediaType", "maxBytes"] as const);
const EXACT_MODEL_KEYS = Object.freeze(["kind", "modelRef"] as const);
const PURPOSE_MODEL_KEYS = Object.freeze(["kind", "purpose", "requirementsFingerprint"] as const);
const NONE_STRUCTURED_KEYS = Object.freeze(["kind"] as const);
const CONTRACT_STRUCTURED_KEYS = Object.freeze(["kind", "outputContract"] as const);
const FUNCTION_ID_PATTERN = /^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$/;
const PURPOSE_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MEDIA_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
const MAX_REVISION = 2_147_483_647;
const MAX_COST_MICROS = 9_223_372_036_854_775_807n;
const RETRY_OVERRIDES = Object.freeze(["timeouts", "budget", "model_selection"] as const);
const encoder = new TextEncoder();

class CompileFailure extends Error {
  readonly issueCode: ProductFunctionDefinitionIssueCodeV1;
  readonly path: string;

  constructor(issueCode: ProductFunctionDefinitionIssueCodeV1, path: string) {
    super(issueCode);
    this.issueCode = issueCode;
    this.path = path;
  }
}

class SourceInvariantFailure extends Error {}

function fail(issueCode: ProductFunctionDefinitionIssueCodeV1, path: string): never {
  throw new CompileFailure(issueCode, path);
}

function sourceInvariant(): never {
  throw new SourceInvariantFailure();
}

function createDefinitionError(
  issueCode: ProductFunctionDefinitionIssueCodeV1,
  path: string,
): ProductFunctionDefinitionErrorV1 {
  const issue = Object.freeze({ issueCode, path });
  const issueRef = Object.freeze({ code: issue.issueCode, path: issue.path });
  const issueRefs = Object.freeze([issueRef]) as readonly [typeof issueRef];
  const error = new Error("FUNCTION_INVALID") as ProductFunctionDefinitionErrorV1;
  Object.defineProperties(error, {
    name: { value: "Error", enumerable: false, configurable: false, writable: false },
    message: { value: "FUNCTION_INVALID", enumerable: false, configurable: false, writable: false },
    stack: { value: undefined, enumerable: false, configurable: false, writable: false },
    code: { value: "FUNCTION_INVALID", enumerable: true, configurable: false, writable: false },
    retry: { value: "never", enumerable: true, configurable: false, writable: false },
    recovery: { value: "fix_input", enumerable: true, configurable: false, writable: false },
    issueRefs: { value: issueRefs, enumerable: true, configurable: false, writable: false },
  });
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

function createSourceInvariantError(): Error {
  const error = new Error("CONTRACT_MISMATCH");
  Object.defineProperties(error, {
    name: {
      value: "ProductFunctionSourceInvariantError",
      enumerable: false,
      configurable: false,
      writable: false,
    },
    message: { value: "CONTRACT_MISMATCH", enumerable: false, configurable: false, writable: false },
    stack: { value: undefined, enumerable: false, configurable: false, writable: false },
    code: { value: "CONTRACT_MISMATCH", enumerable: true, configurable: false, writable: false },
    retry: { value: "never", enumerable: true, configurable: false, writable: false },
    recovery: { value: "contract_review", enumerable: true, configurable: false, writable: false },
  });
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

function safePrototype(value: object): object | null | undefined {
  try {
    return Object.getPrototypeOf(value);
  } catch {
    return undefined;
  }
}

function safeIsArray(value: unknown): value is unknown[] {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

function safeOwnKeys(value: object): readonly PropertyKey[] | undefined {
  try {
    return Reflect.ownKeys(value);
  } catch {
    return undefined;
  }
}

function safeDescriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined | null {
  try {
    return Object.getOwnPropertyDescriptor(value, key);
  } catch {
    return null;
  }
}

function frozenErrorValue(error: object, key: string, enumerable: boolean): unknown | undefined {
  const descriptor = safeDescriptor(error, key);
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
}

function expectedRefValidationFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !Object.isFrozen(error)) {
    return false;
  }
  try {
    return Object.getPrototypeOf(error) === Error.prototype &&
      frozenErrorValue(error, "message", false) === "ADMIN_INPUT_INVALID" &&
      frozenErrorValue(error, "stack", false) === undefined &&
      frozenErrorValue(error, "code", true) === "ADMIN_INPUT_INVALID" &&
      frozenErrorValue(error, "retry", true) === "never" &&
      frozenErrorValue(error, "recovery", true) === "fix_input";
  } catch {
    return false;
  }
}

function expectedPromptDescriptorFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !Object.isFrozen(error)) {
    return false;
  }
  try {
    return Object.getPrototypeOf(error) === Error.prototype &&
      frozenErrorValue(error, "name", false) === "Error" &&
      frozenErrorValue(error, "message", false) === "PROMPT_BUILDER_DESCRIPTOR_INVALID" &&
      frozenErrorValue(error, "stack", false) === undefined &&
      frozenErrorValue(error, "code", true) === "PROMPT_BUILDER_DESCRIPTOR_INVALID" &&
      typeof frozenErrorValue(error, "path", true) === "string";
  } catch {
    return false;
  }
}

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

function utf8Length(value: string): number {
  return encoder.encode(value).byteLength;
}

function isWellFormedString(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string" &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isPositiveInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum;
}

function isObject(value: unknown): value is object {
  return value !== null && typeof value === "object";
}

function pointer(path: string, key: string): string {
  const escaped = key.replace(/~/g, "~0").replace(/\//g, "~1");
  return path === "" ? `/${escaped}` : `${path}/${escaped}`;
}

function exactObjectValues(
  input: unknown,
  expectedKeys: readonly string[],
  path: string,
  issueCode: ProductFunctionDefinitionIssueCodeV1,
): readonly unknown[] {
  if (!isObject(input) || safeIsArray(input) || safePrototype(input) !== Object.prototype) {
    return fail(issueCode, path);
  }
  const keys = safeOwnKeys(input);
  if (!keys) {
    return fail(issueCode, path);
  }
  if (keys.length !== expectedKeys.length) {
    for (const key of keys) {
      if (typeof key !== "string") {
        return fail(issueCode, path);
      }
      if (!expectedKeys.includes(key)) {
        return fail(issueCode, pointer(path, key));
      }
    }
  }
  for (const key of keys) {
    if (typeof key !== "string" || !expectedKeys.includes(key)) {
      return fail(issueCode, typeof key === "string" ? pointer(path, key) : path);
    }
    const descriptor = safeDescriptor(input, key);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      descriptor.value === undefined
    ) {
      return fail(issueCode, pointer(path, key));
    }
  }
  const values: unknown[] = [];
  for (const key of expectedKeys) {
    const descriptor = safeDescriptor(input, key);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      descriptor.value === undefined
    ) {
      return fail(issueCode, pointer(path, key));
    }
    values.push(descriptor.value);
  }
  return values;
}

function optionalObjectValues(
  input: unknown,
  allowedKeys: readonly string[],
  path: string,
  issueCode: ProductFunctionDefinitionIssueCodeV1,
): Readonly<{ values: readonly (readonly [string, unknown])[]; has: (key: string) => boolean; get: (key: string) => unknown }> {
  if (!isObject(input) || safeIsArray(input) || safePrototype(input) !== Object.prototype) {
    return fail(issueCode, path);
  }
  const keys = safeOwnKeys(input);
  if (!keys || keys.length > allowedKeys.length) {
    return fail(issueCode, path);
  }
  const values: Array<readonly [string, unknown]> = [];
  for (const key of keys) {
    if (typeof key !== "string" || !allowedKeys.includes(key)) {
      return fail(issueCode, typeof key === "string" ? pointer(path, key) : path);
    }
    const descriptor = safeDescriptor(input, key);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      descriptor.value === undefined
    ) {
      return fail(issueCode, pointer(path, key));
    }
    values.push(Object.freeze([key, descriptor.value] as const));
  }
  const get = (key: string): unknown => {
    for (const entry of values) {
      if (entry[0] === key) {
        return entry[1];
      }
    }
    return undefined;
  };
  const has = (key: string): boolean => values.some((entry) => entry[0] === key);
  return Object.freeze({ values: Object.freeze(values), has, get });
}

function denseArrayValues(
  input: unknown,
  path: string,
  issueCode: ProductFunctionDefinitionIssueCodeV1,
  minimum: number,
  maximum: number,
): readonly unknown[] {
  if (!safeIsArray(input) || safePrototype(input) !== Array.prototype) {
    return fail(issueCode, path);
  }
  const lengthDescriptor = safeDescriptor(input, "length");
  if (!lengthDescriptor || !("value" in lengthDescriptor) ||
    !isPositiveInteger(lengthDescriptor.value, minimum, maximum) &&
      !(minimum === 0 && lengthDescriptor.value === 0)) {
    return fail(issueCode, path);
  }
  const length = lengthDescriptor.value as number;
  const keys = safeOwnKeys(input);
  if (!keys || keys.length !== length + 1) {
    return fail(issueCode, path);
  }
  const values: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = safeDescriptor(input, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return fail(issueCode, `${path}/${index}`);
    }
    values.push(descriptor.value);
  }
  return Object.freeze(values);
}

function copyRef<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  try {
    const validated = validateExactRef(input, expectedKind);
    return Object.freeze({
      kind: expectedKind,
      id: validated.id,
      revision: validated.revision,
    });
  } catch (error) {
    if (expectedRefValidationFailure(error)) {
      return undefined;
    }
    return sourceInvariant();
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function parseFunctionId(input: unknown): string {
  if (!isWellFormedString(input, 1, 128) || !FUNCTION_ID_PATTERN.test(input)) {
    return fail("FUNCTION_ID_INVALID", "/functionId");
  }
  return input;
}

function parsePromptBuilder(input: unknown): PromptBuilderDescriptorV1 {
  try {
    const descriptor = compilePromptBuilderDescriptorV1(input);
    return Object.freeze({
      kind: descriptor.kind,
      key: descriptor.key,
      version: descriptor.version,
      fingerprint: descriptor.fingerprint,
    });
  } catch (error) {
    if (expectedPromptDescriptorFailure(error)) {
      return fail("PROMPT_BUILDER_DESCRIPTOR_INVALID", "/promptBuilder");
    }
    return sourceInvariant();
  }
}

function parseModelSelection(
  input: unknown,
): ProductFunctionDefinition["modelSelection"] {
  if (!isObject(input) || safeIsArray(input) || safePrototype(input) !== Object.prototype) {
    return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection");
  }
  const kindDescriptor = safeDescriptor(input, "kind");
  if (!kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true) {
    return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/kind");
  }
  if (kindDescriptor.value === "exact") {
    const values = exactObjectValues(
      input,
      EXACT_MODEL_KEYS,
      "/modelSelection",
      "FUNCTION_MODEL_SELECTION_INVALID",
    );
    const modelRef = copyRef(values[1], "model");
    if (!modelRef) {
      return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/modelRef");
    }
    return Object.freeze({ kind: "exact" as const, modelRef });
  }
  if (kindDescriptor.value === "purpose") {
    const values = exactObjectValues(
      input,
      PURPOSE_MODEL_KEYS,
      "/modelSelection",
      "FUNCTION_MODEL_SELECTION_INVALID",
    );
    const purpose = values[1];
    const requirementsFingerprint = values[2];
    if (!isWellFormedString(purpose, 1, 64) || !PURPOSE_PATTERN.test(purpose)) {
      return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/purpose");
    }
    if (!isDigest(requirementsFingerprint)) {
      return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/requirementsFingerprint");
    }
    return Object.freeze({
      kind: "purpose" as const,
      purpose,
      requirementsFingerprint: requirementsFingerprint as `sha256:${string}`,
    });
  }
  return fail("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/kind");
}

function parseStructuredMode(input: unknown): StructuredMode {
  if (!isObject(input) || safeIsArray(input) || safePrototype(input) !== Object.prototype) {
    return fail("FUNCTION_STRUCTURED_MODE_INVALID", "/structuredMode");
  }
  const kindDescriptor = safeDescriptor(input, "kind");
  if (!kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true) {
    return fail("FUNCTION_STRUCTURED_MODE_INVALID", "/structuredMode/kind");
  }
  if (kindDescriptor.value === "none") {
    exactObjectValues(input, NONE_STRUCTURED_KEYS, "/structuredMode", "FUNCTION_STRUCTURED_MODE_INVALID");
    return Object.freeze({ kind: "none" as const });
  }
  if (kindDescriptor.value === "native_required" || kindDescriptor.value === "validated_json") {
    const values = exactObjectValues(
      input,
      CONTRACT_STRUCTURED_KEYS,
      "/structuredMode",
      "FUNCTION_STRUCTURED_MODE_INVALID",
    );
    const outputContract = copyRef(values[1], "contract");
    if (!outputContract) {
      return fail("FUNCTION_STRUCTURED_MODE_INVALID", "/structuredMode/outputContract");
    }
    return Object.freeze({ kind: kindDescriptor.value, outputContract });
  }
  return fail("FUNCTION_STRUCTURED_MODE_INVALID", "/structuredMode/kind");
}

function parseTimeouts(input: unknown): ProductFunctionDefinition["timeouts"] {
  const values = exactObjectValues(input, TIMEOUT_KEYS, "/timeouts", "FUNCTION_TIMEOUT_INVALID");
  const builderMs = values[0];
  const modelTotalMs = values[1];
  const validatorMs = values[2];
  const operationTotalMs = values[3];
  if (!isPositiveInteger(builderMs, 1, 30_000)) {
    return fail("FUNCTION_TIMEOUT_INVALID", "/timeouts/builderMs");
  }
  if (!isPositiveInteger(modelTotalMs, 1, 600_000)) {
    return fail("FUNCTION_TIMEOUT_INVALID", "/timeouts/modelTotalMs");
  }
  if (!isPositiveInteger(validatorMs, 1, 30_000)) {
    return fail("FUNCTION_TIMEOUT_INVALID", "/timeouts/validatorMs");
  }
  if (!isPositiveInteger(operationTotalMs, 1, 900_000)) {
    return fail("FUNCTION_TIMEOUT_INVALID", "/timeouts/operationTotalMs");
  }
  return Object.freeze({ builderMs, modelTotalMs, validatorMs, operationTotalMs });
}

function parseBudget(input: unknown): ProductFunctionDefinition["budget"] {
  const parsed = optionalObjectValues(input, BUDGET_KEYS, "/budget", "FUNCTION_BUDGET_INVALID");
  const output: { maxOutputTokens?: number; maxCostMicros?: bigint } = {};
  if (parsed.has("maxOutputTokens")) {
    const maxOutputTokens = parsed.get("maxOutputTokens");
    if (!isPositiveInteger(maxOutputTokens, 1, MAX_REVISION)) {
      return fail("FUNCTION_BUDGET_INVALID", "/budget/maxOutputTokens");
    }
    output.maxOutputTokens = maxOutputTokens;
  }
  if (parsed.has("maxCostMicros")) {
    const maxCostMicros = parsed.get("maxCostMicros");
    if (typeof maxCostMicros !== "bigint" || maxCostMicros < 1n || maxCostMicros > MAX_COST_MICROS) {
      return fail("FUNCTION_BUDGET_INVALID", "/budget/maxCostMicros");
    }
    output.maxCostMicros = maxCostMicros;
  }
  return Object.freeze(output);
}

function parseResultPolicy(input: unknown): ProductFunctionResultPolicy {
  if (!isObject(input) || safeIsArray(input) || safePrototype(input) !== Object.prototype) {
    return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy");
  }
  const kindDescriptor = safeDescriptor(input, "kind");
  if (!kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true) {
    return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy/kind");
  }
  if (kindDescriptor.value === "inline_bounded") {
    const values = exactObjectValues(
      input,
      INLINE_RESULT_KEYS,
      "/resultPolicy",
      "FUNCTION_RESULT_POLICY_INVALID",
    );
    const maxEncodedBytes = values[1];
    if (!isPositiveInteger(maxEncodedBytes, 1, 65_536)) {
      return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy/maxEncodedBytes");
    }
    return Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes });
  }
  if (kindDescriptor.value === "resource") {
    const values = exactObjectValues(
      input,
      RESOURCE_RESULT_KEYS,
      "/resultPolicy",
      "FUNCTION_RESULT_POLICY_INVALID",
    );
    const mediaType = values[1];
    const maxBytes = values[2];
    if (
      !isWellFormedString(mediaType, 3, 255) ||
      mediaType !== mediaType.toLowerCase() ||
      !MEDIA_TYPE_PATTERN.test(mediaType)
    ) {
      return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy/mediaType");
    }
    if (!isPositiveInteger(maxBytes, 1, 2_147_483_648)) {
      return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy/maxBytes");
    }
    return Object.freeze({ kind: "resource" as const, mediaType, maxBytes });
  }
  return fail("FUNCTION_RESULT_POLICY_INVALID", "/resultPolicy/kind");
}

function parseRetryOverrides(input: unknown): readonly ("timeouts" | "budget" | "model_selection")[] {
  const values = denseArrayValues(input, "/retryOverrides", "FUNCTION_RETRY_OVERRIDE_INVALID", 0, 3);
  const output: Array<"timeouts" | "budget" | "model_selection"> = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (typeof value !== "string" || !(RETRY_OVERRIDES as readonly string[]).includes(value)) {
      return fail("FUNCTION_RETRY_OVERRIDE_INVALID", `/retryOverrides/${index}`);
    }
    output.push(value as "timeouts" | "budget" | "model_selection");
  }
  return Object.freeze(output);
}

function validateCrossFields(definition: ProductFunctionDefinition): void {
  if (definition.structuredMode.kind !== "none" &&
    !sameRef(definition.structuredMode.outputContract, definition.outputContractRef)) {
    return fail("FUNCTION_STRUCTURED_OUTPUT_CONTRACT_MISMATCH", "/structuredMode/outputContract");
  }
  if (
    definition.timeouts.operationTotalMs < definition.timeouts.builderMs ||
    definition.timeouts.operationTotalMs < definition.timeouts.modelTotalMs ||
    definition.timeouts.operationTotalMs < definition.timeouts.validatorMs
  ) {
    return fail("FUNCTION_TIMEOUT_INVALID", "/timeouts/operationTotalMs");
  }
  let previous = -1;
  for (let index = 0; index < definition.retryOverrides.length; index += 1) {
    const retry = definition.retryOverrides[index]!;
    const position = RETRY_OVERRIDES.indexOf(retry);
    if (position <= previous) {
      return fail("FUNCTION_RETRY_OVERRIDE_INVALID", `/retryOverrides/${index}`);
    }
    previous = position;
  }
}

function jsonRef(refValue: ExactRef<string>): string {
  return `{\"kind\":${JSON.stringify(refValue.kind)},\"id\":${JSON.stringify(refValue.id)},\"revision\":${refValue.revision}}`;
}

function canonicalDefinition(definition: ProductFunctionDefinition): string {
  const modelSelection = definition.modelSelection.kind === "exact"
    ? `{\"kind\":\"exact\",\"modelRef\":${jsonRef(definition.modelSelection.modelRef)}}`
    : `{\"kind\":\"purpose\",\"purpose\":${JSON.stringify(definition.modelSelection.purpose)},\"requirementsFingerprint\":${JSON.stringify(definition.modelSelection.requirementsFingerprint)}}`;
  const structuredMode = definition.structuredMode.kind === "none"
    ? "{\"kind\":\"none\"}"
    : `{\"kind\":${JSON.stringify(definition.structuredMode.kind)},\"outputContract\":${jsonRef(definition.structuredMode.outputContract)}}`;
  const resultPolicy = definition.resultPolicy.kind === "inline_bounded"
    ? `{\"kind\":\"inline_bounded\",\"maxEncodedBytes\":${definition.resultPolicy.maxEncodedBytes}}`
    : `{\"kind\":\"resource\",\"mediaType\":${JSON.stringify(definition.resultPolicy.mediaType)},\"maxBytes\":${definition.resultPolicy.maxBytes}}`;
  const maxOutputTokens = definition.budget.maxOutputTokens === undefined
    ? "null"
    : String(definition.budget.maxOutputTokens);
  const maxCostMicros = definition.budget.maxCostMicros === undefined
    ? "null"
    : JSON.stringify(definition.budget.maxCostMicros.toString(10));
  return `{\"functionId\":${JSON.stringify(definition.functionId)},\"inputContractRef\":${jsonRef(definition.inputContractRef)},\"outputContractRef\":${jsonRef(definition.outputContractRef)},\"promptBuilder\":{\"kind\":${JSON.stringify(definition.promptBuilder.kind)},\"key\":${JSON.stringify(definition.promptBuilder.key)},\"version\":${JSON.stringify(definition.promptBuilder.version)},\"fingerprint\":${JSON.stringify(definition.promptBuilder.fingerprint)}},\"modelSelection\":${modelSelection},\"structuredMode\":${structuredMode},\"timeouts\":{\"builderMs\":${definition.timeouts.builderMs},\"modelTotalMs\":${definition.timeouts.modelTotalMs},\"validatorMs\":${definition.timeouts.validatorMs},\"operationTotalMs\":${definition.timeouts.operationTotalMs}},\"budget\":{\"maxOutputTokens\":${maxOutputTokens},\"maxCostMicros\":${maxCostMicros}},\"resultPolicy\":${resultPolicy},\"retryOverrides\":${JSON.stringify(definition.retryOverrides)}}`;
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

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let byteLength = 0;
  for (const part of parts) {
    byteLength += part.byteLength;
  }
  const output = new Uint8Array(byteLength);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function productFunctionDigest(bytes: Uint8Array): `sha256:${string}` {
  try {
    const value = sha256Digest(bytes);
    if (!isDigest(value)) {
      return sourceInvariant();
    }
    return value;
  } catch {
    return sourceInvariant();
  }
}

function refOrder(left: ExactRef<"contract">, right: ExactRef<"contract">): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return left.revision - right.revision;
}

function contractReferences(
  inputContractRef: ExactRef<"contract">,
  outputContractRef: ExactRef<"contract">,
): readonly ProductFunctionContractReferenceV1[] {
  const references: ProductFunctionContractReferenceV1[] = [];
  if (sameRef(inputContractRef, outputContractRef)) {
    references.push(Object.freeze({
      contractRef: Object.freeze({ ...inputContractRef }),
      roles: Object.freeze(["input", "output"] as const),
    }));
  } else {
    references.push(Object.freeze({
      contractRef: Object.freeze({ ...inputContractRef }),
      roles: Object.freeze(["input"] as const),
    }));
    references.push(Object.freeze({
      contractRef: Object.freeze({ ...outputContractRef }),
      roles: Object.freeze(["output"] as const),
    }));
  }
  references.sort((left, right) => refOrder(left.contractRef, right.contractRef));
  return Object.freeze(references);
}

export function productFunctionContractReferenceDigestV1(
  references: readonly ProductFunctionContractReferenceV1[],
): `sha256:${string}` {
  const entries: Uint8Array[] = [];
  for (const reference of references) {
    let exactRefBytes: Uint8Array;
    try {
      const canonical = canonicalExactRefBytes(reference.contractRef, "contract");
      if (!(canonical instanceof Uint8Array)) {
        return sourceInvariant();
      }
      exactRefBytes = new Uint8Array(canonical);
    } catch {
      return sourceInvariant();
    }
    const roles = reference.roles.length === 2
      ? "[\"input\",\"output\"]"
      : reference.roles[0] === "input"
        ? "[\"input\"]"
        : "[\"output\"]";
    entries.push(concatenate([
      encoder.encode(`prologue-product-function-contract-reference-v1${String.fromCharCode(0)}`),
      frame(exactRefBytes),
      frame(encoder.encode(roles)),
    ]));
  }
  const framedEntries: Uint8Array[] = [];
  for (const entry of entries) {
    framedEntries.push(frame(entry));
  }
  return productFunctionDigest(concatenate([
    encoder.encode(`prologue-product-function-contract-reference-set-v1${String.fromCharCode(0)}`),
    ...framedEntries,
  ]));
}

function parseDefinition(input: unknown): CompiledProductFunctionDefinitionV1 {
  const values = exactObjectValues(input, DEFINITION_KEYS, "", "FUNCTION_DEFINITION_INVALID");
  const functionId = parseFunctionId(values[0]);
  const inputContractRef = copyRef(values[1], "contract");
  if (!inputContractRef) {
    return fail("FUNCTION_INPUT_CONTRACT_REF_INVALID", "/inputContractRef");
  }
  const outputContractRef = copyRef(values[2], "contract");
  if (!outputContractRef) {
    return fail("FUNCTION_OUTPUT_CONTRACT_REF_INVALID", "/outputContractRef");
  }
  const promptBuilder = parsePromptBuilder(values[3]);
  const modelSelection = parseModelSelection(values[4]);
  const structuredMode = parseStructuredMode(values[5]);
  const timeouts = parseTimeouts(values[6]);
  const budget = parseBudget(values[7]);
  const resultPolicy = parseResultPolicy(values[8]);
  const retryOverrides = parseRetryOverrides(values[9]);
  const definition = Object.freeze({
    functionId,
    inputContractRef,
    outputContractRef,
    promptBuilder,
    modelSelection,
    structuredMode,
    timeouts,
    budget,
    resultPolicy,
    retryOverrides,
  }) satisfies ProductFunctionDefinition;
  validateCrossFields(definition);
  const definitionCanonicalJson = canonicalDefinition(definition);
  const canonicalUtf8Bytes = encoder.encode(definitionCanonicalJson).byteLength;
  if (canonicalUtf8Bytes < 1 || canonicalUtf8Bytes > 32_768) {
    return fail("FUNCTION_DEFINITION_TOO_LARGE", "");
  }
  const definitionFingerprint = productFunctionDigest(concatenate([
    encoder.encode(`prologue-product-function-definition-v1${String.fromCharCode(0)}`),
    frame(encoder.encode(definitionCanonicalJson)),
  ]));
  const references = contractReferences(inputContractRef, outputContractRef);
  return Object.freeze({
    definition,
    definitionCanonicalJson,
    definitionFingerprint,
    contractReferences: references,
    contractReferenceDigest: productFunctionContractReferenceDigestV1(references),
    canonicalUtf8Bytes,
  });
}

export function compileProductFunctionDefinitionV1(
  input: unknown,
): CompiledProductFunctionDefinitionV1 {
  try {
    return parseDefinition(input);
  } catch (error) {
    if (error instanceof CompileFailure) {
      throw createDefinitionError(error.issueCode, error.path);
    }
    throw createSourceInvariantError();
  }
}
