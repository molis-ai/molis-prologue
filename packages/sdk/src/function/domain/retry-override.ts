export type FunctionRetryOverrideV1 = "timeouts" | "budget" | "model_selection";

export type FunctionRetryOverrideValueV1 = Readonly<{
  readonly override: FunctionRetryOverrideV1;
}>;

export type FunctionRetryOverrideResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FunctionRetryOverrideValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_RETRY_OVERRIDE_INVALID" }>;

const OVERRIDES = Object.freeze(["timeouts", "budget", "model_selection"] as const);
const ROOT_KEYS = Object.freeze(["override"] as const);
const FORBIDDEN = Object.freeze([
  "retryOverrides",
  "digest",
  "fingerprint",
  "callback",
  "execute",
  "definition",
  "definitionDigest",
] as const);

function invalid(): FunctionRetryOverrideResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "FUNCTION_RETRY_OVERRIDE_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isOverride(value: unknown): value is FunctionRetryOverrideV1 {
  return typeof value === "string" && (OVERRIDES as readonly string[]).includes(value);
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

export function classifyFunctionRetryOverrideV1(input: unknown): FunctionRetryOverrideResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const override = root.get("override");
    if (!isOverride(override)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ override }),
    });
  } catch {
    return invalid();
  }
}
