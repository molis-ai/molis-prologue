import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";

export type PreparedInputResourceWriteIntentValueV1 = Readonly<{
  readonly resourceId: string;
  readonly role: "preparation_input";
  readonly mediaType: "application/json";
  readonly canonicalJsonUtf8Bytes: number;
  readonly valueFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type PreparedInputResourceWriteIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedInputResourceWriteIntentValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "resourceId",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "source",
  "body",
  "callback",
  "execute",
  "purpose",
  "role",
  "mediaType",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PreparedInputResourceWriteIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOURCE_INVALID" as const,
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

export function compilePreparedInputResourceWriteIntentV1(
  input: unknown,
): PreparedInputResourceWriteIntentResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const resourceId = root.get("resourceId");
    const valueFingerprint = root.get("valueFingerprint");
    const idempotencyKey = root.get("idempotencyKey");
    const byteCount = root.get("canonicalJsonUtf8Bytes");
    if (!isDerivedKey(resourceId) || !isDigest(valueFingerprint) || !isDerivedKey(idempotencyKey)) {
      return invalid();
    }
    if (canonicalSafeIntegerDecimalBytes(byteCount) === undefined) return invalid();
    if (typeof byteCount !== "number") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        resourceId,
        role: "preparation_input" as const,
        mediaType: "application/json" as const,
        canonicalJsonUtf8Bytes: byteCount,
        valueFingerprint,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
