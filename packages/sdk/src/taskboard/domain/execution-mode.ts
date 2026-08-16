export type P0ExecutionModeV1 = "plan" | "build";

export type P0ExecutionModeValueV1 = Readonly<{
  readonly mode: P0ExecutionModeV1;
}>;

export type P0ExecutionModeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: P0ExecutionModeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODE_UNAVAILABLE" }>;

const MODES = Object.freeze(["plan", "build"] as const);
const ROOT_KEYS = Object.freeze(["mode"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "hostCeilingRef",
  "policyReceiptRef",
] as const);

function unavailable(): P0ExecutionModeResultV1 {
  return Object.freeze({ status: "error" as const, code: "MODE_UNAVAILABLE" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isMode(value: unknown): value is P0ExecutionModeV1 {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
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

export function classifyP0ExecutionModeV1(input: unknown): P0ExecutionModeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return unavailable();
    const mode = root.get("mode");
    if (!isMode(mode)) return unavailable();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ mode }),
    });
  } catch {
    return unavailable();
  }
}
