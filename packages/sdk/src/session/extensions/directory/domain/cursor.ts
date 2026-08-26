import type { SessionDirectoryEntryValueV1 } from "./entry.js";
import { compileSessionDirectoryEntryV1 } from "./entry.js";
import {
  compileSessionDirectoryQueryV1,
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectoryQueryValueV1,
  type SessionDirectorySortPrimaryV1,
  type SessionDirectorySortV1,
} from "./query.js";

export type SessionDirectoryCursorLogicalValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly queryDigest: `sha256:${string}`;
  readonly sort: SessionDirectorySortV1;
  readonly snapshotGeneration: number;
  readonly snapshotUpperBoundAtMs: number;
  readonly lastPrimaryAtMs: number;
  readonly lastSessionId: string;
  readonly lastRevision: number;
}>;

export type SessionDirectoryCursorLogicalResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorLogicalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const sessionDirectoryCursorLogicalRootKeys = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "queryDigest",
  "sort",
  "snapshotGeneration",
  "snapshotUpperBoundAtMs",
  "lastPrimaryAtMs",
  "lastSessionId",
  "lastRevision",
] as const);
const sessionDirectoryCursorLogicalForbidden = Object.freeze(["title", "cursor", "token", "mac", "Date"] as const);
const sessionDirectoryCursorLogicalDigestPattern = /^sha256:[a-f0-9]{64}$/;
const sessionDirectoryCursorLogicalIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const sessionDirectoryCursorLogicalTextEncoder = new TextEncoder();
const sessionDirectoryCursorLogicalMaxSafe = 9007199254740991;

function sessionDirectoryCursorLogicalInvalid(): SessionDirectoryCursorLogicalResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryCursorLogicalIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryCursorLogicalReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryCursorLogicalRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryCursorLogicalForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryCursorLogicalIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryCursorLogicalRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryCursorLogicalIsDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && sessionDirectoryCursorLogicalDigestPattern.test(value);
}

function sessionDirectoryCursorLogicalIsSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    sessionDirectoryCursorLogicalIdPattern.test(value) &&
    sessionDirectoryCursorLogicalTextEncoder.encode(value).byteLength >= 1 &&
    sessionDirectoryCursorLogicalTextEncoder.encode(value).byteLength <= 256
  );
}

function sessionDirectoryCursorLogicalIsInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

export function compileSessionDirectoryCursorLogicalV1(
  input: unknown,
): SessionDirectoryCursorLogicalResultV1 {
  try {
    const root = sessionDirectoryCursorLogicalReadClosed(input);
    if (!root) return sessionDirectoryCursorLogicalInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryCursorLogicalInvalid();
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const queryDigest = root.get("queryDigest");
    const sort = root.get("sort");
    const snapshotGeneration = root.get("snapshotGeneration");
    const snapshotUpperBoundAtMs = root.get("snapshotUpperBoundAtMs");
    const lastPrimaryAtMs = root.get("lastPrimaryAtMs");
    const lastSessionId = root.get("lastSessionId");
    const lastRevision = root.get("lastRevision");
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort,
    });
    if (
      !sessionDirectoryCursorLogicalIsDigest(ownerNamespaceDigest) ||
      !sessionDirectoryCursorLogicalIsDigest(queryDigest) ||
      sortResult.status !== "ok" ||
      !sessionDirectoryCursorLogicalIsInt(snapshotGeneration, 1, 2147483647) ||
      !sessionDirectoryCursorLogicalIsInt(snapshotUpperBoundAtMs, 0, sessionDirectoryCursorLogicalMaxSafe) ||
      !sessionDirectoryCursorLogicalIsInt(lastPrimaryAtMs, 0, sessionDirectoryCursorLogicalMaxSafe) ||
      !sessionDirectoryCursorLogicalIsSessionId(lastSessionId) ||
      !sessionDirectoryCursorLogicalIsInt(lastRevision, 1, 2147483647)
    ) {
      return sessionDirectoryCursorLogicalInvalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ownerNamespaceDigest,
        queryDigest,
        sort: sortResult.value.sort,
        snapshotGeneration,
        snapshotUpperBoundAtMs,
        lastPrimaryAtMs,
        lastSessionId,
        lastRevision,
      }),
    });
  } catch {
    return sessionDirectoryCursorLogicalInvalid();
  }
}

export type SessionDirectoryCursorWindowResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorLogicalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CURSOR_INVALID" }>;

