import {
  validateHookDefinitionP0V1,
  type HookDefinitionP0ResultV1,
  type HookDefinitionP0ValueV1,
} from "./hook-definition.js";

export type HookDefinitionTimedV1 = Readonly<{
  readonly id: HookDefinitionP0ValueV1["id"];
  readonly version: HookDefinitionP0ValueV1["version"];
  readonly priority: HookDefinitionP0ValueV1["priority"];
  readonly events: HookDefinitionP0ValueV1["events"];
  readonly handler: HookDefinitionP0ValueV1["handler"];
  readonly retrySafety: HookDefinitionP0ValueV1["retrySafety"];
  readonly filter?: HookDefinitionP0ValueV1["filter"];
  readonly timeoutMs: number;
}>;

export type HookDefinitionTimedResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookDefinitionTimedV1 }>
  | Extract<HookDefinitionP0ResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "id",
  "version",
  "priority",
  "events",
  "handler",
  "retrySafety",
  "filter",
  "timeoutMs",
] as const);
const REQUIRED_KEYS = Object.freeze([
  "id",
  "version",
  "priority",
  "events",
  "handler",
  "retrySafety",
  "timeoutMs",
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityIsland",
  "origin",
  "path",
  "execute",
  "grant",
  "deliveryKey",
  "Date",
  "fingerprint",
  "callback",
  "registrationSequence",
] as const);
const TIMEOUT_MIN = 1;
const TIMEOUT_MAX = 120000;

function invalid(): HookDefinitionTimedResultV1 {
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

function isTimeoutMs(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= TIMEOUT_MIN &&
    value <= TIMEOUT_MAX
  );
}

export function validateHookDefinitionTimedV1(input: unknown): HookDefinitionTimedResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    for (const key of REQUIRED_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const extracted: Record<string, unknown> = {
      id: root.get("id"),
      version: root.get("version"),
      priority: root.get("priority"),
      events: root.get("events"),
      handler: root.get("handler"),
      retrySafety: root.get("retrySafety"),
    };
    if (root.has("filter")) extracted.filter = root.get("filter");
    const definition = validateHookDefinitionP0V1(Object.freeze(extracted));
    if (definition.status !== "ok") return definition;
    const timeoutMs = root.get("timeoutMs");
    if (!isTimeoutMs(timeoutMs)) return invalid();
    const value: {
      id: HookDefinitionP0ValueV1["id"];
      version: HookDefinitionP0ValueV1["version"];
      priority: HookDefinitionP0ValueV1["priority"];
      events: HookDefinitionP0ValueV1["events"];
      handler: HookDefinitionP0ValueV1["handler"];
      retrySafety: HookDefinitionP0ValueV1["retrySafety"];
      filter?: HookDefinitionP0ValueV1["filter"];
      timeoutMs: number;
    } = {
      id: definition.value.id,
      version: definition.value.version,
      priority: definition.value.priority,
      events: definition.value.events,
      handler: definition.value.handler,
      retrySafety: definition.value.retrySafety,
      timeoutMs,
    };
    if (definition.value.filter !== undefined) {
      value.filter = definition.value.filter;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(value),
    });
  } catch {
    return invalid();
  }
}
