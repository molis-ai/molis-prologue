import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { evaluatePolicy } from "../../../src/policy/core/application/policy-evaluator.js";
import { bindMockPolicyEvaluatorV1 } from "../../../src/policy/testing/mock-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/mock-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/testing/mock-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "extra-key",
  "extra-key-list",
  "extra-key-title",
  "extra-key-date",
  "schema-not-1",
]);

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

describe("WO-ITEM-12-007-A bindMockPolicyEvaluatorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("bind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = bindMockPolicyEvaluatorV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["evaluate"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(typeof result.value.evaluate).toBe("function");
    expect(result.value.evaluate(SAMPLE_INPUT)).toEqual(evaluatePolicy(SAMPLE_INPUT));
  });

  it("rejects accessor, non-Object.prototype, missing, and symbol extra-key", () => {
    const accessor = {};
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    class InputClass {
      schemaVersion = 1;
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
    });
    const symbol = { schemaVersion: 1 };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1 },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    for (const input of [accessor, new InputClass(), nullPrototype, symbol, exploding, null, [], 1]) {
      expect(bindMockPolicyEvaluatorV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("bind then mutate original input does not change evaluate", () => {
    const input: Record<string, unknown> = { schemaVersion: 1 };
    const bound = bindMockPolicyEvaluatorV1(input);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    input.schemaVersion = 2;
    input.evaluate = (): never => {
      throw new Error("mutated-evaluate");
    };
    input.list = true;
    expect(bound.value.evaluate(SAMPLE_INPUT)).toEqual(evaluatePolicy(SAMPLE_INPUT));
  });

  it("source calls production evaluatePolicy and does not rewrite it", () => {
    expect(SOURCE).toContain("evaluatePolicy(");
    expect(SOURCE).toContain("RUNTIME_OPTIONS_INVALID");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("mock-sandbox-host");
    expect(SOURCE).not.toContain("prologue-sandbox");
    expect(SOURCE).not.toContain("osAdapter");
    expect(SOURCE).not.toContain("orderPolicyRuleMatches");
    expect(SOURCE).not.toContain("matchPolicyRule");
    expect(SOURCE).not.toContain("HARD_DENY_MATCHED");
    expect(SOURCE).not.toContain("POLICY_APPROVAL_DISABLED");
    expect(SOURCE).not.toContain("POLICY_DEFAULT_DENY");
    expect(SOURCE).not.toContain("deny > ask");
  });
});
