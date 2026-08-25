import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeUsageReceiptRefV1,
  computeUsageTerminalSourceIdentityV1,
  createTokenUsageObservationV1,
  createUsageDomainError,
  prepareFrozenUsagePricingV1,
  prepareUsageReceiptV2,
  validateUsageReceiptV2,
  type FrozenUsagePricingV1,
  type UsageCostV1,
  type UsageReceiptV2,
} from "../../src/model/core/domain/usage.js";

type Ref = Readonly<{ kind: string; id: string; revision: number }>;
type Literal = Readonly<{
  facts: Readonly<{
    sessionRef: Ref; operationRef: Ref; attemptRef: Ref; artifactFingerprint: `sha256:${string}`;
    resolutionReceiptDigest: `sha256:${string}`; frozenBundleRef: Ref;
    frozenBundleReceiptDigest: `sha256:${string}`; modelRef: Ref;
    modelFingerprint: `sha256:${string}`; providerId: string; adapterRef: Ref;
    adapterDescriptorDigest: `sha256:${string}`;
    tokenUsage: Readonly<{ provenance: "reported"; inputTokens: number; outputTokens: number }>;
    pricing: Readonly<{ currency: "USD"; inputUsdMicrosPerMillion: number; outputUsdMicrosPerMillion: number; priceVersion: string }>;
    clock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
  }>;
  expected: Readonly<{
    observationDigest: `sha256:${string}`; pricingSnapshotDigest: `sha256:${string}`;
    usageReceiptRef: Ref; sourceDigest: `sha256:${string}`; idempotencyKey: string;
    receiptDigest: `sha256:${string}`;
  }>;
}>;

const FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-03/provider-usage-terminal-v1.json", import.meta.url), "utf8",
)) as Readonly<{ header: object; literal: Literal; cases: readonly object[]; sensitiveMarkers: readonly string[] }>;
const SOURCE = readFileSync(new URL("../../src/model/core/domain/usage.ts", import.meta.url), "utf8");
const ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);

