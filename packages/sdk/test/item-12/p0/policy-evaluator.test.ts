import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  evaluatePolicy,
  type EvaluatePolicyInput,
  type PolicyDecisionKind,
  type PolicyDecisionReasonCode,
  type PolicyEvaluationResult,
} from "../../../src/policy/core/application/policy-evaluator.js";
import type { PolicyDomainError, PolicyDomainErrorReason } from "../../../src/policy/core/domain/policy.js";

type FixtureJson =
  | null
  | boolean
  | number
  | string
  | readonly FixtureJson[]
  | Readonly<{ readonly [key: string]: FixtureJson }>;

type MatrixErrorReason =
  | "invalid_shape"
  | "invalid_value"
  | "capability_target_mismatch"
  | "rule_collision";

type DecisionCase = Readonly<{
  readonly caseId: string;
  readonly category: "decision";
  readonly input: FixtureJson;
  readonly expected: FixtureJson;
}>;

type InvalidCase = Readonly<{
  readonly caseId: string;
  readonly category: "invalid";
  readonly input: FixtureJson;
  readonly expectedCode: "POLICY_INPUT_INVALID";
  readonly expectedReason: MatrixErrorReason;
}>;

type MatrixCase = DecisionCase | InvalidCase;

type PolicyMatrixFixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-001";
  readonly evaluatorVersion: "policy-v1";
  readonly caseCount: 14;
  readonly mutantCount: 8;
  readonly cases: readonly MatrixCase[];
  readonly mutants: readonly Readonly<{
    readonly mutantId: string;
    readonly expectedKilled: true;
  }>[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-12/policy-matrix.v1.json", import.meta.url);
const SOURCE_URL = new URL("../../../src/policy/core/application/policy-evaluator.ts", import.meta.url);
const CASE_IDS = [
  "EVAL-HARD-DENY-WINS",
  "EVAL-DENY-WINS",
  "EVAL-ASK-WINS",
  "EVAL-ALLOW",
  "EVAL-DEFAULT-DENY",
  "EVAL-NEVER-ASK-DENY",
  "EVAL-NEVER-ALLOW",
  "EVAL-NEVER-DENY",
  "EVAL-WINNER-TOTAL-ORDER",
  "EVAL-DUPLICATE-COLLAPSE",
  "EVAL-DISABLED-UNMATCHED",
  "INV-OUTER-EXTRA",
  "INV-CAPABILITY-TARGET",
  "INV-RULE-COLLISION",
] as const;
const MUTANT_IDS = [
  "M01-default-allow",
  "M02-allow-over-deny",
  "M03-allow-over-ask",
  "M04-specificity-over-action",
  "M05-hard-deny-ignored",
  "M06-never-ask-survives",
  "M07-first-match-winner",
  "M08-rule-collision-hidden",
] as const;
const RESULT_KEYS = [
  "schemaVersion",
  "evaluatorVersion",
  "decision",
  "reasonCode",
  "hard",
  "targetFingerprint",
  "matchedRuleCount",
  "winner",
] as const;
const WINNER_KEYS = [
  "ruleRef",
  "ruleSetRef",
  "ruleFingerprint",
  "action",
  "source",
  "hard",
  "targetFingerprint",
  "specificity",
] as const;
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = parseFixture(FIXTURE_SOURCE);

const TYPE_ONLY_INPUT: EvaluatePolicyInput | undefined = undefined;
const TYPE_ONLY_DECISION: PolicyDecisionKind = "deny";
const TYPE_ONLY_REASON: PolicyDecisionReasonCode = "POLICY_DEFAULT_DENY";
const TYPE_ONLY_RESULT: PolicyEvaluationResult | undefined = undefined;
void TYPE_ONLY_INPUT;
void TYPE_ONLY_DECISION;
void TYPE_ONLY_REASON;
void TYPE_ONLY_RESULT;

function fixtureFailure(label: string): never {
  throw new Error(`invalid policy matrix fixture: ${label}`);
}

function fixtureRecord(value: unknown, label: string): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fixtureFailure(label);
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return fixtureFailure(label);
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return fixtureFailure(label);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return fixtureFailure(label);
      }
    }
  } catch {
    return fixtureFailure(label);
  }
  return value as Readonly<Record<string, unknown>>;
}

