import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  prepareUsageReceiptV1,
  type FrozenUsagePricingV1,
  type TokenUsageObservationV1,
  type UsageCostV1,
  type UsageReceiptV1,
} from "../../src/model/domain/usage.js";

type Expected = Readonly<{
  status?: "estimated" | "unknown";
  amountMicros?: string | null;
  reasonCode?: string;
  code?: string;
  sameRef?: boolean;
  differentReceiptDigest?: boolean;
  differentRef?: boolean;
  sameRefAs?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  otherInput?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-044";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type ExactRefLike = Readonly<{
  kind: string;
  id: string;
  revision: number;
}>;

type BuiltResolution = Readonly<{
  ref: ExactRefLike;
  digest: `sha256:${string}`;
  modelRef: ExactRefLike;
  modelFingerprint: `sha256:${string}`;
  providerId: string;
  frozenModel?: unknown;
}>;

type BuiltInput = Readonly<{
  schemaVersion: 1;
  tokenUsage: TokenUsageObservationV1;
  operationRef: ExactRefLike;
  attemptRef: ExactRefLike;
  terminalFingerprint: `sha256:${string}`;
  resolution: BuiltResolution;
  recordedAtMs: number;
  clockFingerprint: `sha256:${string}`;
  pricing?: FrozenUsagePricingV1;
  owner?: unknown;
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/usage-receipt-identity-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(new URL("../../src/model/domain/usage.ts", import.meta.url), "utf8");
const ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);
const MAX_MICROS = 99_999_999_999_999_999_999n;
const CASE_IDS = [
  "reported-priced",
  "same-attempt-same-ref",
  "different-attempt",
  "unknown-tokens",
  "price-unavailable",
  "extra-key",
  "resolution-extra",
  "invalid-time",
] as const;
const RECEIPT_KEYS = [
  "schemaVersion",
  "ref",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolutionRef",
  "resolutionReceiptDigest",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "tokenUsage",
  "cost",
  "recordedAtMs",
  "clockFingerprint",
  "receiptDigest",
] as const;

