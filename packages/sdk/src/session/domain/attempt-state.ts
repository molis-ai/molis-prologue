export type AttemptStateV1 =
  | "prepared"
  | "dispatched"
  | "receiving"
  | "committed"
  | "failed"
  | "cancelled"
  | "unknown";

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
const ROOT_KEYS = Object.freeze(["state"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "digest",
  "fingerprint",
  "callback",
  "execute",
  "terminal",
  "lease",
  "evidenceDigest",
] as const);

function invalid(): AttemptStateResultV1 {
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

function isState(value: unknown): value is AttemptStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function classifyAttemptStateV1(input: unknown): AttemptStateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const state = root.get("state");
    if (!isState(state)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalid();
  }
}
