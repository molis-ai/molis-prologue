export type HookRetrySafetyV1 = "pure" | "idempotent_by_delivery_key" | "non_idempotent";

export type HookRetrySafetyValueV1 = Readonly<{
  readonly retrySafety: HookRetrySafetyV1;
}>;

export type HookRetrySafetyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookRetrySafetyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "HOOK_OUTPUT_INVALID" }>;

const RETRY_SAFETIES = Object.freeze([
  "pure",
  "idempotent_by_delivery_key",
  "non_idempotent",
] as const);
const ROOT_KEYS = Object.freeze(["retrySafety"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "handler",
  "filter",
] as const);

function invalid(): HookRetrySafetyResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isRetrySafety(value: unknown): value is HookRetrySafetyV1 {
  return typeof value === "string" && (RETRY_SAFETIES as readonly string[]).includes(value);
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

export function classifyHookRetrySafetyV1(input: unknown): HookRetrySafetyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const retrySafety = root.get("retrySafety");
    if (!isRetrySafety(retrySafety)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ retrySafety }),
    });
  } catch {
    return invalid();
  }
}
