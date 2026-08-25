import { sha256Digest } from "../../../kernel/sha256.js";

export type ProductFunctionPreparationBindingValueV1 = Readonly<{
  readonly bindingDigest: `sha256:${string}`;
}>;

export type ProductFunctionPreparationBindingResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "prepareCommandFingerprint",
  "preparedFingerprint",
  "preparedCoreBytes",
] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "callback",
  "execute",
  "input",
  "preparedCore",
  "binding",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const BINDING_TAG = "prologue-product-function-preparation-binding-v1\0";
const BINDING_KIND = "product_function_v1";
const CORE_MAX = 65536;

function invalid(): ProductFunctionPreparationBindingResultV1 {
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

function isBytes(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === "[object Uint8Array]";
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

export function digestProductFunctionPreparationBindingV1(
  input: unknown,
): ProductFunctionPreparationBindingResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const prepareCommandFingerprint = root.get("prepareCommandFingerprint");
    const preparedFingerprint = root.get("preparedFingerprint");
    const preparedCoreBytes = root.get("preparedCoreBytes");
    if (
      !isDigest(prepareCommandFingerprint) ||
      !isDigest(preparedFingerprint) ||
      !isBytes(preparedCoreBytes) ||
      preparedCoreBytes.byteLength > CORE_MAX
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        bindingDigest: sha256Digest(
          concat([
            utf8(BINDING_TAG),
            frame(utf8(BINDING_KIND)),
            frame(utf8(prepareCommandFingerprint)),
            frame(utf8(preparedFingerprint)),
            frame(preparedCoreBytes),
          ]),
        ),
      }),
    });
  } catch {
    return invalid();
  }
}
