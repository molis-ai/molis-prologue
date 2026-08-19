import { classifySessionDirectoryAfterCursorV1 } from "./session-directory-after-cursor.js";
import { compileSessionDirectoryCursorBindV1 } from "./session-directory-cursor-bind.js";
import { compileSessionDirectoryCursorWindowV1 } from "./session-directory-cursor-window.js";
import {
  compileSessionDirectoryEntryV1,
  type SessionDirectoryEntryValueV1,
} from "./session-directory-entry.js";
import {
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortPrimaryV1,
} from "./session-directory-sort-primary.js";

export type SessionDirectoryContinuationPageValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryContinuationPageResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryContinuationPageValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "query", "cursor", "entries"] as const);
const FORBIDDEN = Object.freeze(["title", "token", "Date"] as const);

function fail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryContinuationPageResultV1 {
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

function compareEntries(
  left: SessionDirectoryEntryValueV1,
  right: SessionDirectoryEntryValueV1,
  primary: SessionDirectorySortPrimaryV1,
): number {
  const leftPrimary = left[primary];
  const rightPrimary = right[primary];
  if (leftPrimary !== rightPrimary) return rightPrimary - leftPrimary;
  if (left.ref.id !== right.ref.id) return left.ref.id < right.ref.id ? -1 : 1;
  return right.ref.revision - left.ref.revision;
}

export function compileSessionDirectoryContinuationPageV1(
  input: unknown,
): SessionDirectoryContinuationPageResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const query = root.get("query");
    const cursor = root.get("cursor");
    const bindResult = compileSessionDirectoryCursorBindV1({
      schemaVersion: 1,
      query,
      cursor,
    });
    if (bindResult.status === "error") return fail(bindResult.code);
    const windowResult = compileSessionDirectoryCursorWindowV1(cursor);
    if (windowResult.status !== "ok") return fail("CURSOR_INVALID");
    const rawEntries = readEntries(root.get("entries"));
    if (!rawEntries) return fail("SESSION_INVALID");
    const compiled: SessionDirectoryEntryValueV1[] = [];
    for (const raw of rawEntries) {
      const relationResult = classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor,
        observation: raw,
      });
      if (relationResult.status === "error") return fail(relationResult.code);
      if (relationResult.value.relation !== "after") continue;
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return fail("SESSION_INVALID");
      compiled.push(entry.value);
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: bindResult.value.query.sort,
    });
    if (sortResult.status !== "ok") return fail("SESSION_INVALID");
    const bindQuery = bindResult.value.query;
    const filtered = compiled.filter((entry) => {
      if (!bindQuery.states.includes(entry.state)) return false;
      if (bindQuery.persistence !== undefined && entry.persistence !== bindQuery.persistence) {
        return false;
      }
      if (
        bindQuery.updatedAfterMs !== undefined &&
        !(entry.updatedAtMs > bindQuery.updatedAfterMs)
      ) {
        return false;
      }
      return true;
    });
    filtered.sort((left, right) => compareEntries(left, right, sortResult.value.primary));
    const items = Object.freeze(filtered.slice(0, bindQuery.limit));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        items,
      }),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
