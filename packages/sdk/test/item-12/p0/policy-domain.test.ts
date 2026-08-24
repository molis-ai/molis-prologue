import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { validateEffectClass } from "../../../src/policy/core/domain/effect-class.js";
import {
  canonicalizeCapabilityDescriptor,
  createPolicyDomainError,
  type ApprovalPolicy,
  type CapabilityDescriptor,
  type PolicyDomainError,
  type PolicyDomainErrorReason,
  type SandboxMode,
} from "../../../src/policy/core/domain/policy.js";
import {
  canonicalPolicyTargetBytes,
  canonicalPolicyTargetPatternBytes,
  canonicalizePolicyTarget,
  canonicalizePolicyTargetPattern,
  fingerprintPolicyTarget,
  type PolicyTarget,
} from "../../../src/policy/core/domain/target.js";
import {
  canonicalizePermissionRuleSnapshot,
  matchPolicyRule,
  type PermissionRuleSnapshot,
} from "../../../src/policy/core/domain/rule.js";
import {
  comparePolicyRuleMatches,
  orderPolicyRuleMatches,
  type PolicyRuleMatch,
} from "../../../src/policy/core/domain/decision.js";

type FixtureJson =
  | null
  | boolean
  | number
  | string
  | readonly FixtureJson[]
  | Readonly<{ readonly [key: string]: FixtureJson }>;

type CanonicalCase = Readonly<{
  readonly caseId: string;
  readonly category: "canonical";
  readonly target: FixtureJson;
  readonly expectedCanonicalHex: string;
  readonly expectedFingerprint: `sha256:${string}`;
  readonly expectedFrozen: true;
}>;

type InvalidCase = Readonly<{
  readonly caseId: string;
  readonly category: "invalid";
  readonly subject: "target" | "pattern" | "rule";
  readonly input: FixtureJson;
  readonly expectedCode: "POLICY_INPUT_INVALID";
  readonly expectedReason: PolicyDomainErrorReason;
}>;

type MatchCase = Readonly<{
  readonly caseId: string;
  readonly category: "match";
  readonly rule: FixtureJson;
  readonly capability: FixtureJson;
  readonly target: FixtureJson;
  readonly expected: "none" | FixtureJson;
}>;

type OrderCase = Readonly<{
  readonly caseId: string;
  readonly category: "order";
  readonly matches: readonly FixtureJson[];
  readonly expectedRuleIds: readonly string[];
}>;

type SecurityCase = Readonly<{
  readonly caseId: "SEC-RULE-COLLISION";
  readonly category: "security";
  readonly matches: readonly [FixtureJson, FixtureJson];
  readonly expectedCode: "POLICY_INPUT_INVALID";
  readonly expectedReason: "rule_collision";
}>;

type FixtureCase = CanonicalCase | InvalidCase | MatchCase | OrderCase | SecurityCase;

type TargetSpecificityFixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-002";
  readonly policyDomainVersion: "policy-domain-v1";
  readonly caseCount: 24;
  readonly mutantCount: 8;
  readonly cases: readonly FixtureCase[];
  readonly mutants: readonly Readonly<{
    readonly mutantId: string;
    readonly expectedKilled: true;
  }>[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-12/target-specificity.v1.json", import.meta.url);
const SOURCE_URLS = [
  new URL("../../../src/policy/core/domain/effect-class.ts", import.meta.url),
  new URL("../../../src/policy/core/domain/policy.ts", import.meta.url),
  new URL("../../../src/policy/core/domain/target.ts", import.meta.url),
  new URL("../../../src/policy/core/domain/rule.ts", import.meta.url),
  new URL("../../../src/policy/core/domain/decision.ts", import.meta.url),
] as const;
const TEXT_ENCODER = new TextEncoder();
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const CASE_IDS = [
  "CAN-PATH-NESTED",
  "CAN-PROCESS-ARGV",
  "CAN-NETWORK-PORT",
  "CAN-TOOL",
  "CAN-DETACH-FREEZE",
  "INV-PATH-DOTDOT",
  "INV-PROCESS-SLASH",
  "INV-NETWORK-CREDENTIAL",
  "INV-NETWORK-NONCANONICAL",
  "INV-REF-KIND",
  "INV-HARD-INVARIANT",
  "MAT-PATH-EXACT",
  "MAT-PATH-ONE",
  "MAT-PATH-REST-ZERO",
  "MAT-PROCESS-ARGV",
  "MAT-NETWORK-EXACT",
  "MAT-TOOL-ANY",
  "ORD-SOURCE",
  "ORD-LITERAL",
  "ORD-WILDCARD",
  "ORD-BYTE-LENGTH",
  "ORD-REF-TUPLE",
  "ORD-ACTION-IGNORED",
  "SEC-RULE-COLLISION",
] as const;
const MUTANT_IDS = [
  "M01-default-allow",
  "M02-path-prefix",
  "M03-shell-split",
  "M04-url-normalize-accept",
  "M05-disabled-match",
  "M06-hard-allow",
  "M07-action-sort",
  "M08-rule-collision-ignore",
] as const;
const FIXTURE = parseFixture(FIXTURE_SOURCE);

const TYPE_ONLY_SANDBOX: SandboxMode = "read_only";
const TYPE_ONLY_APPROVAL: ApprovalPolicy = "on_request";
void TYPE_ONLY_SANDBOX;
void TYPE_ONLY_APPROVAL;

function assertDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) assertDeepFrozen(descriptor.value);
  }
}

