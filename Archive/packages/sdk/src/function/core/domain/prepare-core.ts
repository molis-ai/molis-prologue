import { encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPreparedCoreValueV1 = Readonly<{
  readonly preparedFingerprint: `sha256:${string}`;
}>;

export type ProductFunctionPreparedCoreResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparedCoreValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

export type ProductFunctionPreparedCoreBytesValueV1 = Readonly<{
  readonly preparedCoreBytes: Uint8Array;
  readonly preparedFingerprint: `sha256:${string}`;
}>;

export type ProductFunctionPreparedCoreBytesResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparedCoreBytesValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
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
const FORBIDDEN = Object.freeze([
  "bindingDigest",
  "preparedCoreBytes",
  "owner",
  "callback",
  "execute",
  "input",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const CORE_TAG = "prologue-product-function-prepared-core-v1\0";
const FINGERPRINT_TAG = "prologue-product-function-prepared-fingerprint-v1\0";
const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(Uint8Array.prototype);
const TYPED_ARRAY_TAG_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  Symbol.toStringTag,
)?.get;
const TYPED_ARRAY_BUFFER_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "buffer",
)?.get;
const TYPED_ARRAY_BYTE_OFFSET_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteOffset",
)?.get;
const TYPED_ARRAY_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteLength",
)?.get;
const ARRAY_BUFFER_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  "byteLength",
)?.get;

function checkedExactRefBytes(input: unknown, kind: string): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") throw new TypeError("invalid exact ref");
  return encoded.bytes;
}
const CORE_MAX = 65536;
const EMPTY = new Uint8Array(0);

