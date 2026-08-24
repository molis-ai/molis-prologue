import type { AttemptState, OperationKind } from "./operation-aggregate.js";

export type OperationKindV1 = OperationKind;

export type OperationKindValueV1 = Readonly<{
  readonly kind: OperationKindV1;
}>;

export type OperationKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: OperationKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const KINDS = Object.freeze([
  "model_call",
  "product_function",
  "agent_run",
  "tool_execution",
  "effect",
  "app_data",
  "background",
] as const);
const OPERATION_ROOT_KEYS = Object.freeze(["kind"] as const);
const OPERATION_FORBIDDEN = Object.freeze([
  "state",
  "sessionRef",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "attempt",
  "lease",
] as const);

function invalidOperationKind(): OperationKindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is OperationKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function readOperationKindClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (OPERATION_FORBIDDEN as readonly string[]).includes(key)) {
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

export function classifyOperationKindV1(input: unknown): OperationKindResultV1 {
  try {
    const root = readOperationKindClosed(input, OPERATION_ROOT_KEYS);
    if (!root) return invalidOperationKind();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalidOperationKind();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind }),
    });
  } catch {
    return invalidOperationKind();
  }
}

export type AttemptStateV1 = AttemptState;

export type AttemptStateValueV1 = Readonly<{
  readonly state: AttemptStateV1;
}>;

export type AttemptStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AttemptStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const STATES = Object.freeze([
  "prepared",
  "dispatched",
  "receiving",
  "committed",
  "failed",
  "cancelled",
  "unknown",
] as const);
const ATTEMPT_ROOT_KEYS = Object.freeze(["state"] as const);
const ATTEMPT_FORBIDDEN = Object.freeze([
  "kind",
  "digest",
  "fingerprint",
  "callback",
  "execute",
  "terminal",
  "lease",
  "evidenceDigest",
] as const);

function invalidAttemptState(): AttemptStateResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function isState(value: unknown): value is AttemptStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function readAttemptStateClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (ATTEMPT_FORBIDDEN as readonly string[]).includes(key)) {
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

export function classifyAttemptStateV1(input: unknown): AttemptStateResultV1 {
  try {
    const root = readAttemptStateClosed(input, ATTEMPT_ROOT_KEYS);
    if (!root) return invalidAttemptState();
    const state = root.get("state");
    if (!isState(state)) return invalidAttemptState();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalidAttemptState();
  }
}
