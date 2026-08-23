import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindUsageReceiptCommitV1 } from "../../src/model/application/commit-usage.js";
import { bindUsageReceiptStoreV1 } from "../../src/model/application/usage-receipt-store.js";
import {
  prepareUsageReceiptV1,
  type UsageCostV1,
  type UsageReceiptV1,
} from "../../src/model/domain/usage.js";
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
  fixtureId: "FX-ITEM-03-047";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-receipt-commit-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/application/commit-usage.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "commit-get-estimated",
  "commit-get-unknown",
  "prepare-fail",
  "same-source-replay",
  "same-attempt-conflict",
  "extra-key",
  "bind-capture",
  "get-miss",
] as const;
const OWNER = Object.freeze({
  appId: "prologue.test.item03",
  ownerSubjectId: "item03-usage-013e",
});
const STORE_EPOCH = `sha256:${"ef".repeat(32)}` as const;
const TEXT_ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);

function makeKernel() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function wrapStore(kernel: ReturnType<typeof createAtomicStoreKernel>) {
  let getCalls = 0;
  let commitCalls = 0;
  let listCalls = 0;
  let settleCalls = 0;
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
    settle: () => {
      settleCalls += 1;
      throw new Error("settle-called");
    },
  };
  return {
    store,
    counts: () => Object.freeze({
      get: getCalls,
      commit: commitCalls,
      list: listCalls,
      settle: settleCalls,
    }),
  };
}

function bindCommit(store: object) {
  return bindUsageReceiptCommitV1(Object.freeze({
    schemaVersion: 1,
    store,
    owner: OWNER,
  }));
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

function completeSource(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("missing commit input");
  }
  const source = Object.getOwnPropertyDescriptor(raw, "source")?.value as
    | Record<string, unknown>
    | undefined;
  if (typeof source !== "object" || source === null) {
    throw new Error("missing source object");
  }
  const pricing = source.pricing as Record<string, unknown> | undefined;
  const completed = {
    ...source,
    tokenUsage: completeTokenUsage(source.tokenUsage as Record<string, unknown>),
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
  return prepareUsageReceiptV1(completeSource(raw));
}

function commitInput(raw: unknown) {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("missing commit input");
  }
  return Object.freeze({
    schemaVersion: 1,
    source: completeSource(raw),
    idempotencyKey: Object.getOwnPropertyDescriptor(raw, "idempotencyKey")?.value,
  });
}

async function expectCode(run: () => Promise<unknown>, code: string): Promise<void> {
  await expect(run).rejects.toMatchObject({
    name: "ModelDomainError",
    code,
    message: code,
  });
}

