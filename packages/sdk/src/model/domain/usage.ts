import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../kernel/sha256.js";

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

export type UsageCostStoredRecordV1 = Readonly<
  | {
      readonly status: "estimated";
      readonly currency: "USD";
      readonly amountMicros: string;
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

export interface UsageReceiptResolutionBindingV2 {
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
}

export interface UsageReceiptV2 {
  readonly schemaVersion: 2;
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly tokenUsage: TokenUsageObservationV1;
  readonly pricing?: FrozenUsagePricingV1;
  readonly cost: UsageCostV1;
  readonly recordedAtMs: number;
  readonly recordedMonotonicMs: number;
  readonly clockFingerprint: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface UsageTerminalSourceIdentityV1 {
  readonly schemaVersion: 1;
  readonly sourceDigest: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export type UsageDomainErrorCode =
  | "MODEL_INPUT_INVALID"
  | "STORAGE_CORRUPT"
  | "IDEMPOTENCY_CONFLICT"
  | "USAGE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";
export type UsageDomainErrorRetry = "never" | "same_operation";
export type UsageDomainErrorRecovery =
  | "fix_input"
  | "manual_storage_repair"
  | "reconcile";

export interface UsageDomainError extends Error {
  readonly name: "ModelDomainError";
  readonly code: UsageDomainErrorCode;
  readonly retry: UsageDomainErrorRetry;
  readonly recovery: UsageDomainErrorRecovery;
}

const TEXT_ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);
const ROOT_REQUIRED = Object.freeze(["tokenUsage"] as const);
const ROOT_OPTIONAL = Object.freeze(["pricing"] as const);
const RECEIPT_PREPARE_REQUIRED = Object.freeze([
  "schemaVersion",
  "tokenUsage",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolution",
  "recordedAtMs",
  "recordedMonotonicMs",
  "clockFingerprint",
] as const);
const RECEIPT_PREPARE_OPTIONAL = Object.freeze(["pricing"] as const);
const RESOLUTION_KEYS = Object.freeze([
  "resolutionReceiptDigest",
  "frozenBundleRef",
  "frozenBundleReceiptDigest",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "adapterRef",
  "adapterDescriptorDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
const CREATE_REPORTED_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
] as const);
const CREATE_ESTIMATED_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
  "estimateRuleVersion",
  "estimatorFingerprint",
] as const);
const CREATE_UNKNOWN_KEYS = Object.freeze([
  "schemaVersion",
  "provenance",
  "inputTokens",
  "outputTokens",
  "reasonCode",
] as const);
const PREPARE_PRICING_KEYS = Object.freeze([
  "schemaVersion",
  "currency",
  "inputUsdMicrosPerMillion",
  "outputUsdMicrosPerMillion",
  "priceVersion",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolutionReceiptDigest",
  "frozenBundleRef",
  "frozenBundleReceiptDigest",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "adapterRef",
  "adapterDescriptorDigest",
  "tokenUsage",
  "pricing",
  "cost",
  "recordedAtMs",
  "recordedMonotonicMs",
  "clockFingerprint",
  "receiptDigest",
] as const);
const RECEIPT_REQUIRED_KEYS = Object.freeze(
  RECEIPT_KEYS.filter((key) => key !== "pricing"),
);
const RECEIPT_REF_INPUT_KEYS = Object.freeze(["schemaVersion", "operationRef", "attemptRef"] as const);
const SOURCE_IDENTITY_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolutionReceiptDigest",
  "frozenBundleRef",
  "frozenBundleReceiptDigest",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "adapterRef",
  "adapterDescriptorDigest",
  "observationDigest",
  "pricing",
] as const);
const SOURCE_IDENTITY_REQUIRED_KEYS = Object.freeze(
  SOURCE_IDENTITY_KEYS.filter((key) => key !== "pricing"),
);
const UNKNOWN_REASONS = Object.freeze([
  "provider_missing",
  "provider_partial",
  "tokenizer_unavailable",
  "tokenizer_drift",
  "counter_overflow",
  "attempt_unknown",
] as const);
const COST_ESTIMATED_KEYS = Object.freeze([
  "status",
  "currency",
  "amountMicros",
  "priceVersion",
  "pricingSnapshotDigest",
  "calculationRuleVersion",
] as const);
const COST_UNKNOWN_KEYS = Object.freeze(["status", "amountMicros", "reasonCode"] as const);
const COST_UNKNOWN_REASONS = Object.freeze([
  "usage_unknown",
  "price_unavailable",
  "price_mismatch",
  "arithmetic_overflow",
] as const);
const COST_RULE_VERSION = "usage-cost-usd-micros-half-up-v1" as const;
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const PRICE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const PROVIDER_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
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
  fail: () => never = invalid,
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set(allowed);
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
    for (const key of required) {
      if (!values.has(key)) return fail();
    }
    return values;
  } catch {
    return fail();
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

export function createUsageDomainError(code: UsageDomainErrorCode = "MODEL_INPUT_INVALID"): UsageDomainError {
  const resolved: UsageDomainErrorCode = [
    "MODEL_INPUT_INVALID",
    "STORAGE_CORRUPT",
    "IDEMPOTENCY_CONFLICT",
    "USAGE_UNAVAILABLE",
    "RECONCILIATION_REQUIRED",
  ].includes(code) ? code : "MODEL_INPUT_INVALID";
  const policy: Readonly<Record<UsageDomainErrorCode, Readonly<{
    retry: UsageDomainErrorRetry;
    recovery: UsageDomainErrorRecovery;
  }>>> = Object.freeze({
    MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
    STORAGE_CORRUPT: Object.freeze({ retry: "never", recovery: "manual_storage_repair" }),
    IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
    USAGE_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
    RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
  });
  const error = new Error(resolved) as UsageDomainError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: resolved, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: resolved, writable: false },
    retry: { configurable: false, enumerable: true, value: policy[resolved].retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: policy[resolved].recovery, writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createUsageDomainError();
}

function corrupt(): never {
  throw createUsageDomainError("STORAGE_CORRUPT");
}

function readObservationProvenance(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const descriptor = Reflect.getOwnPropertyDescriptor(input, "provenance");
    if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
      return invalid();
    }
    return descriptor.value;
  } catch {
    return invalid();
  }
}

