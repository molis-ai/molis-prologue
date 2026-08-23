import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindUsageReceiptStoreV1 } from "../../src/model/application/usage-receipt-store.js";
import {
  encodeUsageCostStoredRecordV1,
  prepareUsageReceiptV1,
  type UsageCostV1,
  type UsageReceiptV1,
} from "../../src/model/domain/usage.js";
import {
  USAGE_RECEIPT_CODEC_ID,
  USAGE_RECEIPT_CODEC_VERSION,
  USAGE_RECEIPT_STORE_KIND,
} from "../../src/model/ports/usage-repository.js";
import { computeAtomicCommitFingerprint } from "../../src/kernel/store.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status?: "estimated" | "unknown";
  amountMicros?: string | null;
  reasonCode?: string;
  code?: string;
  commits?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  path: string;
  input: Record<string, unknown>;
  otherInput?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-receipt-store-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/application/usage-receipt-store.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../src/model/ports/usage-repository.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "persist-get-estimated",
  "persist-get-unknown",
  "same-attempt-conflict",
  "get-miss",
  "encode-fail",
  "extra-key",
  "bind-capture",
  "corrupt-cost",
] as const;
const OWNER = Object.freeze({
  appId: "prologue.test.item03",
  ownerSubjectId: "item03-usage-013d",
});
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const EMPTY = new Uint8Array(0);

function makeKernel() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function wrapStore(kernel: ReturnType<typeof createAtomicStoreKernel>) {
  let getCalls = 0;
  let commitCalls = 0;
  let listCalls = 0;
  const store = {
    get: (input: never) => {
      getCalls += 1;
      return kernel.get(input);
    },
    commit: (input: never) => {
      commitCalls += 1;
      return kernel.commit(input);
    },
    list: () => {
      listCalls += 1;
      throw new Error("list-called");
    },
  };
  return {
    store,
    counts: () => Object.freeze({ get: getCalls, commit: commitCalls, list: listCalls }),
  };
}

function bindStore(store: object) {
  return bindUsageReceiptStoreV1(Object.freeze({
    schemaVersion: 1,
    store,
    owner: OWNER,
  }));
}

function sha(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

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

function completeTokenUsage(raw: Record<string, unknown>): Record<string, unknown> {
  const provenance = raw.provenance as "reported" | "estimated" | "unknown";
  const inputTokens = raw.inputTokens as number | null;
  const outputTokens = raw.outputTokens as number | null;
  const digest = sha(concat([
    utf8("prologue-model-token-usage-observation-v1\0"),
    frame(utf8(provenance)),
    frame(inputTokens === null ? EMPTY : utf8(String(inputTokens))),
    frame(outputTokens === null ? EMPTY : utf8(String(outputTokens))),
    frame(provenance === "estimated" ? utf8(raw.estimateRuleVersion as string) : EMPTY),
    frame(provenance === "estimated" ? utf8(raw.estimatorFingerprint as string) : EMPTY),
    frame(provenance === "unknown" ? utf8(raw.reasonCode as string) : EMPTY),
  ]));
  return { ...raw, observationDigest: digest };
}

function completePrepare(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("missing prepare input");
  }
  const prepare = Object.getOwnPropertyDescriptor(raw, "prepare")?.value as
    | Record<string, unknown>
    | undefined;
  if (typeof prepare !== "object" || prepare === null) {
    throw new Error("missing prepare object");
  }
  const pricing = prepare.pricing as Record<string, unknown> | undefined;
  const completed = {
    ...prepare,
    tokenUsage: completeTokenUsage(prepare.tokenUsage as Record<string, unknown>),
  };
  if (pricing === undefined) return completed;
  return {
    ...completed,
    pricing: {
      ...pricing,
      pricingSnapshotDigest: pricingDigest({
        currency: "USD",
        inputUsdMicrosPerMillion: pricing.inputUsdMicrosPerMillion as number,
        outputUsdMicrosPerMillion: pricing.outputUsdMicrosPerMillion as number,
        priceVersion: pricing.priceVersion as string,
      }),
    },
  };
}

function prepareFrom(raw: unknown): UsageReceiptV1 {
  return prepareUsageReceiptV1(completePrepare(raw));
}

function persistInput(raw: unknown, receipt: UsageReceiptV1) {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("missing persist input");
  }
  return Object.freeze({
    schemaVersion: 1,
    receipt,
    idempotencyKey: Object.getOwnPropertyDescriptor(raw, "idempotencyKey")?.value,
  });
}