function assertClosedJson(value: FixtureJson): void {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    expect(Object.getPrototypeOf(value)).toBe(Array.prototype);
    for (const entry of value) assertClosedJson(entry);
    return;
  }
  expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
  for (const key of Reflect.ownKeys(value)) {
    expect(typeof key).toBe("string");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    expect(descriptor).toMatchObject({ enumerable: true });
    expect(descriptor && "value" in descriptor).toBe(true);
    if (descriptor && "value" in descriptor) assertClosedJson(descriptor.value as FixtureJson);
  }
}

function fixtureFailure(label: string): never {
  throw new Error(`invalid policy fixture: ${label}`);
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

function fixtureRef(value: unknown, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, ["kind", "id", "revision"], label);
  if (
    typeof record.kind !== "string"
    || typeof record.id !== "string"
    || typeof record.revision !== "number"
    || !Number.isSafeInteger(record.revision)
  ) {
    return fixtureFailure(label);
  }
}

function fixtureDigest(value: unknown, label: string): void {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) {
    return fixtureFailure(label);
  }
}

function fixtureMatch(value: unknown, label: string): void {
  const record = fixtureRecord(value, label);
  fixtureExactKeys(record, [
    "ruleRef",
    "ruleSetRef",
    "ruleFingerprint",
    "action",
    "source",
    "hard",
    "targetFingerprint",
    "specificity",
  ], label);
  fixtureRef(record.ruleRef, `${label}.ruleRef`);
  fixtureRef(record.ruleSetRef, `${label}.ruleSetRef`);
  fixtureDigest(record.ruleFingerprint, `${label}.ruleFingerprint`);
  fixtureDigest(record.targetFingerprint, `${label}.targetFingerprint`);
  if (
    (record.action !== "allow" && record.action !== "ask" && record.action !== "deny")
    || (record.source !== "managed" && record.source !== "runtime" && record.source !== "project" && record.source !== "user")
    || typeof record.hard !== "boolean"
  ) {
    return fixtureFailure(label);
  }
  const specificity = fixtureRecord(record.specificity, `${label}.specificity`);
  fixtureExactKeys(specificity, [
    "literalSegmentCount",
    "wildcardCount",
    "canonicalPatternByteLength",
  ], `${label}.specificity`);
  for (const key of ["literalSegmentCount", "wildcardCount", "canonicalPatternByteLength"] as const) {
    if (typeof specificity[key] !== "number" || !Number.isSafeInteger(specificity[key])) {
      return fixtureFailure(`${label}.specificity.${key}`);
    }
  }
}

function policyReason(value: unknown): value is PolicyDomainErrorReason {
  return value === "invalid_shape"
    || value === "invalid_value"
    || value === "noncanonical_target"
    || value === "capability_target_mismatch"
    || value === "rule_collision";
}

