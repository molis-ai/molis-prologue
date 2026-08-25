import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  prepareUsageCostV1,
  type FrozenUsagePricingV1,
  type TokenUsageObservationV1,
  type UsageCostV1,
} from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  status?: "estimated" | "unknown";
  amountMicros?: string | null;
  reasonCode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/usage-receipt-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(new URL("../../src/model/core/domain/usage.ts", import.meta.url), "utf8");
const ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);
const CASE_IDS = [
  "reported-priced",
  "estimated-priced",
  "unknown-tokens",
  "price-unavailable",
  "price-mismatch",
  "partial-tokens",
  "zero-is-valid",
  "overflow",
  "extra-key",
] as const;
const ESTIMATOR_DIGEST = `sha256:${"cd".repeat(32)}` as const;

function sha(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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

function pricingDigest(pricing: {
  currency: "USD";
  inputUsdMicrosPerMillion: number;
  outputUsdMicrosPerMillion: number;
  priceVersion: string;
}): `sha256:${string}` {
  return sha(concat([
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

function observationDigest(observation: {
  provenance: "reported" | "estimated" | "unknown";
  inputTokens: number | null | undefined;
  outputTokens: number | null | undefined;
  estimateRuleVersion?: string;
  estimatorFingerprint?: string;
  reasonCode?: string;
}): `sha256:${string}` {
  return sha(concat([
    utf8("prologue-model-token-usage-observation-v1\0"),
    frame(utf8(observation.provenance)),
    frame(observation.inputTokens == null ? EMPTY : utf8(String(observation.inputTokens))),
    frame(observation.outputTokens == null ? EMPTY : utf8(String(observation.outputTokens))),
    frame(observation.provenance === "estimated" ? utf8(observation.estimateRuleVersion ?? "") : EMPTY),
    frame(observation.provenance === "estimated" ? utf8(observation.estimatorFingerprint ?? "") : EMPTY),
    frame(observation.provenance === "unknown" ? utf8(observation.reasonCode ?? "") : EMPTY),
  ]));
}

function completeObservation(raw: Record<string, unknown>): TokenUsageObservationV1 {
  if (raw.provenance === "estimated") {
    const observation = {
      schemaVersion: 1 as const,
      provenance: "estimated" as const,
      inputTokens: raw.inputTokens as number,
      outputTokens: raw.outputTokens as number,
      estimateRuleVersion: raw.estimateRuleVersion as string,
      estimatorFingerprint: ESTIMATOR_DIGEST,
    };
    return Object.freeze({ ...observation, observationDigest: observationDigest(observation) });
  }
  if (raw.provenance === "unknown") {
    const observation = {
      schemaVersion: 1 as const,
      provenance: "unknown" as const,
      inputTokens: null,
      outputTokens: null,
      reasonCode: raw.reasonCode as TokenUsageObservationV1 extends { reasonCode: infer R } ? R : never,
    };
    return Object.freeze({ ...observation, observationDigest: observationDigest(observation) });
  }
  const observation: Record<string, unknown> = {
    schemaVersion: 1,
    provenance: "reported",
  };
  if (Object.prototype.hasOwnProperty.call(raw, "inputTokens")) observation.inputTokens = raw.inputTokens;
  if (Object.prototype.hasOwnProperty.call(raw, "outputTokens")) observation.outputTokens = raw.outputTokens;
  observation.observationDigest = observationDigest({
    provenance: "reported",
    inputTokens: raw.inputTokens as number | undefined,
    outputTokens: raw.outputTokens as number | undefined,
  });
  return observation as TokenUsageObservationV1;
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

function buildInput(row: FixtureCase): unknown {
  const tokenRaw = row.input.tokenUsage as Record<string, unknown>;
  const built: Record<string, unknown> = {
    tokenUsage: completeObservation(tokenRaw),
  };
  if (row.input.pricing !== undefined) {
    built.pricing = completePricing(row.input.pricing as Record<string, unknown>);
  }
  if (row.input.owner !== undefined) built.owner = row.input.owner;
  return built;
}

describe("FX-ITEM-03-008 usage cost domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.code) {
      expect(() => prepareUsageCostV1(buildInput(row))).toThrowError(
        expect.objectContaining({
          name: "ModelDomainError",
          code: "MODEL_INPUT_INVALID",
          message: "MODEL_INPUT_INVALID",
        }),
      );
      return;
    }
    const cost = prepareUsageCostV1(buildInput(row));
    expect(Object.isFrozen(cost)).toBe(true);
    expect(cost.status).toBe(row.expected.status);
    if (row.expected.status === "unknown") {
      const unknown = cost as Extract<UsageCostV1, { status: "unknown" }>;
      expect(unknown.amountMicros).toBeNull();
      expect(unknown.reasonCode).toBe(row.expected.reasonCode);
      expect(unknown.amountMicros).not.toBe(0);
      expect(unknown.amountMicros).not.toBe(0n);
      return;
    }
    const estimated = cost as Extract<UsageCostV1, { status: "estimated" }>;
    const pricing = row.input.pricing as Record<string, unknown>;
    const tokens = row.input.tokenUsage as Record<string, unknown>;
    const independent = halfUpMicros(
      tokens.inputTokens as number,
      tokens.outputTokens as number,
      pricing.inputUsdMicrosPerMillion as number,
      pricing.outputUsdMicrosPerMillion as number,
    );
    expect(estimated.amountMicros).toBe(independent);
    expect(estimated.amountMicros).toBe(BigInt(row.expected.amountMicros as string));
    expect(estimated.currency).toBe("USD");
    expect(estimated.calculationRuleVersion).toBe("usage-cost-usd-micros-half-up-v1");
    expect(estimated.pricingSnapshotDigest).toBe(
      pricingDigest({
        currency: "USD",
        inputUsdMicrosPerMillion: pricing.inputUsdMicrosPerMillion as number,
        outputUsdMicrosPerMillion: pricing.outputUsdMicrosPerMillion as number,
        priceVersion: pricing.priceVersion as string,
      }),
    );
  });

  it("does not read object getters", () => {
    let gets = 0;
    const pricingFields = {
      currency: "USD" as const,
      inputUsdMicrosPerMillion: 3,
      outputUsdMicrosPerMillion: 5,
      priceVersion: "price-v1",
    };
    const tokenUsage = {
      schemaVersion: 1 as const,
      provenance: "reported" as const,
      inputTokens: 0,
      outputTokens: 0,
    };
    const input = new Proxy(
      {
        tokenUsage: {
          ...tokenUsage,
          observationDigest: observationDigest(tokenUsage),
        },
        pricing: {
          ...pricingFields,
          pricingSnapshotDigest: pricingDigest(pricingFields),
        },
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const cost = prepareUsageCostV1(input);
    expect(gets).toBe(0);
    expect(cost.status).toBe("estimated");
  });

  it.each(["reported", "estimated", "unknown"] as const)(
    "rejects %s observationDigest mismatch before cost output",
    (provenance) => {
      const raw: Record<string, unknown> =
        provenance === "estimated"
          ? { provenance, inputTokens: 2, outputTokens: 3, estimateRuleVersion: "estimate-v1" }
          : provenance === "unknown"
            ? { provenance, reasonCode: "provider_missing" }
            : { provenance, inputTokens: 2, outputTokens: 3 };
      const valid = completeObservation(raw);
      expect(() =>
        prepareUsageCostV1({
          tokenUsage: { ...valid, observationDigest: `sha256:${"00".repeat(32)}` },
        }),
      ).toThrowError(
        expect.objectContaining({
          name: "ModelDomainError",
          code: "MODEL_INPUT_INVALID",
          message: "MODEL_INPUT_INVALID",
        }),
      );
    },
  );

  it("source stays domain-only", () => {
    expect(SOURCE).toContain("prepareUsageCostV1");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("Math.random");
    expect(SOURCE).not.toContain("createAdmin");
    expect(SOURCE).not.toContain("usage-repository");
  });
});