function fixtureExactKeys(
  record: Readonly<Record<string, unknown>>,
  expectedKeys: readonly string[],
  label: string,
): void {
  const keys = Reflect.ownKeys(record);
  if (
    keys.length !== expectedKeys.length
    || !keys.every((key, index) => key === expectedKeys[index])
  ) {
    return fixtureFailure(label);
  }
}

function fixtureArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return fixtureFailure(label);
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== value.length + 1 || !keys.includes("length")) return fixtureFailure(label);
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return fixtureFailure(label);
    }
  }
  return value;
}

function assertClosedJson(value: unknown, label: string): void {
  if (value === null || typeof value !== "object") {
    if (
      value !== null
      && typeof value !== "boolean"
      && typeof value !== "number"
      && typeof value !== "string"
    ) return fixtureFailure(label);
    if (typeof value === "number" && !Number.isFinite(value)) return fixtureFailure(label);
    return;
  }
  if (Array.isArray(value)) {
    const entries = fixtureArray(value, label);
    for (let index = 0; index < entries.length; index += 1) {
      assertClosedJson(entries[index], `${label}[${index}]`);
    }
    return;
  }
  const record = fixtureRecord(value, label);
  for (const key of Reflect.ownKeys(record)) {
    assertClosedJson(record[key as string], `${label}.${String(key)}`);
  }
}

function fixtureDigest(value: unknown, label: string): void {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) {
    return fixtureFailure(label);
  }
}

function fixtureExactRef(value: unknown, kind: string, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, ["kind", "id", "revision"], label);
  if (
    record.kind !== kind
    || typeof record.id !== "string"
    || typeof record.revision !== "number"
    || !Number.isSafeInteger(record.revision)
  ) return fixtureFailure(label);
}

function fixtureSpecificity(value: unknown, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, [
    "literalSegmentCount",
    "wildcardCount",
    "canonicalPatternByteLength",
  ], label);
  for (const key of ["literalSegmentCount", "wildcardCount", "canonicalPatternByteLength"] as const) {
    if (typeof record[key] !== "number" || !Number.isSafeInteger(record[key]) || record[key] < 0) {
      return fixtureFailure(`${label}.${key}`);
    }
  }
}

function fixtureWinner(value: unknown, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, WINNER_KEYS, label);
  fixtureExactRef(record.ruleRef, "permission-rule", `${label}.ruleRef`);
  fixtureExactRef(record.ruleSetRef, "permission-rule-set", `${label}.ruleSetRef`);
  fixtureDigest(record.ruleFingerprint, `${label}.ruleFingerprint`);
  fixtureDigest(record.targetFingerprint, `${label}.targetFingerprint`);
  if (
    (record.action !== "allow" && record.action !== "ask" && record.action !== "deny")
    || (record.source !== "managed" && record.source !== "runtime" && record.source !== "project" && record.source !== "user")
    || typeof record.hard !== "boolean"
  ) return fixtureFailure(label);
  fixtureSpecificity(record.specificity, `${label}.specificity`);
}

function isDecision(value: unknown): value is PolicyDecisionKind {
  return value === "allow" || value === "ask" || value === "deny";
}

function isDecisionReason(value: unknown): value is PolicyDecisionReasonCode {
  return value === "HARD_DENY_MATCHED"
    || value === "POLICY_RULE_DENY"
    || value === "POLICY_RULE_ASK"
    || value === "POLICY_RULE_ALLOW"
    || value === "POLICY_DEFAULT_DENY"
    || value === "POLICY_APPROVAL_DISABLED";
}

function isMatrixErrorReason(value: unknown): value is MatrixErrorReason {
  return value === "invalid_shape"
    || value === "invalid_value"
    || value === "capability_target_mismatch"
    || value === "rule_collision";
}

function fixtureExpectedResult(value: unknown, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, RESULT_KEYS, label);
  fixtureDigest(record.targetFingerprint, `${label}.targetFingerprint`);
  if (
    record.schemaVersion !== 1
    || record.evaluatorVersion !== "policy-v1"
    || !isDecision(record.decision)
    || !isDecisionReason(record.reasonCode)
    || typeof record.hard !== "boolean"
    || typeof record.matchedRuleCount !== "number"
    || !Number.isSafeInteger(record.matchedRuleCount)
    || record.matchedRuleCount < 0
    || record.matchedRuleCount > 1024
  ) return fixtureFailure(label);
  if (record.winner !== null) fixtureWinner(record.winner, `${label}.winner`);
}