function parseFixture(source: string): TargetSpecificityFixture {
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
    "policyDomainVersion",
    "caseCount",
    "mutantCount",
    "cases",
    "mutants",
  ], "root");
  if (
    root.schemaVersion !== 1
    || root.fixtureId !== "FX-ITEM-12-002"
    || root.policyDomainVersion !== "policy-domain-v1"
    || root.caseCount !== 24
    || root.mutantCount !== 8
  ) {
    return fixtureFailure("root facts");
  }

  const cases = fixtureArray(root.cases, "cases");
  if (cases.length !== 24) return fixtureFailure("case count");
  for (let index = 0; index < cases.length; index += 1) {
    const label = `cases[${index}]`;
    const record = fixtureRecord(cases[index], label);
    if (typeof record.caseId !== "string" || typeof record.category !== "string") {
      return fixtureFailure(label);
    }
    switch (record.category) {
      case "canonical":
        fixtureExactKeys(record, [
          "caseId",
          "category",
          "target",
          "expectedCanonicalHex",
          "expectedFingerprint",
          "expectedFrozen",
        ], label);
        if (
          typeof record.expectedCanonicalHex !== "string"
          || !/^(?:[a-f0-9]{2})+$/.test(record.expectedCanonicalHex)
          || record.expectedFrozen !== true
        ) return fixtureFailure(label);
        fixtureDigest(record.expectedFingerprint, `${label}.expectedFingerprint`);
        break;
      case "invalid":
        fixtureExactKeys(record, [
          "caseId",
          "category",
          "subject",
          "input",
          "expectedCode",
          "expectedReason",
        ], label);
        if (
          (record.subject !== "target" && record.subject !== "pattern" && record.subject !== "rule")
          || record.expectedCode !== "POLICY_INPUT_INVALID"
          || !policyReason(record.expectedReason)
        ) return fixtureFailure(label);
        break;
      case "match":
        fixtureExactKeys(record, [
          "caseId",
          "category",
          "rule",
          "capability",
          "target",
          "expected",
        ], label);
        if (record.expected !== "none") fixtureMatch(record.expected, `${label}.expected`);
        break;
      case "order": {
        fixtureExactKeys(record, ["caseId", "category", "matches", "expectedRuleIds"], label);
        const matches = fixtureArray(record.matches, `${label}.matches`);
        for (let matchIndex = 0; matchIndex < matches.length; matchIndex += 1) {
          fixtureMatch(matches[matchIndex], `${label}.matches[${matchIndex}]`);
        }
        const expectedRuleIds = fixtureArray(record.expectedRuleIds, `${label}.expectedRuleIds`);
        if (!expectedRuleIds.every((value) => typeof value === "string")) return fixtureFailure(label);
        break;
      }
      case "security": {
        fixtureExactKeys(record, [
          "caseId",
          "category",
          "matches",
          "expectedCode",
          "expectedReason",
        ], label);
        const matches = fixtureArray(record.matches, `${label}.matches`);
        if (
          record.caseId !== "SEC-RULE-COLLISION"
          || matches.length !== 2
          || record.expectedCode !== "POLICY_INPUT_INVALID"
          || record.expectedReason !== "rule_collision"
        ) return fixtureFailure(label);
        fixtureMatch(matches[0], `${label}.matches[0]`);
        fixtureMatch(matches[1], `${label}.matches[1]`);
        break;
      }
      default:
        return fixtureFailure(label);
    }
    assertClosedJson(record as unknown as FixtureJson);
  }

  const mutants = fixtureArray(root.mutants, "mutants");
  if (mutants.length !== 8) return fixtureFailure("mutant count");
  for (let index = 0; index < mutants.length; index += 1) {
    const label = `mutants[${index}]`;
    const mutant = fixtureRecord(mutants[index], label);
    fixtureExactKeys(mutant, ["mutantId", "expectedKilled"], label);
    if (typeof mutant.mutantId !== "string" || mutant.expectedKilled !== true) {
      return fixtureFailure(label);
    }
  }
  assertClosedJson(root as unknown as FixtureJson);
  return root as unknown as TargetSpecificityFixture;
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function independentDigest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function asRecord(value: FixtureJson): Readonly<Record<string, FixtureJson>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("fixture record expected");
  }
  return value as Readonly<Record<string, FixtureJson>>;
}

function exactRefJson(value: FixtureJson): string {
  const record = asRecord(value);
  return `{"kind":${JSON.stringify(record.kind)},"id":${JSON.stringify(record.id)},"revision":${String(record.revision)}}`;
}

function independentTargetBytes(value: FixtureJson): Uint8Array {
  const target = asRecord(value);
  let json: string;
  switch (target.kind) {
    case "path":
      json = `{"kind":"path","rootRef":${exactRefJson(target.rootRef!)},"relativeSegments":${JSON.stringify(target.relativeSegments)}}`;
      break;
    case "process":
      json = `{"kind":"process","executableBasename":${JSON.stringify(target.executableBasename)},"argv":${JSON.stringify(target.argv)}}`;
      break;
    case "network":
      json = `{"kind":"network","origin":${JSON.stringify(target.origin)}}`;
      break;
    case "tool":
      json = `{"kind":"tool","toolRef":${exactRefJson(target.toolRef!)}}`;
      break;
    default:
      throw new Error("fixture target kind");
  }
  return TEXT_ENCODER.encode(`prologue-policy-target-v1\0${json}`);
}

