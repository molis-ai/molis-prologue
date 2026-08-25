import { encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPrepareCommandValueV1 = Readonly<{
  readonly commandFingerprint: `sha256:${string}`;
}>;

export type ProductFunctionPrepareCommandResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionPrepareCommandValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "ownerNamespaceDigest",
  "sessionRef",
  "functionRef",
  "inputValueFingerprint",
  "inputValidationReceiptDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "input",
  "modelOverride",
  "fingerprint",
  "callback",
  "execute",
  "idempotencyKey",
  "operationId",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const COMMAND_TAG = "prologue-product-function-prepare-command-v1\0";

function checkedExactRefBytes(input: unknown, kind: string): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") throw new TypeError("invalid exact ref");
  return encoded.bytes;
}

function invalid(): ProductFunctionPrepareCommandResultV1 {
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

export function digestProductFunctionPrepareCommandV1(
  input: unknown,
): ProductFunctionPrepareCommandResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const inputValueFingerprint = root.get("inputValueFingerprint");
    const inputValidationReceiptDigest = root.get("inputValidationReceiptDigest");
    if (
      !isDigest(ownerNamespaceDigest) ||
      !isDigest(inputValueFingerprint) ||
      !isDigest(inputValidationReceiptDigest)
    ) {
      return invalid();
    }
    const sessionBytes = checkedExactRefBytes(root.get("sessionRef"), "session");
    const functionBytes = checkedExactRefBytes(root.get("functionRef"), "product-function");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        commandFingerprint: sha256Digest(
          concat([
            utf8(COMMAND_TAG),
            frame(utf8(ownerNamespaceDigest)),
            frame(sessionBytes),
            frame(functionBytes),
            frame(utf8(inputValueFingerprint)),
            frame(utf8(inputValidationReceiptDigest)),
          ]),
        ),
      }),
    });
  } catch {
    return invalid();
  }
}