export function createTokenUsageObservationV1(input: unknown): TokenUsageObservationV1 {
  const provenance = readObservationProvenance(input);
  if (provenance === "reported") {
    const values = readClosedObject(input, CREATE_REPORTED_KEYS, CREATE_REPORTED_KEYS);
    const inputTokens = values.get("inputTokens");
    const outputTokens = values.get("outputTokens");
    if (values.get("schemaVersion") !== 1) return invalid();
    if (!isClosedInteger(inputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
    if (!isClosedInteger(outputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
    const source = Object.freeze({
      schemaVersion: 1 as const,
      provenance: "reported" as const,
      inputTokens,
      outputTokens,
    });
    return Object.freeze({ ...source, observationDigest: tokenObservationDigest(source) });
  }
  if (provenance === "estimated") {
    const values = readClosedObject(input, CREATE_ESTIMATED_KEYS, CREATE_ESTIMATED_KEYS);
    const inputTokens = values.get("inputTokens");
    const outputTokens = values.get("outputTokens");
    const estimateRuleVersion = values.get("estimateRuleVersion");
    const estimatorFingerprint = values.get("estimatorFingerprint");
    if (values.get("schemaVersion") !== 1) return invalid();
    if (!isClosedInteger(inputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
    if (!isClosedInteger(outputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
    if (!isPriceVersion(estimateRuleVersion) || !isDigest(estimatorFingerprint)) return invalid();
    const source = Object.freeze({
      schemaVersion: 1 as const,
      provenance: "estimated" as const,
      inputTokens,
      outputTokens,
      estimateRuleVersion,
      estimatorFingerprint,
    });
    return Object.freeze({ ...source, observationDigest: tokenObservationDigest(source) });
  }
  if (provenance === "unknown") {
    const values = readClosedObject(input, CREATE_UNKNOWN_KEYS, CREATE_UNKNOWN_KEYS);
    const reasonCode = values.get("reasonCode");
    if (values.get("schemaVersion") !== 1) return invalid();
    if (values.get("inputTokens") !== null || values.get("outputTokens") !== null) return invalid();
    if (typeof reasonCode !== "string" || !(UNKNOWN_REASONS as readonly string[]).includes(reasonCode)) {
      return invalid();
    }
    const source = Object.freeze({
      schemaVersion: 1 as const,
      provenance: "unknown" as const,
      inputTokens: null,
      outputTokens: null,
      reasonCode: reasonCode as TokenUsageUnknownReason,
    });
    return Object.freeze({ ...source, observationDigest: tokenObservationDigest(source) });
  }
  return invalid();
}

function copyObservation(input: unknown): TokenUsageObservationV1 {
  try {
    const provenance = readObservationProvenance(input);
    if (provenance === "reported") {
      const values = readClosedObject(input, REPORTED_KEYS, REPORTED_KEYS);
      if (values.get("schemaVersion") !== 1) return invalid();
      const inputTokens = values.get("inputTokens");
      const outputTokens = values.get("outputTokens");
      const observationDigest = values.get("observationDigest");
      if (!isClosedInteger(inputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isClosedInteger(outputTokens, 0, Number.MAX_SAFE_INTEGER)) return invalid();
      if (!isDigest(observationDigest)) return invalid();
      const observation = Object.freeze({
        schemaVersion: 1 as const,
        provenance: "reported" as const,
        inputTokens,
        outputTokens,
        observationDigest,
      });
      if (tokenObservationDigest(observation) !== observationDigest) return invalid();
      return observation;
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
      const observation = Object.freeze({
        schemaVersion: 1 as const,
        provenance: "estimated" as const,
        inputTokens,
        outputTokens,
        estimateRuleVersion,
        estimatorFingerprint,
        observationDigest,
      });
      if (tokenObservationDigest(observation) !== observationDigest) return invalid();
      return observation;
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
      const observation = Object.freeze({
        schemaVersion: 1 as const,
        provenance: "unknown" as const,
        inputTokens: null,
        outputTokens: null,
        reasonCode: reasonCode as TokenUsageUnknownReason,
        observationDigest,
      });
      if (tokenObservationDigest(observation) !== observationDigest) return invalid();
      return observation;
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

export function prepareFrozenUsagePricingV1(input: unknown): FrozenUsagePricingV1 {
  const values = readClosedObject(input, PREPARE_PRICING_KEYS, PREPARE_PRICING_KEYS);
  if (values.get("schemaVersion") !== 1 || values.get("currency") !== "USD") return invalid();
  const inputUsdMicrosPerMillion = values.get("inputUsdMicrosPerMillion");
  const outputUsdMicrosPerMillion = values.get("outputUsdMicrosPerMillion");
  const priceVersion = values.get("priceVersion");
  if (!isClosedInteger(inputUsdMicrosPerMillion, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isClosedInteger(outputUsdMicrosPerMillion, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isPriceVersion(priceVersion)) return invalid();
  const facts = Object.freeze({
    currency: "USD" as const,
    inputUsdMicrosPerMillion,
    outputUsdMicrosPerMillion,
    priceVersion,
  });
  return Object.freeze({
    ...facts,
    pricingSnapshotDigest: computeUsagePricingSnapshotDigestV1(facts),
  });
}

function copyValidatedPricing(input: unknown): FrozenUsagePricingV1 {
  const pricing = copyPricing(input);
  if (computeUsagePricingSnapshotDigestV1(pricing) !== pricing.pricingSnapshotDigest) return invalid();
  return pricing;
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

function isProviderId(value: unknown): value is string {
  if (typeof value !== "string" || !PROVIDER_ID_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 128;
}

function canonicalDecimal(value: number | bigint): string {
  if (typeof value === "bigint") {
    if (value < 0n || value > MAX_MICROS) return invalid();
    return value.toString();
  }
  if (!isClosedInteger(value, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  return String(value);
}

function exactRefBytes<K extends string>(ref: ExactRef<K>, expectedKind: K): Uint8Array {
  try {
    return canonicalExactRefBytes(ref, expectedKind);
  } catch {
    return invalid();
  }
}

function copyExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> {
  const values = readClosedObject(input, REF_KEYS, REF_KEYS);
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || typeof id !== "string" || typeof revision !== "number") {
    return invalid();
  }
  const ref = Object.freeze({ kind: expectedKind, id, revision });
  exactRefBytes(ref, expectedKind);
  return ref;
}

function copyResolution(input: unknown): UsageReceiptResolutionBindingV2 {
  const values = readClosedObject(input, RESOLUTION_KEYS, RESOLUTION_KEYS);
  const resolutionReceiptDigest = values.get("resolutionReceiptDigest");
  const frozenBundleReceiptDigest = values.get("frozenBundleReceiptDigest");
  const modelFingerprint = values.get("modelFingerprint");
  const providerId = values.get("providerId");
  const adapterDescriptorDigest = values.get("adapterDescriptorDigest");
  if (
    !isDigest(resolutionReceiptDigest) ||
    !isDigest(frozenBundleReceiptDigest) ||
    !isDigest(modelFingerprint) ||
    !isProviderId(providerId) ||
    !isDigest(adapterDescriptorDigest)
  ) {
    return invalid();
  }
  return Object.freeze({
    resolutionReceiptDigest,
    frozenBundleRef: copyExactRef(values.get("frozenBundleRef"), "frozen-resource-bundle"),
    frozenBundleReceiptDigest,
    modelRef: copyExactRef(values.get("modelRef"), "model"),
    modelFingerprint,
    providerId,
    adapterRef: copyExactRef(values.get("adapterRef"), "provider-adapter"),
    adapterDescriptorDigest,
  });
}

type TokenObservationDigestInput =
  | Readonly<{ provenance: "reported"; inputTokens: number; outputTokens: number }>
  | Readonly<{
      provenance: "estimated";
      inputTokens: number;
      outputTokens: number;
      estimateRuleVersion: string;
      estimatorFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      provenance: "unknown";
      inputTokens: null;
      outputTokens: null;
      reasonCode: TokenUsageUnknownReason;
    }>;

function tokenObservationDigest(tokenUsage: TokenObservationDigestInput): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-token-usage-observation-v1\0"),
    frame(utf8(tokenUsage.provenance)),
    frame(tokenUsage.inputTokens === null ? EMPTY : utf8(canonicalDecimal(tokenUsage.inputTokens))),
    frame(tokenUsage.outputTokens === null ? EMPTY : utf8(canonicalDecimal(tokenUsage.outputTokens))),
    frame(tokenUsage.provenance === "estimated" ? utf8(tokenUsage.estimateRuleVersion) : EMPTY),
    frame(tokenUsage.provenance === "estimated" ? utf8(tokenUsage.estimatorFingerprint) : EMPTY),
    frame(tokenUsage.provenance === "unknown" ? utf8(tokenUsage.reasonCode) : EMPTY),
  ]));
}

function canonicalCostBytes(cost: UsageCostV1): Uint8Array {
  return concat([
    frame(utf8(cost.status)),
    frame(cost.status === "estimated" ? utf8("USD") : EMPTY),
    frame(cost.amountMicros === null ? EMPTY : utf8(canonicalDecimal(cost.amountMicros))),
    frame(cost.status === "estimated" ? utf8(cost.priceVersion) : EMPTY),
    frame(cost.status === "estimated" ? utf8(cost.pricingSnapshotDigest) : EMPTY),
    frame(cost.status === "estimated" ? utf8(cost.calculationRuleVersion) : EMPTY),
    frame(cost.status === "unknown" ? utf8(cost.reasonCode) : EMPTY),
  ]);
}

function pricingFrames(pricing: FrozenUsagePricingV1 | undefined): readonly Uint8Array[] {
  return Object.freeze([
    frame(pricing ? utf8(pricing.currency) : EMPTY),
    frame(pricing ? utf8(canonicalDecimal(pricing.inputUsdMicrosPerMillion)) : EMPTY),
    frame(pricing ? utf8(canonicalDecimal(pricing.outputUsdMicrosPerMillion)) : EMPTY),
    frame(pricing ? utf8(pricing.priceVersion) : EMPTY),
    frame(pricing ? utf8(pricing.pricingSnapshotDigest) : EMPTY),
  ]);
}

function makeUsageReceiptRef(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
): ExactRef<"usage-receipt"> {
  const identityHex = sha256Hex(concat([
    utf8("prologue-model-usage-identity-v1\0"),
    frame(exactRefBytes(operationRef, "operation")),
    frame(exactRefBytes(attemptRef, "attempt")),
  ]));
  return Object.freeze({
    kind: "usage-receipt" as const,
    id: `usage-receipt:${identityHex}`,
    revision: 1,
  });
}

export function computeUsageReceiptRefV1(input: unknown): ExactRef<"usage-receipt"> {
  const values = readClosedObject(input, RECEIPT_REF_INPUT_KEYS, RECEIPT_REF_INPUT_KEYS);
  if (values.get("schemaVersion") !== 1) return invalid();
  return makeUsageReceiptRef(
    copyExactRef(values.get("operationRef"), "operation"),
    copyExactRef(values.get("attemptRef"), "attempt"),
  );
}

export function computeUsageTerminalSourceIdentityV1(input: unknown): UsageTerminalSourceIdentityV1 {
  const values = readClosedObject(input, SOURCE_IDENTITY_KEYS, SOURCE_IDENTITY_REQUIRED_KEYS);
  if (values.get("schemaVersion") !== 1) return invalid();
  const sessionRef = copyExactRef(values.get("sessionRef"), "session");
  const operationRef = copyExactRef(values.get("operationRef"), "operation");
  const attemptRef = copyExactRef(values.get("attemptRef"), "attempt");
  const terminalFingerprint = values.get("terminalFingerprint");
  const resolutionReceiptDigest = values.get("resolutionReceiptDigest");
  const frozenBundleReceiptDigest = values.get("frozenBundleReceiptDigest");
  const modelFingerprint = values.get("modelFingerprint");
  const providerId = values.get("providerId");
  const adapterDescriptorDigest = values.get("adapterDescriptorDigest");
  const observationDigest = values.get("observationDigest");
  if (
    !isDigest(terminalFingerprint) ||
    !isDigest(resolutionReceiptDigest) ||
    !isDigest(frozenBundleReceiptDigest) ||
    !isDigest(modelFingerprint) ||
    !isProviderId(providerId) ||
    !isDigest(adapterDescriptorDigest) ||
    !isDigest(observationDigest)
  ) return invalid();
  const frozenBundleRef = copyExactRef(values.get("frozenBundleRef"), "frozen-resource-bundle");
  const modelRef = copyExactRef(values.get("modelRef"), "model");
  const adapterRef = copyExactRef(values.get("adapterRef"), "provider-adapter");
  const pricing = values.has("pricing") ? copyValidatedPricing(values.get("pricing")) : undefined;
  const sourceDigest = sha256Digest(concat([
    utf8("prologue-model-usage-terminal-source-v1\0"),
    frame(exactRefBytes(sessionRef, "session")),
    frame(exactRefBytes(operationRef, "operation")),
    frame(exactRefBytes(attemptRef, "attempt")),
    frame(utf8(terminalFingerprint)),
    frame(utf8(resolutionReceiptDigest)),
    frame(exactRefBytes(frozenBundleRef, "frozen-resource-bundle")),
    frame(utf8(frozenBundleReceiptDigest)),
    frame(exactRefBytes(modelRef, "model")),
    frame(utf8(modelFingerprint)),
    frame(utf8(providerId)),
    frame(exactRefBytes(adapterRef, "provider-adapter")),
    frame(utf8(adapterDescriptorDigest)),
    frame(utf8(observationDigest)),
    ...pricingFrames(pricing),
  ]));
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceDigest,
    idempotencyKey: `usage-terminal:${sourceDigest.slice(7)}`,
  });
}

function isClockFingerprint(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    CLOCK_FINGERPRINT_PATTERN.test(value);
}

function usageReceiptDigest(input: Omit<UsageReceiptV2, "receiptDigest">): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-usage-receipt-v2\0"),
    frame(exactRefBytes(input.ref, "usage-receipt")),
    frame(exactRefBytes(input.operationRef, "operation")),
    frame(exactRefBytes(input.attemptRef, "attempt")),
    frame(utf8(input.terminalFingerprint)),
    frame(utf8(input.resolutionReceiptDigest)),
    frame(exactRefBytes(input.frozenBundleRef, "frozen-resource-bundle")),
    frame(utf8(input.frozenBundleReceiptDigest)),
    frame(exactRefBytes(input.modelRef, "model")),
    frame(utf8(input.modelFingerprint)),
    frame(utf8(input.providerId)),
    frame(exactRefBytes(input.adapterRef, "provider-adapter")),
    frame(utf8(input.adapterDescriptorDigest)),
    frame(utf8(input.tokenUsage.observationDigest)),
    ...pricingFrames(input.pricing),
    frame(canonicalCostBytes(input.cost)),
    frame(utf8(canonicalDecimal(input.recordedAtMs))),
    frame(utf8(canonicalDecimal(input.recordedMonotonicMs))),
    frame(utf8(input.clockFingerprint)),
  ]));
}

function buildReceipt(input: Readonly<{
  tokenUsage: TokenUsageObservationV1;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  terminalFingerprint: `sha256:${string}`;
  resolution: UsageReceiptResolutionBindingV2;
  recordedAtMs: number;
  recordedMonotonicMs: number;
  clockFingerprint: string;
  pricing?: FrozenUsagePricingV1;
}>): UsageReceiptV2 {
  const cost = prepareUsageCostV1(
    input.pricing === undefined
      ? Object.freeze({ tokenUsage: input.tokenUsage })
      : Object.freeze({ tokenUsage: input.tokenUsage, pricing: input.pricing }),
  );
  const base = {
    schemaVersion: 2 as const,
    ref: makeUsageReceiptRef(input.operationRef, input.attemptRef),
    operationRef: input.operationRef,
    attemptRef: input.attemptRef,
    terminalFingerprint: input.terminalFingerprint,
    resolutionReceiptDigest: input.resolution.resolutionReceiptDigest,
    frozenBundleRef: input.resolution.frozenBundleRef,
    frozenBundleReceiptDigest: input.resolution.frozenBundleReceiptDigest,
    modelRef: input.resolution.modelRef,
    modelFingerprint: input.resolution.modelFingerprint,
    providerId: input.resolution.providerId,
    adapterRef: input.resolution.adapterRef,
    adapterDescriptorDigest: input.resolution.adapterDescriptorDigest,
    tokenUsage: input.tokenUsage,
    ...(input.pricing === undefined ? {} : { pricing: input.pricing }),
    cost,
    recordedAtMs: input.recordedAtMs,
    recordedMonotonicMs: input.recordedMonotonicMs,
    clockFingerprint: input.clockFingerprint,
  };
  return Object.freeze({ ...base, receiptDigest: usageReceiptDigest(base) });
}

export function prepareUsageReceiptV2(input: unknown): UsageReceiptV2 {
  const root = readClosedObject(
    input,
    [...RECEIPT_PREPARE_REQUIRED, ...RECEIPT_PREPARE_OPTIONAL],
    RECEIPT_PREPARE_REQUIRED,
  );
  if (root.get("schemaVersion") !== 2) return invalid();
  const terminalFingerprint = root.get("terminalFingerprint");
  const recordedAtMs = root.get("recordedAtMs");
  const recordedMonotonicMs = root.get("recordedMonotonicMs");
  const clockFingerprint = root.get("clockFingerprint");
  if (!isDigest(terminalFingerprint)) return invalid();
  if (!isClosedInteger(recordedAtMs, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isClosedInteger(recordedMonotonicMs, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  if (!isClockFingerprint(clockFingerprint)) return invalid();
  const pricing = root.has("pricing") ? copyValidatedPricing(root.get("pricing")) : undefined;
  return buildReceipt({
    tokenUsage: copyObservation(root.get("tokenUsage")),
    operationRef: copyExactRef(root.get("operationRef"), "operation"),
    attemptRef: copyExactRef(root.get("attemptRef"), "attempt"),
    terminalFingerprint,
    resolution: copyResolution(root.get("resolution")),
    recordedAtMs,
    recordedMonotonicMs,
    clockFingerprint,
    ...(pricing === undefined ? {} : { pricing }),
  });
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function validateUsageReceiptV2(input: unknown): UsageReceiptV2 {
  const values = readClosedObject(input, RECEIPT_KEYS, RECEIPT_REQUIRED_KEYS);
  if (values.get("schemaVersion") !== 2) return invalid();
  const operationRef = copyExactRef(values.get("operationRef"), "operation");
  const attemptRef = copyExactRef(values.get("attemptRef"), "attempt");
  const ref = copyExactRef(values.get("ref"), "usage-receipt");
  const expectedRef = makeUsageReceiptRef(operationRef, attemptRef);
  if (
    ref.kind !== expectedRef.kind ||
    ref.id !== expectedRef.id ||
    ref.revision !== expectedRef.revision
  ) return invalid();
  const terminalFingerprint = values.get("terminalFingerprint");
  const resolutionReceiptDigest = values.get("resolutionReceiptDigest");
  const frozenBundleReceiptDigest = values.get("frozenBundleReceiptDigest");
  const modelFingerprint = values.get("modelFingerprint");
  const providerId = values.get("providerId");
  const adapterDescriptorDigest = values.get("adapterDescriptorDigest");
  const recordedAtMs = values.get("recordedAtMs");
  const recordedMonotonicMs = values.get("recordedMonotonicMs");
  const clockFingerprint = values.get("clockFingerprint");
  const receiptDigest = values.get("receiptDigest");
  if (
    !isDigest(terminalFingerprint) ||
    !isDigest(resolutionReceiptDigest) ||
    !isDigest(frozenBundleReceiptDigest) ||
    !isDigest(modelFingerprint) ||
    !isProviderId(providerId) ||
    !isDigest(adapterDescriptorDigest) ||
    !isClosedInteger(recordedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    !isClosedInteger(recordedMonotonicMs, 0, Number.MAX_SAFE_INTEGER) ||
    !isClockFingerprint(clockFingerprint) ||
    !isDigest(receiptDigest)
  ) return invalid();
  const tokenUsage = copyObservation(values.get("tokenUsage"));
  const pricing = values.has("pricing") ? copyValidatedPricing(values.get("pricing")) : undefined;
  let cost: UsageCostV1;
  try {
    cost = decodeUsageCostStoredRecordV1(encodeUsageCostStoredRecordV1(values.get("cost")));
  } catch {
    return invalid();
  }
  const expectedCost = prepareUsageCostV1(
    pricing === undefined
      ? Object.freeze({ tokenUsage })
      : Object.freeze({ tokenUsage, pricing }),
  );
  if (!bytesEqual(canonicalCostBytes(cost), canonicalCostBytes(expectedCost))) return invalid();
  const resolution = Object.freeze({
    resolutionReceiptDigest,
    frozenBundleRef: copyExactRef(values.get("frozenBundleRef"), "frozen-resource-bundle"),
    frozenBundleReceiptDigest,
    modelRef: copyExactRef(values.get("modelRef"), "model"),
    modelFingerprint,
    providerId,
    adapterRef: copyExactRef(values.get("adapterRef"), "provider-adapter"),
    adapterDescriptorDigest,
  });
  const receipt = buildReceipt({
    tokenUsage,
    operationRef,
    attemptRef,
    terminalFingerprint,
    resolution,
    recordedAtMs,
    recordedMonotonicMs,
    clockFingerprint,
    ...(pricing === undefined ? {} : { pricing }),
  });
  if (receipt.receiptDigest !== receiptDigest) return invalid();
  return receipt;
}

function isCostUnknownReason(value: unknown): value is UsageCostUnknownReason {
  return typeof value === "string" && (COST_UNKNOWN_REASONS as readonly string[]).includes(value);
}

function readCostStatus(input: unknown, fail: () => never): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const statusDescriptor = Reflect.getOwnPropertyDescriptor(input, "status");
    if (
      statusDescriptor === undefined ||
      !isDataDescriptor(statusDescriptor) ||
      statusDescriptor.enumerable !== true
    ) {
      return fail();
    }
    return statusDescriptor.value;
  } catch {
    return fail();
  }
}

function encodeEstimatedDecimal(amountMicros: unknown): string {
  if (typeof amountMicros !== "bigint") return invalid();
  const amountText = canonicalDecimal(amountMicros);
  if (!CANONICAL_DECIMAL.test(amountText)) return invalid();
  return amountText;
}

function decodeEstimatedDecimal(amountMicros: unknown): bigint {
  if (typeof amountMicros !== "string" || !CANONICAL_DECIMAL.test(amountMicros)) return corrupt();
  let amount: bigint;
  try {
    amount = BigInt(amountMicros);
  } catch {
    return corrupt();
  }
  if (amount.toString() !== amountMicros || amount < 0n || amount > MAX_MICROS) return corrupt();
  return amount;
}

export function encodeUsageCostStoredRecordV1(cost: unknown): UsageCostStoredRecordV1 {
  try {
    const status = readCostStatus(cost, invalid);
    if (status === "estimated") {
      const values = readClosedObject(cost, COST_ESTIMATED_KEYS, COST_ESTIMATED_KEYS, invalid);
      if (values.get("status") !== "estimated") return invalid();
      if (values.get("currency") !== "USD") return invalid();
      const priceVersion = values.get("priceVersion");
      const pricingSnapshotDigest = values.get("pricingSnapshotDigest");
      if (!isPriceVersion(priceVersion) || !isDigest(pricingSnapshotDigest)) return invalid();
      if (values.get("calculationRuleVersion") !== COST_RULE_VERSION) return invalid();
      return Object.freeze({
        status: "estimated" as const,
        currency: "USD" as const,
        amountMicros: encodeEstimatedDecimal(values.get("amountMicros")),
        priceVersion,
        pricingSnapshotDigest,
        calculationRuleVersion: COST_RULE_VERSION,
      });
    }
    if (status === "unknown") {
      const values = readClosedObject(cost, COST_UNKNOWN_KEYS, COST_UNKNOWN_KEYS, invalid);
      if (values.get("status") !== "unknown") return invalid();
      if (values.get("amountMicros") !== null) return invalid();
      const reasonCode = values.get("reasonCode");
      if (!isCostUnknownReason(reasonCode)) return invalid();
      return Object.freeze({
        status: "unknown" as const,
        amountMicros: null,
        reasonCode,
      });
    }
    return invalid();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as UsageDomainError).name === "ModelDomainError" &&
      (error as UsageDomainError).code === "MODEL_INPUT_INVALID"
    ) {
      throw error;
    }
    return invalid();
  }
}

export function decodeUsageCostStoredRecordV1(stored: unknown): UsageCostV1 {
  try {
    const status = readCostStatus(stored, corrupt);
    if (status === "estimated") {
      const values = readClosedObject(stored, COST_ESTIMATED_KEYS, COST_ESTIMATED_KEYS, corrupt);
      if (values.get("status") !== "estimated") return corrupt();
      if (values.get("currency") !== "USD") return corrupt();
      const priceVersion = values.get("priceVersion");
      const pricingSnapshotDigest = values.get("pricingSnapshotDigest");
      if (!isPriceVersion(priceVersion) || !isDigest(pricingSnapshotDigest)) return corrupt();
      if (values.get("calculationRuleVersion") !== COST_RULE_VERSION) return corrupt();
      return Object.freeze({
        status: "estimated" as const,
        currency: "USD" as const,
        amountMicros: decodeEstimatedDecimal(values.get("amountMicros")),
        priceVersion,
        pricingSnapshotDigest,
        calculationRuleVersion: COST_RULE_VERSION,
      });
    }
    if (status === "unknown") {
      const values = readClosedObject(stored, COST_UNKNOWN_KEYS, COST_UNKNOWN_KEYS, corrupt);
      if (values.get("status") !== "unknown") return corrupt();
      if (values.get("amountMicros") !== null) return corrupt();
      const reasonCode = values.get("reasonCode");
      if (!isCostUnknownReason(reasonCode)) return corrupt();
      return Object.freeze({
        status: "unknown" as const,
        amountMicros: null,
        reasonCode,
      });
    }
    return corrupt();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as UsageDomainError).name === "ModelDomainError" &&
      (error as UsageDomainError).code === "STORAGE_CORRUPT"
    ) {
      throw error;
    }
    return corrupt();
  }
}
