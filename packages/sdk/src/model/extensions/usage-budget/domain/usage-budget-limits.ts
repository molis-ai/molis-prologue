import {
  decodeUsageBudgetLimitStoredRecordV1,
  encodeUsageBudgetLimitStoredRecordV1,
} from "./usage-budget-codec.js";
import { createUsageDomainError } from "../../../core/domain/usage.js";

export type UsageBudgetLimitsLiveV1 = Readonly<{
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: bigint;
}>;

export type UsageBudgetLimitsStoredV1 = Readonly<{
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: string;
}>;

const LIMIT_KEYS = Object.freeze([
  "maxInputTokens",
  "maxOutputTokens",
  "maxTotalTokens",
  "maxCostMicros",
] as const);

const MAX_TOKEN = 9007199254740991;
const MIN_COST = 1n;
const MAX_MICROS = 99999999999999999999n;

type LimitKey = (typeof LIMIT_KEYS)[number];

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

function readOptionalLimits(
  input: unknown,
  fail: () => never,
): ReadonlyMap<LimitKey, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set<string>(LIMIT_KEYS);
    const values = new Map<LimitKey, unknown>();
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
      if (descriptor.value === undefined) return fail();
      values.set(key as LimitKey, descriptor.value);
    }
    if (values.size === 0) return fail();
    return values;
  } catch {
    return fail();
  }
}

function isToken(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_TOKEN
  );
}

function isConfigCost(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= MIN_COST && value <= MAX_MICROS;
}

function assembleLive(
  fields: {
    readonly maxInputTokens?: number;
    readonly maxOutputTokens?: number;
    readonly maxTotalTokens?: number;
    readonly maxCostMicros?: bigint;
  },
  fail: () => never,
): UsageBudgetLimitsLiveV1 {
  const inputTokens = fields.maxInputTokens;
  const outputTokens = fields.maxOutputTokens;
  const totalTokens = fields.maxTotalTokens;
  if (
    inputTokens !== undefined &&
    outputTokens !== undefined &&
    inputTokens > MAX_TOKEN - outputTokens
  ) {
    return fail();
  }
  if (totalTokens !== undefined && inputTokens !== undefined && totalTokens < inputTokens) {
    return fail();
  }
  if (totalTokens !== undefined && outputTokens !== undefined && totalTokens < outputTokens) {
    return fail();
  }
  const live: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    maxTotalTokens?: number;
    maxCostMicros?: bigint;
  } = {};
  if (inputTokens !== undefined) live.maxInputTokens = inputTokens;
  if (outputTokens !== undefined) live.maxOutputTokens = outputTokens;
  if (totalTokens !== undefined) live.maxTotalTokens = totalTokens;
  if (fields.maxCostMicros !== undefined) live.maxCostMicros = fields.maxCostMicros;
  return Object.freeze(live);
}

function readLiveFields(
  input: unknown,
  fail: () => never,
): {
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: bigint;
} {
  const values = readOptionalLimits(input, fail);
  const fields: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    maxTotalTokens?: number;
    maxCostMicros?: bigint;
  } = {};
  const inputTokens = values.get("maxInputTokens");
  if (inputTokens !== undefined) {
    if (!isToken(inputTokens)) return fail();
    fields.maxInputTokens = inputTokens;
  }
  const outputTokens = values.get("maxOutputTokens");
  if (outputTokens !== undefined) {
    if (!isToken(outputTokens)) return fail();
    fields.maxOutputTokens = outputTokens;
  }
  const totalTokens = values.get("maxTotalTokens");
  if (totalTokens !== undefined) {
    if (!isToken(totalTokens)) return fail();
    fields.maxTotalTokens = totalTokens;
  }
  const cost = values.get("maxCostMicros");
  if (cost !== undefined) {
    if (!isConfigCost(cost)) return fail();
    fields.maxCostMicros = cost;
  }
  return fields;
}

export function validateUsageBudgetLimitsV1(input: unknown): UsageBudgetLimitsLiveV1 {
  return assembleLive(readLiveFields(input, invalid), invalid);
}

export function encodeUsageBudgetLimitsStoredV1(input: unknown): UsageBudgetLimitsStoredV1 {
  const live = validateUsageBudgetLimitsV1(input);
  const stored: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    maxTotalTokens?: number;
    maxCostMicros?: string;
  } = {};
  if (live.maxInputTokens !== undefined) stored.maxInputTokens = live.maxInputTokens;
  if (live.maxOutputTokens !== undefined) stored.maxOutputTokens = live.maxOutputTokens;
  if (live.maxTotalTokens !== undefined) stored.maxTotalTokens = live.maxTotalTokens;
  if (live.maxCostMicros !== undefined) {
    const encoded = encodeUsageBudgetLimitStoredRecordV1({
      maxCostMicros: live.maxCostMicros,
    });
    if (encoded.maxCostMicros === null) return invalid();
    stored.maxCostMicros = encoded.maxCostMicros;
  }
  return Object.freeze(stored);
}

export function decodeUsageBudgetLimitsStoredV1(stored: unknown): UsageBudgetLimitsLiveV1 {
  const values = readOptionalLimits(stored, corrupt);
  const fields: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    maxTotalTokens?: number;
    maxCostMicros?: bigint;
  } = {};
  const inputTokens = values.get("maxInputTokens");
  if (inputTokens !== undefined) {
    if (!isToken(inputTokens)) return corrupt();
    fields.maxInputTokens = inputTokens;
  }
  const outputTokens = values.get("maxOutputTokens");
  if (outputTokens !== undefined) {
    if (!isToken(outputTokens)) return corrupt();
    fields.maxOutputTokens = outputTokens;
  }
  const totalTokens = values.get("maxTotalTokens");
  if (totalTokens !== undefined) {
    if (!isToken(totalTokens)) return corrupt();
    fields.maxTotalTokens = totalTokens;
  }
  const cost = values.get("maxCostMicros");
  if (cost !== undefined) {
    const decoded = decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: cost });
    if (decoded.maxCostMicros === null || decoded.maxCostMicros < MIN_COST) return corrupt();
    fields.maxCostMicros = decoded.maxCostMicros;
  }
  return assembleLive(fields, corrupt);
}
