import {
  compileSessionDirectoryEntryV1,
  type SessionDirectoryEntryValueV1,
} from "./entry.js";
import {
  compileSessionDirectoryQueryV1,
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortPrimaryV1,
} from "./query.js";
import {
  classifySessionDirectoryAfterCursorV1,
  compileSessionDirectoryCursorBindV1,
  compileSessionDirectoryCursorWindowV1,
} from "./cursor.js";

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

const sessionDirectoryFirstPageRootKeys = Object.freeze(["schemaVersion", "query", "entries"] as const);
const sessionDirectoryFirstPageForbidden = Object.freeze(["cursor", "title", "Date"] as const);

function sessionDirectoryFirstPageFail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryFirstPageResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryFirstPageIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryFirstPageReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryFirstPageRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryFirstPageForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryFirstPageIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryFirstPageRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryFirstPageReadEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryFirstPageIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    entries.push(descriptor.value);
  }
  return entries;
}

function sessionDirectoryFirstPageCompareEntries(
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
    const root = sessionDirectoryFirstPageReadClosed(input);
    if (!root) return sessionDirectoryFirstPageFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryFirstPageFail("SESSION_INVALID");
    const queryResult = compileSessionDirectoryQueryV1(root.get("query"));
    if (queryResult.status === "error") return sessionDirectoryFirstPageFail(queryResult.code);
    const rawEntries = sessionDirectoryFirstPageReadEntries(root.get("entries"));
    if (!rawEntries) return sessionDirectoryFirstPageFail("SESSION_INVALID");
    const compiled: SessionDirectoryEntryValueV1[] = [];
    for (const raw of rawEntries) {
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return sessionDirectoryFirstPageFail("SESSION_INVALID");
      compiled.push(entry.value);
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: queryResult.value.sort,
    });
    if (sortResult.status !== "ok") return sessionDirectoryFirstPageFail("SESSION_INVALID");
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
    filtered.sort((left, right) => sessionDirectoryFirstPageCompareEntries(left, right, sortResult.value.primary));
    const items = Object.freeze(filtered.slice(0, query.limit));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        items,
      }),
    });
  } catch {
    return sessionDirectoryFirstPageFail("SESSION_INVALID");
  }
}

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

const sessionDirectoryContinuationPageRootKeys = Object.freeze(["schemaVersion", "query", "cursor", "entries"] as const);
const sessionDirectoryContinuationPageForbidden = Object.freeze(["title", "token", "Date"] as const);

function sessionDirectoryContinuationPageFail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryContinuationPageResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryContinuationPageIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryContinuationPageReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryContinuationPageRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryContinuationPageForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryContinuationPageIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryContinuationPageRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryContinuationPageReadEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryContinuationPageIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    entries.push(descriptor.value);
  }
  return entries;
}

function sessionDirectoryContinuationPageCompareEntries(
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
    const root = sessionDirectoryContinuationPageReadClosed(input);
    if (!root) return sessionDirectoryContinuationPageFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryContinuationPageFail("SESSION_INVALID");
    const query = root.get("query");
    const cursor = root.get("cursor");
    const bindResult = compileSessionDirectoryCursorBindV1({
      schemaVersion: 1,
      query,
      cursor,
    });
    if (bindResult.status === "error") return sessionDirectoryContinuationPageFail(bindResult.code);
    const windowResult = compileSessionDirectoryCursorWindowV1(cursor);
    if (windowResult.status !== "ok") return sessionDirectoryContinuationPageFail("CURSOR_INVALID");
    const rawEntries = sessionDirectoryContinuationPageReadEntries(root.get("entries"));
    if (!rawEntries) return sessionDirectoryContinuationPageFail("SESSION_INVALID");
    const compiled: SessionDirectoryEntryValueV1[] = [];
    for (const raw of rawEntries) {
      const relationResult = classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor,
        observation: raw,
      });
      if (relationResult.status === "error") return sessionDirectoryContinuationPageFail(relationResult.code);
      if (relationResult.value.relation !== "after") continue;
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return sessionDirectoryContinuationPageFail("SESSION_INVALID");
      compiled.push(entry.value);
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: bindResult.value.query.sort,
    });
    if (sortResult.status !== "ok") return sessionDirectoryContinuationPageFail("SESSION_INVALID");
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
    filtered.sort((left, right) => sessionDirectoryContinuationPageCompareEntries(left, right, sortResult.value.primary));
    const items = Object.freeze(filtered.slice(0, bindQuery.limit));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        items,
      }),
    });
  } catch {
    return sessionDirectoryContinuationPageFail("SESSION_INVALID");
  }
}

export type SessionDirectoryPageUniqValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryPageUniqResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryPageUniqValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID";
    }>;

const sessionDirectoryPageUniqRootKeys = Object.freeze(["schemaVersion", "entries"] as const);
const sessionDirectoryPageUniqForbidden = Object.freeze(["title", "cursor", "token", "Date"] as const);

function sessionDirectoryPageUniqFail(): SessionDirectoryPageUniqResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryPageUniqIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryPageUniqReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryPageUniqRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryPageUniqForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryPageUniqIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryPageUniqRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryPageUniqReadEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryPageUniqIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    entries.push(descriptor.value);
  }
  return entries;
}

function sessionDirectoryPageUniqRefKey(entry: SessionDirectoryEntryValueV1): string {
  return `${entry.ref.kind}\0${entry.ref.id}\0${entry.ref.revision}`;
}

export function compileSessionDirectoryPageUniqV1(
  input: unknown,
): SessionDirectoryPageUniqResultV1 {
  try {
    const root = sessionDirectoryPageUniqReadClosed(input);
    if (!root) return sessionDirectoryPageUniqFail();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryPageUniqFail();
    const rawEntries = sessionDirectoryPageUniqReadEntries(root.get("entries"));
    if (!rawEntries) return sessionDirectoryPageUniqFail();
    const compiled: SessionDirectoryEntryValueV1[] = [];
    const seen = new Set<string>();
    for (const raw of rawEntries) {
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return sessionDirectoryPageUniqFail();
      const key = sessionDirectoryPageUniqRefKey(entry.value);
      if (seen.has(key)) return sessionDirectoryPageUniqFail();
      seen.add(key);
      compiled.push(entry.value);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        items: Object.freeze(compiled),
      }),
    });
  } catch {
    return sessionDirectoryPageUniqFail();
  }
}

export type SessionDirectoryPageOrderValueV1 = SessionDirectoryPageUniqValueV1;

export type SessionDirectoryPageOrderResultV1 = SessionDirectoryPageUniqResultV1;

const sessionDirectoryPageOrderRootKeys = Object.freeze(["schemaVersion", "sort", "entries"] as const);
const sessionDirectoryPageOrderForbidden = Object.freeze(["title", "cursor", "token", "Date"] as const);

function sessionDirectoryPageOrderFail(): SessionDirectoryPageOrderResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryPageOrderIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryPageOrderReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryPageOrderRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryPageOrderForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryPageOrderIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryPageOrderRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryPageOrderIsOrdered(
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
    const root = sessionDirectoryPageOrderReadClosed(input);
    if (!root) return sessionDirectoryPageOrderFail();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryPageOrderFail();
    const uniq = compileSessionDirectoryPageUniqV1({
      schemaVersion: 1,
      entries: root.get("entries"),
    });
    if (uniq.status !== "ok") return uniq;
    const sort = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: root.get("sort"),
    });
    if (sort.status !== "ok") return sessionDirectoryPageOrderFail();
    if (!sessionDirectoryPageOrderIsOrdered(uniq.value.items, sort.value.primary)) return sessionDirectoryPageOrderFail();
    return uniq;
  } catch {
    return sessionDirectoryPageOrderFail();
  }
}
