import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createUsageDomainError,
  decodeUsageCostStoredRecordV1,
  encodeUsageCostStoredRecordV1,
  prepareUsageCostV1,
  type UsageCostStoredRecordV1,
  type UsageCostV1,
  type UsageDomainError,
} from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  status?: "estimated" | "unknown";
  amountMicros?: string | null;
  reasonCode?: string;
  code?: "MODEL_INPUT_INVALID" | "STORAGE_CORRUPT";
}>;

type FixtureCase = Readonly<{
  id: string;
  path: "round-trip" | "decode" | "encode";
  amountMicrosAs?: "bigint";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-cost-stored-record-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(new URL("../../src/model/core/domain/usage.ts", import.meta.url), "utf8");
const ENCODER = new TextEncoder();
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/;
const CASE_IDS = [
  "estimated-zero",
  "estimated-canonical",
  "estimated-max",
  "unknown-null",
  "leading-zero",
  "signed-plus",
  "decimal-point",
  "exponent",
  "twenty-one-digits",
  "bigint-live",
  "unknown-with-zero-string",
  "encode-extra-key",
] as const;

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

function reportedObservationDigest(inputTokens: number, outputTokens: number): `sha256:${string}` {
  return sha(concat([
    utf8("prologue-model-token-usage-observation-v1\0"),
    frame(utf8("reported")),
    frame(utf8(String(inputTokens))),
    frame(utf8(String(outputTokens))),
    frame(new Uint8Array(0)),
    frame(new Uint8Array(0)),
    frame(new Uint8Array(0)),
  ]));
}

function oracleUnsignedDecimal(value: bigint): string {
  const text = value.toString();
  if (!CANONICAL_DECIMAL.test(text) || BigInt(text).toString() !== text) {
    throw new Error("independent decimal oracle rejected value");
  }
  return text;
}

function asLiveCost(input: Record<string, unknown>): Record<string, unknown> {
  if (input.status !== "estimated" || typeof input.amountMicros !== "string") return { ...input };
  return { ...input, amountMicros: BigInt(input.amountMicros) };
}

function asDecodeInput(row: FixtureCase): unknown {
  if (row.amountMicrosAs !== "bigint") return row.input;
  return { ...row.input, amountMicros: BigInt(row.input.amountMicros as string) };
}

function expectDomainCode(run: () => unknown, code: "MODEL_INPUT_INVALID" | "STORAGE_CORRUPT"): void {
  expect(run).toThrowError(
    expect.objectContaining({
      name: "ModelDomainError",
      code,
      message: code,
      retry: "never",
      recovery: code === "STORAGE_CORRUPT" ? "manual_storage_repair" : "fix_input",
    }),
  );
  try {
    run();
  } catch (error) {
    const thrown = error as UsageDomainError;
    expect(thrown.code).not.toBe(code === "STORAGE_CORRUPT" ? "MODEL_INPUT_INVALID" : "STORAGE_CORRUPT");
    return;
  }
  expect.fail("expected domain error");
}

function expectEstimatedRoundTrip(
  stored: UsageCostStoredRecordV1,
  live: UsageCostV1,
  amountText: string,
): void {
  const estimatedStored = stored as Extract<UsageCostStoredRecordV1, { status: "estimated" }>;
  const estimatedLive = live as Extract<UsageCostV1, { status: "estimated" }>;
  expect(estimatedStored.amountMicros).toBe(oracleUnsignedDecimal(BigInt(amountText)));
  expect(estimatedStored.amountMicros).toBe(amountText);
  expect(estimatedLive.amountMicros).toBe(BigInt(amountText));
  expect(encodeUsageCostStoredRecordV1(live).amountMicros).toBe(estimatedStored.amountMicros);
}

describe("FX-ITEM-03-045 usage cost stored-record", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.path === "encode") {
      expect(row.expected.code).toBe("MODEL_INPUT_INVALID");
      expectDomainCode(() => encodeUsageCostStoredRecordV1(asLiveCost(row.input)), "MODEL_INPUT_INVALID");
      return;
    }
    if (row.path === "decode") {
      expect(row.expected.code).toBe("STORAGE_CORRUPT");
      expectDomainCode(() => decodeUsageCostStoredRecordV1(asDecodeInput(row)), "STORAGE_CORRUPT");
      return;
    }
    const live = asLiveCost(row.input);
    const encoded = encodeUsageCostStoredRecordV1(live);
    const encodedAgain = encodeUsageCostStoredRecordV1(live);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(encoded).toEqual(encodedAgain);
    expect(encoded.amountMicros).toBe(encodedAgain.amountMicros);
    const decoded = decodeUsageCostStoredRecordV1(encoded);
    expect(Object.isFrozen(decoded)).toBe(true);
    const reencoded = encodeUsageCostStoredRecordV1(decoded);
    expect(reencoded.amountMicros).toBe(encoded.amountMicros);
    const fromStored = decodeUsageCostStoredRecordV1(row.input);
    expect(encodeUsageCostStoredRecordV1(fromStored).amountMicros).toBe(row.input.amountMicros);
    expect(encoded.status).toBe(row.expected.status);
    expect(decoded.status).toBe(row.expected.status);
    if (row.expected.status === "unknown") {
      expect(encoded.amountMicros).toBeNull();
      expect(decoded.amountMicros).toBeNull();
      expect(JSON.stringify(encoded)).toContain('"amountMicros":null');
      expect(JSON.stringify(encoded)).not.toContain('"amountMicros":"0"');
      expect((encoded as Extract<UsageCostStoredRecordV1, { status: "unknown" }>).reasonCode).toBe(
        row.expected.reasonCode,
      );
      expect((decoded as Extract<UsageCostV1, { status: "unknown" }>).reasonCode).toBe(row.expected.reasonCode);
      return;
    }
    expectEstimatedRoundTrip(encoded, decoded, row.expected.amountMicros as string);
  });

  it("createUsageDomainError stays MODEL_INPUT_INVALID without arguments", () => {
    const error = createUsageDomainError();
    expect(error.name).toBe("ModelDomainError");
    expect(error.code).toBe("MODEL_INPUT_INVALID");
    expect(error.message).toBe("MODEL_INPUT_INVALID");
    expect(error.recovery).toBe("fix_input");
  });

  it("encodes prepareUsageCostV1 priced output and round-trips", () => {
    const pricingFields = {
      currency: "USD" as const,
      inputUsdMicrosPerMillion: 3,
      outputUsdMicrosPerMillion: 5,
      priceVersion: "price-v1",
    };
    const cost = prepareUsageCostV1({
      tokenUsage: {
        schemaVersion: 1 as const,
        provenance: "reported" as const,
        inputTokens: 1_000_000,
        outputTokens: 2_000_000,
        observationDigest: reportedObservationDigest(1_000_000, 2_000_000),
      },
      pricing: {
        ...pricingFields,
        pricingSnapshotDigest: pricingDigest(pricingFields),
      },
    });
    expect(cost.status).toBe("estimated");
    const stored = encodeUsageCostStoredRecordV1(cost);
    const live = decodeUsageCostStoredRecordV1(stored);
    expect(live).toEqual(cost);
    expect(encodeUsageCostStoredRecordV1(live).amountMicros).toBe(stored.amountMicros);
    if (stored.status === "estimated" && live.status === "estimated") {
      expect(stored.amountMicros).toBe(oracleUnsignedDecimal(live.amountMicros));
    }
  });

  it("rejects unknown stored zero number and bigint", () => {
    const unknown = {
      status: "unknown" as const,
      amountMicros: null,
      reasonCode: "price_unavailable" as const,
    };
    expectDomainCode(
      () => decodeUsageCostStoredRecordV1({ ...unknown, amountMicros: 0 }),
      "STORAGE_CORRUPT",
    );
    expectDomainCode(
      () => decodeUsageCostStoredRecordV1({ ...unknown, amountMicros: 0n }),
      "STORAGE_CORRUPT",
    );
  });

  it("does not read object getters", () => {
    let gets = 0;
    const live = asLiveCost(FIXTURE.cases[0]!.input);
    const input = new Proxy(live, {
      get(target, key, receiver) {
        gets += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const encoded = encodeUsageCostStoredRecordV1(input);
    expect(gets).toBe(0);
    expect(encoded.status).toBe("estimated");
  });

  it("source stays domain-only", () => {
    expect(SOURCE).toContain("encodeUsageCostStoredRecordV1");
    expect(SOURCE).toContain("decodeUsageCostStoredRecordV1");
    expect(SOURCE).not.toContain("appendOnce");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
  });
});
