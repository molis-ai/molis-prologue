import {
  compileSessionDirectoryPageUniqV1,
  type SessionDirectoryPageUniqResultV1,
  type SessionDirectoryPageUniqValueV1,
} from "./session-directory-page-uniq.js";
import {
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortPrimaryV1,
} from "./session-directory-sort-primary.js";
import type { SessionDirectoryEntryValueV1 } from "./session-directory-entry.js";

export type SessionDirectoryPageOrderValueV1 = SessionDirectoryPageUniqValueV1;

export type SessionDirectoryPageOrderResultV1 = SessionDirectoryPageUniqResultV1;

const ROOT_KEYS = Object.freeze(["schemaVersion", "sort", "entries"] as const);
const FORBIDDEN = Object.freeze(["title", "cursor", "token", "Date"] as const);

function fail(): SessionDirectoryPageOrderResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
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

function isOrdered(
  items: readonly SessionDirectoryEntryValueV1[],
  primary: SessionDirectorySortPrimaryV1,
): boolean {
  for (let index = 1; index < items.length; index += 1) {
    const previous = items[index - 1];
    const current = items[index];
    if (previous === undefined || current === undefined) return false;
    const previousPrimary = previous[primary];
    const currentPrimary = current[primary];
    if (previousPrimary < currentPrimary) return false;
    if (previousPrimary > currentPrimary) continue;
    if (previous.ref.id > current.ref.id) return false;
    if (previous.ref.id < current.ref.id) continue;
    if (previous.ref.revision < current.ref.revision) return false;
  }
  return true;
}

export function compileSessionDirectoryPageOrderV1(
  input: unknown,
): SessionDirectoryPageOrderResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const uniq = compileSessionDirectoryPageUniqV1({
      schemaVersion: 1,
      entries: root.get("entries"),
    });
    if (uniq.status !== "ok") return uniq;
    const sort = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: root.get("sort"),
    });
    if (sort.status !== "ok") return fail();
    if (!isOrdered(uniq.value.items, sort.value.primary)) return fail();
    return uniq;
  } catch {
    return fail();
  }
}
