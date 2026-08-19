import type { SessionDirectoryCursorLogicalValueV1 } from "./session-directory-cursor-logical.js";
import { compileSessionDirectoryCursorWindowV1 } from "./session-directory-cursor-window.js";

export type SessionDirectoryCursorIdentityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorLogicalValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "cursor",
  "ownerNamespaceDigest",
  "snapshotGeneration",
  "queryDigest",
] as const);
const FORBIDDEN = Object.freeze(["title", "token", "Date"] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function fail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryCursorIdentityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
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

function isGeneration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2147483647
  );
}

export function compileSessionDirectoryCursorIdentityV1(
  input: unknown,
): SessionDirectoryCursorIdentityResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const window = compileSessionDirectoryCursorWindowV1(root.get("cursor"));
    if (window.status !== "ok") return fail("CURSOR_INVALID");
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const snapshotGeneration = root.get("snapshotGeneration");
    const queryDigest = root.get("queryDigest");
    if (
      !isDigest(ownerNamespaceDigest) ||
      !isDigest(queryDigest) ||
      !isGeneration(snapshotGeneration)
    ) {
      return fail("CURSOR_INVALID");
    }
    if (
      ownerNamespaceDigest !== window.value.ownerNamespaceDigest ||
      snapshotGeneration !== window.value.snapshotGeneration ||
      queryDigest !== window.value.queryDigest
    ) {
      return fail("CURSOR_INVALID");
    }
    return Object.freeze({
      status: "ok" as const,
      value: window.value,
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
