import type { ExactRef } from "../../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../../kernel/core/index.js";
import {
  classifySessionPersistenceV1,
  classifySessionStateV1,
  type SessionPersistenceV1,
} from "../../../core/index.js";

export type SessionDirectoryOperationBucketV1 =
  | "active"
  | "terminal"
  | "reconciliationRequired";

export type SessionDirectoryOperationBucketValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly bucket: SessionDirectoryOperationBucketV1;
}>;

export type SessionDirectoryOperationCountsValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly active: number;
  readonly terminal: number;
  readonly reconciliationRequired: number;
}>;

export type SessionDirectoryOperationBucketResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryOperationBucketValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

export type SessionDirectoryOperationCountsResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryOperationCountsValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const sessionDirectoryOperationCountsClassifyKeys = Object.freeze(["schemaVersion", "state"] as const);
const sessionDirectoryOperationCountsCompileKeys = Object.freeze(["schemaVersion", "states"] as const);
const sessionDirectoryOperationCountsForbidden = Object.freeze(["title", "cursor", "purge", "Date", "attempt"] as const);
const sessionDirectoryOperationCountsMaxSafe = 9007199254740991;

const sessionDirectoryOperationCountsBuckets = Object.freeze({
  prepared: "active",
  running: "active",
  completed: "terminal",
  failed: "terminal",
  cancelled: "terminal",
  reconciliation_required: "reconciliationRequired",
} as const);

type sessionDirectoryOperationCountsOperationStateLiteral = keyof typeof sessionDirectoryOperationCountsBuckets;

function sessionDirectoryOperationCountsInvalid(): SessionDirectoryOperationBucketResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryOperationCountsCountsInvalid(): SessionDirectoryOperationCountsResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryOperationCountsIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryOperationCountsReadClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryOperationCountsForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryOperationCountsIsDataDescriptor(descriptor) ||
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

function sessionDirectoryOperationCountsIsOperationState(value: unknown): value is sessionDirectoryOperationCountsOperationStateLiteral {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(sessionDirectoryOperationCountsBuckets, value);
}

function sessionDirectoryOperationCountsBucketOf(state: sessionDirectoryOperationCountsOperationStateLiteral): SessionDirectoryOperationBucketV1 {
  return sessionDirectoryOperationCountsBuckets[state];
}

function sessionDirectoryOperationCountsReadStates(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const states: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryOperationCountsIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "string"
    ) {
      return undefined;
    }
    states.push(descriptor.value);
  }
  return states;
}

export function classifySessionDirectoryOperationBucketV1(
  input: unknown,
): SessionDirectoryOperationBucketResultV1 {
  try {
    const root = sessionDirectoryOperationCountsReadClosed(input, sessionDirectoryOperationCountsClassifyKeys);
    if (!root) return sessionDirectoryOperationCountsInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryOperationCountsInvalid();
    const state = root.get("state");
    if (!sessionDirectoryOperationCountsIsOperationState(state)) return sessionDirectoryOperationCountsInvalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        bucket: sessionDirectoryOperationCountsBucketOf(state),
      }),
    });
  } catch {
    return sessionDirectoryOperationCountsInvalid();
  }
}

export function compileSessionDirectoryOperationCountsV1(
  input: unknown,
): SessionDirectoryOperationCountsResultV1 {
  try {
    const root = sessionDirectoryOperationCountsReadClosed(input, sessionDirectoryOperationCountsCompileKeys);
    if (!root) return sessionDirectoryOperationCountsCountsInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryOperationCountsCountsInvalid();
    const states = sessionDirectoryOperationCountsReadStates(root.get("states"));
    if (!states) return sessionDirectoryOperationCountsCountsInvalid();
    let active = 0;
    let terminal = 0;
    let reconciliationRequired = 0;
    for (const state of states) {
      if (!sessionDirectoryOperationCountsIsOperationState(state)) return sessionDirectoryOperationCountsCountsInvalid();
      const bucket = sessionDirectoryOperationCountsBucketOf(state);
      if (bucket === "active") {
        if (active === sessionDirectoryOperationCountsMaxSafe) return sessionDirectoryOperationCountsCountsInvalid();
        active += 1;
      } else if (bucket === "terminal") {
        if (terminal === sessionDirectoryOperationCountsMaxSafe) return sessionDirectoryOperationCountsCountsInvalid();
        terminal += 1;
      } else {
        if (reconciliationRequired === sessionDirectoryOperationCountsMaxSafe) return sessionDirectoryOperationCountsCountsInvalid();
        reconciliationRequired += 1;
      }
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        active,
        terminal,
        reconciliationRequired,
      }),
    });
  } catch {
    return sessionDirectoryOperationCountsCountsInvalid();
  }
}

export type SessionDirectoryLastActivityValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly lastActivityAtMs: number;
}>;

export type SessionDirectoryLastActivityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryLastActivityValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const sessionDirectoryLastActivityRootKeys = Object.freeze([
  "schemaVersion",
  "sessionUpdatedAtMs",
  "operationUpdatedAtMs",
  "eventOccurredAtMs",
] as const);
const sessionDirectoryLastActivityForbidden = Object.freeze(["title", "cursor", "purge", "Date"] as const);
const sessionDirectoryLastActivityMaxSafe = 9007199254740991;

function sessionDirectoryLastActivityInvalid(): SessionDirectoryLastActivityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryLastActivityIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryLastActivityReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryLastActivityRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryLastActivityForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryLastActivityIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryLastActivityRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryLastActivityIsTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= sessionDirectoryLastActivityMaxSafe
  );
}

function sessionDirectoryLastActivityReadTimes(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const times: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !sessionDirectoryLastActivityIsDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      !sessionDirectoryLastActivityIsTime(descriptor.value)
    ) {
      return undefined;
    }
    times.push(descriptor.value);
  }
  return times;
}

export function compileSessionDirectoryLastActivityV1(
  input: unknown,
): SessionDirectoryLastActivityResultV1 {
  try {
    const root = sessionDirectoryLastActivityReadClosed(input);
    if (!root) return sessionDirectoryLastActivityInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryLastActivityInvalid();
    const sessionUpdatedAtMs = root.get("sessionUpdatedAtMs");
    const operations = sessionDirectoryLastActivityReadTimes(root.get("operationUpdatedAtMs"));
    const events = sessionDirectoryLastActivityReadTimes(root.get("eventOccurredAtMs"));
    if (!sessionDirectoryLastActivityIsTime(sessionUpdatedAtMs) || !operations || !events) return sessionDirectoryLastActivityInvalid();
    let lastActivityAtMs = sessionUpdatedAtMs;
    for (const time of operations) {
      if (time > lastActivityAtMs) lastActivityAtMs = time;
    }
    for (const time of events) {
      if (time > lastActivityAtMs) lastActivityAtMs = time;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        lastActivityAtMs,
      }),
    });
  } catch {
    return sessionDirectoryLastActivityInvalid();
  }
}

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

const sessionDirectoryEntryRootKeys = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "persistence",
  "createdAtMs",
  "updatedAtMs",
  "lastActivity",
  "operations",
] as const);
const sessionDirectoryEntryForbidden = Object.freeze([
  "safeTitle",
  "tags",
  "favorite",
  "title",
  "cursor",
  "token",
  "Date",
] as const);
const sessionDirectoryEntryMaxSafe = 9007199254740991;
const sessionDirectoryEntryDirectoryStates = Object.freeze(["active", "archived", "purging"] as const);

function sessionDirectoryEntryInvalid(): SessionDirectoryEntryResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectoryEntryIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryEntryReadClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = sessionDirectoryEntryForbidden,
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
        !sessionDirectoryEntryIsDataDescriptor(descriptor) ||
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

function sessionDirectoryEntryIsInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}


function sessionDirectoryEntryIsDirectoryState(value: unknown): value is SessionDirectoryEntryStateV1 {
  return typeof value === "string" && (sessionDirectoryEntryDirectoryStates as readonly string[]).includes(value);
}


export function compileSessionDirectoryEntryV1(
  input: unknown,
): SessionDirectoryEntryResultV1 {
  try {
    const root = sessionDirectoryEntryReadClosed(input, sessionDirectoryEntryRootKeys);
    if (!root) return sessionDirectoryEntryInvalid();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryEntryInvalid();
    const ref = decodeExactRefV1(root.get("ref"), "session");
    const stateResult = classifySessionStateV1({ state: root.get("state") });
    const persistResult = classifySessionPersistenceV1({
      persistence: root.get("persistence"),
    });
    const createdAtMs = root.get("createdAtMs");
    const updatedAtMs = root.get("updatedAtMs");
    const activity = compileSessionDirectoryLastActivityV1(root.get("lastActivity"));
    const counts = compileSessionDirectoryOperationCountsV1(root.get("operations"));
    if (
      ref.status !== "ok" ||
      stateResult.status !== "ok" ||
      !sessionDirectoryEntryIsDirectoryState(stateResult.value.state) ||
      persistResult.status !== "ok" ||
      !sessionDirectoryEntryIsInt(createdAtMs, 0, sessionDirectoryEntryMaxSafe) ||
      !sessionDirectoryEntryIsInt(updatedAtMs, 0, sessionDirectoryEntryMaxSafe) ||
      activity.status !== "ok" ||
      counts.status !== "ok"
    ) {
      return sessionDirectoryEntryInvalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: ref.value,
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
    return sessionDirectoryEntryInvalid();
  }
}
