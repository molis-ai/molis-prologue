import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type PromptIntentResourceWriteIntentValueV1 = Readonly<{
  readonly resourceId: string;
  readonly role: "product_function_prompt_intent";
  readonly mediaType: "application/vnd.prologue.model-input-intent-v1+json";
  readonly canonicalUtf8Bytes: number;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type PromptIntentResourceWriteIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PromptIntentResourceWriteIntentValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

export type PromptIntentResourcePersistRecordValueV1 = Readonly<{
  readonly resourceId: string;
  readonly role: "product_function_prompt_intent";
  readonly kind: "json";
  readonly mediaType: "application/vnd.prologue.model-input-intent-v1+json";
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly lineage: readonly [];
  readonly producedByAttemptRef: Readonly<{
    readonly kind: "attempt";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly retention: Readonly<{ readonly kind: "session" }>;
}>;

export type PromptIntentResourcePersistRecordResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PromptIntentResourcePersistRecordValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const INTENT_KEYS = Object.freeze([
  "resourceId",
  "canonicalUtf8Bytes",
  "messageIntentFingerprint",
  "idempotencyKey",
] as const);
const PERSIST_KEYS = Object.freeze([
  "resourceId",
  "canonicalUtf8Bytes",
  "messageIntentFingerprint",
  "sourceHex",
  "attemptRef",
] as const);
const INTENT_FORBIDDEN = Object.freeze([
  "source",
  "body",
  "callback",
  "execute",
  "purpose",
  "role",
  "mediaType",
  "receiptDigest",
  "valueFingerprint",
] as const);
const PERSIST_FORBIDDEN = Object.freeze([
  "source",
  "body",
  "callback",
  "execute",
  "chunk",
  "ciphertext",
  "receiptDigest",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const HEX_PATTERN = /^([0-9a-f]{2})+$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_BYTES = 1;
const MAX_BYTES = 16777216;

function invalidIntent(): PromptIntentResourceWriteIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOURCE_INVALID" as const,
  });
}

function invalidPersist(): PromptIntentResourcePersistRecordResultV1 {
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
  forbidden: readonly string[],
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
): PromptIntentResourcePersistRecordValueV1["producedByAttemptRef"] {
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

export function compilePromptIntentResourceWriteIntentV1(
  input: unknown,
): PromptIntentResourceWriteIntentResultV1 {
  try {
    const root = readClosed(input, INTENT_KEYS, INTENT_FORBIDDEN);
    if (!root) return invalidIntent();
    const resourceId = root.get("resourceId");
    const messageIntentFingerprint = root.get("messageIntentFingerprint");
    const idempotencyKey = root.get("idempotencyKey");
    const byteCount = root.get("canonicalUtf8Bytes");
    if (!isDerivedKey(resourceId) || !isDigest(messageIntentFingerprint) || !isDerivedKey(idempotencyKey)) {
      return invalidIntent();
    }
    if (canonicalSafeIntegerDecimalBytes(byteCount) === undefined) return invalidIntent();
    if (typeof byteCount !== "number") return invalidIntent();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        resourceId,
        role: "product_function_prompt_intent" as const,
        mediaType: "application/vnd.prologue.model-input-intent-v1+json" as const,
        canonicalUtf8Bytes: byteCount,
        messageIntentFingerprint,
        idempotencyKey,
      }),
    });
  } catch {
    return invalidIntent();
  }
}

export function compilePromptIntentResourcePersistRecordV1(
  input: unknown,
): PromptIntentResourcePersistRecordResultV1 {
  try {
    const root = readClosed(input, PERSIST_KEYS, PERSIST_FORBIDDEN);
    if (!root) return invalidPersist();
    const resourceId = root.get("resourceId");
    const messageIntentFingerprint = root.get("messageIntentFingerprint");
    const declaredBytes = root.get("canonicalUtf8Bytes");
    if (!isDerivedKey(resourceId) || !isDigest(messageIntentFingerprint)) return invalidPersist();
    if (canonicalSafeIntegerDecimalBytes(declaredBytes) === undefined) return invalidPersist();
    if (
      typeof declaredBytes !== "number" ||
      declaredBytes < MIN_BYTES ||
      declaredBytes > MAX_BYTES
    ) {
      return invalidPersist();
    }
    const source = decodeHex(root.get("sourceHex"));
    if (source === undefined || source.byteLength !== declaredBytes) return invalidPersist();
    const producedByAttemptRef = copyAttemptRef(root.get("attemptRef"));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        resourceId,
        role: "product_function_prompt_intent" as const,
        kind: "json" as const,
        mediaType: "application/vnd.prologue.model-input-intent-v1+json" as const,
        byteLength: declaredBytes,
        contentDigest: sha256Digest(source),
        messageIntentFingerprint,
        lineage: Object.freeze([]) as readonly [],
        producedByAttemptRef,
        retention: Object.freeze({ kind: "session" as const }),
      }),
    });
  } catch {
    return invalidPersist();
  }
}
