import {
  canonicalizeCapabilityDescriptor,
  createPolicyDomainError,
  type ApprovalPolicy,
  type CapabilityDescriptor,
  type PolicyDomainErrorReason,
} from "../domain/policy.js";
import {
  orderPolicyRuleMatches,
  type PolicyRuleMatch,
} from "../domain/decision.js";
import {
  canonicalizePermissionRuleSnapshot,
  matchPolicyRule,
  type PermissionRuleSnapshot,
} from "../domain/rule.js";
import {
  canonicalizePolicyTarget,
  fingerprintPolicyTarget,
  type PolicyTarget,
} from "../domain/target.js";

export interface EvaluatePolicyInput {
  readonly schemaVersion: 1;
  readonly approvalPolicy: ApprovalPolicy;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
  readonly rules: readonly PermissionRuleSnapshot[];
}

export type PolicyDecisionKind = "allow" | "ask" | "deny";

export type PolicyDecisionReasonCode =
  | "HARD_DENY_MATCHED"
  | "POLICY_RULE_DENY"
  | "POLICY_RULE_ASK"
  | "POLICY_RULE_ALLOW"
  | "POLICY_DEFAULT_DENY"
  | "POLICY_APPROVAL_DISABLED";

export interface PolicyEvaluationResult {
  readonly schemaVersion: 1;
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly targetFingerprint: `sha256:${string}`;
  readonly matchedRuleCount: number;
  readonly winner: PolicyRuleMatch | null;
}

const INPUT_KEYS = [
  "schemaVersion",
  "approvalPolicy",
  "capability",
  "target",
  "rules",
] as const;
const MAXIMUM_RULE_COUNT = 1024;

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
    if (
      !lengthDescriptor
      || !("value" in lengthDescriptor)
      || !Number.isSafeInteger(lengthDescriptor.value)
      || lengthDescriptor.value < 0
    ) return undefined;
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

function isApprovalPolicy(value: unknown): value is ApprovalPolicy {
  return value === "untrusted" || value === "on_request" || value === "never";
}

function uniqueRules(values: readonly unknown[]): readonly PermissionRuleSnapshot[] {
  const byId = new Map<string, Map<number, PermissionRuleSnapshot>>();
  const unique: PermissionRuleSnapshot[] = [];
  for (const value of values) {
    const rule = canonicalizePermissionRuleSnapshot(value);
    let byRevision = byId.get(rule.ref.id);
    if (byRevision === undefined) {
      byRevision = new Map<number, PermissionRuleSnapshot>();
      byId.set(rule.ref.id, byRevision);
    }
    const existing = byRevision.get(rule.ref.revision);
    if (existing !== undefined) {
      if (existing.fingerprint !== rule.fingerprint) return invalid("rule_collision");
      continue;
    }
    byRevision.set(rule.ref.revision, rule);
    unique.push(rule);
  }
  return unique;
}

function copyWinner(match: PolicyRuleMatch): PolicyRuleMatch {
  const ruleRef = Object.freeze({
    kind: match.ruleRef.kind,
    id: match.ruleRef.id,
    revision: match.ruleRef.revision,
  });
  const ruleSetRef = Object.freeze({
    kind: match.ruleSetRef.kind,
    id: match.ruleSetRef.id,
    revision: match.ruleSetRef.revision,
  });
  const specificity = Object.freeze({
    literalSegmentCount: match.specificity.literalSegmentCount,
    wildcardCount: match.specificity.wildcardCount,
    canonicalPatternByteLength: match.specificity.canonicalPatternByteLength,
  });
  return Object.freeze({
    ruleRef,
    ruleSetRef,
    ruleFingerprint: match.ruleFingerprint,
    action: match.action,
    source: match.source,
    hard: match.hard,
    targetFingerprint: match.targetFingerprint,
    specificity,
  });
}

function result(
  decision: PolicyDecisionKind,
  reasonCode: PolicyDecisionReasonCode,
  hard: boolean,
  targetFingerprint: `sha256:${string}`,
  matchedRuleCount: number,
  winner: PolicyRuleMatch | null,
): PolicyEvaluationResult {
  return Object.freeze({
    schemaVersion: 1,
    evaluatorVersion: "policy-v1",
    decision,
    reasonCode,
    hard,
    targetFingerprint,
    matchedRuleCount,
    winner: winner === null ? null : copyWinner(winner),
  });
}

export function evaluatePolicy(input: unknown): PolicyEvaluationResult {
  const values = readExactDataValues(input, INPUT_KEYS);
  if (!values) return invalid("invalid_shape");
  const schemaVersion = values[0];
  const approvalPolicy = values[1];
  if (schemaVersion !== 1 || !isApprovalPolicy(approvalPolicy)) return invalid("invalid_value");

  const capability = canonicalizeCapabilityDescriptor(values[2]);
  const target = canonicalizePolicyTarget(values[3]);
  if (capability.kind !== target.kind) return invalid("capability_target_mismatch");

  const rawRules = readDenseArray(values[4]);
  if (!rawRules) return invalid("invalid_shape");
  if (rawRules.length > MAXIMUM_RULE_COUNT) return invalid("invalid_value");
  const rules = uniqueRules(rawRules);

  const matches: PolicyRuleMatch[] = [];
  for (const rule of rules) {
    const match = matchPolicyRule({ rule, capability, target });
    if (match !== null) matches.push(match);
  }
  const ordered = orderPolicyRuleMatches(matches);
  const matchedRuleCount = ordered.length;
  const targetFingerprint = fingerprintPolicyTarget(target);
  const winner = ordered.find((match) => match.hard)
    ?? ordered.find((match) => !match.hard && match.action === "deny")
    ?? ordered.find((match) => match.action === "ask")
    ?? ordered.find((match) => match.action === "allow")
    ?? null;

  if (winner === null) {
    return result(
      "deny",
      "POLICY_DEFAULT_DENY",
      false,
      targetFingerprint,
      matchedRuleCount,
      null,
    );
  }
  if (winner.hard) {
    return result(
      "deny",
      "HARD_DENY_MATCHED",
      true,
      targetFingerprint,
      matchedRuleCount,
      winner,
    );
  }
  if (winner.action === "deny") {
    return result(
      "deny",
      "POLICY_RULE_DENY",
      false,
      targetFingerprint,
      matchedRuleCount,
      winner,
    );
  }
  if (winner.action === "ask") {
    return result(
      approvalPolicy === "never" ? "deny" : "ask",
      approvalPolicy === "never" ? "POLICY_APPROVAL_DISABLED" : "POLICY_RULE_ASK",
      false,
      targetFingerprint,
      matchedRuleCount,
      winner,
    );
  }
  return result(
    "allow",
    "POLICY_RULE_ALLOW",
    false,
    targetFingerprint,
    matchedRuleCount,
    winner,
  );
}
