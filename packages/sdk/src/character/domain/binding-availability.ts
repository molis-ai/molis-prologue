export type CharacterBindingAvailabilityV1 =
  | "available"
  | "missing"
  | "disabled"
  | "stale"
  | "denied";

export type CharacterBindingAvailabilityValueV1 = Readonly<{
  readonly availability: CharacterBindingAvailabilityV1;
}>;

export type CharacterBindingAvailabilityResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterBindingAvailabilityValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHARACTER_INPUT_INVALID" }>;

const AVAILABILITIES = Object.freeze([
  "available",
  "missing",
  "disabled",
  "stale",
  "denied",
] as const);
const ROOT_KEYS = Object.freeze(["availability"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "latest",
  "draft",
  "bindings",
  "cursor",
  "path",
] as const);

function invalid(): CharacterBindingAvailabilityResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isAvailability(value: unknown): value is CharacterBindingAvailabilityV1 {
  return typeof value === "string" && (AVAILABILITIES as readonly string[]).includes(value);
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

export function classifyCharacterBindingAvailabilityV1(
  input: unknown,
): CharacterBindingAvailabilityResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const availability = root.get("availability");
    if (!isAvailability(availability)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ availability }),
    });
  } catch {
    return invalid();
  }
}
