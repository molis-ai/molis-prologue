import type { ExactRef } from "../../../kernel/identity.js";

export type MemoryContentV1 =
  | Readonly<{ readonly kind: "inline"; readonly text: string }>
  | Readonly<{ readonly kind: "resource"; readonly ref: ExactRef<"result-resource"> }>;

export type MemoryContentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryContentV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MEMORY_INVALID_INPUT" | "MEMORY_CONTENT_TOO_LARGE";
    }>;

const INLINE_KEYS = Object.freeze(["kind", "text"] as const);
const RESOURCE_KEYS = Object.freeze(["kind", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "ownerFingerprint",
  "idempotencyKey",
  "expectedRevision",
  "cursor",
  "permissionSnapshot",
  "execute",
  "path",
  "owner",
  "queryFingerprint",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const INLINE_MAX_UTF8 = 16384;
const TEXT_ENCODER = new TextEncoder();

function invalid(): MemoryContentResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function tooLarge(): MemoryContentResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_CONTENT_TOO_LARGE" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

function readExactRef(input: unknown): ExactRef<"result-resource"> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "result-resource" || !isExactId(id) || !isExactRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: "result-resource" as const, id, revision });
}

export function validateMemoryContentV1(input: unknown): MemoryContentResultV1 {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    if (kindDescriptor.value === "inline") {
      const root = readClosedOwn(input, INLINE_KEYS);
      if (!root || root.size !== 2) return invalid();
      const text = root.get("text");
      if (typeof text !== "string" || text.includes("\0") || hasUnpairedSurrogate(text)) {
        return invalid();
      }
      if (TEXT_ENCODER.encode(text).byteLength > INLINE_MAX_UTF8) return tooLarge();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind: "inline" as const, text }),
      });
    }
    if (kindDescriptor.value === "resource") {
      const root = readClosedOwn(input, RESOURCE_KEYS);
      if (!root || root.size !== 2) return invalid();
      const ref = readExactRef(root.get("ref"));
      if (!ref) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind: "resource" as const, ref }),
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}