describe("FX-ITEM-03-047 usage receipt commit", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-047");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.path === "extra-key") {
      expect(() =>
        bindUsageReceiptCommitV1({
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
      const bound = bindCommit(store);
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      const prepared = prepareFrom(row.input);
      const committed = await bound.commit(commitInput(row.input));
      expect(committed).toEqual(prepared);
      expect(committed).not.toBe(prepared);
      expect(Object.isFrozen(committed)).toBe(true);
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: committed.ref }));
      expect(got).toEqual(committed);
      expect((got.cost as Extract<UsageCostV1, { status: "estimated" }>).amountMicros).toBe(13n);
      return;
    }

    const bound = bindCommit(wrapped.store);
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.keys(bound)).toEqual(["commit", "get"]);

    if (row.path === "get-miss") {
      await expectCode(
        () => bound.get(Object.freeze({ schemaVersion: 1, ref: row.input.ref })),
        "USAGE_UNAVAILABLE",
      );
      expect(wrapped.counts().commit).toBe(0);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
      return;
    }

    if (row.path === "prepare-fail") {
      await expectCode(
        () => bound.commit(commitInput(row.input)),
        "MODEL_INPUT_INVALID",
      );
      expect(wrapped.counts().commit).toBe(0);
      expect(wrapped.counts().get).toBe(0);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
      return;
    }

    const prepared = prepareFrom(row.input);
    const committed = await bound.commit(commitInput(row.input));
    expect(committed).toEqual(prepared);
    expect(committed).not.toBe(prepared);
    expect(Object.isFrozen(committed)).toBe(true);
    expect(Object.isFrozen(committed.cost)).toBe(true);

    if (row.path === "commit-get-estimated") {
      expect(committed.cost.status).toBe("estimated");
      if (committed.cost.status !== "estimated") return;
      expect(committed.cost.amountMicros).toBe(13n);
      const factoryGot = await bound.get(Object.freeze({ schemaVersion: 1, ref: committed.ref }));
      expect(factoryGot).toEqual(committed);
      const storeGot = await bindStore(wrapped.store).get(
        Object.freeze({ schemaVersion: 1, ref: committed.ref }),
      );
      expect(storeGot).toEqual(committed);
      expect(wrapped.counts().commit).toBe(1);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
      return;
    }

    if (row.path === "commit-get-unknown") {
      expect(committed.cost.status).toBe("unknown");
      if (committed.cost.status !== "unknown") return;
      expect(committed.cost.amountMicros).toBeNull();
      expect(committed.cost.reasonCode).toBe("usage_unknown");
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: committed.ref }));
      expect(got.cost.status).toBe("unknown");
      if (got.cost.status === "unknown") {
        expect(got.cost.amountMicros).toBeNull();
        expect(got.cost.reasonCode).toBe("usage_unknown");
      }
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
      return;
    }

    if (row.path === "same-source-replay") {
      const replayed = await bound.commit(commitInput(row.input));
      expect(replayed).toEqual(committed);
      expect(replayed).toEqual(prepared);
      expect(wrapped.counts().commit).toBe(1);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
      return;
    }

    if (row.path === "same-attempt-conflict") {
      expect(row.otherInput).toBeDefined();
      const otherPrepared = prepareFrom(row.otherInput);
      expect(otherPrepared.ref).toEqual(committed.ref);
      expect(otherPrepared.receiptDigest).not.toBe(committed.receiptDigest);
      await expectCode(
        () => bound.commit(commitInput(row.otherInput)),
        "IDEMPOTENCY_CONFLICT",
      );
      const got = await bound.get(Object.freeze({ schemaVersion: 1, ref: committed.ref }));
      expect(got).toEqual(committed);
      expect(wrapped.counts().commit).toBe(1);
      expect(wrapped.counts().list).toBe(0);
      expect(wrapped.counts().settle).toBe(0);
    }
  });

  it("rejects an observationDigest mismatch before persistence", async () => {
    const wrapped = wrapStore(makeKernel());
    const bound = bindCommit(wrapped.store);
    const source = completeSource(FIXTURE.cases[0]!.input) as Record<string, unknown>;
    const tokenUsage = source.tokenUsage as Record<string, unknown>;
    await expectCode(
      () => bound.commit({
        schemaVersion: 1,
        source: {
          ...source,
          tokenUsage: { ...tokenUsage, observationDigest: `sha256:${"00".repeat(32)}` },
        },
        idempotencyKey: "usage-observation-digest-mismatch",
      }),
      "MODEL_INPUT_INVALID",
    );
    expect(wrapped.counts()).toEqual({ get: 0, commit: 0, list: 0, settle: 0 });
  });

  it("source stays application prepare-then-persist", () => {
    expect(SOURCE).toContain("bindUsageReceiptStoreV1");
    expect(SOURCE).toContain("prepareUsageReceiptV1");
    expect(SOURCE.indexOf("prepareUsageReceiptV1")).toBeLessThan(SOURCE.lastIndexOf("persist"));
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("store.list");
    expect(SOURCE).not.toContain("createAtomicStoreKernel");
    expect(SOURCE).not.toContain("storage/atomic-store");
    expect(SOURCE).not.toContain("createRuntimeHostError");
  });
});
