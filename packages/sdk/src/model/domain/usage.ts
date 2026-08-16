import { sha256Digest } from "../../kernel/sha256.js";

export type TokenUsageUnknownReason =
  | "provider_missing"
  | "provider_partial"
  | "tokenizer_unavailable"
  | "tokenizer_drift"
  | "counter_overflow"
  | "attempt_unknown";

export type TokenUsageObservationV1 = Readonly<
  | {
      readonly schemaVersion: 1;
      readonly provenance: "reported";
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly observationDigest: `sha256:${string}`;
    }
  | {
      readonly schemaVersion: 1;
      readonly provenance: "estimated";
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly estimateRuleVersion: string;
      readonly estimatorFingerprint: `sha256:${string}`;
      readonly observationDigest: `sha256:${string}`;
    }
  | {
      readonly schemaVersion: 1;
      readonly provenance: "unknown";
      readonly inputTokens: null;
      readonly outputTokens: null;
      readonly reasonCode: TokenUsageUnknownReason;
      readonly observationDigest: `sha256:${string}`;
    }
>;

export type UsageCostUnknownReason =
  | "usage_unknown"
  | "price_unavailable"
  | "price_mismatch"
  | "arithmetic_overflow";

export type UsageCostV1 = Readonly<
  | {
      readonly status: "estimated";
      readonly currency: "USD";
      readonly amountMicros: bigint;
      readonly priceVersion: string;
      readonly pricingSnapshotDigest: `sha256:${string}`;
      readonly calculationRuleVersion: "usage-cost-usd-micros-half-up-v1";
    }
  | {
      readonly status: "unknown";
      readonly amountMicros: null;
      readonly reasonCode: UsageCostUnknownReason;
    }
>;

export interface FrozenUsagePricingV1 {
  readonly currency: "USD";
  readonly inputUsdMicrosPerMillion: number;
  readonly outputUsdMicrosPerMillion: number;
  readonly priceVersion: string;
  readonly pricingSnapshotDigest: `sha256:${string}`;
}

export type UsageDomainErrorCode = "MODEL_INPUT_INVALID";
export type UsageDomainErrorRetry = "never";
export type UsageDomainErrorRecovery = "fix_input";

export interface UsageDomainError extends Error {
  readonly name: "ModelDomainError";
  readonly code: UsageDomainErrorCode;
  readonly retry: UsageDomainErrorRetry;
  readonly recovery: UsageDomainErrorRecovery;
}

const TEXT_ENCODER = new TextEncoder();
const ROOT_REQUIRED = Object.freeze(["tokenUsage"] as const);
const ROOT_OPTIONAL = Object.freeze(["pricing"] as const);
const PRICING_KEYS = Object.freeze([
  "currency",
  "inputUsdMicrosPerMillion",
  "outputUsdMicrosPerMillion",
  "priceVersion",
  "pricingSnapshotDigest",
] as const);
const REPORTED_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
  "observationDigest",
] as const);
const ESTIMATED_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
  "estimateRuleVersion",
  "estimatorFingerprint",
  "observationDigest",
] as const);
const UNKNOWN_OBS_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
  "reasonCode",
  "observationDigest",
] as const);
const UNKNOWN_REASONS = Object.freeze([
  "provider_missing",
  "provider_partial",
  "tokenizer_unavailable",
  "tokenizer_drift",
  "counter_overflow",
  "attempt_unknown",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const PRICE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const MAX_MICROS = 99_999_999_999_999_999_999n;
const HALF_UP = 500_000n;
const MILLION = 1_000_000n;

type ClosedValues = ReadonlyMap<string, unknown>;

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  output[0] = (value.byteLength >>> 24) & 0xff;
  output[1] = (value.byteLength >>> 16) & 0xff;
  output[2] = (value.byteLength >>> 8) & 0xff;
  output[3] = value.byteLength & 0xff;
  output.set(value, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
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
  allowed: readonly string[],
  required: readonly string[],
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return invalid();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return invalid();
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return invalid();
    }
    return values;
  } catch {
    return invalid();
  }
}

function isClosedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isPriceVersion(value: unknown): value is string {
  return typeof value === "string" && PRICE_VERSION_PATTERN.test(value);
}

export function createUsageDomainError(): UsageDomainError {
  const error = new Error("MODEL_INPUT_INVALID") as UsageDomainError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: "MODEL_INPUT_INVALID", writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: "MODEL_INPUT_INVALID", writable: false },
    retry: { configurable: false, enumerable: true, value: "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createUsageDomainError();
}

