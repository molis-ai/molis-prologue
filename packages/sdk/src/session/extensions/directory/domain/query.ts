import {
  classifySessionPersistenceV1,
  type SessionPersistenceV1,
} from "../../../core/index.js";

export type SessionDirectoryP0FilterValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly unsupported: false;
}>;

export type SessionDirectoryP0FilterResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryP0FilterValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_FILTER_UNSUPPORTED" | "SESSION_INVALID";
    }>;

const sessionDirectoryP0FilterUnsupportedKeys = Object.freeze(["tagsAny", "favorite"] as const);

function sessionDirectoryP0FilterFail(
  code: "SESSION_FILTER_UNSUPPORTED" | "SESSION_INVALID",
): SessionDirectoryP0FilterResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryP0FilterIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

export function classifySessionDirectoryP0FilterV1(
  input: unknown,
): SessionDirectoryP0FilterResultV1 {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return sessionDirectoryP0FilterFail("SESSION_INVALID");
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return sessionDirectoryP0FilterFail("SESSION_INVALID");
    }
    let unsupported = false;
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryP0FilterIsDataDescriptor(descriptor)
      ) {
        return sessionDirectoryP0FilterFail("SESSION_INVALID");
      }
      if (typeof key !== "string") continue;
      if (descriptor.enumerable !== true) continue;
      if ((sessionDirectoryP0FilterUnsupportedKeys as readonly string[]).includes(key)) {
        unsupported = true;
      }
    }
    if (unsupported) return sessionDirectoryP0FilterFail("SESSION_FILTER_UNSUPPORTED");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        unsupported: false as const,
      }),
    });
  } catch {
    return sessionDirectoryP0FilterFail("SESSION_INVALID");
  }
}

export type SessionDirectorySortV1 = "updated_desc" | "created_desc";

export type SessionDirectorySortPrimaryV1 = "lastActivityAtMs" | "createdAtMs";

export type SessionDirectorySortPrimaryValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sort: SessionDirectorySortV1;
  readonly primary: SessionDirectorySortPrimaryV1;
  readonly direction: "descending";
}>;

export type SessionDirectorySortPrimaryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySortPrimaryValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const sessionDirectorySortPrimaryRootKeys = Object.freeze(["schemaVersion", "sort"] as const);
const sessionDirectorySortPrimaryPrimary = Object.freeze({
  updated_desc: "lastActivityAtMs",
  created_desc: "createdAtMs",
} as const);

function sessionDirectorySortPrimaryInvalid(): SessionDirectorySortPrimaryResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectorySortPrimaryIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectorySortPrimaryReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectorySortPrimaryRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectorySortPrimaryIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectorySortPrimaryRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectorySortPrimaryIsSort(value: unknown): value is SessionDirectorySortV1 {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(sessionDirectorySortPrimaryPrimary, value);
}

export function compileSessionDirectorySortPrimaryV1(
  input: unknown,
): SessionDirectorySortPrimaryResultV1 {
  try {
    const root = sessionDirectorySortPrimaryReadClosed(input);
    if (!root) return sessionDirectorySortPrimaryInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectorySortPrimaryInvalid();
    const sort = root.get("sort");
    if (!sessionDirectorySortPrimaryIsSort(sort)) return sessionDirectorySortPrimaryInvalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        sort,
        primary: sessionDirectorySortPrimaryPrimary[sort],
        direction: "descending" as const,
      }),
    });
  } catch {
    return sessionDirectorySortPrimaryInvalid();
  }
}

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

const sessionDirectoryQueryAllowed = Object.freeze([
  "schemaVersion",
  "states",
  "persistence",
  "updatedAfterMs",
  "sort",
  "limit",
] as const);
const sessionDirectoryQueryRequired = Object.freeze(["schemaVersion", "sort", "limit"] as const);
const sessionDirectoryQueryForbidden = Object.freeze(["cursor", "title", "Date"] as const);
const sessionDirectoryQueryStateOrder = Object.freeze(["active", "archived", "purging"] as const);
const sessionDirectoryQueryMaxSafe = 9007199254740991;

function sessionDirectoryQueryFail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryQueryResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryQueryIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryQueryReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryQueryAllowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryQueryForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryQueryIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryQueryRequired) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryQueryIsInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function sessionDirectoryQueryIsDirectoryState(value: unknown): value is SessionDirectoryQueryStateV1 {
  return typeof value === "string" && (sessionDirectoryQueryStateOrder as readonly string[]).includes(value);
}

function sessionDirectoryQueryReadStates(value: unknown): readonly SessionDirectoryQueryStateV1[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length < 1 || value.length > 3) return undefined;
  const seen = new Set<SessionDirectoryQueryStateV1>();
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryQueryIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      !sessionDirectoryQueryIsDirectoryState(descriptor.value)
    ) {
      return undefined;
    }
    if (seen.has(descriptor.value)) return undefined;
    seen.add(descriptor.value);
  }
  return sessionDirectoryQueryStateOrder.filter((state) => seen.has(state));
}

export function compileSessionDirectoryQueryV1(
  input: unknown,
): SessionDirectoryQueryResultV1 {
  try {
    const filter = classifySessionDirectoryP0FilterV1(input);
    if (filter.status === "error") return sessionDirectoryQueryFail(filter.code);
    const root = sessionDirectoryQueryReadClosed(input);
    if (!root) return sessionDirectoryQueryFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryQueryFail("SESSION_INVALID");
    const states = root.has("states")
      ? sessionDirectoryQueryReadStates(root.get("states"))
      : sessionDirectoryQueryStateOrder.slice();
    if (!states) return sessionDirectoryQueryFail("SESSION_INVALID");
    let persistence: SessionPersistenceV1 | undefined;
    if (root.has("persistence")) {
      const persist = classifySessionPersistenceV1({
        persistence: root.get("persistence"),
      });
      if (persist.status !== "ok") return sessionDirectoryQueryFail("SESSION_INVALID");
      persistence = persist.value.persistence;
    }
    let updatedAfterMs: number | undefined;
    if (root.has("updatedAfterMs")) {
      const rawUpdatedAfterMs = root.get("updatedAfterMs");
      if (!sessionDirectoryQueryIsInt(rawUpdatedAfterMs, 0, sessionDirectoryQueryMaxSafe)) return sessionDirectoryQueryFail("SESSION_INVALID");
      updatedAfterMs = rawUpdatedAfterMs;
    }
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: root.get("sort"),
    });
    if (sortResult.status !== "ok") return sessionDirectoryQueryFail("SESSION_INVALID");
    const limit = root.get("limit");
    if (!sessionDirectoryQueryIsInt(limit, 1, 100)) return sessionDirectoryQueryFail("SESSION_INVALID");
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
    return sessionDirectoryQueryFail("SESSION_INVALID");
  }
}
