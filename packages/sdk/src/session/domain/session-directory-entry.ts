import type { ExactRef } from "../../kernel/identity.js";
import { compileSessionDirectoryLastActivityV1 } from "./session-directory-last-activity.js";
import { compileSessionDirectoryOperationCountsV1 } from "./session-directory-operation-counts.js";
import { classifySessionPersistenceV1, type SessionPersistenceV1 } from "./session-persistence.js";
import { classifySessionStateV1 } from "./session-state.js";

export type SessionDirectoryEntryStateV1 = "active" | "archived" | "purging";

export type SessionDirectoryEntryValueV1 = Readonly<{
  readonly ref: ExactRef<"session">;
  readonly state: SessionDirectoryEntryStateV1;
  readonly persistence: SessionPersistenceV1;
  readonly tags: readonly [];
  readonly favorite: false;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly operationCounts: Readonly<{
    readonly active: number;
    readonly terminal: number;
    readonly reconciliationRequired: number;
  }>;
}>;

export type SessionDirectoryEntryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "persistence",
  "createdAtMs",
  "updatedAtMs",
  "lastActivity",
  "operations",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "safeTitle",
  "tags",
  "favorite",
  "title",
  "cursor",
  "token",
  "Date",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_SAFE = 9007199254740991;
const DIRECTORY_STATES = Object.freeze(["active", "archived", "purging"] as const);

function invalid(): SessionDirectoryEntryResultV1 {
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

function readClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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
    for (const key of required) {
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

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ID_PATTERN.test(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function isDirectoryState(value: unknown): value is SessionDirectoryEntryStateV1 {
  return typeof value === "string" && (DIRECTORY_STATES as readonly string[]).includes(value);
}

function readSessionRef(value: unknown): ExactRef<"session"> | undefined {
  const root = readClosed(value, REF_KEYS, []);
  if (!root) return undefined;
  const kind = root.get("kind");
  const id = root.get("id");
  const revision = root.get("revision");
  if (kind !== "session" || !isSessionId(id) || !isInt(revision, 1, 2147483647)) {
    return undefined;
  }
  return Object.freeze({ kind: "session" as const, id, revision });
}

export function compileSessionDirectoryEntryV1(
  input: unknown,
): SessionDirectoryEntryResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const ref = readSessionRef(root.get("ref"));
    const stateResult = classifySessionStateV1({ state: root.get("state") });
    const persistResult = classifySessionPersistenceV1({
      persistence: root.get("persistence"),
    });
    const createdAtMs = root.get("createdAtMs");
    const updatedAtMs = root.get("updatedAtMs");
    const activity = compileSessionDirectoryLastActivityV1(root.get("lastActivity"));
    const counts = compileSessionDirectoryOperationCountsV1(root.get("operations"));
    if (
      !ref ||
      stateResult.status !== "ok" ||
      !isDirectoryState(stateResult.value.state) ||
      persistResult.status !== "ok" ||
      !isInt(createdAtMs, 0, MAX_SAFE) ||
      !isInt(updatedAtMs, 0, MAX_SAFE) ||
      activity.status !== "ok" ||
      counts.status !== "ok"
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref,
        state: stateResult.value.state,
        persistence: persistResult.value.persistence,
        tags: Object.freeze([]) as readonly [],
        favorite: false as const,
        createdAtMs,
        updatedAtMs,
        lastActivityAtMs: activity.value.lastActivityAtMs,
        operationCounts: Object.freeze({
          active: counts.value.active,
          terminal: counts.value.terminal,
          reconciliationRequired: counts.value.reconciliationRequired,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