function parseFixture(source: string): PolicyMatrixFixture {
  let decoded: unknown;
  try {
    decoded = JSON.parse(source) as unknown;
  } catch {
    return fixtureFailure("json");
  }
  const root = fixtureRecord(decoded, "root");
  fixtureExactKeys(root, [
    "schemaVersion",
    "fixtureId",
    "evaluatorVersion",
    "caseCount",
    "mutantCount",
    "cases",
    "mutants",
  ], "root");
  if (
    root.schemaVersion !== 1
    || root.fixtureId !== "FX-ITEM-12-001"
    || root.evaluatorVersion !== "policy-v1"
    || root.caseCount !== 14
    || root.mutantCount !== 8
  ) return fixtureFailure("root literals");

  const cases = fixtureArray(root.cases, "cases");
  if (cases.length !== 14) return fixtureFailure("case count");
  for (let index = 0; index < cases.length; index += 1) {
    const label = `cases[${index}]`;
    const record = fixtureRecord(cases[index], label);
    if (record.caseId !== CASE_IDS[index]) return fixtureFailure(`${label}.caseId`);
    if (record.category === "decision") {
      fixtureExactKeys(record, ["caseId", "category", "input", "expected"], label);
      assertClosedJson(record.input, `${label}.input`);
      fixtureExpectedResult(record.expected, `${label}.expected`);
    } else if (record.category === "invalid") {
      fixtureExactKeys(record, [
        "caseId",
        "category",
        "input",
        "expectedCode",
        "expectedReason",
      ], label);
      assertClosedJson(record.input, `${label}.input`);
      if (record.expectedCode !== "POLICY_INPUT_INVALID" || !isMatrixErrorReason(record.expectedReason)) {
        return fixtureFailure(label);
      }
    } else {
      return fixtureFailure(`${label}.category`);
    }
  }

  const mutants = fixtureArray(root.mutants, "mutants");
  if (mutants.length !== 8) return fixtureFailure("mutant count");
  for (let index = 0; index < mutants.length; index += 1) {
    const label = `mutants[${index}]`;
    const mutant = fixtureRecord(mutants[index], label);
    fixtureExactKeys(mutant, ["mutantId", "expectedKilled"], label);
    if (mutant.mutantId !== MUTANT_IDS[index] || mutant.expectedKilled !== true) {
      return fixtureFailure(label);
    }
  }
  assertClosedJson(root, "root");
  return root as unknown as PolicyMatrixFixture;
}

function expectPolicyError(
  action: () => unknown,
  expectedReason: PolicyDomainErrorReason,
  rawCanary?: string,
): PolicyDomainError {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const error = caught as PolicyDomainError;
  expect(error.name).toBe("PolicyDomainError");
  expect(error.message).toBe("POLICY_INPUT_INVALID");
  expect(error.code).toBe("POLICY_INPUT_INVALID");
  expect(error.category).toBe("validation");
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.reasonCode).toBe(expectedReason);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  expect(Object.keys(error)).toEqual(["code", "category", "retryable", "recovery", "reasonCode"]);
  expect(Object.isFrozen(error)).toBe(true);
  if (rawCanary !== undefined) {
    expect(String(error)).not.toContain(rawCanary);
    expect(JSON.stringify(error)).not.toContain(rawCanary);
  }
  return error;
}

function assertDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) assertDeepFrozen(descriptor.value);
  }
}

function assertResultShape(result: PolicyEvaluationResult): void {
  expect(Object.keys(result)).toEqual(RESULT_KEYS);
  assertDeepFrozen(result);
  if (result.winner !== null) {
    expect(Object.keys(result.winner)).toEqual(WINNER_KEYS);
    expect(Object.keys(result.winner.specificity)).toEqual([
      "literalSegmentCount",
      "wildcardCount",
      "canonicalPatternByteLength",
    ]);
    for (const forbidden of [
      "target",
      "targetPattern",
      "relativeSegments",
      "argv",
      "origin",
      "toolRef",
      "capability",
      "enabled",
    ]) expect(forbidden in result.winner).toBe(false);
  }
}

