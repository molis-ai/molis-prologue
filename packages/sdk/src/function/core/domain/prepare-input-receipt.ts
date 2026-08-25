import { encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPreparedInputResourceReceiptValueV1 = Readonly<{
  readonly preparedInputResourceReceiptDigest: `sha256:${string}`;
}>;

export type ProductFunctionPreparedInputResourceReceiptResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparedInputResourceReceiptValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

export type ProductFunctionPreparedInputResourceReceiptBytesValueV1 = Readonly<{
  readonly preparedInputResourceReceiptCanonicalBytes: Uint8Array;
}>;

export type ProductFunctionPreparedInputResourceReceiptBytesResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparedInputResourceReceiptBytesValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "resourceRef",
  "sessionRef",
  "operationRef",
  "attemptRef",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "contentDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "purpose",
  "input",
  "callback",
  "execute",
  "body",
  "fingerprint",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const CORE_TAG = "prologue-product-function-prepared-input-resource-v1\0";
const RECEIPT_TAG = "prologue-product-function-prepared-input-resource-receipt-v1\0";

function checkedExactRefBytes(input: unknown, kind: string): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") throw new TypeError("invalid exact ref");
  return encoded.bytes;
}
const ROLE = "preparation_input";
const CONTENT_TYPE = "application/json";

function invalid(): ProductFunctionPreparedInputResourceReceiptResultV1 {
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
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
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

function receiptCoreAndDigest(
  root: ReadonlyMap<string, unknown>,
): Readonly<{ readonly core: Uint8Array; readonly digest: `sha256:${string}` }> | undefined {
  const valueFingerprint = root.get("valueFingerprint");
  const contentDigest = root.get("contentDigest");
  const byteCount = canonicalSafeIntegerDecimalBytes(root.get("canonicalJsonUtf8Bytes"));
  if (!isDigest(valueFingerprint) || !isDigest(contentDigest) || byteCount === undefined) {
    return undefined;
  }
  const core = concat([
    utf8(CORE_TAG),
    frame(checkedExactRefBytes(root.get("resourceRef"), "result-resource")),
    frame(checkedExactRefBytes(root.get("sessionRef"), "session")),
    frame(checkedExactRefBytes(root.get("operationRef"), "operation")),
    frame(checkedExactRefBytes(root.get("attemptRef"), "attempt")),
    frame(utf8(ROLE)),
    frame(utf8(CONTENT_TYPE)),
    frame(byteCount),
    frame(utf8(valueFingerprint)),
    frame(utf8(contentDigest)),
  ]);
  return Object.freeze({
    core,
    digest: sha256Digest(concat([utf8(RECEIPT_TAG), frame(core)])),
  });
}

export function digestProductFunctionPreparedInputResourceReceiptV1(
  input: unknown,
): ProductFunctionPreparedInputResourceReceiptResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const parts = receiptCoreAndDigest(root);
    if (!parts) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        preparedInputResourceReceiptDigest: parts.digest,
      }),
    });
  } catch {
    return invalid();
  }
}

export function encodeProductFunctionPreparedInputResourceReceiptV1(
  input: unknown,
): ProductFunctionPreparedInputResourceReceiptBytesResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) {
      return Object.freeze({
        status: "error" as const,
        code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
      });
    }
    const parts = receiptCoreAndDigest(root);
    if (!parts) {
      return Object.freeze({
        status: "error" as const,
        code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
      });
    }
    const bytes = concat([parts.core, frame(utf8(parts.digest))]);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        preparedInputResourceReceiptCanonicalBytes: bytes,
      }),
    });
  } catch {
    return Object.freeze({
      status: "error" as const,
      code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    });
  }
}
