import {
  compileSessionDirectoryCursorLogicalV1,
  type SessionDirectoryCursorLogicalValueV1,
} from "./session-directory-cursor-logical.js";
import {
  compileSessionDirectoryQueryV1,
  type SessionDirectoryQueryValueV1,
} from "./session-directory-query.js";

export type SessionDirectoryCursorBindValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly query: SessionDirectoryQueryValueV1;
  readonly cursor: SessionDirectoryCursorLogicalValueV1;
}>;

export type SessionDirectoryCursorBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorBindValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "query", "cursor"] as const);
const FORBIDDEN = Object.freeze(["token", "mac", "title", "Date"] as const);

function fail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryCursorBindResultV1 {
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

export function compileSessionDirectoryCursorBindV1(
  input: unknown,
): SessionDirectoryCursorBindResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const queryResult = compileSessionDirectoryQueryV1(root.get("query"));
    if (queryResult.status === "error") return fail(queryResult.code);
    const cursorResult = compileSessionDirectoryCursorLogicalV1(root.get("cursor"));
    if (cursorResult.status !== "ok") return fail("CURSOR_INVALID");
    if (queryResult.value.sort !== cursorResult.value.sort) return fail("CURSOR_INVALID");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        query: queryResult.value,
        cursor: cursorResult.value,
      }),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