function decisionCase(caseId: string): DecisionCase {
  const found = FIXTURE.cases.find(
    (entry): entry is DecisionCase => entry.category === "decision" && entry.caseId === caseId,
  );
  if (!found) throw new Error(`missing decision case: ${caseId}`);
  return found;
}

function invalidCase(caseId: string): InvalidCase {
  const found = FIXTURE.cases.find(
    (entry): entry is InvalidCase => entry.category === "invalid" && entry.caseId === caseId,
  );
  if (!found) throw new Error(`missing invalid case: ${caseId}`);
  return found;
}

function clonedRecord(value: FixtureJson): Record<string, unknown> {
  return structuredClone(fixtureRecord(value, "fixture input")) as Record<string, unknown>;
}

function ruleArray(input: FixtureJson): readonly unknown[] {
  const record = fixtureRecord(input, "fixture input");
  return fixtureArray(record.rules, "fixture input rules");
}

function withRules(input: FixtureJson, rules: readonly unknown[]): Readonly<Record<string, unknown>> {
  const cloned = clonedRecord(input);
  return { ...cloned, rules };
}

describe("FX-ITEM-12-001 closed policy matrix", () => {
  it("keeps the hand-authored root, fixed 14 cases, and fixed 8 mutants exact", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "evaluatorVersion",
      "caseCount",
      "mutantCount",
      "cases",
      "mutants",
    ]);
    expect(FIXTURE.cases.map((entry) => entry.caseId)).toEqual(CASE_IDS);
    expect(FIXTURE.mutants.map((entry) => entry.mutantId)).toEqual(MUTANT_IDS);
    expect(FIXTURE.cases.filter((entry) => entry.category === "decision")).toHaveLength(11);
    expect(FIXTURE.cases.filter((entry) => entry.category === "invalid")).toHaveLength(3);
    expect(new Set(FIXTURE.cases.map((entry) => entry.caseId)).size).toBe(14);
    expect(new Set(FIXTURE.mutants.map((entry) => entry.mutantId)).size).toBe(8);
    for (const mutant of FIXTURE.mutants) expect(mutant.expectedKilled).toBe(true);

    const targetKinds = new Set(
      FIXTURE.cases
        .filter((entry): entry is DecisionCase => entry.category === "decision")
        .map((entry) => fixtureRecord(fixtureRecord(entry.input, "input").target, "target").kind),
    );
    expect(targetKinds).toEqual(new Set(["path", "process", "network", "tool"]));
  });

  it.each(FIXTURE.cases)("$caseId", (testCase) => {
    if (testCase.category === "invalid") {
      const error = expectPolicyError(() => evaluatePolicy(testCase.input), testCase.expectedReason);
      expect(error.code).toBe(testCase.expectedCode);
      return;
    }

    const first = evaluatePolicy(testCase.input);
    const second = evaluatePolicy(testCase.input);
    expect(first).toEqual(testCase.expected);
    expect(second).toEqual(testCase.expected);
    expect(second).not.toBe(first);
    if (first.winner !== null && second.winner !== null) expect(second.winner).not.toBe(first.winner);
    assertResultShape(first);
    assertResultShape(second);

    const reversed = withRules(testCase.input, [...ruleArray(testCase.input)].reverse());
    expect(evaluatePolicy(reversed)).toEqual(testCase.expected);
  });
});