function brokenCostReceipt(receipt: UsageReceiptV1): object {
  const cost = receipt.cost;
  if (cost.status !== "estimated") {
    throw new Error("expected estimated cost");
  }
  return {
    schemaVersion: receipt.schemaVersion,
    ref: receipt.ref,
    operationRef: receipt.operationRef,
    attemptRef: receipt.attemptRef,
    terminalFingerprint: receipt.terminalFingerprint,
    resolutionRef: receipt.resolutionRef,
    resolutionReceiptDigest: receipt.resolutionReceiptDigest,
    modelRef: receipt.modelRef,
    modelFingerprint: receipt.modelFingerprint,
    providerId: receipt.providerId,
    tokenUsage: receipt.tokenUsage,
    cost: {
      status: cost.status,
      currency: cost.currency,
      amountMicros: 1,
      priceVersion: cost.priceVersion,
      pricingSnapshotDigest: cost.pricingSnapshotDigest,
      calculationRuleVersion: cost.calculationRuleVersion,
    },
    recordedAtMs: receipt.recordedAtMs,
    clockFingerprint: receipt.clockFingerprint,
    receiptDigest: receipt.receiptDigest,
  };
}

function plantCodec() {
  return Object.freeze({
    codecId: USAGE_RECEIPT_CODEC_ID,
    codecVersion: USAGE_RECEIPT_CODEC_VERSION,
    encode(value: unknown): Uint8Array {
      return TEXT_ENCODER.encode(JSON.stringify(value));
    },
    decode(bytes: Uint8Array): unknown {
      return JSON.parse(TEXT_DECODER.decode(bytes));
    },
  });
}

function storedFromReceipt(receipt: UsageReceiptV1, amountMicros: string) {
  const encoded = encodeUsageCostStoredRecordV1(receipt.cost);
  if (encoded.status !== "estimated") {
    throw new Error("expected estimated stored cost");
  }
  return Object.freeze({
    schemaVersion: receipt.schemaVersion,
    ref: receipt.ref,
    operationRef: receipt.operationRef,
    attemptRef: receipt.attemptRef,
    terminalFingerprint: receipt.terminalFingerprint,
    resolutionRef: receipt.resolutionRef,
    resolutionReceiptDigest: receipt.resolutionReceiptDigest,
    modelRef: receipt.modelRef,
    modelFingerprint: receipt.modelFingerprint,
    providerId: receipt.providerId,
    tokenUsage: receipt.tokenUsage,
    cost: Object.freeze({
      status: encoded.status,
      currency: encoded.currency,
      amountMicros,
      priceVersion: encoded.priceVersion,
      pricingSnapshotDigest: encoded.pricingSnapshotDigest,
      calculationRuleVersion: encoded.calculationRuleVersion,
    }),
    recordedAtMs: receipt.recordedAtMs,
    clockFingerprint: receipt.clockFingerprint,
    receiptDigest: receipt.receiptDigest,
  });
}

async function expectCode(run: () => Promise<unknown>, code: string): Promise<void> {
  await expect(run).rejects.toMatchObject({
    name: "ModelDomainError",
    code,
    message: code,
  });
}

