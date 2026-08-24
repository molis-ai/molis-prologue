import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bindMockPolicyEvaluatorV1 } from "../../../src/policy/testing/mock-policy.js";
import { bindMockPolicyKitV1 } from "../../../src/policy/testing/mock-policy-kit.js";
import { bindMockSandboxHostV1 } from "../../../src/policy/testing/mock-sandbox-host.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
  operation?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "clock-expire" | "lose-capability";
  input: Record<string, unknown>;
  advanceByMs?: number;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-022";
  contractVersion: 1;
  digest: `sha256:${string}`;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/mock-policy-kit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/testing/mock-policy-kit.ts", import.meta.url),
  "utf8",
);
const SEVEN_B = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-B.md",
    import.meta.url,
  ),
  "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "clock-expire",
  "lose-capability",
  "bad-clock",
  "extra-key",
]);

const CLOCK_SEED = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const SAMPLE_INPUT = Object.freeze({
  schemaVersion: 1,
  approvalPolicy: "on_request",
  capability: Object.freeze({ kind: "tool", operation: "invoke" }),
  target: Object.freeze({
    kind: "tool",
    toolRef: Object.freeze({ kind: "tool", id: "tool.search", revision: 1 }),
  }),
  rules: Object.freeze([]),
});

const KIT_KEYS = Object.freeze([
  "evaluate",
  "capabilities",
  "apply",
  "assert",
  "revoke",
  "loseCapability",
]);

function makeClock(monotonicMs = 0) {
  return createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 0,
    monotonicMs,
  });
}

function bindKit(clock = makeClock()) {
  return {
    clock,
    result: bindMockPolicyKitV1({
      schemaVersion: 1,
      clock: Object.freeze({
        sample: () => clock.now(),
      }),
    }),
  };
}

function sandboxError(error: unknown, expected: Expected) {
  expect(error).toEqual({
    code: expected.code,
    retry: expected.retry,
    recovery: expected.recovery,
    operation: expected.operation,
  });
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery", "operation"]);
}

describe("WO-ITEM-12-007-D bindMockPolicyKitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "digest",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "advanceByMs")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockPolicyKitV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }

    const { clock, result } = bindKit();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result.value)).toEqual([...KIT_KEYS]);
    const kit = result.value;

    if (row.operation === "bind-ok") {
      const evaluator = bindMockPolicyEvaluatorV1({ schemaVersion: 1 });
      expect(evaluator.status).toBe("ok");
      if (evaluator.status !== "ok") return;
      expect(kit.evaluate(SAMPLE_INPUT)).toEqual(evaluator.value.evaluate(SAMPLE_INPUT));

      const capabilities = await kit.capabilities({ schemaVersion: 1 });
      expect(capabilities.osAdapter).toBe("none");
      expect(capabilities.provenBoundaries).toEqual([]);
      expect(Object.isFrozen(capabilities)).toBe(true);

      const hostClock = makeClock();
      const host = bindMockSandboxHostV1({
        schemaVersion: 1,
        clock: Object.freeze({
          sample: () => hostClock.now(),
        }),
      });
      expect(host.status).toBe("ok");
      if (host.status !== "ok") return;
      const kitSnapshot = await kit.apply(row.input);
      const hostSnapshot = await host.value.apply(row.input);
      expect(kitSnapshot).toEqual(hostSnapshot);
      const kitFact = await kit.assert({
        schemaVersion: 1,
        ref: kitSnapshot.ref,
        rootRef: kitSnapshot.rootRef,
        mode: kitSnapshot.mode,
        expectedCapabilityDigest: kitSnapshot.expectedCapabilityDigest,
      });
      const hostFact = await host.value.assert({
        schemaVersion: 1,
        ref: hostSnapshot.ref,
        rootRef: hostSnapshot.rootRef,
        mode: hostSnapshot.mode,
        expectedCapabilityDigest: hostSnapshot.expectedCapabilityDigest,
      });
      expect(kitFact).toEqual(hostFact);
      return;
    }

    if (row.operation === "clock-expire") {
      const snapshot = await kit.apply(row.input);
      clock.advanceBy(row.advanceByMs ?? 0);
      await expect(
        kit.assert({
          schemaVersion: 1,
          ref: snapshot.ref,
          rootRef: snapshot.rootRef,
          mode: snapshot.mode,
          expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
        }),
      ).rejects.toSatisfy((error) => {
        sandboxError(error, row.expected);
        return true;
      });
      return;
    }

    kit.loseCapability();
    await expect(kit.capabilities(row.input)).rejects.toSatisfy((error) => {
      sandboxError(error, row.expected);
      return true;
    });
  });

  it("rejects accessor, non-Object.prototype, missing sample, and extra factory keys", () => {
    const accessor = {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    };
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    class InputClass {
      schemaVersion = 1;
      clock = { sample: () => makeClock().now() };
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    });
    const symbol = {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, clock: { sample: () => makeClock().now() } },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    const clockAccessor = {
      schemaVersion: 1,
      clock: {},
    };
    Object.defineProperty(clockAccessor.clock, "sample", {
      enumerable: true,
      get() {
        return () => makeClock().now();
      },
    });
    for (const input of [
      accessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      clockAccessor,
      { schemaVersion: 1 },
      { schemaVersion: 2, clock: { sample: () => makeClock().now() } },
      { schemaVersion: 1, clock: { sample: () => makeClock().now() }, list: true },
      { schemaVersion: 1, clock: { sample: () => makeClock().now() }, title: "mock" },
      { schemaVersion: 1, clock: { sample: () => makeClock().now() }, Date: 1 },
      { schemaVersion: 1, clock: makeClock() },
      null,
      [],
      1,
    ]) {
      expect(bindMockPolicyKitV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("bind then mutate original input does not change captured methods", async () => {
    const clock = makeClock(5);
    const input: Record<string, unknown> = {
      schemaVersion: 1,
      clock: {
        sample: () => clock.now(),
      },
    };
    const bound = bindMockPolicyKitV1(input);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    input.schemaVersion = 2;
    input.list = true;
    input.clock = {
      sample: () => {
        throw new Error("mutated-clock");
      },
    };
    const evaluator = bindMockPolicyEvaluatorV1({ schemaVersion: 1 });
    expect(evaluator.status).toBe("ok");
    if (evaluator.status !== "ok") return;
    expect(bound.value.evaluate(SAMPLE_INPUT)).toEqual(evaluator.value.evaluate(SAMPLE_INPUT));
    const snapshot = await bound.value.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: FIXTURE.digest,
      ttlMs: 1000,
      idempotencyKey: "k1",
    });
    expect(snapshot.issuedAtMonotonicMs).toBe(5);
  });

  it("source composes 007-A and 007-C and does not rewrite them", () => {
    expect(SOURCE).toContain("bindMockPolicyEvaluatorV1");
    expect(SOURCE).toContain("bindMockSandboxHostV1");
    expect(SOURCE).not.toContain("evaluatePolicy(");
    expect(SOURCE).not.toContain("compileApplySandboxIntentV1(");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toContain("prologue-sandbox");
    expect(SOURCE).not.toContain('osAdapter: "seatbelt"');
    expect(SOURCE).not.toContain("osAdapter: 'seatbelt'");
    expect(SEVEN_B).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(SEVEN_B).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});