function sessionDirectoryCursorWindowInvalid(): SessionDirectoryCursorWindowResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CURSOR_INVALID" as const,
  });
}

export function compileSessionDirectoryCursorWindowV1(
  input: unknown,
): SessionDirectoryCursorWindowResultV1 {
  try {
    const logical = compileSessionDirectoryCursorLogicalV1(input);
    if (logical.status !== "ok") return sessionDirectoryCursorWindowInvalid();
    if (logical.value.lastPrimaryAtMs > logical.value.snapshotUpperBoundAtMs) {
      return sessionDirectoryCursorWindowInvalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: logical.value,
    });
  } catch {
    return sessionDirectoryCursorWindowInvalid();
  }
}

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

const sessionDirectoryCursorBindRootKeys = Object.freeze(["schemaVersion", "query", "cursor"] as const);
const sessionDirectoryCursorBindForbidden = Object.freeze(["token", "mac", "title", "Date"] as const);

function sessionDirectoryCursorBindFail(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryCursorBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryCursorBindIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryCursorBindReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryCursorBindRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryCursorBindForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryCursorBindIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryCursorBindRootKeys) {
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
    const root = sessionDirectoryCursorBindReadClosed(input);
    if (!root) return sessionDirectoryCursorBindFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryCursorBindFail("SESSION_INVALID");
    const queryResult = compileSessionDirectoryQueryV1(root.get("query"));
    if (queryResult.status === "error") return sessionDirectoryCursorBindFail(queryResult.code);
    const cursorResult = compileSessionDirectoryCursorLogicalV1(root.get("cursor"));
    if (cursorResult.status !== "ok") return sessionDirectoryCursorBindFail("CURSOR_INVALID");
    if (queryResult.value.sort !== cursorResult.value.sort) return sessionDirectoryCursorBindFail("CURSOR_INVALID");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        query: queryResult.value,
        cursor: cursorResult.value,
      }),
    });
  } catch {
    return sessionDirectoryCursorBindFail("SESSION_INVALID");
  }
}

export type SessionDirectoryCursorIdentityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorLogicalValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const sessionDirectoryCursorIdentityRootKeys = Object.freeze([
  "schemaVersion",
  "cursor",
  "ownerNamespaceDigest",
  "snapshotGeneration",
  "queryDigest",
] as const);
const sessionDirectoryCursorIdentityForbidden = Object.freeze(["title", "token", "Date"] as const);
const sessionDirectoryCursorIdentityDigestPattern = /^sha256:[a-f0-9]{64}$/;

function sessionDirectoryCursorIdentityFail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryCursorIdentityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryCursorIdentityIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryCursorIdentityReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryCursorIdentityRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryCursorIdentityForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryCursorIdentityIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryCursorIdentityRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryCursorIdentityIsDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && sessionDirectoryCursorIdentityDigestPattern.test(value);
}

function sessionDirectoryCursorIdentityIsGeneration(value: unknown): value is number {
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
    const root = sessionDirectoryCursorIdentityReadClosed(input);
    if (!root) return sessionDirectoryCursorIdentityFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryCursorIdentityFail("SESSION_INVALID");
    const window = compileSessionDirectoryCursorWindowV1(root.get("cursor"));
    if (window.status !== "ok") return sessionDirectoryCursorIdentityFail("CURSOR_INVALID");
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const snapshotGeneration = root.get("snapshotGeneration");
    const queryDigest = root.get("queryDigest");
    if (
      !sessionDirectoryCursorIdentityIsDigest(ownerNamespaceDigest) ||
      !sessionDirectoryCursorIdentityIsDigest(queryDigest) ||
      !sessionDirectoryCursorIdentityIsGeneration(snapshotGeneration)
    ) {
      return sessionDirectoryCursorIdentityFail("CURSOR_INVALID");
    }
    if (
      ownerNamespaceDigest !== window.value.ownerNamespaceDigest ||
      snapshotGeneration !== window.value.snapshotGeneration ||
      queryDigest !== window.value.queryDigest
    ) {
      return sessionDirectoryCursorIdentityFail("CURSOR_INVALID");
    }
    return Object.freeze({
      status: "ok" as const,
      value: window.value,
    });
  } catch {
    return sessionDirectoryCursorIdentityFail("SESSION_INVALID");
  }
}

export type SessionDirectoryAfterCursorRelationV1 = "before" | "equal" | "after";

export type SessionDirectoryAfterCursorValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly relation: SessionDirectoryAfterCursorRelationV1;
}>;

export type SessionDirectoryAfterCursorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryAfterCursorValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const sessionDirectoryAfterCursorRootKeys = Object.freeze(["schemaVersion", "cursor", "observation"] as const);
const sessionDirectoryAfterCursorForbidden = Object.freeze(["title", "token", "Date"] as const);

function sessionDirectoryAfterCursorFail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryAfterCursorResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryAfterCursorIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryAfterCursorReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryAfterCursorRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryAfterCursorForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryAfterCursorIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryAfterCursorRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifySessionDirectoryAfterCursorV1(
  input: unknown,
): SessionDirectoryAfterCursorResultV1 {
  try {
    const root = sessionDirectoryAfterCursorReadClosed(input);
    if (!root) return sessionDirectoryAfterCursorFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryAfterCursorFail("SESSION_INVALID");
    const cursorResult = compileSessionDirectoryCursorWindowV1(root.get("cursor"));
    if (cursorResult.status !== "ok") return sessionDirectoryAfterCursorFail("CURSOR_INVALID");
    const observationResult = compileSessionDirectoryEntryV1(root.get("observation"));
    if (observationResult.status !== "ok") return sessionDirectoryAfterCursorFail("SESSION_INVALID");
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: cursorResult.value.sort,
    });
    if (sortResult.status !== "ok") return sessionDirectoryAfterCursorFail("SESSION_INVALID");
    const primary = sortResult.value.primary;
    const observedPrimary = observationResult.value[primary];
    const lastPrimaryAtMs = cursorResult.value.lastPrimaryAtMs;
    const lastSessionId = cursorResult.value.lastSessionId;
    const lastRevision = cursorResult.value.lastRevision;
    const observedId = observationResult.value.ref.id;
    const observedRevision = observationResult.value.ref.revision;
    let relation: SessionDirectoryAfterCursorRelationV1;
    if (observedPrimary !== lastPrimaryAtMs) {
      relation = observedPrimary < lastPrimaryAtMs ? "after" : "before";
    } else if (observedId !== lastSessionId) {
      relation = observedId > lastSessionId ? "after" : "before";
    } else if (observedRevision !== lastRevision) {
      relation = observedRevision < lastRevision ? "after" : "before";
    } else {
      relation = "equal";
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        relation,
      }),
    });
  } catch {
    return sessionDirectoryAfterCursorFail("SESSION_INVALID");
  }
}

export type SessionDirectoryCursorAnchorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const sessionDirectoryCursorAnchorRootKeys = Object.freeze(["schemaVersion", "cursor", "entries"] as const);
const sessionDirectoryCursorAnchorForbidden = Object.freeze(["title", "token", "Date"] as const);

function sessionDirectoryCursorAnchorFail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryCursorAnchorResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryCursorAnchorIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryCursorAnchorReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryCursorAnchorRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryCursorAnchorForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryCursorAnchorIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryCursorAnchorRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryCursorAnchorReadEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryCursorAnchorIsDataDescriptor(descriptor) ||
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
    const root = sessionDirectoryCursorAnchorReadClosed(input);
    if (!root) return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
    const cursor = root.get("cursor");
    const windowResult = compileSessionDirectoryCursorWindowV1(cursor);
    if (windowResult.status !== "ok") return sessionDirectoryCursorAnchorFail("CURSOR_INVALID");
    const rawEntries = sessionDirectoryCursorAnchorReadEntries(root.get("entries"));
    if (!rawEntries) return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
    let equalCount = 0;
    let anchor: SessionDirectoryEntryValueV1 | undefined;
    for (const raw of rawEntries) {
      const relationResult = classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor,
        observation: raw,
      });
      if (relationResult.status === "error") return sessionDirectoryCursorAnchorFail(relationResult.code);
      if (relationResult.value.relation !== "equal") continue;
      equalCount += 1;
      if (equalCount === 1) {
        const entry = compileSessionDirectoryEntryV1(raw);
        if (entry.status !== "ok") return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
        anchor = entry.value;
      }
    }
    if (equalCount === 0 || anchor === undefined) return sessionDirectoryCursorAnchorFail("CURSOR_INVALID");
    if (equalCount > 1) return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
    return Object.freeze({
      status: "ok" as const,
      value: anchor,
    });
  } catch {
    return sessionDirectoryCursorAnchorFail("SESSION_INVALID");
  }
}