function copyObservation(input: unknown): TokenUsageObservationV1 {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const provenanceDescriptor = Reflect.getOwnPropertyDescriptor(input, "provenance");
    if (
      provenanceDescriptor === undefined ||
      !isDataDescriptor(provenanceDescriptor) ||
      provenanceDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const provenance = provenanceDescriptor.value;
    if (provenance === "reported") {
      const values = readClosedObject(input, REPORTED_KEYS, REPORTED_KEYS);
      if (values.get("schemaVersion") !== 1) return invalid();
      const inputTokens = values.get("inputTokens");
      const outputTokens = values.get("outputTokens");
      const observationDigest = values.get("observationDigest");
      if (!isClosedInteger(inputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isClosedInteger(outputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isDigest(observationDigest)) return invalid();
      return Object.freeze({
        schemaVersion: 1 as const,
        provenance: "reported" as const,
        inputTokens,
        outputTokens,
        observationDigest,
      });
    }
    if (provenance === "estimated") {
      const values = readClosedObject(input, ESTIMATED_KEYS, ESTIMATED_KEYS);
      if (values.get("schemaVersion") !== 1) return invalid();
      const inputTokens = values.get("inputTokens");
      const outputTokens = values.get("outputTokens");
      const estimateRuleVersion = values.get("estimateRuleVersion");
      const estimatorFingerprint = values.get("estimatorFingerprint");
      const observationDigest = values.get("observationDigest");
      if (!isClosedInteger(inputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isClosedInteger(outputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isPriceVersion(estimateRuleVersion)) return invalid();
      if (!isDigest(estimatorFingerprint) || !isDigest(observationDigest)) return invalid();
      return Object.freeze({
        schemaVersion: 1 as const,
        provenance: "estimated" as const,
        inputTokens,
        outputTokens,
        estimateRuleVersion,
        estimatorFingerprint,
        observationDigest,
      });
    }
    if (provenance === "unknown") {
      const values = readClosedObject(input, UNKNOWN_OBS_KEYS, UNKNOWN_OBS_KEYS);
      if (values.get("schemaVersion") !== 1) return invalid();
      if (values.get("inputTokens") !== null || values.get("outputTokens") !== null) return invalid();
      const reasonCode = values.get("reasonCode");
      const observationDigest = values.get("observationDigest");
      if (typeof reasonCode !== "string" || !(UNKNOWN_REASONS as readonly string[]).includes(reasonCode)) {
        return invalid();
      }
      if (!isDigest(observationDigest)) return invalid();
      return Object.freeze({
        schemaVersion: 1 as const,
        provenance: "unknown" as const,
        inputTokens: null,
        outputTokens: null,
        reasonCode: reasonCode as TokenUsageUnknownReason,
        observationDigest,
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}

function copyPricing(input: unknown): FrozenUsagePricingV1 {
  const values = readClosedObject(input, PRICING_KEYS, PRICING_KEYS);
  if (values.get("currency") !== "USD") return invalid();
  const inputRate = values.get("inputUsdMicrosPerMillion");
  const outputRate = values.get("outputUsdMicrosPerMillion");
  const priceVersion = values.get("priceVersion");
  const digest = values.get("pricingSnapshotDigest");
  if (!isClosedInteger(inputRate, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isClosedInteger(outputRate, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isPriceVersion(priceVersion) || !isDigest(digest)) return invalid();
  return Object.freeze({
    currency: "USD" as const,
    inputUsdMicrosPerMillion: inputRate,
    outputUsdMicrosPerMillion: outputRate,
    priceVersion,
    pricingSnapshotDigest: digest,
  });
}

function computeUsagePricingSnapshotDigestV1(pricing: {
  readonly currency: "USD";
  readonly inputUsdMicrosPerMillion: number;
  readonly outputUsdMicrosPerMillion: number;
  readonly priceVersion: string;
}): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-usage-pricing-v1\0"),
    frame(utf8(pricing.currency)),
    frame(utf8(String(pricing.inputUsdMicrosPerMillion))),
    frame(utf8(String(pricing.outputUsdMicrosPerMillion))),
    frame(utf8(pricing.priceVersion)),
  ]));
}

function unknownCost(reasonCode: UsageCostUnknownReason): UsageCostV1 {
  return Object.freeze({
    status: "unknown" as const,
    amountMicros: null,
    reasonCode,
  });
}

function estimateCost(pricing: FrozenUsagePricingV1, inputTokens: number, outputTokens: number): UsageCostV1 {
  const expected = computeUsagePricingSnapshotDigestV1(pricing);
  if (expected !== pricing.pricingSnapshotDigest) return unknownCost("price_mismatch");
  const weighted =
    BigInt(inputTokens) * BigInt(pricing.inputUsdMicrosPerMillion) +
    BigInt(outputTokens) * BigInt(pricing.outputUsdMicrosPerMillion);
  const amountMicros = (weighted + HALF_UP) / MILLION;
  if (amountMicros < 0n || amountMicros > MAX_MICROS) return unknownCost("arithmetic_overflow");
  return Object.freeze({
    status: "estimated" as const,
    currency: "USD" as const,
    amountMicros,
    priceVersion: pricing.priceVersion,
    pricingSnapshotDigest: pricing.pricingSnapshotDigest,
    calculationRuleVersion: "usage-cost-usd-micros-half-up-v1" as const,
  });
}

export function prepareUsageCostV1(input: unknown): UsageCostV1 {
  const root = readClosedObject(input, [...ROOT_REQUIRED, ...ROOT_OPTIONAL], ROOT_REQUIRED);
  const tokenUsage = copyObservation(root.get("tokenUsage"));
  const pricing = root.has("pricing") ? copyPricing(root.get("pricing")) : undefined;
  if (tokenUsage.provenance === "unknown") return unknownCost("usage_unknown");
  if (pricing === undefined) return unknownCost("price_unavailable");
  return estimateCost(pricing, tokenUsage.inputTokens, tokenUsage.outputTokens);
}
