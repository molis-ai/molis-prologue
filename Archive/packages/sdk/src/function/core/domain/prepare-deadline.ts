import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPrepareDeadlineValueV1 = Readonly<{
  readonly operationDeadlineDigest: `sha256:${string}`;
}>;

export type ProductFunctionPrepareDeadlineResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionPrepareDeadlineValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "operationId",
  "attemptId",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
] as const);
const FORBIDDEN = Object.freeze([
  "operationTotalMs",
  "fingerprint",
  "callback",
  "execute",
  "sessionRef",
  "functionRef",
  "Date",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const DEADLINE_TAG = "prologue-product-function-operation-deadline-v1\0";

function invalid(): ProductFunctionPrepareDeadlineResultV1 {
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

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isClockFingerprint(value: unknown): value is string {
  if (typeof value !== "string" || !CLOCK_FINGERPRINT_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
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

export function digestProductFunctionPrepareDeadlineV1(
  input: unknown,
): ProductFunctionPrepareDeadlineResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const operationId = root.get("operationId");
    const attemptId = root.get("attemptId");
    const startedAtMonotonicMs = root.get("startedAtMonotonicMs");
    const expiresAtMonotonicMs = root.get("expiresAtMonotonicMs");
    const clockFingerprint = root.get("clockFingerprint");
    if (!isDerivedKey(operationId) || !isDerivedKey(attemptId) || !isClockFingerprint(clockFingerprint)) {
      return invalid();
    }
    const startedBytes = canonicalSafeIntegerDecimalBytes(startedAtMonotonicMs);
    const expiresBytes = canonicalSafeIntegerDecimalBytes(expiresAtMonotonicMs);
    if (startedBytes === undefined || expiresBytes === undefined) return invalid();
    if (
      typeof startedAtMonotonicMs !== "number" ||
      typeof expiresAtMonotonicMs !== "number" ||
      expiresAtMonotonicMs < startedAtMonotonicMs
    ) {
      return invalid();
    }
    const digest = sha256Digest(
      concat([
        utf8(DEADLINE_TAG),
        frame(utf8(operationId)),
        frame(utf8(attemptId)),
        frame(startedBytes),
        frame(expiresBytes),
        frame(utf8(clockFingerprint)),
      ]),
    );
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        operationDeadlineDigest: digest,
      }),
    });
  } catch {
    return invalid();
  }
}