function invalid(): ProductFunctionPreparedCoreResultV1 {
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

function invokeIntrinsicGetter(getter: () => unknown, receiver: unknown): unknown {
  return getter.call(receiver);
}

function hasUint8ArrayBrand(value: unknown): value is Uint8Array {
  return (
    typeof TYPED_ARRAY_TAG_GETTER === "function" &&
    invokeIntrinsicGetter(TYPED_ARRAY_TAG_GETTER, value) === "Uint8Array"
  );
}

function hasOrdinaryArrayBufferBrand(value: unknown): value is ArrayBuffer {
  return (
    typeof ARRAY_BUFFER_BYTE_LENGTH_GETTER === "function" &&
    typeof invokeIntrinsicGetter(ARRAY_BUFFER_BYTE_LENGTH_GETTER, value) === "number"
  );
}

function copyOwnedBytes(value: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (
    typeof TYPED_ARRAY_BUFFER_GETTER !== "function" ||
    typeof TYPED_ARRAY_BYTE_OFFSET_GETTER !== "function" ||
    typeof TYPED_ARRAY_BYTE_LENGTH_GETTER !== "function"
  ) {
    return undefined;
  }
  try {
    if (!hasUint8ArrayBrand(value)) return undefined;
    const buffer = invokeIntrinsicGetter(TYPED_ARRAY_BUFFER_GETTER, value);
    if (!hasOrdinaryArrayBufferBrand(buffer)) return undefined;
    const byteOffset = invokeIntrinsicGetter(TYPED_ARRAY_BYTE_OFFSET_GETTER, value);
    const byteLength = invokeIntrinsicGetter(TYPED_ARRAY_BYTE_LENGTH_GETTER, value);
    if (
      typeof byteOffset !== "number" ||
      !Number.isSafeInteger(byteOffset) ||
      byteOffset < 0 ||
      typeof byteLength !== "number" ||
      !Number.isSafeInteger(byteLength) ||
      byteLength < 0
    ) {
      return undefined;
    }
    return new Uint8Array(new Uint8Array(buffer, byteOffset, byteLength));
  } catch {
    return undefined;
  }
}

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function appendFramed(core: Uint8Array, payload: Uint8Array): Uint8Array | undefined {
  if (core.byteLength + 4 + payload.byteLength > CORE_MAX) return undefined;
  return concat([core, frame(payload)]);
}

function coreAndFingerprint(
  root: ReadonlyMap<string, unknown>,
): Readonly<{ readonly core: Uint8Array; readonly fingerprint: `sha256:${string}` }> | undefined {
  const functionFingerprint = root.get("functionFingerprint");
  const functionBundleReceiptDigest = root.get("functionBundleReceiptDigest");
  const inputContractFingerprint = root.get("inputContractFingerprint");
  const outputContractFingerprint = root.get("outputContractFingerprint");
  const contractBundleReceiptDigest = root.get("contractBundleReceiptDigest");
  const inputValidationReceiptDigest = root.get("inputValidationReceiptDigest");
  const modelResolutionReceiptDigest = root.get("modelResolutionReceiptDigest");
  const operationDeadlineDigest = root.get("operationDeadlineDigest");
  const receiptBytes = copyOwnedBytes(root.get("preparedInputResourceReceiptCanonicalBytes"));
  const promptBytes = copyOwnedBytes(root.get("promptBuilderDescriptorCanonicalBytes"));
  if (
    !isDigest(functionFingerprint) ||
    !isDigest(functionBundleReceiptDigest) ||
    !isDigest(inputContractFingerprint) ||
    !isDigest(outputContractFingerprint) ||
    !isDigest(contractBundleReceiptDigest) ||
    !isDigest(inputValidationReceiptDigest) ||
    !isDigest(modelResolutionReceiptDigest) ||
    !isDigest(operationDeadlineDigest) ||
    receiptBytes === undefined ||
    promptBytes === undefined
  ) {
    return undefined;
  }
  let validatorBytes = EMPTY;
  if (root.has("outputSemanticValidatorDescriptorCanonicalBytes")) {
    const rawValidator = copyOwnedBytes(root.get("outputSemanticValidatorDescriptorCanonicalBytes"));
    if (rawValidator === undefined) return undefined;
    validatorBytes = rawValidator;
  }
  const payloads = Object.freeze([
    checkedExactRefBytes(root.get("operationRef"), "operation"),
    checkedExactRefBytes(root.get("attemptRef"), "attempt"),
    checkedExactRefBytes(root.get("sessionRef"), "session"),
    checkedExactRefBytes(root.get("functionRef"), "product-function"),
    utf8(functionFingerprint),
    checkedExactRefBytes(root.get("functionBundleRef"), "frozen-resource-bundle"),
    utf8(functionBundleReceiptDigest),
    checkedExactRefBytes(root.get("inputContractRef"), "contract"),
    utf8(inputContractFingerprint),
    checkedExactRefBytes(root.get("outputContractRef"), "contract"),
    utf8(outputContractFingerprint),
    checkedExactRefBytes(root.get("contractBundleRef"), "frozen-resource-bundle"),
    utf8(contractBundleReceiptDigest),
    receiptBytes,
    utf8(inputValidationReceiptDigest),
    checkedExactRefBytes(root.get("modelResolutionRef"), "model-resolution-receipt"),
    utf8(modelResolutionReceiptDigest),
    promptBytes,
    validatorBytes,
    utf8(operationDeadlineDigest),
  ]);
  let core: Uint8Array | undefined = utf8(CORE_TAG);
  if (core.byteLength > CORE_MAX) return undefined;
  for (const payload of payloads) {
    core = appendFramed(core, payload);
    if (core === undefined) return undefined;
  }
  return Object.freeze({
    core,
    fingerprint: sha256Digest(concat([utf8(FINGERPRINT_TAG), frame(core)])),
  });
}

export function digestProductFunctionPreparedCoreV1(
  input: unknown,
): ProductFunctionPreparedCoreResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS, OPTIONAL_KEYS);
    if (!root) return invalid();
    const parts = coreAndFingerprint(root);
    if (!parts) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        preparedFingerprint: parts.fingerprint,
      }),
    });
  } catch {
    return invalid();
  }
}

export function encodeProductFunctionPreparedCoreV1(
  input: unknown,
): ProductFunctionPreparedCoreBytesResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS, OPTIONAL_KEYS);
    if (!root) {
      return Object.freeze({
        status: "error" as const,
        code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
      });
    }
    const parts = coreAndFingerprint(root);
    if (!parts) {
      return Object.freeze({
        status: "error" as const,
        code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
      });
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        preparedCoreBytes: parts.core,
        preparedFingerprint: parts.fingerprint,
      }),
    });
  } catch {
    return Object.freeze({
      status: "error" as const,
      code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    });
  }
}
