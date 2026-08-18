import {
  compileSessionDirectorySortPrimaryV1,
  type SessionDirectorySortV1,
} from "./session-directory-sort-primary.js";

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

const ROOT_KEYS = Object.freeze([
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
const FORBIDDEN = Object.freeze(["title", "cursor", "token", "mac", "Date"] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_SAFE = 9007199254740991;

function invalid(): SessionDirectoryCursorLogicalResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ID_PATTERN.test(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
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

export function compileSessionDirectoryCursorLogicalV1(
  input: unknown,
): SessionDirectoryCursorLogicalResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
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
      !isDigest(ownerNamespaceDigest) ||
      !isDigest(queryDigest) ||
      sortResult.status !== "ok" ||
      !isInt(snapshotGeneration, 1, 2147483647) ||
      !isInt(snapshotUpperBoundAtMs, 0, MAX_SAFE) ||
      !isInt(lastPrimaryAtMs, 0, MAX_SAFE) ||
      !isSessionId(lastSessionId) ||
      !isInt(lastRevision, 1, 2147483647)
    ) {
      return invalid();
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
    return invalid();
  }
}
