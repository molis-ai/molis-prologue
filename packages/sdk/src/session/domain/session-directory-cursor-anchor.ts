import { classifySessionDirectoryAfterCursorV1 } from "./session-directory-after-cursor.js";
import { compileSessionDirectoryCursorWindowV1 } from "./session-directory-cursor-window.js";
import {
  compileSessionDirectoryEntryV1,
  type SessionDirectoryEntryValueV1,
} from "./session-directory-entry.js";

export type SessionDirectoryCursorAnchorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "cursor", "entries"] as const);
const FORBIDDEN = Object.freeze(["title", "token", "Date"] as const);

function fail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryCursorAnchorResultV1 {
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

function readEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    entries.push(descriptor.value);
  }
  return entries;
}

export function compileSessionDirectoryCursorAnchorV1(
  input: unknown,
): SessionDirectoryCursorAnchorResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const cursor = root.get("cursor");
    const windowResult = compileSessionDirectoryCursorWindowV1(cursor);
    if (windowResult.status !== "ok") return fail("CURSOR_INVALID");
    const rawEntries = readEntries(root.get("entries"));
    if (!rawEntries) return fail("SESSION_INVALID");
    let equalCount = 0;
    let anchor: SessionDirectoryEntryValueV1 | undefined;
    for (const raw of rawEntries) {
      const relationResult = classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor,
        observation: raw,
      });
      if (relationResult.status === "error") return fail(relationResult.code);
      if (relationResult.value.relation !== "equal") continue;
      equalCount += 1;
      if (equalCount === 1) {
        const entry = compileSessionDirectoryEntryV1(raw);
        if (entry.status !== "ok") return fail("SESSION_INVALID");
        anchor = entry.value;
      }
    }
    if (equalCount === 0 || anchor === undefined) return fail("CURSOR_INVALID");
    if (equalCount > 1) return fail("SESSION_INVALID");
    return Object.freeze({
      status: "ok" as const,
      value: anchor,
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
