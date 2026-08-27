import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  canonicalizeCapabilityDescriptor,
  createPolicyDomainError,
  type CapabilityDescriptor,
  type PolicyDomainErrorReason,
} from "./policy.js";
import {
  canonicalPolicyTargetPatternBytes,
  canonicalizePolicyTarget,
  canonicalizePolicyTargetPattern,
  fingerprintPolicyTarget,
  type PolicyPatternAtom,
  type PolicyRefSelector,
  type PolicyTarget,
  type PolicyTargetPattern,
  type PolicyTextSelector,
} from "./target.js";
import type { PolicyRuleMatch, PolicyRuleSpecificity } from "./decision.js";

export type RuleAction = "allow" | "ask" | "deny";
export type RuleSource = "managed" | "runtime" | "project" | "user";

export interface PermissionRuleSnapshot {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule">;
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly action: RuleAction;
  readonly source: RuleSource;
  readonly capability: CapabilityDescriptor;
  readonly targetPattern: PolicyTargetPattern;
  readonly hard: boolean;
  readonly enabled: boolean;
  readonly fingerprint: `sha256:${string}`;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const RULE_PREFIX = "prologue-permission-rule-v1\0";
const PATTERN_PREFIX = "prologue-policy-target-pattern-v1\0";
const RULE_KEYS = [
  "schemaVersion",
  "ref",
  "ruleSetRef",
  "action",
  "source",
  "capability",
  "targetPattern",
  "hard",
  "enabled",
  "fingerprint",
] as const;
const MATCH_INPUT_KEYS = ["rule", "capability", "target"] as const;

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

function exactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid("invalid_value");
  return decoded.value;
}

function isAction(value: unknown): value is RuleAction {
  return value === "allow" || value === "ask" || value === "deny";
}

function isSource(value: unknown): value is RuleSource {
  return value === "managed" || value === "runtime" || value === "project" || value === "user";
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function refJson(ref: ExactRef<string>): string {
  return `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`;
}

function capabilityJson(capability: CapabilityDescriptor): string {
  return `{"kind":${JSON.stringify(capability.kind)},"operation":${JSON.stringify(capability.operation)}}`;
}

function patternJson(pattern: PolicyTargetPattern): string {
  const decoded = TEXT_DECODER.decode(canonicalPolicyTargetPatternBytes(pattern));
  if (!decoded.startsWith(PATTERN_PREFIX)) return invalid("invalid_value");
  return decoded.slice(PATTERN_PREFIX.length);
}

function ruleCanonicalJson(input: Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule">;
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly action: RuleAction;
  readonly source: RuleSource;
  readonly capability: CapabilityDescriptor;
  readonly targetPattern: PolicyTargetPattern;
  readonly hard: boolean;
  readonly enabled: boolean;
}>): string {
  return `{"schemaVersion":1,"ref":${refJson(input.ref)},"ruleSetRef":${refJson(input.ruleSetRef)},"action":${JSON.stringify(input.action)},"source":${JSON.stringify(input.source)},"capability":${capabilityJson(input.capability)},"targetPattern":${patternJson(input.targetPattern)},"hard":${String(input.hard)},"enabled":${String(input.enabled)}}`;
}

function ruleFingerprint(input: Parameters<typeof ruleCanonicalJson>[0]): `sha256:${string}` {
  return sha256Digest(TEXT_ENCODER.encode(RULE_PREFIX + ruleCanonicalJson(input)));
}

