import type { SessionPersistence, SessionState } from "./session-lifecycle.js";

export type SessionStateV1 = SessionState;

export type SessionStateValueV1 = Readonly<{
  readonly state: SessionStateV1;
}>;

export type SessionStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SessionStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const STATES = Object.freeze(["active", "archived", "purging", "purged"] as const);
const STATE_ROOT_KEYS = Object.freeze(["state"] as const);
const STATE_FORBIDDEN = Object.freeze([
  "persistence",
  "keyRef",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "owner",
  "title",
] as const);

function invalidState(): SessionStateResultV1 {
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

function isState(value: unknown): value is SessionStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function readClosedState(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (STATE_FORBIDDEN as readonly string[]).includes(key)) {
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

export function classifySessionStateV1(input: unknown): SessionStateResultV1 {
  try {
    const root = readClosedState(input, STATE_ROOT_KEYS);
    if (!root) return invalidState();
    const state = root.get("state");
    if (!isState(state)) return invalidState();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalidState();
  }
}

export type SessionPersistenceV1 = SessionPersistence;

export type SessionPersistenceValueV1 = Readonly<{
  readonly persistence: SessionPersistenceV1;
}>;

export type SessionPersistenceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SessionPersistenceValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const PERSISTENCES = Object.freeze(["ephemeral", "encrypted"] as const);
const PERSISTENCE_ROOT_KEYS = Object.freeze(["persistence"] as const);
const PERSISTENCE_FORBIDDEN = Object.freeze([
  "state",
  "keyRef",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "owner",
  "title",
] as const);

function invalidPersistence(): SessionPersistenceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function isPersistence(value: unknown): value is SessionPersistenceV1 {
  return typeof value === "string" && (PERSISTENCES as readonly string[]).includes(value);
}

function readClosedPersistence(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (PERSISTENCE_FORBIDDEN as readonly string[]).includes(key)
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifySessionPersistenceV1(input: unknown): SessionPersistenceResultV1 {
  try {
    const root = readClosedPersistence(input, PERSISTENCE_ROOT_KEYS);
    if (!root) return invalidPersistence();
    const persistence = root.get("persistence");
    if (!isPersistence(persistence)) return invalidPersistence();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ persistence }),
    });
  } catch {
    return invalidPersistence();
  }
}