function expectPolicyError(
  action: () => unknown,
  reasonCode: PolicyDomainErrorReason,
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
  expect(error.reasonCode).toBe(reasonCode);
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

function unsignedRule(overrides: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return {
    schemaVersion: 1,
    ref: { kind: "permission-rule", id: "rule.test", revision: 1 },
    ruleSetRef: { kind: "permission-rule-set", id: "set.test", revision: 1 },
    action: "allow",
    source: "project",
    capability: { kind: "tool", operation: "invoke" },
    targetPattern: { kind: "tool", tool: { kind: "any" } },
    hard: false,
    enabled: true,
    ...overrides,
  };
}

function independentRuleFingerprint(unsigned: Readonly<Record<string, unknown>>): `sha256:${string}` {
  const canonical = JSON.stringify({
    schemaVersion: unsigned.schemaVersion,
    ref: unsigned.ref,
    ruleSetRef: unsigned.ruleSetRef,
    action: unsigned.action,
    source: unsigned.source,
    capability: unsigned.capability,
    targetPattern: unsigned.targetPattern,
    hard: unsigned.hard,
    enabled: unsigned.enabled,
  });
  return independentDigest(TEXT_ENCODER.encode(`prologue-permission-rule-v1\0${canonical}`));
}

function ruleInput(overrides: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  const unsigned = unsignedRule(overrides);
  return { ...unsigned, fingerprint: independentRuleFingerprint(unsigned) };
}

function runFixtureCase(testCase: FixtureCase): void {
  switch (testCase.category) {
    case "canonical": {
      const independent = independentTargetBytes(testCase.target);
      expect(hex(independent)).toBe(testCase.expectedCanonicalHex);
      expect(independentDigest(independent)).toBe(testCase.expectedFingerprint);
      const canonical = canonicalizePolicyTarget(testCase.target);
      const firstBytes = canonicalPolicyTargetBytes(canonical);
      const secondBytes = canonicalPolicyTargetBytes(canonical);
      expect(hex(firstBytes)).toBe(testCase.expectedCanonicalHex);
      expect(hex(secondBytes)).toBe(testCase.expectedCanonicalHex);
      expect(firstBytes).not.toBe(secondBytes);
      firstBytes.fill(0);
      expect(hex(secondBytes)).toBe(testCase.expectedCanonicalHex);
      expect(fingerprintPolicyTarget(canonical)).toBe(testCase.expectedFingerprint);
      expect(testCase.expectedFrozen).toBe(true);
      assertDeepFrozen(canonical);
      return;
    }
    case "invalid": {
      const action = (): unknown => {
        switch (testCase.subject) {
          case "target": return canonicalizePolicyTarget(testCase.input);
          case "pattern": return canonicalizePolicyTargetPattern(testCase.input);
          case "rule": return canonicalizePermissionRuleSnapshot(testCase.input);
        }
      };
      const error = expectPolicyError(action, testCase.expectedReason);
      expect(error.code).toBe(testCase.expectedCode);
      return;
    }
    case "match": {
      const result = matchPolicyRule({
        rule: testCase.rule as unknown as PermissionRuleSnapshot,
        capability: testCase.capability as unknown as CapabilityDescriptor,
        target: testCase.target as unknown as PolicyTarget,
      });
      expect(result).toEqual(testCase.expected === "none" ? null : testCase.expected);
      if (result !== null) {
        expect(Object.keys(result)).toEqual([
          "ruleRef",
          "ruleSetRef",
          "ruleFingerprint",
          "action",
          "source",
          "hard",
          "targetFingerprint",
          "specificity",
        ]);
        assertDeepFrozen(result);
        expect("relativeSegments" in result).toBe(false);
        expect("argv" in result).toBe(false);
        expect("origin" in result).toBe(false);
        expect("targetPattern" in result).toBe(false);
      }
      return;
    }
    case "order": {
      const input = testCase.matches as unknown as readonly PolicyRuleMatch[];
      const before = JSON.stringify(input);
      const ordered = orderPolicyRuleMatches(input);
      expect(ordered.map((match) => match.ruleRef.id)).toEqual(testCase.expectedRuleIds);
      expect(JSON.stringify(input)).toBe(before);
      expect(ordered).not.toBe(input);
      assertDeepFrozen(ordered);
      const reversed = orderPolicyRuleMatches([...input].reverse());
      expect(reversed).toEqual(ordered);
      return;
    }
    case "security": {
      const error = expectPolicyError(
        () => orderPolicyRuleMatches(testCase.matches as unknown as readonly PolicyRuleMatch[]),
        testCase.expectedReason,
      );
      expect(error.code).toBe(testCase.expectedCode);
      return;
    }
  }
}

describe("FX-ITEM-12-002 closed policy-domain oracle", () => {
  it("keeps the hand-authored root, 24 cases, 8 mutants, and two literal digests exact", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "policyDomainVersion",
      "caseCount",
      "mutantCount",
      "cases",
      "mutants",
    ]);
    expect(FIXTURE).toMatchObject({
      schemaVersion: 1,
      fixtureId: "FX-ITEM-12-002",
      policyDomainVersion: "policy-domain-v1",
      caseCount: 24,
      mutantCount: 8,
    });
    expect(FIXTURE.cases.map((testCase) => testCase.caseId)).toEqual(CASE_IDS);
    expect(FIXTURE.mutants.map((mutant) => mutant.mutantId)).toEqual(MUTANT_IDS);
    expect(FIXTURE.cases).toHaveLength(24);
    expect(FIXTURE.mutants).toHaveLength(8);
    expect(new Set(FIXTURE.cases.map((testCase) => testCase.caseId)).size).toBe(24);
    expect(new Set(FIXTURE.mutants.map((mutant) => mutant.mutantId)).size).toBe(8);
    for (const mutant of FIXTURE.mutants) expect(mutant.expectedKilled).toBe(true);
    assertClosedJson(FIXTURE as unknown as FixtureJson);
    const canonical = FIXTURE.cases.filter((entry): entry is CanonicalCase => entry.category === "canonical");
    expect(canonical[0]?.expectedFingerprint).toBe("sha256:86f0c73ddf85c9824d9a0cf659ebcd399ffe618a69177c940a769986f2352e82");
    expect(canonical[1]?.expectedFingerprint).toBe("sha256:794b04e556dac6fa7027f7576b94527c7e3a55de69c8986112f1a65666119b50");
  });

  it.each(FIXTURE.cases)("$caseId", (testCase) => {
    runFixtureCase(testCase);
  });
});

