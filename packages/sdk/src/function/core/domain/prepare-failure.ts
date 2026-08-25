import { encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPrepareFailureValueV1 = Readonly<{
  readonly failureFingerprint: `sha256:${string}`;
}>;

export type ProductFunctionPrepareFailureResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionPrepareFailureValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "operationRef",
  "attemptRef",
  "currentStage",
  "publicTerminalCode",
] as const);
const OPTIONAL_KEYS = Object.freeze(["safeCauseDigest"] as const);
const STAGES = Object.freeze([
  "operation_prepared",
  "function_frozen",
  "contracts_frozen",
  "input_persisted",
  "model_resolved",
  "ready",
] as const);
const TERMINAL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);
const FORBIDDEN = Object.freeze([
  "callback",
  "execute",
  "input",
  "fingerprint",
  "cause",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const FAILURE_TAG = "prologue-product-function-prepare-failure-v1\0";

function checkedExactRefBytes(input: unknown, kind: string): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") throw new TypeError("invalid exact ref");
  return encoded.bytes;
}
const EMPTY = new Uint8Array(0);

function invalid(): ProductFunctionPrepareFailureResultV1 {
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

function isStage(value: unknown): value is (typeof STAGES)[number] {
  return typeof value === "string" && (STAGES as readonly string[]).includes(value);
}

function isTerminalCode(value: unknown): value is (typeof TERMINAL_CODES)[number] {
  return typeof value === "string" && (TERMINAL_CODES as readonly string[]).includes(value);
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

export function digestProductFunctionPrepareFailureV1(
  input: unknown,
): ProductFunctionPrepareFailureResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS, OPTIONAL_KEYS);
    if (!root) return invalid();
    const currentStage = root.get("currentStage");
    const publicTerminalCode = root.get("publicTerminalCode");
    if (!isStage(currentStage) || !isTerminalCode(publicTerminalCode)) return invalid();
    const cause = root.has("safeCauseDigest") ? root.get("safeCauseDigest") : undefined;
    if (cause !== undefined && !isDigest(cause)) return invalid();
    const causeBytes = cause === undefined ? EMPTY : utf8(cause);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        failureFingerprint: sha256Digest(
          concat([
            utf8(FAILURE_TAG),
            frame(checkedExactRefBytes(root.get("operationRef"), "operation")),
            frame(checkedExactRefBytes(root.get("attemptRef"), "attempt")),
            frame(utf8(currentStage)),
            frame(utf8(publicTerminalCode)),
            frame(causeBytes),
          ]),
        ),
      }),
    });
  } catch {
    return invalid();
  }
}
