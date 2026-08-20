export type HookEventTypeV1 =
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "SessionStart"
  | "SessionEnd"
  | "Stop"
  | "StopFailure";

export type HookEventsValueV1 = Readonly<{
  readonly events: readonly HookEventTypeV1[];
}>;

export type HookEventsErrorCodeV1 = "HOOK_OUTPUT_INVALID" | "HOOK_EVENT_UNSUPPORTED";

export type HookEventsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookEventsValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookEventsErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["events"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "handler",
  "filter",
  "timeoutMs",
  "retrySafety",
  "deliveryKey",
] as const);
const P0_EVENTS = Object.freeze([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "SessionStart",
  "SessionEnd",
  "Stop",
  "StopFailure",
] as const);
const EVENT_LIMIT = 64;

function invalid(): HookEventsResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function unsupported(): HookEventsResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_EVENT_UNSUPPORTED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isP0Event(value: unknown): value is HookEventTypeV1 {
  return typeof value === "string" && (P0_EVENTS as readonly string[]).includes(value);
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

export function validateHookEventsV1(input: unknown): HookEventsResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const raw = readDenseArray(root.get("events"), EVENT_LIMIT);
    if (raw === undefined || raw.length < 1) return invalid();
    const events: HookEventTypeV1[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (!isP0Event(item)) return unsupported();
      if (seen.has(item)) return invalid();
      seen.add(item);
      events.push(item);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        events: Object.freeze(events),
      }),
    });
  } catch {
    return invalid();
  }
}
