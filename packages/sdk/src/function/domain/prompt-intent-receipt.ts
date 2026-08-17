import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type ProductFunctionPromptIntentReceiptDigestValueV1 = Readonly<{
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ProductFunctionPromptIntentReceiptDigestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPromptIntentReceiptDigestValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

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

function invalid(): ProductFunctionPromptIntentReceiptDigestResultV1 {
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

export function digestProductFunctionPromptIntentReceiptV1(
  input: unknown,
): ProductFunctionPromptIntentReceiptDigestResultV1 {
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
      frame(canonicalExactRefBytes(root.get("resourceRef") as never, "result-resource")),
      frame(canonicalExactRefBytes(root.get("sessionRef") as never, "session")),
      frame(canonicalExactRefBytes(root.get("operationRef") as never, "operation")),
      frame(canonicalExactRefBytes(root.get("attemptRef") as never, "attempt")),
      frame(utf8(ROLE)),
      frame(utf8(MEDIA_TYPE)),
      frame(byteCount),
      frame(utf8(fingerprint)),
      frame(utf8(contentDigest)),
    ]);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        receiptDigest: sha256Digest(concat([utf8(RECEIPT_TAG), frame(core)])),
      }),
    });
  } catch {
    return invalid();
  }
}
