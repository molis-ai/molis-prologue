export type SkillDiscoveryBudgetV1 = Readonly<{
  readonly maxEntries: number;
  readonly maxBytes: number;
}>;

export type SkillDiscoveryBudgetErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_LIMIT_EXCEEDED";

export type SkillDiscoveryBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillDiscoveryBudgetV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillDiscoveryBudgetErrorCodeV1 }>;

export const SKILL_DISCOVERY_MAX_ENTRIES_MIN = 1;
export const SKILL_DISCOVERY_MAX_ENTRIES_MAX = 10000;
export const SKILL_DISCOVERY_MAX_BYTES_MIN = 1;
export const SKILL_DISCOVERY_MAX_BYTES_MAX = 67108864;

const ROOT_KEYS = Object.freeze(["maxEntries", "maxBytes"] as const);
const FORBIDDEN = Object.freeze([
  "sourceRef",
  "ignoreSnapshotRef",
  "deadlineAt",
  "abortSignal",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);

function invalid(): SkillDiscoveryBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function exceeded(): SkillDiscoveryBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_LIMIT_EXCEEDED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLimitInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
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

export function validateSkillDiscoveryBudgetV1(input: unknown): SkillDiscoveryBudgetResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const maxEntries = root.get("maxEntries");
    const maxBytes = root.get("maxBytes");
    if (!isLimitInteger(maxEntries) || !isLimitInteger(maxBytes)) return invalid();
    if (
      !inRange(maxEntries, SKILL_DISCOVERY_MAX_ENTRIES_MIN, SKILL_DISCOVERY_MAX_ENTRIES_MAX) ||
      !inRange(maxBytes, SKILL_DISCOVERY_MAX_BYTES_MIN, SKILL_DISCOVERY_MAX_BYTES_MAX)
    ) {
      return exceeded();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ maxEntries, maxBytes }),
    });
  } catch {
    return invalid();
  }
}
