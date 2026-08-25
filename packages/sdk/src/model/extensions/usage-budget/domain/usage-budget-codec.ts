import { createUsageDomainError } from "../../../core/domain/usage.js";

export type UsageBudgetLimitLiveV1 = Readonly<{
  readonly maxCostMicros: bigint | null;
}>;

export type UsageBudgetLimitStoredRecordV1 = Readonly<{
  readonly maxCostMicros: string | null;
}>;

const ROOT_KEYS = Object.freeze(["maxCostMicros"] as const);
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/;
const MAX_MICROS = 99999999999999999999n;

function invalid(): never {
  throw createUsageDomainError();
}

function corrupt(): never {
  throw createUsageDomainError("STORAGE_CORRUPT");
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(
  input: unknown,
  fail: () => never,
): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return fail();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return fail();
      }
      values.set(key, descriptor.value);
    }
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return fail();
    }
    return values;
  } catch {
    return fail();
  }
}

function encodeDecimal(value: unknown): string {
  if (typeof value !== "bigint") return invalid();
  if (value < 0n || value > MAX_MICROS) return invalid();
  const text = value.toString();
  if (!CANONICAL_DECIMAL.test(text) || BigInt(text).toString() !== text) return invalid();
  return text;
}

function decodeDecimal(value: unknown): bigint {
  if (typeof value !== "string" || !CANONICAL_DECIMAL.test(value)) return corrupt();
  const parsed = BigInt(value);
  if (parsed.toString() !== value || parsed < 0n || parsed > MAX_MICROS) return corrupt();
  return parsed;
}

export function encodeUsageBudgetLimitStoredRecordV1(
  limit: unknown,
): UsageBudgetLimitStoredRecordV1 {
  const values = readClosedObject(limit, invalid);
  const maxCostMicros = values.get("maxCostMicros");
  if (maxCostMicros === null) {
    return Object.freeze({ maxCostMicros: null });
  }
  return Object.freeze({ maxCostMicros: encodeDecimal(maxCostMicros) });
}

export function decodeUsageBudgetLimitStoredRecordV1(
  stored: unknown,
): UsageBudgetLimitLiveV1 {
  const values = readClosedObject(stored, corrupt);
  const maxCostMicros = values.get("maxCostMicros");
  if (maxCostMicros === null) {
    return Object.freeze({ maxCostMicros: null });
  }
  return Object.freeze({ maxCostMicros: decodeDecimal(maxCostMicros) });
}