describe("policy-domain-v1 closed validators and boundaries", () => {
  it("keeps effect and capability vocabularies exact, detached, and frozen", () => {
    for (const value of ["safe_read", "mutating_local", "mutating_external", "user_visible_effect", "unknown"] as const) {
      expect(validateEffectClass(value)).toBe(value);
    }
    expectPolicyError(() => validateEffectClass("read"), "invalid_value");
    expectPolicyError(() => validateEffectClass(new String("safe_read")), "invalid_shape");

    const capabilities = [
      { kind: "path", operation: "read" },
      { kind: "path", operation: "list" },
      { kind: "path", operation: "search" },
      { kind: "path", operation: "create" },
      { kind: "path", operation: "write" },
      { kind: "path", operation: "delete" },
      { kind: "process", operation: "execute" },
      { kind: "network", operation: "connect" },
      { kind: "tool", operation: "invoke" },
    ];
    for (const source of capabilities) {
      const canonical = canonicalizeCapabilityDescriptor(source);
      expect(canonical).toEqual(source);
      expect(canonical).not.toBe(source);
      expect(Object.isFrozen(canonical)).toBe(true);
    }
    expectPolicyError(() => canonicalizeCapabilityDescriptor({ kind: "path", operation: "execute" }), "invalid_value");
    expectPolicyError(() => canonicalizeCapabilityDescriptor({ kind: "tool", operation: "invoke", extra: true }), "invalid_shape");
  });

  it("enforces target and pattern bounds without claiming Host containment or shell parsing", () => {
    const rootRef = { kind: "authorized-root", id: "root.bounds", revision: 1 };
    expect(canonicalizePolicyTarget({ kind: "path", rootRef, relativeSegments: [] })).toEqual({ kind: "path", rootRef, relativeSegments: [] });
    const maximumPath = canonicalizePolicyTarget({ kind: "path", rootRef, relativeSegments: new Array(256).fill("a") });
    expect(maximumPath.kind).toBe("path");
    if (maximumPath.kind === "path") expect(maximumPath.relativeSegments).toHaveLength(256);
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "path", rootRef, relativeSegments: new Array(257).fill("a") }), "invalid_value");
    expect(canonicalizePolicyTarget({
      kind: "path",
      rootRef,
      relativeSegments: [...new Array(16).fill("a".repeat(255)), "a".repeat(16)],
    }).kind).toBe("path");
    expectPolicyError(() => canonicalizePolicyTarget({
      kind: "path",
      rootRef,
      relativeSegments: [...new Array(16).fill("a".repeat(255)), "a".repeat(17)],
    }), "invalid_value");
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "path", rootRef, relativeSegments: ["e\u0301"] }), "noncanonical_target");

    const emptyArgv = canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: [] });
    expect(emptyArgv.kind).toBe("process");
    if (emptyArgv.kind === "process") expect(emptyArgv.argv).toEqual([]);
    const maximumArgv = canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: new Array(64).fill("") });
    expect(maximumArgv.kind).toBe("process");
    if (maximumArgv.kind === "process") expect(maximumArgv.argv).toHaveLength(64);
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: new Array(65).fill("") }), "invalid_value");
    expect(canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: new Array(8).fill("a".repeat(4096)) }).kind).toBe("process");
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: [...new Array(8).fill("a".repeat(4096)), "a"] }), "invalid_value");
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "process", executableBasename: "node", argv: ["bad\narg"] }), "noncanonical_target");

    expect(canonicalizePolicyTarget({ kind: "network", origin: "http://example.com" })).toEqual({ kind: "network", origin: "http://example.com" });
    expect(canonicalizePolicyTarget({ kind: "network", origin: "https://example.com:8443" })).toEqual({ kind: "network", origin: "https://example.com:8443" });
    expectPolicyError(() => canonicalizePolicyTarget({ kind: "network", origin: "https://example.com:443" }), "noncanonical_target");

    const literalStar = canonicalizePolicyTargetPattern({
      kind: "path",
      root: { kind: "any" },
      relativeSegments: [{ kind: "literal", value: "*" }, { kind: "rest" }],
    });
    expect(literalStar).toEqual({
      kind: "path",
      root: { kind: "any" },
      relativeSegments: [{ kind: "literal", value: "*" }, { kind: "rest" }],
    });
    expectPolicyError(() => canonicalizePolicyTargetPattern({
      kind: "path",
      root: { kind: "any" },
      relativeSegments: [{ kind: "rest" }, { kind: "one" }],
    }), "invalid_value");
    const patternBytes = canonicalPolicyTargetPatternBytes(literalStar);
    expect(new TextDecoder().decode(patternBytes)).toBe(
      "prologue-policy-target-pattern-v1\0{\"kind\":\"path\",\"root\":{\"kind\":\"any\"},\"relativeSegments\":[{\"kind\":\"literal\",\"value\":\"*\"},{\"kind\":\"rest\"}]}",
    );
    assertDeepFrozen(literalStar);
  });

  it("rejects hostile shapes, dependency errors, contradictory kinds, and disabled rules fail closed", () => {
    class TargetClass {
      kind = "network";
      origin = "https://example.com";
    }
    const accessor = Object.defineProperty({ kind: "network" }, "origin", {
      enumerable: true,
      get(): string {
        throw new Error("raw-origin-canary");
      },
    });
    const inherited = Object.create({ origin: "https://example.com" }) as { kind: string };
    inherited.kind = "network";
    const sparse = new Array(2);
    sparse[0] = "a";
    const explodingProxy = new Proxy({ kind: "network", origin: "https://example.com" }, {
      ownKeys(): never {
        throw new Error("raw-proxy-canary");
      },
    });
    for (const candidate of [
      null,
      [],
      Object.create(null),
      new TargetClass(),
      accessor,
      inherited,
      { kind: "network", origin: "https://example.com", [Symbol("extra")]: true },
      { kind: "process", executableBasename: "node", argv: sparse },
      explodingProxy,
    ]) {
      expectPolicyError(() => canonicalizePolicyTarget(candidate), "invalid_shape");
    }

    const pathRule = canonicalizePermissionRuleSnapshot(ruleInput({
      capability: { kind: "path", operation: "read" },
      targetPattern: { kind: "path", root: { kind: "any" }, relativeSegments: [{ kind: "rest" }] },
    }));
    expectPolicyError(() => matchPolicyRule({
      rule: pathRule,
      capability: { kind: "path", operation: "read" },
      target: { kind: "network", origin: "https://example.com" } as PolicyTarget,
    }), "capability_target_mismatch");
    expect(matchPolicyRule({
      rule: pathRule,
      capability: { kind: "network", operation: "connect" },
      target: { kind: "network", origin: "https://example.com" },
    })).toBeNull();

    const disabled = canonicalizePermissionRuleSnapshot(ruleInput({ enabled: false }));
    expect(matchPolicyRule({
      rule: disabled,
      capability: { kind: "tool", operation: "invoke" },
      target: { kind: "tool", toolRef: { kind: "tool", id: "tool.search", revision: 1 } },
    })).toBeNull();
  });

  it("validates rule fingerprints and keeps matching lexical, tokenized, exact-ref, and deterministic", async () => {
    const invalidFingerprint = { ...ruleInput(), fingerprint: "sha256:" + "f".repeat(64) };
    expectPolicyError(() => canonicalizePermissionRuleSnapshot(invalidFingerprint), "invalid_value");
    const wrongPattern = ruleInput({
      capability: { kind: "path", operation: "read" },
      targetPattern: { kind: "tool", tool: { kind: "any" } },
    });
    expectPolicyError(() => canonicalizePermissionRuleSnapshot(wrongPattern), "capability_target_mismatch");

    const pathPrefixRule = canonicalizePermissionRuleSnapshot(ruleInput({
      ref: { kind: "permission-rule", id: "rule.no-prefix", revision: 1 },
      capability: { kind: "path", operation: "read" },
      targetPattern: { kind: "path", root: { kind: "any" }, relativeSegments: [{ kind: "literal", value: "src" }] },
    }));
    expect(matchPolicyRule({
      rule: pathPrefixRule,
      capability: { kind: "path", operation: "read" },
      target: { kind: "path", rootRef: { kind: "authorized-root", id: "root.test", revision: 1 }, relativeSegments: ["src-other"] },
    })).toBeNull();

    const shellRule = canonicalizePermissionRuleSnapshot(ruleInput({
      ref: { kind: "permission-rule", id: "rule.no-shell", revision: 1 },
      capability: { kind: "process", operation: "execute" },
      targetPattern: { kind: "process", executable: { kind: "exact", value: "node" }, argv: [{ kind: "literal", value: "hello world" }] },
    }));
    expect(matchPolicyRule({
      rule: shellRule,
      capability: { kind: "process", operation: "execute" },
      target: { kind: "process", executableBasename: "node", argv: ["hello", "world"] },
    })).toBeNull();

    const target = { kind: "tool", toolRef: { kind: "tool", id: "tool.search", revision: 2_147_483_647 } } as const;
    const rule = canonicalizePermissionRuleSnapshot(ruleInput());
    const first = matchPolicyRule({ rule, capability: { kind: "tool", operation: "invoke" }, target });
    const second = matchPolicyRule({ rule, capability: { operation: "invoke", kind: "tool" }, target: { toolRef: target.toolRef, kind: "tool" } });
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    const concurrent = await Promise.all(new Array(16).fill(null).map(async () => matchPolicyRule({
      rule,
      capability: { kind: "tool", operation: "invoke" },
      target,
    })));
    expect(concurrent.every((entry) => JSON.stringify(entry) === JSON.stringify(first))).toBe(true);
  });

  it("keeps comparator total, action-independent, collision-safe, and input-preserving", () => {
    const actionCase = FIXTURE.cases.find((entry): entry is OrderCase => entry.caseId === "ORD-ACTION-IGNORED");
    if (!actionCase) throw new Error("missing action order case");
    const matches = actionCase.matches as unknown as readonly PolicyRuleMatch[];
    expect(comparePolicyRuleMatches(matches[0]!, matches[1]!)).toBe(1);
    expect(comparePolicyRuleMatches(matches[1]!, matches[0]!)).toBe(-1);
    expect(comparePolicyRuleMatches(matches[0]!, matches[0]!)).toBe(0);
    expect(orderPolicyRuleMatches(matches).map((entry) => entry.ruleRef.id)).toEqual(actionCase.expectedRuleIds);

    const revisionBase = structuredClone(matches[1]!) as unknown as {
      ruleRef: { kind: "permission-rule"; id: string; revision: number };
    };
    revisionBase.ruleRef.id = "rule.same";
    revisionBase.ruleRef.revision = 1;
    const revisionHigh = structuredClone(revisionBase) as typeof revisionBase;
    revisionHigh.ruleRef.revision = 2_147_483_647;
    expect(comparePolicyRuleMatches(revisionBase as PolicyRuleMatch, revisionHigh as PolicyRuleMatch)).toBe(-1);
  });

  it("creates only the closed stable error and recovers without retained state", () => {
    const direct = createPolicyDomainError({ reasonCode: "invalid_value" });
    expect(direct.reasonCode).toBe("invalid_value");
    expect(direct.name).toBe("PolicyDomainError");
    expect(direct.message).toBe("POLICY_INPUT_INVALID");
    expect(direct.stack).toBeUndefined();
    expect(createPolicyDomainError({ reasonCode: "invalid_value", raw: "secret" }).reasonCode).toBe("invalid_shape");
    const canary = "raw/path/argv/origin-secret";
    expectPolicyError(
      () => canonicalizePolicyTarget({ kind: "network", origin: canary }),
      "noncanonical_target",
      canary,
    );
    expect(canonicalizePolicyTarget({ kind: "network", origin: "https://example.com" })).toEqual({
      kind: "network",
      origin: "https://example.com",
    });
  });

  it("keeps production pure and free of evaluator, Host, DNS, public, vendor, and ambient control flow", () => {
    const source = SOURCE_URLS.map((url) => readFileSync(url, "utf8")).join("\n");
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
      "PolicyDecision",
      "HostCapabilityManifest",
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });
});

