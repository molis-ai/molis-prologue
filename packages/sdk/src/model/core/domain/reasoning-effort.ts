export type ModelReasoningEffortV1 = "minimal" | "low" | "medium" | "high" | "xhigh";

export type ModelReasoningEffortValueV1 = Readonly<{
  readonly effort: ModelReasoningEffortV1;
}>;

export type ModelReasoningEffortResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelReasoningEffortValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

const EFFORTS = Object.freeze(["minimal", "low", "medium", "high", "xhigh"] as const);
const ROOT_KEYS = Object.freeze(["effort"] as const);
const FORBIDDEN = Object.freeze([
  "temperature",
  "topP",
  "maxOutputTokens",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "tools",
  "adapter",
] as const);

function invalid(): ModelReasoningEffortResultV1 {
  return Object.freeze({ status: "error" as const, code: "MODEL_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isEffort(value: unknown): value is ModelReasoningEffortV1 {
  return typeof value === "string" && (EFFORTS as readonly string[]).includes(value);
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

export function classifyModelReasoningEffortV1(input: unknown): ModelReasoningEffortResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const effort = root.get("effort");
    if (!isEffort(effort)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ effort }),
    });
  } catch {
    return invalid();
  }
}
