import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPrepareSubkeyLabelV1 =
  | "operation"
  | "function"
  | "contracts"
  | "input"
  | "model"
  | "stage-function"
  | "stage-contracts"
  | "stage-input"
  | "stage-model"
  | "finalize"
  | "fail";

export type ProductFunctionPrepareSubkeyValueV1 = Readonly<{
  readonly subkey: string;
}>;

export type ProductFunctionPrepareSubkeyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionPrepareSubkeyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const LABELS = Object.freeze([
  "operation",
  "function",
  "contracts",
  "input",
  "model",
  "stage-function",
  "stage-contracts",
  "stage-input",
  "stage-model",
  "finalize",
  "fail",
] as const);
const ROOT_KEYS = Object.freeze(["prepareKeyDigest", "label"] as const);
const FORBIDDEN = Object.freeze([
  "idempotencyKey",
  "fingerprint",
  "callback",
  "execute",
  "sessionRef",
  "functionRef",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const SUBKEY_TAG = "prologue-product-function-prepare-subkey-v1\0";

function invalid(): ProductFunctionPrepareSubkeyResultV1 {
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

function isLabel(value: unknown): value is ProductFunctionPrepareSubkeyLabelV1 {
  return typeof value === "string" && (LABELS as readonly string[]).includes(value);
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

export function digestProductFunctionPrepareSubkeyV1(
  input: unknown,
): ProductFunctionPrepareSubkeyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const prepareKeyDigest = root.get("prepareKeyDigest");
    const label = root.get("label");
    if (!isDigest(prepareKeyDigest) || !isLabel(label)) return invalid();
    const digest = sha256Digest(
      concat([utf8(SUBKEY_TAG), frame(utf8(prepareKeyDigest)), frame(utf8(label))]),
    );
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        subkey: `pfp:${label}:${digest.slice(7)}`,
      }),
    });
  } catch {
    return invalid();
  }
}