describe("policy-v1 closed input, bounds, determinism, recovery, and safety", () => {
  it("rejects hostile outer shapes, sparse rules, invalid schema, and invalid approval safely", () => {
    class InputClass {
      schemaVersion = 1;
      approvalPolicy = "on_request";
      capability = { kind: "tool", operation: "invoke" };
      target = { kind: "tool", toolRef: { kind: "tool", id: "tool.search", revision: 1 } };
      rules: readonly unknown[] = [];
    }
    const missing = clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input);
    delete missing.rules;
    const symbol = clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input);
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const accessor = clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input);
    Object.defineProperty(accessor, "rules", {
      enumerable: true,
      get(): never {
        throw new Error("raw-accessor-canary");
      },
    });
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, missing, { rules: [] });
    const explodingProxy = new Proxy(clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input), {
      ownKeys(): never {
        throw new Error("raw-proxy-canary");
      },
    });
    const sparse = new Array(2);
    sparse[0] = ruleArray(decisionCase("EVAL-ALLOW").input)[0];
    const sparseInput = withRules(decisionCase("EVAL-ALLOW").input, sparse);
    const invalidSchema = { ...clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input), schemaVersion: 2 };
    const invalidApproval = { ...clonedRecord(decisionCase("EVAL-DEFAULT-DENY").input), approvalPolicy: "always" };
    for (const input of [
      null,
      [],
      new InputClass(),
      missing,
      symbol,
      accessor,
      nullPrototype,
      explodingProxy,
      sparseInput,
    ]) expectPolicyError(() => evaluatePolicy(input), "invalid_shape");
    expectPolicyError(() => evaluatePolicy(invalidSchema), "invalid_value");
    expectPolicyError(() => evaluatePolicy(invalidApproval), "invalid_value");
  });

  it("enforces 0, 1024, and 1025 rules before matching and collapses 1024 identical snapshots", () => {
    const empty = decisionCase("EVAL-DEFAULT-DENY");
    expect(evaluatePolicy(empty.input)).toEqual(empty.expected);
    const allow = decisionCase("EVAL-ALLOW");
    const rule = ruleArray(allow.input)[0];
    if (rule === undefined) throw new Error("missing boundary rule");
    const maximum = evaluatePolicy(withRules(allow.input, new Array(1024).fill(rule)));
    expect(maximum).toEqual(allow.expected);
    expect(maximum.matchedRuleCount).toBe(1);
    expectPolicyError(
      () => evaluatePolicy(withRules(allow.input, new Array(1025).fill({ invalid: "matcher-must-not-run" }))),
      "invalid_value",
    );
  });

  it("is input-order independent, concurrent, detached from caller mutation, and recoverable", async () => {
    const testCase = decisionCase("EVAL-WINNER-TOTAL-ORDER");
    const mutable = clonedRecord(testCase.input);
    const result = evaluatePolicy(mutable);
    const before = JSON.stringify(result);
    const mutableTarget = fixtureRecord(mutable.target, "mutable target") as Record<string, unknown>;
    mutableTarget.toolRef = { kind: "tool", id: "tool.mutated", revision: 1 };
    const mutableRules = mutable.rules;
    if (!Array.isArray(mutableRules)) throw new Error("mutable rules expected");
    mutableRules.splice(0, mutableRules.length);
    expect(JSON.stringify(result)).toBe(before);
    expect(result).toEqual(testCase.expected);

    const concurrent = await Promise.all(new Array(16).fill(null).map(async () => evaluatePolicy(testCase.input)));
    expect(concurrent.every((entry) => JSON.stringify(entry) === JSON.stringify(testCase.expected))).toBe(true);
    expect(new Set(concurrent.map((entry) => entry)).size).toBe(16);

    expectPolicyError(() => evaluatePolicy({}), "invalid_shape");
    expect(evaluatePolicy(testCase.input)).toEqual(testCase.expected);
  });

  it("returns only bounded safe winner facts and emits safe accepted errors", () => {
    const pathCase = decisionCase("EVAL-HARD-DENY-WINS");
    const result = evaluatePolicy(pathCase.input);
    const serialized = JSON.stringify(result);
    for (const raw of ["root.workspace", "src", "index.ts", "relativeSegments", "targetPattern"]) {
      expect(serialized).not.toContain(raw);
    }
    const canary = "raw-origin-secret.example";
    const hostile = {
      schemaVersion: 1,
      approvalPolicy: "on_request",
      capability: { kind: "network", operation: "connect" },
      target: { kind: "network", origin: `https://user@${canary}` },
      rules: [],
    };
    expectPolicyError(() => evaluatePolicy(hostile), "noncanonical_target", canary);
  });

  it("keeps the evaluator pure and free of later-owner or ambient control flow", () => {
    const source = readFileSync(SOURCE_URL, "utf8");
    for (const forbidden of [
      "fetch(",
      "node:fs",
      "node:dns",
      "Date.now",
      "Math.random",
      "localeCompare",
      "process.env",
      "Adeptify",
      "PolicyReceipt",
      "ApprovalLedger",
      "HostCapabilityManifest",
      "AdminRepository",
      "Promise",
      "async ",
    ]) expect(source).not.toContain(forbidden);
  });
});

