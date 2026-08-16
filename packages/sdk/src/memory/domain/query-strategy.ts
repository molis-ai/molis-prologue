export type MemoryQueryStrategyV1 = "keyword" | "full_text" | "vector" | "auto";

export type MemoryQueryStrategyValueV1 = Readonly<{
  readonly strategy: MemoryQueryStrategyV1;
}>;

export type MemoryQueryStrategyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryQueryStrategyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const STRATEGIES = Object.freeze(["keyword", "full_text", "vector", "auto"] as const);
const ROOT_KEYS = Object.freeze(["strategy"] as const);
const FORBIDDEN = Object.freeze([
  "effectiveStrategy",
  "capabilityGap",
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "text",
  "limit",
] as const);

function invalid(): MemoryQueryStrategyResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isStrategy(value: unknown): value is MemoryQueryStrategyV1 {
  return typeof value === "string" && (STRATEGIES as readonly string[]).includes(value);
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

export function classifyMemoryQueryStrategyV1(input: unknown): MemoryQueryStrategyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const strategy = root.get("strategy");
    if (!isStrategy(strategy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ strategy }),
    });
  } catch {
    return invalid();
  }
}