function sha(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function shaDigest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${sha(bytes)}`;
}

function utf8(value: string): Uint8Array {
  return ENCODER.encode(value);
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

function canonicalDecimal(value: number | bigint): string {
  return typeof value === "bigint" ? value.toString() : String(value);
}

function exactRefBytes(ref: ExactRefLike): Uint8Array {
  return utf8(
    "prologue-exact-ref-v1\0" +
      `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`,
  );
}

function pricingDigest(pricing: {
  currency: "USD";
  inputUsdMicrosPerMillion: number;
  outputUsdMicrosPerMillion: number;
  priceVersion: string;
}): `sha256:${string}` {
  return shaDigest(concat([
    utf8("prologue-model-usage-pricing-v1\0"),
    frame(utf8(pricing.currency)),
    frame(utf8(String(pricing.inputUsdMicrosPerMillion))),
    frame(utf8(String(pricing.outputUsdMicrosPerMillion))),
    frame(utf8(pricing.priceVersion)),
  ]));
}

function halfUpMicros(
  inputTokens: number,
  outputTokens: number,
  inputRate: number,
  outputRate: number,
): bigint {
  const weighted =
    BigInt(inputTokens) * BigInt(inputRate) + BigInt(outputTokens) * BigInt(outputRate);
  return (weighted + 500_000n) / 1_000_000n;
}

function asRef(raw: unknown): ExactRefLike {
  const value = raw as ExactRefLike;
  return Object.freeze({ kind: value.kind, id: value.id, revision: value.revision });
}

function completeObservation(raw: Record<string, unknown>): TokenUsageObservationV1 {
  if (raw.provenance === "estimated") {
    const observation = {
      schemaVersion: 1 as const,
      provenance: "estimated" as const,
      inputTokens: raw.inputTokens as number,
      outputTokens: raw.outputTokens as number,
      estimateRuleVersion: raw.estimateRuleVersion as string,
      estimatorFingerprint: raw.estimatorFingerprint as `sha256:${string}`,
      observationDigest: raw.observationDigest as `sha256:${string}`,
    };
    return Object.freeze({ ...observation, observationDigest: oracleObservationDigest(observation) });
  }
  if (raw.provenance === "unknown") {
    const observation = {
      schemaVersion: 1 as const,
      provenance: "unknown" as const,
      inputTokens: null,
      outputTokens: null,
      reasonCode: raw.reasonCode as TokenUsageObservationV1 extends { reasonCode: infer R } ? R : never,
      observationDigest: raw.observationDigest as `sha256:${string}`,
    };
    return Object.freeze({ ...observation, observationDigest: oracleObservationDigest(observation) });
  }
  const observation = {
    schemaVersion: 1 as const,
    provenance: "reported" as const,
    inputTokens: raw.inputTokens as number,
    outputTokens: raw.outputTokens as number,
    observationDigest: raw.observationDigest as `sha256:${string}`,
  };
  return Object.freeze({ ...observation, observationDigest: oracleObservationDigest(observation) });
}

function completePricing(raw: Record<string, unknown>): FrozenUsagePricingV1 {
  const fields = {
    currency: "USD" as const,
    inputUsdMicrosPerMillion: raw.inputUsdMicrosPerMillion as number,
    outputUsdMicrosPerMillion: raw.outputUsdMicrosPerMillion as number,
    priceVersion: raw.priceVersion as string,
  };
  const digest =
    typeof raw.pricingSnapshotDigest === "string"
      ? (raw.pricingSnapshotDigest as `sha256:${string}`)
      : pricingDigest(fields);
  return Object.freeze({ ...fields, pricingSnapshotDigest: digest });
}

function completeResolution(raw: Record<string, unknown>): BuiltResolution {
  const built: Record<string, unknown> = {
    ref: asRef(raw.ref),
    digest: raw.digest,
    modelRef: asRef(raw.modelRef),
    modelFingerprint: raw.modelFingerprint,
    providerId: raw.providerId,
  };
  if (Object.prototype.hasOwnProperty.call(raw, "frozenModel")) built.frozenModel = raw.frozenModel;
  return Object.freeze(built) as BuiltResolution;
}

function buildInput(raw: Record<string, unknown>, recordedAtMs?: number): BuiltInput {
  const built: Record<string, unknown> = {
    schemaVersion: 1,
    tokenUsage: completeObservation(raw.tokenUsage as Record<string, unknown>),
    operationRef: asRef(raw.operationRef),
    attemptRef: asRef(raw.attemptRef),
    terminalFingerprint: raw.terminalFingerprint,
    resolution: completeResolution(raw.resolution as Record<string, unknown>),
    recordedAtMs: recordedAtMs ?? (raw.recordedAtMs as number),
    clockFingerprint: raw.clockFingerprint,
  };
  if (raw.pricing !== undefined) {
    built.pricing = completePricing(raw.pricing as Record<string, unknown>);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "owner")) built.owner = raw.owner;
  return built as BuiltInput;
}

function oracleCost(input: BuiltInput): UsageCostV1 {
  const tokenUsage = input.tokenUsage;
  if (tokenUsage.provenance === "unknown") {
    return Object.freeze({
      status: "unknown" as const,
      amountMicros: null,
      reasonCode: "usage_unknown" as const,
    });
  }
  if (input.pricing === undefined) {
    return Object.freeze({
      status: "unknown" as const,
      amountMicros: null,
      reasonCode: "price_unavailable" as const,
    });
  }
  const expected = pricingDigest(input.pricing);
  if (expected !== input.pricing.pricingSnapshotDigest) {
    return Object.freeze({
      status: "unknown" as const,
      amountMicros: null,
      reasonCode: "price_mismatch" as const,
    });
  }
  const amountMicros = halfUpMicros(
    tokenUsage.inputTokens,
    tokenUsage.outputTokens,
    input.pricing.inputUsdMicrosPerMillion,
    input.pricing.outputUsdMicrosPerMillion,
  );
  if (amountMicros < 0n || amountMicros > MAX_MICROS) {
    return Object.freeze({
      status: "unknown" as const,
      amountMicros: null,
      reasonCode: "arithmetic_overflow" as const,
    });
  }
  return Object.freeze({
    status: "estimated" as const,
    currency: "USD" as const,
    amountMicros,
    priceVersion: input.pricing.priceVersion,
    pricingSnapshotDigest: input.pricing.pricingSnapshotDigest,
    calculationRuleVersion: "usage-cost-usd-micros-half-up-v1" as const,
  });
}

function oracleObservationDigest(tokenUsage: TokenUsageObservationV1): `sha256:${string}` {
  return shaDigest(concat([
    utf8("prologue-model-token-usage-observation-v1\0"),
    frame(utf8(tokenUsage.provenance)),
    frame(tokenUsage.inputTokens === null ? EMPTY : utf8(canonicalDecimal(tokenUsage.inputTokens))),
    frame(tokenUsage.outputTokens === null ? EMPTY : utf8(canonicalDecimal(tokenUsage.outputTokens))),
    frame(tokenUsage.provenance === "estimated" ? utf8(tokenUsage.estimateRuleVersion) : EMPTY),
    frame(tokenUsage.provenance === "estimated" ? utf8(tokenUsage.estimatorFingerprint) : EMPTY),
    frame(tokenUsage.provenance === "unknown" ? utf8(tokenUsage.reasonCode) : EMPTY),
  ]));
}

function oracleCostBytes(cost: UsageCostV1): Uint8Array {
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

function oracleIdentity(input: BuiltInput): ExactRefLike {
  const hex = sha(concat([
    utf8("prologue-model-usage-identity-v1\0"),
    frame(exactRefBytes(input.operationRef)),
    frame(exactRefBytes(input.attemptRef)),
  ]));
  return Object.freeze({
    kind: "usage-receipt",
    id: `usage-receipt:${hex}`,
    revision: 1,
  });
}

function oracleReceiptDigest(input: BuiltInput): `sha256:${string}` {
  const ref = oracleIdentity(input);
  const cost = oracleCost(input);
  return shaDigest(concat([
    utf8("prologue-model-usage-receipt-v1\0"),
    frame(exactRefBytes(ref)),
    frame(exactRefBytes(input.operationRef)),
    frame(exactRefBytes(input.attemptRef)),
    frame(utf8(input.terminalFingerprint)),
    frame(exactRefBytes(input.resolution.ref)),
    frame(utf8(input.resolution.digest)),
    frame(exactRefBytes(input.resolution.modelRef)),
    frame(utf8(input.resolution.modelFingerprint)),
    frame(utf8(input.resolution.providerId)),
    frame(utf8(oracleObservationDigest(input.tokenUsage))),
    frame(oracleCostBytes(cost)),
    frame(utf8(canonicalDecimal(input.recordedAtMs))),
    frame(utf8(input.clockFingerprint)),
  ]));
}

function expectInvalid(run: () => unknown): void {
  expect(run).toThrowError(
    expect.objectContaining({
      name: "ModelDomainError",
      code: "MODEL_INPUT_INVALID",
      message: "MODEL_INPUT_INVALID",
    }),
  );
}

function expectReceipt(receipt: UsageReceiptV1, input: BuiltInput): void {
  const expectedRef = oracleIdentity(input);
  const expectedCost = oracleCost(input);
  expect(Object.isFrozen(receipt)).toBe(true);
  expect(Object.isFrozen(receipt.ref)).toBe(true);
  expect(Object.isFrozen(receipt.tokenUsage)).toBe(true);
  expect(Object.isFrozen(receipt.cost)).toBe(true);
  expect(Object.keys(receipt)).toEqual([...RECEIPT_KEYS]);
  expect(receipt.schemaVersion).toBe(1);
  expect(receipt.ref).toEqual(expectedRef);
  expect(receipt.ref.id.startsWith("usage-receipt:")).toBe(true);
  expect(receipt.ref.id).toMatch(/^usage-receipt:[0-9a-f]{64}$/);
  expect(receipt.ref.id.includes("sha256:")).toBe(false);
  expect(receipt.operationRef).toEqual(input.operationRef);
  expect(receipt.attemptRef).toEqual(input.attemptRef);
  expect(receipt.terminalFingerprint).toBe(input.terminalFingerprint);
  expect(receipt.resolutionRef).toEqual(input.resolution.ref);
  expect(receipt.resolutionReceiptDigest).toBe(input.resolution.digest);
  expect(receipt.modelRef).toEqual(input.resolution.modelRef);
  expect(receipt.modelFingerprint).toBe(input.resolution.modelFingerprint);
  expect(receipt.providerId).toBe(input.resolution.providerId);
  expect(receipt.tokenUsage).toEqual(input.tokenUsage);
  expect(receipt.cost).toEqual(expectedCost);
  expect(receipt.recordedAtMs).toBe(input.recordedAtMs);
  expect(receipt.clockFingerprint).toBe(input.clockFingerprint);
  expect(receipt.receiptDigest).toBe(oracleReceiptDigest(input));
}

describe("FX-ITEM-03-044 usage receipt identity", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const input = buildInput(row.input, row.id === "invalid-time" ? -0 : undefined);
    if (row.expected.code) {
      expectInvalid(() => prepareUsageReceiptV1(input));
      return;
    }
    const receipt = prepareUsageReceiptV1(input);
    expectReceipt(receipt, input);
    if (row.expected.status) {
      expect(receipt.cost.status).toBe(row.expected.status);
    }
    if (row.expected.status === "unknown") {
      const unknown = receipt.cost as Extract<UsageCostV1, { status: "unknown" }>;
      expect(unknown.amountMicros).toBeNull();
      expect(unknown.reasonCode).toBe(row.expected.reasonCode);
      expect(unknown.amountMicros).not.toBe(0);
      expect(unknown.amountMicros).not.toBe(0n);
    }
    if (row.expected.status === "estimated") {
      const estimated = receipt.cost as Extract<UsageCostV1, { status: "estimated" }>;
      expect(estimated.amountMicros).toBe(BigInt(row.expected.amountMicros as string));
    }
    if (row.otherInput) {
      const other = prepareUsageReceiptV1(buildInput(row.otherInput));
      expectReceipt(other, buildInput(row.otherInput));
      if (row.expected.sameRef) expect(other.ref).toEqual(receipt.ref);
      if (row.expected.differentReceiptDigest) {
        expect(other.receiptDigest).not.toBe(receipt.receiptDigest);
      }
      if (row.expected.differentRef) expect(other.ref).not.toEqual(receipt.ref);
    }
    if (row.expected.sameRefAs) {
      const baseline = FIXTURE.cases.find((item) => item.id === row.expected.sameRefAs);
      expect(baseline).toBeDefined();
      const baselineReceipt = prepareUsageReceiptV1(buildInput(baseline!.input));
      expect(receipt.ref).toEqual(baselineReceipt.ref);
      expect(receipt.receiptDigest).not.toBe(baselineReceipt.receiptDigest);
    }
  });

  it("same input is field-identical twice", () => {
    const input = buildInput(FIXTURE.cases[0]!.input);
    expect(prepareUsageReceiptV1(input)).toEqual(prepareUsageReceiptV1(input));
  });

  it("does not read object getters", () => {
    let gets = 0;
    const base = buildInput(FIXTURE.cases[0]!.input);
    const input = new Proxy(base, {
      get(target, key, receiver) {
        gets += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const receipt = prepareUsageReceiptV1(input);
    expect(gets).toBe(0);
    expect(receipt.cost.status).toBe("estimated");
  });

  it("rejects non-Object.prototype roots", () => {
    const base = buildInput(FIXTURE.cases[0]!.input);
    expectInvalid(() => prepareUsageReceiptV1(Object.assign(Object.create(null), base)));
  });

  it.each(["reported", "estimated", "unknown"] as const)(
    "rejects %s observationDigest mismatch before receipt creation",
    (provenance) => {
      const base = buildInput(FIXTURE.cases[0]!.input);
      const tokenUsage =
        provenance === "estimated"
          ? completeObservation({
              provenance,
              inputTokens: 2,
              outputTokens: 3,
              estimateRuleVersion: "estimate-v1",
              estimatorFingerprint: `sha256:${"cd".repeat(32)}`,
              observationDigest: `sha256:${"00".repeat(32)}`,
            })
          : provenance === "unknown"
            ? completeObservation({
                provenance,
                reasonCode: "provider_missing",
                observationDigest: `sha256:${"00".repeat(32)}`,
              })
            : base.tokenUsage;
      expectInvalid(() =>
        prepareUsageReceiptV1({
          ...base,
          tokenUsage: { ...tokenUsage, observationDigest: `sha256:${"00".repeat(32)}` },
        }),
      );
    },
  );

  it("source stays domain-only", () => {
    expect(SOURCE).toContain("prepareUsageCostV1(");
    expect(SOURCE).toContain("prepareUsageReceiptV1");
    expect(SOURCE).not.toContain("appendOnce");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
  });
});