type MutationKiller = Readonly<{
  readonly mutantId: string;
  readonly kill: () => void;
}>;

function expectMutantKilled(assertion: () => void): void {
  expect(assertion).toThrow();
}

function expectedRecord(testCase: DecisionCase): Readonly<Record<string, unknown>> {
  return fixtureRecord(testCase.expected, `${testCase.caseId}.expected`);
}

const MUTATION_KILLERS: readonly MutationKiller[] = [
  {
    mutantId: "M01-default-allow",
    kill: () => {
      const testCase = decisionCase("EVAL-DEFAULT-DENY");
      const mutant = { ...expectedRecord(testCase), decision: "allow" };
      expectMutantKilled(() => expect(mutant).toEqual(testCase.expected));
    },
  },
  {
    mutantId: "M02-allow-over-deny",
    kill: () => {
      const testCase = decisionCase("EVAL-DENY-WINS");
      const mutant = { ...expectedRecord(testCase), decision: "allow", reasonCode: "POLICY_RULE_ALLOW" };
      expectMutantKilled(() => expect(mutant).toEqual(testCase.expected));
    },
  },
  {
    mutantId: "M03-allow-over-ask",
    kill: () => {
      const testCase = decisionCase("EVAL-ASK-WINS");
      const mutant = { ...expectedRecord(testCase), decision: "allow", reasonCode: "POLICY_RULE_ALLOW" };
      expectMutantKilled(() => expect(mutant).toEqual(testCase.expected));
    },
  },
  {
    mutantId: "M04-specificity-over-action",
    kill: () => {
      const testCase = decisionCase("EVAL-DENY-WINS");
      const actual = evaluatePolicy(testCase.input);
      const firstRule = fixtureRecord(ruleArray(testCase.input)[0], "specific allow");
      const firstRef = fixtureRecord(firstRule.ref, "specific allow ref");
      expectMutantKilled(() => expect(firstRef.id).toBe(actual.winner?.ruleRef.id));
    },
  },
  {
    mutantId: "M05-hard-deny-ignored",
    kill: () => {
      const testCase = decisionCase("EVAL-HARD-DENY-WINS");
      const mutant = { ...expectedRecord(testCase), hard: false, reasonCode: "POLICY_RULE_DENY" };
      expectMutantKilled(() => expect(mutant).toEqual(testCase.expected));
    },
  },
  {
    mutantId: "M06-never-ask-survives",
    kill: () => {
      const testCase = decisionCase("EVAL-NEVER-ASK-DENY");
      const mutant = { ...expectedRecord(testCase), decision: "ask", reasonCode: "POLICY_RULE_ASK" };
      expectMutantKilled(() => expect(mutant).toEqual(testCase.expected));
    },
  },
  {
    mutantId: "M07-first-match-winner",
    kill: () => {
      const testCase = decisionCase("EVAL-HARD-DENY-WINS");
      const actual = evaluatePolicy(testCase.input);
      const firstRule = fixtureRecord(ruleArray(testCase.input)[0], "first rule");
      const firstRef = fixtureRecord(firstRule.ref, "first rule ref");
      expectMutantKilled(() => expect(firstRef.id).toBe(actual.winner?.ruleRef.id));
    },
  },
  {
    mutantId: "M08-rule-collision-hidden",
    kill: () => {
      const testCase = invalidCase("INV-RULE-COLLISION");
      const hidden = withRules(testCase.input, [ruleArray(testCase.input)[0]]);
      expect(evaluatePolicy(hidden).reasonCode).toBe("POLICY_DEFAULT_DENY");
      expectMutantKilled(() => expect(() => evaluatePolicy(testCase.input)).not.toThrow());
    },
  },
];

describe("policy-v1 eight named mutation kills", () => {
  it("keeps each test-only killer aligned with the fixture expectedKilled oracle", () => {
    expect(MUTATION_KILLERS.map((entry) => entry.mutantId)).toEqual(MUTANT_IDS);
  });

  it.each(MUTATION_KILLERS)("$mutantId", (mutant) => {
    const oracle = FIXTURE.mutants.find((entry) => entry.mutantId === mutant.mutantId);
    expect(oracle?.expectedKilled).toBe(true);
    mutant.kill();
  });
});