describe("FX-ITEM-03-046 usage receipt persist/get", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-046");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.path === "extra-key") {
      expect(() =>
        bindUsageReceiptStoreV1({
          schemaVersion: 1,
          store: { get() {}, commit() {} },
          owner: OWNER,
          list: row.input.list,
        }),
      ).toThrowError(
        expect.objectContaining({
          name: "ModelDomainError",
          code: "MODEL_INPUT_INVALID",
          message: "MODEL_INPUT_INVALID",
        }),
      );
      return;
    }

    const kernel = makeKernel();
    const wrapped = wrapStore(kernel);

    if (row.path === "bind-capture") {
      const store = {
        get: kernel.get,
        commit: kernel.commit,
      };
      const bound = bindStore(store);
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      const receipt = prepareFrom(row.input);
      const persisted = await bound.persist(persistInput(row.input, receipt));
      expect(persisted).not.toBe(receipt);
      expect(Object.isFrozen(persisted)).toBe(true);
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: receipt.ref }));
      expect(got).toEqual(persisted);
      expect((got.cost as Extract<UsageCostV1, { status: "estimated" }>).amountMicros).toBe(13n);
      return;
    }

    const bound = bindStore(wrapped.store);
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.keys(bound)).toEqual(["persist", "get"]);

    if (row.path === "get-miss") {
      await expectCode(
        () => bound.get(Object.freeze({ schemaVersion: 1, ref: row.input.ref })),
        "USAGE_UNAVAILABLE",
      );
      expect(wrapped.counts().commit).toBe(0);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().get).toBe(1);
      return;
    }

    if (row.path === "encode-fail") {
      const receipt = prepareFrom(row.input);
      await expectCode(
        () => bound.persist(persistInput(row.input, brokenCostReceipt(receipt) as UsageReceiptV1)),
        "MODEL_INPUT_INVALID",
      );
      expect(wrapped.counts().commit).toBe(0);
      expect(wrapped.counts().get).toBe(0);
      expect(wrapped.counts().list).toBe(0);
      return;
    }

    if (row.path === "corrupt-cost") {
      const receipt = prepareFrom(row.input);
      const planted = storedFromReceipt(receipt, "01");
      const codec = plantCodec();
      const commitInput = {
        owner: OWNER,
        kind: USAGE_RECEIPT_STORE_KIND,
        id: receipt.ref.id,
        expectedRevision: 0,
        value: planted,
        codec,
      };
      await kernel.commit({
        ...commitInput,
        idempotencyKey: "plant-corrupt",
        inputFingerprint: computeAtomicCommitFingerprint(
          commitInput as Parameters<typeof computeAtomicCommitFingerprint>[0],
        ),
      } as Parameters<typeof kernel.commit>[0]);
      await expectCode(
        () => bound.get(Object.freeze({ schemaVersion: 1, ref: receipt.ref })),
        "STORAGE_CORRUPT",
      );
      expect(wrapped.counts().commit).toBe(0);
      expect(wrapped.counts().list).toBe(0);
      return;
    }

    const receipt = prepareFrom(row.input);
    const persisted = await bound.persist(persistInput(row.input, receipt));
    expect(persisted).not.toBe(receipt);
    expect(Object.isFrozen(persisted)).toBe(true);
    expect(Object.isFrozen(persisted.cost)).toBe(true);

    if (row.path === "persist-get-estimated") {
      expect(persisted.cost.status).toBe("estimated");
      if (persisted.cost.status !== "estimated") return;
      expect(persisted.cost.amountMicros).toBe(13n);
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: receipt.ref }));
      expect(got).toEqual(persisted);
      expect(got).not.toBe(receipt);
      expect(got.cost.status).toBe("estimated");
      if (got.cost.status === "estimated") {
        expect(got.cost.amountMicros).toBe(13n);
      }
      const replayed = await bound.persist(persistInput(row.input, receipt));
      expect(replayed).toEqual(persisted);
      expect(wrapped.counts().commit).toBe(1);
      expect(wrapped.counts().list).toBe(0);
      return;
    }

    if (row.path === "persist-get-unknown") {
      expect(persisted.cost.status).toBe("unknown");
      if (persisted.cost.status !== "unknown") return;
      expect(persisted.cost.amountMicros).toBeNull();
      expect(persisted.cost.reasonCode).toBe("usage_unknown");
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: receipt.ref }));
      expect(got.cost.status).toBe("unknown");
      if (got.cost.status === "unknown") {
        expect(got.cost.amountMicros).toBeNull();
        expect(got.cost.reasonCode).toBe("usage_unknown");
      }
      expect(wrapped.counts().list).toBe(0);
      return;
    }

    if (row.path === "same-attempt-conflict") {
      expect(row.otherInput).toBeDefined();
      const other = prepareFrom(row.otherInput);
      expect(other.ref).toEqual(receipt.ref);
      expect(other.receiptDigest).not.toBe(receipt.receiptDigest);
      await expectCode(
        () => bound.persist(persistInput(row.otherInput, other)),
        "IDEMPOTENCY_CONFLICT",
      );
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: receipt.ref }));
      expect(got).toEqual(persisted);
      expect(wrapped.counts().commit).toBe(1);
      expect(wrapped.counts().list).toBe(0);
    }
  });

  it("source stays application persist/get", () => {
    expect(SOURCE).toContain("encodeUsageCostStoredRecordV1");
    expect(SOURCE).toContain("decodeUsageCostStoredRecordV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("expectedRevision");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("store.list");
    expect(SOURCE).not.toContain("createAtomicStoreKernel");
    expect(SOURCE).not.toContain("storage/atomic-store");
    expect(SOURCE).not.toContain("createRuntimeHostError");
    expect(PORT_SOURCE).toContain("USAGE_RECEIPT_STORE_KIND");
    expect(PORT_SOURCE).toContain("USAGE_RECEIPT_CODEC_ID");
    expect(PORT_SOURCE).not.toContain("function ");
    expect(PORT_SOURCE).not.toContain("appendOnce");
  });
});
