import { encodeProductFunctionPreparedCoreV1 } from "./prepare-core.js";
import { digestProductFunctionPreparationBindingV1 } from "./prepare-binding.js";

export type ProductFunctionPreparationBindingAssembleValueV1 = Readonly<{
  readonly preparedCoreBytes: Uint8Array;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}>;

export type ProductFunctionPreparationBindingAssembleResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingAssembleValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const CORE_KEYS = Object.freeze([
  "operationRef",
  "attemptRef",
  "sessionRef",
  "functionRef",
  "functionFingerprint",
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "contractBundleRef",
  "contractBundleReceiptDigest",
  "preparedInputResourceReceiptCanonicalBytes",
  "inputValidationReceiptDigest",
  "modelResolutionRef",
  "modelResolutionReceiptDigest",
  "promptBuilderDescriptorCanonicalBytes",
  "operationDeadlineDigest",
] as const);
const OPTIONAL_KEYS = Object.freeze([
  "outputSemanticValidatorDescriptorCanonicalBytes",
] as const);
const ROOT_KEYS = Object.freeze(["prepareCommandFingerprint", ...CORE_KEYS] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "bindingDigest",
  "owner",
  "callback",
  "execute",
  "input",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ProductFunctionPreparationBindingAssembleResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function copyCoreInput(root: ReadonlyMap<string, unknown>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const key of CORE_KEYS) {
    payload[key] = root.get(key);
  }
  if (root.has("outputSemanticValidatorDescriptorCanonicalBytes")) {
    payload.outputSemanticValidatorDescriptorCanonicalBytes =
      root.get("outputSemanticValidatorDescriptorCanonicalBytes");
  }
  return payload;
}

export function assembleProductFunctionPreparationBindingDigestV1(
  input: unknown,
): ProductFunctionPreparationBindingAssembleResultV1 {
  const root = readClosed(input, ROOT_KEYS, OPTIONAL_KEYS);
  if (!root) return invalid();
  const prepareCommandFingerprint = root.get("prepareCommandFingerprint");
  if (!isDigest(prepareCommandFingerprint)) return invalid();
  const encoded = encodeProductFunctionPreparedCoreV1(copyCoreInput(root));
  if (encoded.status !== "ok") return invalid();
  const bound = digestProductFunctionPreparationBindingV1({
    prepareCommandFingerprint,
    preparedFingerprint: encoded.value.preparedFingerprint,
    preparedCoreBytes: encoded.value.preparedCoreBytes,
  });
  if (bound.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      preparedCoreBytes: encoded.value.preparedCoreBytes,
      preparedFingerprint: encoded.value.preparedFingerprint,
      bindingDigest: bound.value.bindingDigest,
    }),
  });
}
