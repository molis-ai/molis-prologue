import {
  decodeUsageBudgetLimitStoredRecordV1,
  encodeUsageBudgetLimitStoredRecordV1,
} from "./usage-budget-codec.js";
import { createUsageDomainError } from "../../../core/domain/usage.js";

export type UsageBudgetAccountingLiveV1 = Readonly<{
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly costMicros: bigint;
  readonly tokenUnknownCount: number;
  readonly costUnknownCount: number;
  readonly settledReceiptCount: number;
  readonly activeReservationCount: number;
  readonly accountingDigest: `sha256:${string}`;
}>;

export type UsageBudgetAccountingStoredV1 = Readonly<{
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly costMicros: string;
  readonly tokenUnknownCount: number;
  readonly costUnknownCount: number;
  readonly settledReceiptCount: number;
  readonly activeReservationCount: number;
  readonly accountingDigest: `sha256:${string}`;
}>;

const ROOT_KEYS = Object.freeze([
  "inputTokens",
  "outputTokens",
  "totalTokens",
  "costMicros",
  "tokenUnknownCount",
  "costUnknownCount",
  "settledReceiptCount",
  "activeReservationCount",
  "accountingDigest",
] as const);

const COUNT_KEYS = Object.freeze([
  "inputTokens",
  "outputTokens",
  "totalTokens",
  "tokenUnknownCount",
  "costUnknownCount",
  "settledReceiptCount",
  "activeReservationCount",
] as const);

const MAX_COUNT = 9007199254740991;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

type CountKey = (typeof COUNT_KEYS)[number];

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

function readClosed(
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
      if (descriptor.value === undefined) return fail();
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

function isCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_COUNT
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readCounts(
  values: ReadonlyMap<string, unknown>,
  fail: () => never,
): Pick<UsageBudgetAccountingLiveV1, CountKey> {
  const counts: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    tokenUnknownCount?: number;
    costUnknownCount?: number;
    settledReceiptCount?: number;
    activeReservationCount?: number;
  } = {};
  for (const key of COUNT_KEYS) {
    const value = values.get(key);
    if (!isCount(value)) return fail();
    counts[key] = value;
  }
  return counts as Pick<UsageBudgetAccountingLiveV1, CountKey>;
}

export function encodeUsageBudgetAccountingStoredV1(
  input: unknown,
): UsageBudgetAccountingStoredV1 {
  const values = readClosed(input, invalid);
  const counts = readCounts(values, invalid);
  const digest = values.get("accountingDigest");
  if (!isDigest(digest)) return invalid();
  const encoded = encodeUsageBudgetLimitStoredRecordV1({
    maxCostMicros: values.get("costMicros"),
  });
  if (encoded.maxCostMicros === null) return invalid();
  return Object.freeze({
    ...counts,
    costMicros: encoded.maxCostMicros,
    accountingDigest: digest,
  });
}

export function decodeUsageBudgetAccountingStoredV1(
  stored: unknown,
): UsageBudgetAccountingLiveV1 {
  const values = readClosed(stored, corrupt);
  const counts = readCounts(values, corrupt);
  const digest = values.get("accountingDigest");
  if (!isDigest(digest)) return corrupt();
  const decoded = decodeUsageBudgetLimitStoredRecordV1({
    maxCostMicros: values.get("costMicros"),
  });
  if (decoded.maxCostMicros === null) return corrupt();
  return Object.freeze({
    ...counts,
    costMicros: decoded.maxCostMicros,
    accountingDigest: digest,
  });
}
