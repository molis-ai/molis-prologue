import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createPolicyDomainError, type PolicyDomainErrorReason } from "./policy.js";
import type { RuleAction, RuleSource } from "./rule.js";

export interface PolicyRuleSpecificity {
  readonly literalSegmentCount: number;
  readonly wildcardCount: number;
  readonly canonicalPatternByteLength: number;
}

export interface PolicyRuleMatch {
  readonly ruleRef: ExactRef<"permission-rule">;
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly ruleFingerprint: `sha256:${string}`;
  readonly action: RuleAction;
  readonly source: RuleSource;
  readonly hard: boolean;
  readonly targetFingerprint: `sha256:${string}`;
  readonly specificity: PolicyRuleSpecificity;
}

const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const MATCH_KEYS = [
  "ruleRef",
  "ruleSetRef",
  "ruleFingerprint",
  "action",
  "source",
  "hard",
  "targetFingerprint",
  "specificity",
] as const;
const SPECIFICITY_KEYS = [
  "literalSegmentCount",
  "wildcardCount",
  "canonicalPatternByteLength",
] as const;
const SOURCE_RANK: Readonly<Record<RuleSource, number>> = Object.freeze({
  managed: 0,
  runtime: 1,
  project: 2,
  user: 3,
});

function invalid(reasonCode: PolicyDomainErrorReason): never {
  throw createPolicyDomainError({ reasonCode });
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expectedKeys.length) return undefined;
    for (const key of keys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (!lengthDescriptor || !("value" in lengthDescriptor) || !Number.isSafeInteger(lengthDescriptor.value)) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1 || !keys.includes("length")) return undefined;
    const result: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      result.push(descriptor.value);
    }
    return result;
  } catch {
    return undefined;
  }
}

function exactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid("invalid_value");
  return decoded.value;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isAction(value: unknown): value is RuleAction {
  return value === "allow" || value === "ask" || value === "deny";
}

function isSource(value: unknown): value is RuleSource {
  return value === "managed" || value === "runtime" || value === "project" || value === "user";
}

function boundedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= minimum
    && value <= maximum;
}

function canonicalSpecificity(input: unknown): PolicyRuleSpecificity {
  const values = readExactDataValues(input, SPECIFICITY_KEYS);
  if (!values) return invalid("invalid_shape");
  const literalSegmentCount = values[0];
  const wildcardCount = values[1];
  const canonicalPatternByteLength = values[2];
  if (
    !boundedInteger(literalSegmentCount, 0, 257)
    || !boundedInteger(wildcardCount, 0, 257)
    || !boundedInteger(canonicalPatternByteLength, 1, 65_536)
  ) {
    return invalid("invalid_value");
  }
  return Object.freeze({ literalSegmentCount, wildcardCount, canonicalPatternByteLength });
}

function canonicalMatch(input: unknown): PolicyRuleMatch {
  const values = readExactDataValues(input, MATCH_KEYS);
  if (!values) return invalid("invalid_shape");
  const ruleFingerprint = values[2];
  const action = values[3];
  const source = values[4];
  const hard = values[5];
  const targetFingerprint = values[6];
  if (
    !isDigest(ruleFingerprint)
    || !isAction(action)
    || !isSource(source)
    || typeof hard !== "boolean"
    || !isDigest(targetFingerprint)
  ) {
    return invalid("invalid_value");
  }
  if (hard && (source !== "managed" || action !== "deny")) return invalid("invalid_value");
  return Object.freeze({
    ruleRef: exactRef(values[0], "permission-rule"),
    ruleSetRef: exactRef(values[1], "permission-rule-set"),
    ruleFingerprint,
    action,
    source,
    hard,
    targetFingerprint,
    specificity: canonicalSpecificity(values[7]),
  });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameMatch(left: PolicyRuleMatch, right: PolicyRuleMatch): boolean {
  return sameRef(left.ruleRef, right.ruleRef)
    && sameRef(left.ruleSetRef, right.ruleSetRef)
    && left.ruleFingerprint === right.ruleFingerprint
    && left.action === right.action
    && left.source === right.source
    && left.hard === right.hard
    && left.targetFingerprint === right.targetFingerprint
    && left.specificity.literalSegmentCount === right.specificity.literalSegmentCount
    && left.specificity.wildcardCount === right.specificity.wildcardCount
    && left.specificity.canonicalPatternByteLength === right.specificity.canonicalPatternByteLength;
}

function compareCodeUnits(left: string, right: string): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumbersAscending(left: number, right: number): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumbersDescending(left: number, right: number): -1 | 0 | 1 {
  return left > right ? -1 : left < right ? 1 : 0;
}

function compareCanonical(left: PolicyRuleMatch, right: PolicyRuleMatch): -1 | 0 | 1 {
  if (sameRef(left.ruleRef, right.ruleRef)) {
    if (!sameMatch(left, right)) return invalid("rule_collision");
    return 0;
  }
  const sourceOrder = compareNumbersAscending(SOURCE_RANK[left.source], SOURCE_RANK[right.source]);
  if (sourceOrder !== 0) return sourceOrder;
  const literalOrder = compareNumbersDescending(
    left.specificity.literalSegmentCount,
    right.specificity.literalSegmentCount,
  );
  if (literalOrder !== 0) return literalOrder;
  const wildcardOrder = compareNumbersAscending(
    left.specificity.wildcardCount,
    right.specificity.wildcardCount,
  );
  if (wildcardOrder !== 0) return wildcardOrder;
  const byteOrder = compareNumbersDescending(
    left.specificity.canonicalPatternByteLength,
    right.specificity.canonicalPatternByteLength,
  );
  if (byteOrder !== 0) return byteOrder;
  const kindOrder = compareCodeUnits(left.ruleRef.kind, right.ruleRef.kind);
  if (kindOrder !== 0) return kindOrder;
  const idOrder = compareCodeUnits(left.ruleRef.id, right.ruleRef.id);
  if (idOrder !== 0) return idOrder;
  return compareNumbersAscending(left.ruleRef.revision, right.ruleRef.revision);
}

export function comparePolicyRuleMatches(
  left: PolicyRuleMatch,
  right: PolicyRuleMatch,
): -1 | 0 | 1 {
  return compareCanonical(canonicalMatch(left), canonicalMatch(right));
}

export function orderPolicyRuleMatches(input: readonly PolicyRuleMatch[]): readonly PolicyRuleMatch[] {
  const values = readDenseArray(input);
  if (!values) return invalid("invalid_shape");
  const matches = values.map(canonicalMatch);
  const byRef = new Map<string, PolicyRuleMatch>();
  for (const match of matches) {
    const key = `${match.ruleRef.kind}\0${match.ruleRef.id}\0${match.ruleRef.revision}`;
    const existing = byRef.get(key);
    if (existing !== undefined && !sameMatch(existing, match)) return invalid("rule_collision");
    if (existing === undefined) byRef.set(key, match);
  }
  matches.sort(compareCanonical);
  return Object.freeze(matches);
}
