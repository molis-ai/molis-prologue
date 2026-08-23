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

export interface UsageReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resolutionRef: ExactRef<"model-resolution-receipt">;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly tokenUsage: TokenUsageObservationV1;
  readonly cost: UsageCostV1;
  readonly recordedAtMs: number;
  readonly clockFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type UsageDomainErrorCode = "MODEL_INPUT_INVALID" | "STORAGE_CORRUPT";
export type UsageDomainErrorRetry = "never";
export type UsageDomainErrorRecovery = "fix_input" | "manual_storage_repair";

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
const RECEIPT_ROOT_REQUIRED = Object.freeze([
  "schemaVersion",
  "tokenUsage",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolution",
  "recordedAtMs",
  "clockFingerprint",
] as const);
const RECEIPT_ROOT_OPTIONAL = Object.freeze(["pricing"] as const);
const RESOLUTION_KEYS = Object.freeze([
  "ref",
  "digest",
  "modelRef",
  "modelFingerprint",
  "providerId",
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
  const resolved: UsageDomainErrorCode =
    code === "STORAGE_CORRUPT" ? "STORAGE_CORRUPT" : "MODEL_INPUT_INVALID";
  const recovery: UsageDomainErrorRecovery =
    resolved === "STORAGE_CORRUPT" ? "manual_storage_repair" : "fix_input";
  const error = new Error(resolved) as UsageDomainError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: resolved, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: resolved, writable: false },
    retry: { configurable: false, enumerable: true, value: "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createUsageDomainError();
}

function corrupt(): never {
  throw createUsageDomainError("STORAGE_CORRUPT");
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

function copyResolution(input: unknown): Readonly<{
  readonly ref: ExactRef<"model-resolution-receipt">;
  readonly digest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
}> {
  const values = readClosedObject(input, RESOLUTION_KEYS, RESOLUTION_KEYS);
  const digest = values.get("digest");
  const modelFingerprint = values.get("modelFingerprint");
  const providerId = values.get("providerId");
  if (!isDigest(digest) || !isDigest(modelFingerprint) || !isProviderId(providerId)) {
    return invalid();
  }
  return Object.freeze({
    ref: copyExactRef(values.get("ref"), "model-resolution-receipt"),
    digest,
    modelRef: copyExactRef(values.get("modelRef"), "model"),
    modelFingerprint,
    providerId,
  });
}

function tokenObservationDigest(tokenUsage: TokenUsageObservationV1): `sha256:${string}` {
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

export function prepareUsageReceiptV1(input: unknown): UsageReceiptV1 {
  const root = readClosedObject(
    input,
    [...RECEIPT_ROOT_REQUIRED, ...RECEIPT_ROOT_OPTIONAL],
    RECEIPT_ROOT_REQUIRED,
  );
  if (root.get("schemaVersion") !== 1) return invalid();
  const terminalFingerprint = root.get("terminalFingerprint");
  const clockFingerprint = root.get("clockFingerprint");
  const recordedAtMs = root.get("recordedAtMs");
  if (!isDigest(terminalFingerprint) || !isDigest(clockFingerprint)) return invalid();
  if (!isClosedInteger(recordedAtMs, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  const operationRef = copyExactRef(root.get("operationRef"), "operation");
  const attemptRef = copyExactRef(root.get("attemptRef"), "attempt");
  const resolution = copyResolution(root.get("resolution"));
  const tokenUsage = copyObservation(root.get("tokenUsage"));
  const pricing = root.has("pricing") ? root.get("pricing") : undefined;
  const cost = prepareUsageCostV1(
    pricing === undefined ? { tokenUsage } : { tokenUsage, pricing },
  );
  const identityHex = sha256Hex(concat([
    utf8("prologue-model-usage-identity-v1\0"),
    frame(exactRefBytes(operationRef, "operation")),
    frame(exactRefBytes(attemptRef, "attempt")),
  ]));
  const ref = Object.freeze({
    kind: "usage-receipt" as const,
    id: `usage-receipt:${identityHex}`,
    revision: 1,
  });
  const observationDigest = tokenObservationDigest(tokenUsage);
  const receiptDigest = sha256Digest(concat([
    utf8("prologue-model-usage-receipt-v1\0"),
    frame(exactRefBytes(ref, "usage-receipt")),
    frame(exactRefBytes(operationRef, "operation")),
    frame(exactRefBytes(attemptRef, "attempt")),
    frame(utf8(terminalFingerprint)),
    frame(exactRefBytes(resolution.ref, "model-resolution-receipt")),
    frame(utf8(resolution.digest)),
    frame(exactRefBytes(resolution.modelRef, "model")),
    frame(utf8(resolution.modelFingerprint)),
    frame(utf8(resolution.providerId)),
    frame(utf8(observationDigest)),
    frame(canonicalCostBytes(cost)),
    frame(utf8(canonicalDecimal(recordedAtMs))),
    frame(utf8(clockFingerprint)),
  ]));
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    operationRef,
    attemptRef,
    terminalFingerprint,
    resolutionRef: resolution.ref,
    resolutionReceiptDigest: resolution.digest,
    modelRef: resolution.modelRef,
    modelFingerprint: resolution.modelFingerprint,
    providerId: resolution.providerId,
    tokenUsage,
    cost,
    recordedAtMs,
    clockFingerprint,
    receiptDigest,
  });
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
