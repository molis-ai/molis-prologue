import {
  compileSessionDirectoryEntryV1,
  type SessionDirectoryEntryValueV1,
} from "./session-directory-entry.js";
import { compileSessionDirectoryQueryV1 } from "./session-directory-query.js";
import {
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortPrimaryV1,
} from "./session-directory-sort-primary.js";

export type SessionDirectoryFirstPageValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryFirstPageResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryFirstPageValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "query", "entries"] as const);
const FORBIDDEN = Object.freeze(["cursor", "title", "Date"] as const);

function fail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryFirstPageResultV1 {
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

export function compileSessionDirectoryFirstPageV1(
  input: unknown,
): SessionDirectoryFirstPageResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const queryResult = compileSessionDirectoryQueryV1(root.get("query"));
    if (queryResult.status === "error") return fail(queryResult.code);
    const rawEntries = readEntries(root.get("entries"));
    if (!rawEntries) return fail("SESSION_INVALID");
    const compiled: SessionDirectoryEntryValueV1[] = [];
    for (const raw of rawEntries) {
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return fail("SESSION_INVALID");
      compiled.push(entry.value);
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: queryResult.value.sort,
    });
    if (sortResult.status !== "ok") return fail("SESSION_INVALID");
    const query = queryResult.value;
    const filtered = compiled.filter((entry) => {
      if (!query.states.includes(entry.state)) return false;
      if (query.persistence !== undefined && entry.persistence !== query.persistence) {
        return false;
      }
      if (query.updatedAfterMs !== undefined && !(entry.updatedAtMs > query.updatedAfterMs)) {
        return false;
      }
      return true;
    });
    filtered.sort((left, right) => compareEntries(left, right, sortResult.value.primary));
    const items = Object.freeze(filtered.slice(0, query.limit));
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