function utf8(value: string): Uint8Array { return ENCODER.encode(value); }
function concat(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.byteLength; }
  return output;
}
function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  new DataView(output.buffer).setUint32(0, value.byteLength, false);
  output.set(value, 4);
  return output;
}
function digest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}
function hex(bytes: Uint8Array): string { return createHash("sha256").update(bytes).digest("hex"); }
function exactRefBytes(ref: Ref): Uint8Array {
  return utf8("prologue-exact-ref-v1\0" +
    `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`);
}
function pricingFrames(pricing?: FrozenUsagePricingV1): Uint8Array[] {
  return [
    frame(pricing ? utf8(pricing.currency) : EMPTY),
    frame(pricing ? utf8(String(pricing.inputUsdMicrosPerMillion)) : EMPTY),
    frame(pricing ? utf8(String(pricing.outputUsdMicrosPerMillion)) : EMPTY),
    frame(pricing ? utf8(pricing.priceVersion) : EMPTY),
    frame(pricing ? utf8(pricing.pricingSnapshotDigest) : EMPTY),
  ];
}
function costFrames(cost: UsageCostV1): Uint8Array {
  return concat([
    frame(utf8(cost.status)), frame(cost.status === "estimated" ? utf8("USD") : EMPTY),
    frame(cost.amountMicros === null ? EMPTY : utf8(String(cost.amountMicros))),
    frame(cost.status === "estimated" ? utf8(cost.priceVersion) : EMPTY),
    frame(cost.status === "estimated" ? utf8(cost.pricingSnapshotDigest) : EMPTY),
    frame(cost.status === "estimated" ? utf8(cost.calculationRuleVersion) : EMPTY),
    frame(cost.status === "unknown" ? utf8(cost.reasonCode) : EMPTY),
  ]);
}
function oracleObservation(facts: Literal["facts"]): `sha256:${string}` {
  return digest(concat([
    utf8("prologue-model-token-usage-observation-v1\0"), frame(utf8("reported")),
    frame(utf8(String(facts.tokenUsage.inputTokens))), frame(utf8(String(facts.tokenUsage.outputTokens))),
    frame(EMPTY), frame(EMPTY), frame(EMPTY),
  ]));
}
function oraclePricing(facts: Literal["facts"]): `sha256:${string}` {
  return digest(concat([
    utf8("prologue-model-usage-pricing-v1\0"), frame(utf8("USD")),
    frame(utf8(String(facts.pricing.inputUsdMicrosPerMillion))),
    frame(utf8(String(facts.pricing.outputUsdMicrosPerMillion))), frame(utf8(facts.pricing.priceVersion)),
  ]));
}
function oracleRef(facts: Literal["facts"]): Ref {
  return Object.freeze({
    kind: "usage-receipt",
    id: "usage-receipt:" + hex(concat([
      utf8("prologue-model-usage-identity-v1\0"), frame(exactRefBytes(facts.operationRef)),
      frame(exactRefBytes(facts.attemptRef)),
    ])), revision: 1,
  });
}
function oracleSource(facts: Literal["facts"], observationDigest: string, pricing: FrozenUsagePricingV1): `sha256:${string}` {
  return digest(concat([
    utf8("prologue-model-usage-terminal-source-v1\0"), frame(exactRefBytes(facts.sessionRef)),
    frame(exactRefBytes(facts.operationRef)), frame(exactRefBytes(facts.attemptRef)),
    frame(utf8(facts.artifactFingerprint)), frame(utf8(facts.resolutionReceiptDigest)),
    frame(exactRefBytes(facts.frozenBundleRef)), frame(utf8(facts.frozenBundleReceiptDigest)),
    frame(exactRefBytes(facts.modelRef)), frame(utf8(facts.modelFingerprint)),
    frame(utf8(facts.providerId)), frame(exactRefBytes(facts.adapterRef)),
    frame(utf8(facts.adapterDescriptorDigest)), frame(utf8(observationDigest)), ...pricingFrames(pricing),
  ]));
}
function oracleReceipt(receipt: UsageReceiptV2): `sha256:${string}` {
  return digest(concat([
    utf8("prologue-model-usage-receipt-v2\0"), frame(exactRefBytes(receipt.ref)),
    frame(exactRefBytes(receipt.operationRef)), frame(exactRefBytes(receipt.attemptRef)),
    frame(utf8(receipt.terminalFingerprint)), frame(utf8(receipt.resolutionReceiptDigest)),
    frame(exactRefBytes(receipt.frozenBundleRef)), frame(utf8(receipt.frozenBundleReceiptDigest)),
    frame(exactRefBytes(receipt.modelRef)), frame(utf8(receipt.modelFingerprint)),
    frame(utf8(receipt.providerId)), frame(exactRefBytes(receipt.adapterRef)),
    frame(utf8(receipt.adapterDescriptorDigest)), frame(utf8(receipt.tokenUsage.observationDigest)),
    ...pricingFrames(receipt.pricing), frame(costFrames(receipt.cost)),
    frame(utf8(String(receipt.recordedAtMs))), frame(utf8(String(receipt.recordedMonotonicMs))),
    frame(utf8(receipt.clockFingerprint)),
  ]));
}