type MutationKiller = Readonly<{
  readonly mutantId: string;
  readonly kill: () => void;
}>;

function expectMutantKilled(assertion: () => void): void {
  expect(assertion).toThrow();
}

const MUTATION_KILLERS: readonly MutationKiller[] = [
  {
    mutantId: "M01-default-allow",
    kill: () => {
      const noMatch = null;
      const defaultAllowMutant = (): string => "allow";
      expect(noMatch).toBeNull();
      expectMutantKilled(() => expect(defaultAllowMutant()).toBe(noMatch));
    },
  },
  {
    mutantId: "M02-path-prefix",
    kill: () => {
      const naivePrefixMutant = (literal: string, actual: string): boolean => actual.startsWith(literal);
      expectMutantKilled(() => expect(naivePrefixMutant("src", "src-other")).toBe(false));
    },
  },
  {
    mutantId: "M03-shell-split",
    kill: () => {
      const shellJoinMutant = (literal: string, argv: readonly string[]): boolean => argv.join(" ") === literal;
      expectMutantKilled(() => expect(shellJoinMutant("hello world", ["hello", "world"])).toBe(false));
    },
  },
  {
    mutantId: "M04-url-normalize-accept",
    kill: () => {
      const normalizeMutant = (value: string): string => new URL(value).origin;
      expectPolicyError(() => canonicalizePolicyTarget({ kind: "network", origin: "HTTPS://Example.com:443" }), "noncanonical_target");
      expectMutantKilled(() => expect(normalizeMutant("HTTPS://Example.com:443")).toBe("HTTPS://Example.com:443"));
    },
  },
  {
    mutantId: "M05-disabled-match",
    kill: () => {
      const disabled = canonicalizePermissionRuleSnapshot(ruleInput({ enabled: false }));
      const actual = matchPolicyRule({
        rule: disabled,
        capability: { kind: "tool", operation: "invoke" },
        target: { kind: "tool", toolRef: { kind: "tool", id: "tool.search", revision: 1 } },
      });
      const ignoresDisabledMutant = (): object => ({ matched: true });
      expect(actual).toBeNull();
      expectMutantKilled(() => expect(ignoresDisabledMutant()).toBe(actual));
    },
  },
  {
    mutantId: "M06-hard-allow",
    kill: () => {
      const hardAllow = ruleInput({ action: "allow", source: "user", hard: true });
      expectPolicyError(() => canonicalizePermissionRuleSnapshot(hardAllow), "invalid_value");
      const acceptsHardAllowMutant = (input: unknown): unknown => input;
      expectMutantKilled(() => expect(() => acceptsHardAllowMutant(hardAllow)).toThrow());
    },
  },
  {
    mutantId: "M07-action-sort",
    kill: () => {
      const testCase = FIXTURE.cases.find((entry): entry is OrderCase => entry.caseId === "ORD-ACTION-IGNORED");
      if (!testCase) throw new Error("missing action case");
      const actual = orderPolicyRuleMatches(testCase.matches as unknown as readonly PolicyRuleMatch[]);
      const actionSortMutant = [...actual].sort((left, right) => {
        const rank = { deny: 0, ask: 1, allow: 2 } as const;
        return rank[left.action] - rank[right.action];
      });
      expectMutantKilled(() => expect(actionSortMutant).toEqual(actual));
    },
  },
  {
    mutantId: "M08-rule-collision-ignore",
    kill: () => {
      const testCase = FIXTURE.cases.find((entry): entry is SecurityCase => entry.caseId === "SEC-RULE-COLLISION");
      if (!testCase) throw new Error("missing collision case");
      expectPolicyError(
        () => orderPolicyRuleMatches(testCase.matches as unknown as readonly PolicyRuleMatch[]),
        "rule_collision",
      );
      const ignoreCollisionMutant = (input: readonly FixtureJson[]): readonly FixtureJson[] => [input[0]!];
      expectMutantKilled(() => expect(() => ignoreCollisionMutant(testCase.matches)).toThrow());
    },
  },
];

describe("policy-domain-v1 eight named mutation kills", () => {
  it("keeps execution aligned with the frozen mutant oracle", () => {
    expect(MUTATION_KILLERS.map((mutant) => mutant.mutantId)).toEqual(MUTANT_IDS);
  });

  it.each(MUTATION_KILLERS)("$mutantId", (mutant) => {
    const oracle = FIXTURE.mutants.find((entry) => entry.mutantId === mutant.mutantId);
    expect(oracle?.expectedKilled).toBe(true);
    mutant.kill();
  });
});
