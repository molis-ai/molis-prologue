import { classifySessionDirectoryP0FilterV1 } from "./session-directory-p0-filter.js";
import {
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortV1,
} from "./session-directory-sort-primary.js";
import {
  classifySessionPersistenceV1,
  type SessionPersistenceV1,
} from "../core/domain/session-classification.js";

export type SessionDirectoryQueryStateV1 = "active" | "archived" | "purging";

export type SessionDirectoryQueryValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly states: readonly SessionDirectoryQueryStateV1[];
  readonly sort: SessionDirectorySortV1;
  readonly limit: number;
  readonly persistence?: SessionPersistenceV1;
  readonly updatedAfterMs?: number;
}>;

export type SessionDirectoryQueryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryQueryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED";
    }>;

const ALLOWED = Object.freeze([
  "schemaVersion",
  "states",
  "persistence",
  "updatedAfterMs",
  "sort",
  "limit",
] as const);
const REQUIRED = Object.freeze(["schemaVersion", "sort", "limit"] as const);
const FORBIDDEN = Object.freeze(["cursor", "title", "Date"] as const);
const STATE_ORDER = Object.freeze(["active", "archived", "purging"] as const);
const MAX_SAFE = 9007199254740991;

function fail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryQueryResultV1 {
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
    const allow = new Set<string>(ALLOWED);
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
    for (const key of REQUIRED) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function isDirectoryState(value: unknown): value is SessionDirectoryQueryStateV1 {
  return typeof value === "string" && (STATE_ORDER as readonly string[]).includes(value);
}

function readStates(value: unknown): readonly SessionDirectoryQueryStateV1[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length < 1 || value.length > 3) return undefined;
  const seen = new Set<SessionDirectoryQueryStateV1>();
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      !isDirectoryState(descriptor.value)
    ) {
      return undefined;
    }
    if (seen.has(descriptor.value)) return undefined;
    seen.add(descriptor.value);
  }
  return STATE_ORDER.filter((state) => seen.has(state));
}

export function compileSessionDirectoryQueryV1(
  input: unknown,
): SessionDirectoryQueryResultV1 {
  try {
    const filter = classifySessionDirectoryP0FilterV1(input);
    if (filter.status === "error") return fail(filter.code);
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const states = root.has("states")
      ? readStates(root.get("states"))
      : STATE_ORDER.slice();
    if (!states) return fail("SESSION_INVALID");
    let persistence: SessionPersistenceV1 | undefined;
    if (root.has("persistence")) {
      const persist = classifySessionPersistenceV1({
        persistence: root.get("persistence"),
      });
      if (persist.status !== "ok") return fail("SESSION_INVALID");
      persistence = persist.value.persistence;
    }
    let updatedAfterMs: number | undefined;
    if (root.has("updatedAfterMs")) {
      const rawUpdatedAfterMs = root.get("updatedAfterMs");
      if (!isInt(rawUpdatedAfterMs, 0, MAX_SAFE)) return fail("SESSION_INVALID");
      updatedAfterMs = rawUpdatedAfterMs;
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: root.get("sort"),
    });
    if (sortResult.status !== "ok") return fail("SESSION_INVALID");
    const limit = root.get("limit");
    if (!isInt(limit, 1, 100)) return fail("SESSION_INVALID");
    const value: {
      schemaVersion: 1;
      states: readonly SessionDirectoryQueryStateV1[];
      sort: SessionDirectorySortV1;
      limit: number;
      persistence?: SessionPersistenceV1;
      updatedAfterMs?: number;
    } = {
      schemaVersion: 1,
      states: Object.freeze(states),
      sort: sortResult.value.sort,
      limit,
    };
    if (persistence !== undefined) value.persistence = persistence;
    if (updatedAfterMs !== undefined) value.updatedAfterMs = updatedAfterMs;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(value),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
