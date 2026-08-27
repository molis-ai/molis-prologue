import type { ExactRef } from "../../../kernel/identity.js";

export type MemoryScopeV1 =
  | Readonly<{ readonly kind: "owner" }>
  | Readonly<{ readonly kind: "app" }>
  | Readonly<{ readonly kind: "character"; readonly characterRef: ExactRef<"character"> }>
  | Readonly<{ readonly kind: "session"; readonly sessionRef: ExactRef<"session"> }>;

export type MemoryScopeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryScopeV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const ROOT_ALLOW = Object.freeze(["kind", "characterRef", "sessionRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "owner",
  "appId",
  "subjectId",
  "ownerFingerprint",
  "latest",
  "content",
  "cursor",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): MemoryScopeResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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

function readExactRef<K extends "character" | "session">(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function validateMemoryScopeV1(input: unknown): MemoryScopeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_ALLOW);
    if (!root) return invalid();
    const kind = root.get("kind");
    if (kind === "owner" || kind === "app") {
      if (root.size !== 1) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind }),
      });
    }
    if (kind === "character") {
      if (root.size !== 2 || !root.has("characterRef")) return invalid();
      const characterRef = readExactRef(root.get("characterRef"), "character");
      if (!characterRef) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind, characterRef }),
      });
    }
    if (kind === "session") {
      if (root.size !== 2 || !root.has("sessionRef")) return invalid();
      const sessionRef = readExactRef(root.get("sessionRef"), "session");
      if (!sessionRef) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind, sessionRef }),
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}
