import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPrepareKeyValueV1 = Readonly<{
  readonly prepareKeyDigest: `sha256:${string}`;
  readonly operationId: string;
  readonly attemptId: string;
  readonly inputResourceId: string;
}>;

export type ProductFunctionPrepareKeyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionPrepareKeyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["ownerNamespaceDigest", "idempotencyKey"] as const);
const FORBIDDEN = Object.freeze([
  "functionRef",
  "sessionRef",
  "input",
  "modelOverride",
  "fingerprint",
  "callback",
  "execute",
  "operationId",
  "attemptId",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const PREPARE_KEY_TAG = "prologue-product-function-prepare-key-v1\0";
const ATTEMPT_TAG = "prologue-product-function-prepare-attempt-v1\0";
const INPUT_ID_TAG = "prologue-product-function-prepared-input-id-v1\0";

function invalid(): ProductFunctionPrepareKeyResultV1 {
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

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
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

function digestHex(digest: `sha256:${string}`): string {
  return digest.slice(7);
}

export function digestProductFunctionPrepareKeyV1(
  input: unknown,
): ProductFunctionPrepareKeyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const idempotencyKey = root.get("idempotencyKey");
    if (!isDigest(ownerNamespaceDigest) || !isIdempotencyKey(idempotencyKey)) {
      return invalid();
    }
    const prepareKeyDigest = sha256Digest(
      concat([
        utf8(PREPARE_KEY_TAG),
        frame(utf8(ownerNamespaceDigest)),
        frame(utf8(idempotencyKey)),
      ]),
    );
    const attemptDigest = sha256Digest(
      concat([utf8(ATTEMPT_TAG), frame(utf8(prepareKeyDigest))]),
    );
    const inputIdDigest = sha256Digest(
      concat([utf8(INPUT_ID_TAG), frame(utf8(prepareKeyDigest))]),
    );
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        prepareKeyDigest,
        operationId: `pfop:${digestHex(prepareKeyDigest)}`,
        attemptId: `pfat:${digestHex(attemptDigest)}`,
        inputResourceId: `pfin:${digestHex(inputIdDigest)}`,
      }),
    });
  } catch {
    return invalid();
  }
}
