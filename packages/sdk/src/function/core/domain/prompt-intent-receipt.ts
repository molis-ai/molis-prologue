import { encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPromptIntentReceiptDigestValueV1 = Readonly<{
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ProductFunctionPromptIntentReceiptDigestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPromptIntentReceiptDigestValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

export type ProductFunctionPromptIntentReceiptCompileValueV1 = Readonly<{
  readonly core: Uint8Array;
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ProductFunctionPromptIntentReceiptCompileResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPromptIntentReceiptCompileValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

export type ProductFunctionPromptFactDigestValueV1 = Readonly<{
  readonly promptFactDigest: `sha256:${string}`;
}>;

export type ProductFunctionPromptFactDigestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPromptFactDigestValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

type ProductFunctionPromptInputInvalidResultV1 = Readonly<{
  readonly status: "error";
  readonly code: "FUNCTION_PREPARE_INPUT_INVALID";
}>;

const ROOT_KEYS = Object.freeze([
  "resourceRef",
  "sessionRef",
  "operationRef",
  "attemptRef",
  "canonicalUtf8Bytes",
  "messageIntentFingerprint",
  "contentDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "callback",
  "execute",
  "Date",
  "promptFactDigest",
  "receiptDigest",
  "sourceHex",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const CORE_TAG = "prologue-product-function-prompt-intent-resource-v1\0";
const RECEIPT_TAG = "prologue-product-function-prompt-intent-receipt-v1\0";
const ROLE = "product_function_prompt_intent";
const MEDIA_TYPE = "application/vnd.prologue.model-input-intent-v1+json";
const FACT_TAG = "prologue-product-function-prompt-fact-v1\0";
const FACT_KEYS = Object.freeze([
  "builderInvocationFingerprint",
  "receiptCore",
  "receiptDigest",
  "messageIntentFingerprint",
] as const);
const FACT_FORBIDDEN = Object.freeze([
  "callback",
  "execute",
  "Date",
  "promptFactDigest",
  "sourceHex",
] as const);

function invalid(): ProductFunctionPromptInputInvalidResultV1 {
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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

function checkedCanonicalExactRefBytes(input: unknown, expectedKind: string): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, expectedKind);
  if (encoded.status !== "ok") throw new TypeError("invalid exact ref");
  return encoded.bytes;
}

export function compileProductFunctionPromptIntentReceiptV1(
  input: unknown,
): ProductFunctionPromptIntentReceiptCompileResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const fingerprint = root.get("messageIntentFingerprint");
    const contentDigest = root.get("contentDigest");
    const byteCount = canonicalSafeIntegerDecimalBytes(root.get("canonicalUtf8Bytes"));
    if (!isDigest(fingerprint) || !isDigest(contentDigest) || byteCount === undefined) {
      return invalid();
    }
    const core = concat([
      utf8(CORE_TAG),
      frame(checkedCanonicalExactRefBytes(root.get("resourceRef") as never, "result-resource")),
      frame(checkedCanonicalExactRefBytes(root.get("sessionRef") as never, "session")),
      frame(checkedCanonicalExactRefBytes(root.get("operationRef") as never, "operation")),
      frame(checkedCanonicalExactRefBytes(root.get("attemptRef") as never, "attempt")),
      frame(utf8(ROLE)),
      frame(utf8(MEDIA_TYPE)),
      frame(byteCount),
      frame(utf8(fingerprint)),
      frame(utf8(contentDigest)),
    ]);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        core,
        receiptDigest: sha256Digest(concat([utf8(RECEIPT_TAG), frame(core)])),
      }),
    });
  } catch {
    return invalid();
  }
}

export function digestProductFunctionPromptIntentReceiptV1(
  input: unknown,
): ProductFunctionPromptIntentReceiptDigestResultV1 {
  const compiled = compileProductFunctionPromptIntentReceiptV1(input);
  if (compiled.status !== "ok") return compiled;
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      receiptDigest: compiled.value.receiptDigest,
    }),
  });
}

export function digestProductFunctionPromptFactV1(
  input: unknown,
): ProductFunctionPromptFactDigestResultV1 {
  try {
    const root = readClosed(input, FACT_KEYS, FACT_FORBIDDEN);
    if (!root) return invalid();
    const invocation = root.get("builderInvocationFingerprint");
    const receiptCore = root.get("receiptCore");
    const receiptDigest = root.get("receiptDigest");
    const fingerprint = root.get("messageIntentFingerprint");
    if (
      !isDigest(invocation) ||
      !(receiptCore instanceof Uint8Array) ||
      !isDigest(receiptDigest) ||
      !isDigest(fingerprint)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        promptFactDigest: sha256Digest(concat([
          utf8(FACT_TAG),
          frame(utf8(invocation)),
          frame(receiptCore),
          frame(utf8(receiptDigest)),
          frame(utf8(fingerprint)),
        ])),
      }),
    });
  } catch {
    return invalid();
  }
}