export function canonicalizePermissionRuleSnapshot(input: unknown): PermissionRuleSnapshot {
  const values = readExactDataValues(input, RULE_KEYS);
  if (!values) return invalid("invalid_shape");
  const schemaVersion = values[0];
  const action = values[3];
  const source = values[4];
  const hard = values[7];
  const enabled = values[8];
  const fingerprint = values[9];
  if (
    schemaVersion !== 1
    || !isAction(action)
    || !isSource(source)
    || typeof hard !== "boolean"
    || typeof enabled !== "boolean"
    || !isDigest(fingerprint)
  ) {
    return invalid("invalid_value");
  }
  const ref = exactRef(values[1], "permission-rule");
  const ruleSetRef = exactRef(values[2], "permission-rule-set");
  const capability = canonicalizeCapabilityDescriptor(values[5]);
  const targetPattern = canonicalizePolicyTargetPattern(values[6]);
  if (capability.kind !== targetPattern.kind) return invalid("capability_target_mismatch");
  if (hard && (source !== "managed" || action !== "deny")) return invalid("invalid_value");
  const unsigned = {
    schemaVersion: 1 as const,
    ref,
    ruleSetRef,
    action,
    source,
    capability,
    targetPattern,
    hard,
    enabled,
  };
  if (ruleFingerprint(unsigned) !== fingerprint) return invalid("invalid_value");
  return Object.freeze({ ...unsigned, fingerprint });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameCapability(left: CapabilityDescriptor, right: CapabilityDescriptor): boolean {
  return left.kind === right.kind && left.operation === right.operation;
}

function matchesRefSelector<K extends string>(selector: PolicyRefSelector<K>, ref: ExactRef<K>): boolean {
  return selector.kind === "any" || sameRef(selector.ref, ref);
}

function matchesTextSelector(selector: PolicyTextSelector, value: string): boolean {
  return selector.kind === "any" || selector.value === value;
}

function matchesSequence(pattern: readonly PolicyPatternAtom[], actual: readonly string[]): boolean {
  const last = pattern.at(-1);
  const hasRest = last?.kind === "rest";
  const comparedLength = hasRest ? pattern.length - 1 : pattern.length;
  if (hasRest ? actual.length < comparedLength : actual.length !== comparedLength) return false;
  for (let index = 0; index < comparedLength; index += 1) {
    const atom = pattern[index];
    const value = actual[index];
    if (atom === undefined || value === undefined) return false;
    if (atom.kind === "literal" && atom.value !== value) return false;
    if (atom.kind === "rest") return false;
  }
  return true;
}

function matchesTarget(pattern: PolicyTargetPattern, target: PolicyTarget): boolean {
  switch (pattern.kind) {
    case "path":
      return target.kind === "path"
        && matchesRefSelector(pattern.root, target.rootRef)
        && matchesSequence(pattern.relativeSegments, target.relativeSegments);
    case "process":
      return target.kind === "process"
        && matchesTextSelector(pattern.executable, target.executableBasename)
        && matchesSequence(pattern.argv, target.argv);
    case "network":
      return target.kind === "network" && matchesTextSelector(pattern.origin, target.origin);
    case "tool":
      return target.kind === "tool" && matchesRefSelector(pattern.tool, target.toolRef);
  }
}

function specificity(pattern: PolicyTargetPattern): PolicyRuleSpecificity {
  let literalSegmentCount = 0;
  let wildcardCount = 0;
  let atoms: readonly PolicyPatternAtom[] = Object.freeze([]);
  switch (pattern.kind) {
    case "path":
      pattern.root.kind === "exact" ? literalSegmentCount += 1 : wildcardCount += 1;
      atoms = pattern.relativeSegments;
      break;
    case "process":
      pattern.executable.kind === "exact" ? literalSegmentCount += 1 : wildcardCount += 1;
      atoms = pattern.argv;
      break;
    case "network":
      pattern.origin.kind === "exact" ? literalSegmentCount += 1 : wildcardCount += 1;
      break;
    case "tool":
      pattern.tool.kind === "exact" ? literalSegmentCount += 1 : wildcardCount += 1;
      break;
  }
  for (const atom of atoms) {
    atom.kind === "literal" ? literalSegmentCount += 1 : wildcardCount += 1;
  }
  return Object.freeze({
    literalSegmentCount,
    wildcardCount,
    canonicalPatternByteLength: canonicalPolicyTargetPatternBytes(pattern).byteLength,
  });
}

export function matchPolicyRule(input: Readonly<{
  readonly rule: PermissionRuleSnapshot;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
}>): PolicyRuleMatch | null {
  const values = readExactDataValues(input, MATCH_INPUT_KEYS);
  if (!values) return invalid("invalid_shape");
  const rule = canonicalizePermissionRuleSnapshot(values[0]);
  const capability = canonicalizeCapabilityDescriptor(values[1]);
  const target = canonicalizePolicyTarget(values[2]);
  if (capability.kind !== target.kind) return invalid("capability_target_mismatch");
  if (!sameCapability(rule.capability, capability) || !rule.enabled) return null;
  if (!matchesTarget(rule.targetPattern, target)) return null;
  return Object.freeze({
    ruleRef: rule.ref,
    ruleSetRef: rule.ruleSetRef,
    ruleFingerprint: rule.fingerprint,
    action: rule.action,
    source: rule.source,
    hard: rule.hard,
    targetFingerprint: fingerprintPolicyTarget(target),
    specificity: specificity(rule.targetPattern),
  });
}
