import { classifyHookRetrySafetyV1 } from "./retry-safety.js";
import { validateHookEventsV1, type HookEventTypeV1 } from "./hook-events.js";
import { validateHookFilterV1, type HookFilterV1 } from "./hook-filter.js";
import { validateHookHandlerV1, type HookHandlerV1 } from "./hook-handler.js";
import { validateHookIdentityV1 } from "./hook-identity.js";

export type HookDefinitionP0ErrorCodeV1 =
  | "HOOK_OUTPUT_INVALID"
  | "HOOK_EVENT_UNSUPPORTED"
  | "HOOK_HANDLER_UNAVAILABLE";

export type HookDefinitionP0ValueV1 = Readonly<{
  readonly id: string;
  readonly version: string;
  readonly priority: number;
  readonly events: readonly HookEventTypeV1[];
  readonly handler: HookHandlerV1;
  readonly retrySafety: "pure" | "idempotent_by_delivery_key" | "non_idempotent";
  readonly filter?: HookFilterV1;
}>;

export type HookDefinitionP0ResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookDefinitionP0ValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookDefinitionP0ErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "id",
  "version",
  "priority",
  "events",
  "handler",
  "retrySafety",
  "filter",
] as const);
const REQUIRED_KEYS = Object.freeze([
  "id",
  "version",
  "priority",
  "events",
  "handler",
  "retrySafety",
] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "timeoutMs",
  "capabilityIsland",
  "deliveryKey",
  "registrationSequence",
] as const);

function invalid(): HookDefinitionP0ResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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

export function validateHookDefinitionP0V1(input: unknown): HookDefinitionP0ResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    for (const key of REQUIRED_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const identity = validateHookIdentityV1(
      Object.freeze({
        id: root.get("id"),
        version: root.get("version"),
        priority: root.get("priority"),
      }),
    );
    if (identity.status !== "ok") return invalid();
    const events = validateHookEventsV1(Object.freeze({ events: root.get("events") }));
    if (events.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: events.code });
    }
    const handler = validateHookHandlerV1(Object.freeze({ handler: root.get("handler") }));
    if (handler.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: handler.code });
    }
    const retry = classifyHookRetrySafetyV1(
      Object.freeze({ retrySafety: root.get("retrySafety") }),
    );
    if (retry.status !== "ok") return invalid();
    const base = Object.freeze({
      id: identity.value.id,
      version: identity.value.version,
      priority: identity.value.priority,
      events: events.value.events,
      handler: handler.value.handler,
      retrySafety: retry.value.retrySafety,
    });
    if (!root.has("filter")) {
      return Object.freeze({ status: "ok" as const, value: base });
    }
    const filter = validateHookFilterV1(Object.freeze({ filter: root.get("filter") }));
    if (filter.status !== "ok") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ ...base, filter: filter.value.filter }),
    });
  } catch {
    return invalid();
  }
}
