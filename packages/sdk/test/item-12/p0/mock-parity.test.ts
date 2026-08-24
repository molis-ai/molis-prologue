import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { evaluatePolicy } from "../../../src/policy/core/application/policy-evaluator.js";
import type { PolicyDomainError } from "../../../src/policy/core/domain/policy.js";
import { bindMockPolicyEvaluatorV1 } from "../../../src/policy/testing/mock-policy.js";

type DecisionCase = Readonly<{
  readonly caseId: string;
  readonly category: "decision";
  readonly input: unknown;
  readonly expected: unknown;
}>;

type InvalidCase = Readonly<{
  readonly caseId: string;
  readonly category: "invalid";
  readonly input: unknown;
  readonly expectedCode: "POLICY_INPUT_INVALID";
  readonly expectedReason: string;
}>;

type MatrixCase = DecisionCase | InvalidCase;

type PolicyMatrixFixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-001";
  readonly evaluatorVersion: "policy-v1";
  readonly caseCount: 14;
  readonly mutantCount: 8;
  readonly cases: readonly MatrixCase[];
}>;

const MATRIX = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/policy-matrix.v1.json", import.meta.url), "utf8"),
) as PolicyMatrixFixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/testing/mock-policy.ts", import.meta.url),
  "utf8",
);

function bindEvaluate() {
  const bound = bindMockPolicyEvaluatorV1({ schemaVersion: 1 });
  expect(bound.status).toBe("ok");
  if (bound.status !== "ok") throw new Error("bind");
  return bound.value.evaluate;
}

function captureError(action: () => unknown): PolicyDomainError {
  try {
    action();
  } catch (error) {
    return error as PolicyDomainError;
  }
  throw new Error("expected PolicyDomainError");
}

describe("WO-ITEM-12-007-A mock / production evaluatePolicy parity", () => {
  it("reads FX-ITEM-12-001 without changing its closed 14/8 identity", () => {
    expect(MATRIX.fixtureId).toBe("FX-ITEM-12-001");
    expect(MATRIX.caseCount).toBe(14);
    expect(MATRIX.mutantCount).toBe(8);
    expect(MATRIX.cases).toHaveLength(14);
    expect(MATRIX.cases.filter((entry) => entry.category === "decision")).toHaveLength(11);
    expect(MATRIX.cases.filter((entry) => entry.category === "invalid")).toHaveLength(3);
  });

  it.each(MATRIX.cases.filter((entry): entry is DecisionCase => entry.category === "decision"))(
    "parity $caseId",
    (testCase) => {
      const evaluate = bindEvaluate();
      const production = evaluatePolicy(testCase.input);
      const mock = evaluate(testCase.input);
      expect(mock).toEqual(production);
      expect(mock).toEqual(testCase.expected);
      expect(mock.decision).toBe(production.decision);
      expect(mock.reasonCode).toBe(production.reasonCode);
      expect(mock.hard).toBe(production.hard);
      expect(mock.targetFingerprint).toBe(production.targetFingerprint);
      expect(mock.matchedRuleCount).toBe(production.matchedRuleCount);
      expect(mock.winner).toEqual(production.winner);
    },
  );

  it.each(MATRIX.cases.filter((entry): entry is InvalidCase => entry.category === "invalid"))(
    "throw-parity $caseId",
    (testCase) => {
      const evaluate = bindEvaluate();
      const production = captureError(() => evaluatePolicy(testCase.input));
      const mock = captureError(() => evaluate(testCase.input));
      expect(production.name).toBe("PolicyDomainError");
      expect(mock.name).toBe(production.name);
      expect(mock.code).toBe(production.code);
      expect(mock.reasonCode).toBe(production.reasonCode);
      expect(mock.reasonCode).toBe(testCase.expectedReason);
      expect(mock.code).toBe(testCase.expectedCode);
      expect(mock.message).toBe(production.message);
      expect(mock.category).toBe(production.category);
      expect(mock.retryable).toBe(production.retryable);
      expect(mock.recovery).toBe(production.recovery);
    },
  );

  it("throw-parity keeps hostile factory-irrelevant evaluate input on PolicyDomainError", () => {
    const evaluate = bindEvaluate();
    const production = captureError(() => evaluatePolicy({ schemaVersion: 1, extra: true }));
    const mock = captureError(() => evaluate({ schemaVersion: 1, extra: true }));
    expect(mock.reasonCode).toBe(production.reasonCode);
    expect(mock.code).toBe("POLICY_INPUT_INVALID");
  });

  it("no-rewrite: source calls evaluatePolicy( and does not rearrange precedence", () => {
    expect(SOURCE).toContain("evaluatePolicy(");
    expect(SOURCE).not.toContain("orderPolicyRuleMatches");
    expect(SOURCE).not.toContain("matchPolicyRule");
    expect(SOURCE).not.toContain("HARD_DENY_MATCHED");
    expect(SOURCE).not.toContain("POLICY_RULE_DENY");
    expect(SOURCE).not.toContain("POLICY_RULE_ASK");
    expect(SOURCE).not.toContain("POLICY_RULE_ALLOW");
    expect(SOURCE).not.toContain("POLICY_DEFAULT_DENY");
    expect(SOURCE).not.toContain("POLICY_APPROVAL_DISABLED");
    expect(SOURCE).not.toContain("deny > ask");
    expect(SOURCE).not.toContain("first-match");
  });
});