function literalValues() {
  const facts = FIXTURE.literal.facts;
  const observation = createTokenUsageObservationV1(Object.freeze({
    schemaVersion: 1 as const, ...facts.tokenUsage,
  }));
  const pricing = prepareFrozenUsagePricingV1(Object.freeze({ schemaVersion: 1 as const, ...facts.pricing }));
  const ref = computeUsageReceiptRefV1(Object.freeze({
    schemaVersion: 1 as const, operationRef: facts.operationRef, attemptRef: facts.attemptRef,
  }));
  const source = computeUsageTerminalSourceIdentityV1(Object.freeze({
    schemaVersion: 1 as const, sessionRef: facts.sessionRef, operationRef: facts.operationRef,
    attemptRef: facts.attemptRef, terminalFingerprint: facts.artifactFingerprint,
    resolutionReceiptDigest: facts.resolutionReceiptDigest, frozenBundleRef: facts.frozenBundleRef,
    frozenBundleReceiptDigest: facts.frozenBundleReceiptDigest, modelRef: facts.modelRef,
    modelFingerprint: facts.modelFingerprint, providerId: facts.providerId, adapterRef: facts.adapterRef,
    adapterDescriptorDigest: facts.adapterDescriptorDigest, observationDigest: observation.observationDigest, pricing,
  }));
  const receipt = prepareUsageReceiptV2(Object.freeze({
    schemaVersion: 2 as const, tokenUsage: observation, operationRef: facts.operationRef,
    attemptRef: facts.attemptRef, terminalFingerprint: facts.artifactFingerprint,
    resolution: Object.freeze({
      resolutionReceiptDigest: facts.resolutionReceiptDigest, frozenBundleRef: facts.frozenBundleRef,
      frozenBundleReceiptDigest: facts.frozenBundleReceiptDigest, modelRef: facts.modelRef,
      modelFingerprint: facts.modelFingerprint, providerId: facts.providerId, adapterRef: facts.adapterRef,
      adapterDescriptorDigest: facts.adapterDescriptorDigest,
    }), recordedAtMs: facts.clock.wallTimeMs, recordedMonotonicMs: facts.clock.monotonicMs,
    clockFingerprint: facts.clock.clockFingerprint, pricing,
  }));
  return { facts, observation, pricing, ref, source, receipt };
}

