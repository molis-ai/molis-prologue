export type HookFailureEventTypeV1 =
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "SessionStart"
  | "SessionEnd"
  | "Stop"
  | "StopFailure";

export type HookFailureKindV1 = "timeout" | "throw";

export type HookFailurePolicyValueV1 = Readonly<{
  readonly failClosed: boolean;
  readonly independentFailedReceipt: boolean;
  readonly stopChain: boolean;
}>;

export type HookFailurePolicyErrorCodeV1 = "HOOK_EVENT_UNSUPPORTED" | "HOOK_OUTPUT_INVALID";

export type HookFailurePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookFailurePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookFailurePolicyErrorCodeV1 }>;

const P0_EVENTS = Object.freeze([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "SessionStart",
  "SessionEnd",
  "Stop",
  "StopFailure",
] as const);
const FAIL_CLOSED_EVENTS = Object.freeze(["PreToolUse", "SessionStart"] as const);
const FAILURE_KINDS = Object.freeze(["timeout", "throw"] as const);
const ROOT_KEYS = Object.freeze(["eventType", "failureKind"] as const);
const FORBIDDEN = Object.freeze([
  "path",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "deliveryKey",
] as const);

function invalid(): HookFailurePolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function unsupported(): HookFailurePolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_EVENT_UNSUPPORTED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isP0Event(value: unknown): value is HookFailureEventTypeV1 {
  return typeof value === "string" && (P0_EVENTS as readonly string[]).includes(value);
}

function isFailureKind(value: unknown): value is HookFailureKindV1 {
  return typeof value === "string" && (FAILURE_KINDS as readonly string[]).includes(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function project(eventType: HookFailureEventTypeV1): HookFailurePolicyValueV1 {
  const failClosed = (FAIL_CLOSED_EVENTS as readonly string[]).includes(eventType);
  return Object.freeze({
    failClosed,
    independentFailedReceipt: !failClosed,
    stopChain: failClosed,
  });
}

export function classifyHookFailurePolicyV1(input: unknown): HookFailurePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const eventType = root.get("eventType");
    const failureKind = root.get("failureKind");
    if (!isP0Event(eventType) || !isFailureKind(failureKind)) return unsupported();
    return Object.freeze({
      status: "ok" as const,
      value: project(eventType),
    });
  } catch {
    return invalid();
  }
}
