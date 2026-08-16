import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type PreparedInputResourcePersistRecordValueV1 = Readonly<{
  readonly resourceId: string;
  readonly role: "preparation_input";
  readonly kind: "json";
  readonly mediaType: "application/json";
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly valueFingerprint: `sha256:${string}`;
  readonly lineage: readonly [];
  readonly producedByAttemptRef: Readonly<{
    readonly kind: "attempt";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly retention: Readonly<{ readonly kind: "session" }>;
}>;

export type PreparedInputResourcePersistRecordResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedInputResourcePersistRecordValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "resourceId",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "sourceHex",
  "attemptRef",
] as const);
const FORBIDDEN = Object.freeze([
  "source",
  "body",
  "callback",
  "execute",
  "chunk",
  "ciphertext",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const HEX_PATTERN = /^([0-9a-f]{2})+$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_BYTES = 1;
const MAX_BYTES = 16777216;

function invalid(): PreparedInputResourcePersistRecordResultV1 {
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

function decodeHex(value: unknown): Uint8Array | undefined {
  if (typeof value !== "string" || !HEX_PATTERN.test(value)) return undefined;
  const out = new Uint8Array(value.length / 2);
  for (let index = 0; index < out.byteLength; index += 1) {
    const slice = value.slice(index * 2, index * 2 + 2);
    out[index] = Number.parseInt(slice, 16);
  }
  return out;
}

function copyAttemptRef(
  input: unknown,
): PreparedInputResourcePersistRecordValueV1["producedByAttemptRef"] {
  canonicalExactRefBytes(input as never, "attempt");
  const snapshot = input as {
    readonly kind: "attempt";
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind: "attempt" as const,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

export function compilePreparedInputResourcePersistRecordV1(
  input: unknown,
): PreparedInputResourcePersistRecordResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const resourceId = root.get("resourceId");
    const valueFingerprint = root.get("valueFingerprint");
    const declaredBytes = root.get("canonicalJsonUtf8Bytes");
    if (!isDerivedKey(resourceId) || !isDigest(valueFingerprint)) return invalid();
    if (canonicalSafeIntegerDecimalBytes(declaredBytes) === undefined) return invalid();
    if (
      typeof declaredBytes !== "number" ||
      declaredBytes < MIN_BYTES ||
      declaredBytes > MAX_BYTES
    ) {
      return invalid();
    }
    const source = decodeHex(root.get("sourceHex"));
    if (source === undefined || source.byteLength !== declaredBytes) return invalid();
    const producedByAttemptRef = copyAttemptRef(root.get("attemptRef"));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        resourceId,
        role: "preparation_input" as const,
        kind: "json" as const,
        mediaType: "application/json" as const,
        byteLength: declaredBytes,
        contentDigest: sha256Digest(source),
        valueFingerprint,
        lineage: Object.freeze([]) as readonly [],
        producedByAttemptRef,
        retention: Object.freeze({ kind: "session" as const }),
      }),
    });
  } catch {
    return invalid();
  }
}