describe("CTR-ITEM-03-087 usage schema 2 identity", () => {
  it("executes FX-070 byte literals with an independent oracle", () => {
    const { facts, observation, pricing, ref, source, receipt } = literalValues();
    expect(oracleObservation(facts)).toBe(FIXTURE.literal.expected.observationDigest);
    expect(oraclePricing(facts)).toBe(FIXTURE.literal.expected.pricingSnapshotDigest);
    expect(oracleRef(facts)).toEqual(FIXTURE.literal.expected.usageReceiptRef);
    expect(oracleSource(facts, observation.observationDigest, pricing)).toBe(FIXTURE.literal.expected.sourceDigest);
    expect(oracleReceipt(receipt)).toBe(FIXTURE.literal.expected.receiptDigest);
    expect(observation.observationDigest).toBe(FIXTURE.literal.expected.observationDigest);
    expect(pricing.pricingSnapshotDigest).toBe(FIXTURE.literal.expected.pricingSnapshotDigest);
    expect(ref).toEqual(FIXTURE.literal.expected.usageReceiptRef);
    expect(source).toEqual({ schemaVersion: 1, sourceDigest: FIXTURE.literal.expected.sourceDigest,
      idempotencyKey: FIXTURE.literal.expected.idempotencyKey });
    expect(receipt.receiptDigest).toBe(FIXTURE.literal.expected.receiptDigest);
  });

  it("validates and recursively fresh-freezes the complete V2 graph", () => {
    const receipt = literalValues().receipt;
    const copy = validateUsageReceiptV2({ ...receipt, ref: { ...receipt.ref }, tokenUsage: { ...receipt.tokenUsage },
      pricing: { ...receipt.pricing! }, cost: { ...receipt.cost } });
    expect(copy).toEqual(receipt);
    expect(copy).not.toBe(receipt);
    for (const value of [copy, copy.ref, copy.operationRef, copy.attemptRef, copy.frozenBundleRef,
      copy.modelRef, copy.adapterRef, copy.tokenUsage, copy.pricing, copy.cost]) expect(Object.isFrozen(value)).toBe(true);
    expect(Object.keys(copy)).toEqual([
      "schemaVersion", "ref", "operationRef", "attemptRef", "terminalFingerprint",
      "resolutionReceiptDigest", "frozenBundleRef", "frozenBundleReceiptDigest", "modelRef",
      "modelFingerprint", "providerId", "adapterRef", "adapterDescriptorDigest", "tokenUsage",
      "pricing", "cost", "recordedAtMs", "recordedMonotonicMs", "clockFingerprint", "receiptDigest",
    ]);
  });

  it("encodes five EMPTY pricing slots when pricing is absent", () => {
    const { facts, observation } = literalValues();
    const receipt = prepareUsageReceiptV2(Object.freeze({
      schemaVersion: 2 as const, tokenUsage: observation, operationRef: facts.operationRef,
      attemptRef: facts.attemptRef, terminalFingerprint: facts.artifactFingerprint,
      resolution: Object.freeze({
        resolutionReceiptDigest: facts.resolutionReceiptDigest, frozenBundleRef: facts.frozenBundleRef,
        frozenBundleReceiptDigest: facts.frozenBundleReceiptDigest, modelRef: facts.modelRef,
        modelFingerprint: facts.modelFingerprint, providerId: facts.providerId, adapterRef: facts.adapterRef,
        adapterDescriptorDigest: facts.adapterDescriptorDigest,
      }), recordedAtMs: facts.clock.wallTimeMs, recordedMonotonicMs: facts.clock.monotonicMs,
      clockFingerprint: facts.clock.clockFingerprint,
    }));
    expect(receipt.pricing).toBeUndefined();
    expect(Object.hasOwn(receipt, "pricing")).toBe(false);
    expect(receipt.cost).toEqual({ status: "unknown", amountMicros: null, reasonCode: "price_unavailable" });
    expect(receipt.receiptDigest).toBe(oracleReceipt(receipt));
  });

  it.each([
    () => createTokenUsageObservationV1({ schemaVersion: 1, provenance: "reported", inputTokens: 1, outputTokens: 2, observationDigest: "x" }),
    () => prepareFrozenUsagePricingV1({ schemaVersion: 1, currency: "USD", inputUsdMicrosPerMillion: 1, outputUsdMicrosPerMillion: 2, priceVersion: "v1", extra: true }),
    () => computeUsageReceiptRefV1({ schemaVersion: 1, operationRef: FIXTURE.literal.facts.operationRef, attemptRef: FIXTURE.literal.facts.attemptRef, extra: true }),
    () => validateUsageReceiptV2({ ...literalValues().receipt, receiptDigest: `sha256:${"00".repeat(32)}` }),
  ])("fails closed for caller-derived or extra data %#", (run) => {
    expect(run).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
  });

  it("creates the exact five safe Usage errors", () => {
    for (const code of ["MODEL_INPUT_INVALID", "STORAGE_CORRUPT", "IDEMPOTENCY_CONFLICT",
      "USAGE_UNAVAILABLE", "RECONCILIATION_REQUIRED"] as const) {
      const error = createUsageDomainError(code);
      expect(Reflect.ownKeys(error)).toEqual(["stack", "message", "name", "code", "retry", "recovery"]);
      expect(Object.keys(error)).toEqual(["name", "code", "retry", "recovery"]);
      expect(error).toMatchObject({ name: "ModelDomainError", message: code, code });
      expect(error.stack).toBeUndefined();
      expect(Object.isFrozen(error)).toBe(true);
      expect(Object.hasOwn(error, "cause")).toBe(false);
      expect(Object.hasOwn(error, "context")).toBe(false);
    }
  });

  it("removes the V1 durable surface and keeps Domain free of I/O owners", () => {
    for (const legacy of ["UsageReceiptV1", "prepareUsageReceiptV1", "model-resolution-receipt",
      "prologue-model-usage-receipt-v1\\0", "resolutionRef"]) expect(SOURCE).not.toContain(legacy);
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toMatch(/new Map<[^>]*UsageReceipt|usage(Cache|Ledger)|latest/i);
  });
});
