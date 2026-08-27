import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  canonicalizeCapabilityDescriptor,
  type ApprovalPolicy,
  type CapabilityDescriptor,
} from "./policy.js";
import {
  canonicalizePermissionRuleSnapshot,
  type PermissionRuleSnapshot,
} from "./rule.js";
import {
  canonicalizePolicyTarget,
  type PolicyTarget,
} from "./target.js";

export type PolicyDecisionKind = "allow" | "ask" | "deny";

export type PolicyDecisionReasonCode =
  | "HARD_DENY_MATCHED"
  | "POLICY_RULE_DENY"
  | "POLICY_RULE_ASK"
  | "POLICY_RULE_ALLOW"
  | "POLICY_DEFAULT_DENY"
  | "POLICY_APPROVAL_DISABLED";

export type PolicyReceiptStatus = "active" | "expired" | "revoked";

export type PolicyReceiptOperation = "issue" | "inspect" | "revoke" | "assert";

export type PolicyReceiptErrorCode =
  | "POLICY_RECEIPT_INPUT_INVALID"
  | "POLICY_RECEIPT_NOT_FOUND"
  | "POLICY_RECEIPT_EXPIRED"
  | "POLICY_RECEIPT_REVOKED"
  | "POLICY_RECEIPT_AUTHORITY_INVALID"
  | "POLICY_RECEIPT_IDEMPOTENCY_CONFLICT"
  | "POLICY_RECEIPT_UNAVAILABLE"
  | "POLICY_RECEIPT_PROTOCOL_INVALID";

export type PolicyReceiptRetry = "never" | "same_input" | "after_restart";
export type PolicyReceiptRecovery = "fix_input" | "re_evaluate" | "reopen_runtime";

export interface PolicyReceiptError extends Error {
  readonly name: "PolicyReceiptError";
  readonly code: PolicyReceiptErrorCode;
  readonly retry: PolicyReceiptRetry;
  readonly recovery: PolicyReceiptRecovery;
  readonly operation: PolicyReceiptOperation;
}

export interface IssuePolicyReceiptInputV1 {
  readonly schemaVersion: 1;
  readonly approvalPolicy: ApprovalPolicy;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
  readonly rules: readonly PermissionRuleSnapshot[];
  readonly ttlMs: number;
  readonly idempotencyKey: string;
}

export interface PolicyReceiptSnapshotV1 {
  readonly schemaVersion: 1;
  readonly receiptVersion: "policy-receipt-v1";
  readonly ref: ExactRef<"policy-receipt">;
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly capability: CapabilityDescriptor;
  readonly targetFingerprint: `sha256:${string}`;
  readonly rulesFingerprint: `sha256:${string}`;
  readonly issuedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly status: PolicyReceiptStatus;
  readonly receiptDigest: `sha256:${string}`;
}

export interface PolicyReceiptIssueFactsV1 {
  readonly schemaVersion: 1;
  readonly receiptVersion: "policy-receipt-v1";
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly capability: CapabilityDescriptor;
  readonly targetFingerprint: `sha256:${string}`;
  readonly rulesFingerprint: `sha256:${string}`;
  readonly ttlMs: number;
  readonly idempotencyKey: string;
}

export interface PolicyReceiptInspectInputV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"policy-receipt">;
}

export interface PolicyReceiptRevokeInputV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"policy-receipt">;
  readonly idempotencyKey: string;
}

const TEXT_ENCODER = new TextEncoder();
const RULES_PREFIX = "prologue-policy-receipt-rules-v1\0";
const ISSUE_PREFIX = "prologue-policy-receipt-issue-v1\0";
const RECEIPT_PREFIX = "prologue-policy-receipt-v1\0";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SAFE_ASCII_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const MAXIMUM_RULE_COUNT = 1024;
const MINIMUM_TTL_MS = 1;
const MAXIMUM_TTL_MS = 300_000;

const ISSUE_INPUT_KEYS = [
  "schemaVersion",
  "approvalPolicy",
  "capability",
  "target",
  "rules",
  "ttlMs",
  "idempotencyKey",
] as const;
const ISSUE_FACTS_KEYS = [
  "schemaVersion",
  "receiptVersion",
  "evaluatorVersion",
  "decision",
  "reasonCode",
  "hard",
  "capability",
  "targetFingerprint",
  "rulesFingerprint",
  "ttlMs",
  "idempotencyKey",
] as const;
const INSPECT_KEYS = ["schemaVersion", "ref"] as const;
const REVOKE_KEYS = ["schemaVersion", "ref", "idempotencyKey"] as const;
const SNAPSHOT_KEYS = [
  "schemaVersion",
  "receiptVersion",
  "ref",
  "evaluatorVersion",
  "decision",
  "reasonCode",
  "hard",
  "capability",
  "targetFingerprint",
  "rulesFingerprint",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
  "receiptDigest",
] as const;
const ERROR_CODES = Object.freeze([
  "POLICY_RECEIPT_INPUT_INVALID",
  "POLICY_RECEIPT_NOT_FOUND",
  "POLICY_RECEIPT_EXPIRED",
  "POLICY_RECEIPT_REVOKED",
  "POLICY_RECEIPT_AUTHORITY_INVALID",
  "POLICY_RECEIPT_IDEMPOTENCY_CONFLICT",
  "POLICY_RECEIPT_UNAVAILABLE",
  "POLICY_RECEIPT_PROTOCOL_INVALID",
] as const);
const ERROR_POLICY: Readonly<Record<PolicyReceiptErrorCode, Readonly<{
  retry: PolicyReceiptRetry;
  recovery: PolicyReceiptRecovery;
}>>> = Object.freeze({
  POLICY_RECEIPT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  POLICY_RECEIPT_NOT_FOUND: Object.freeze({ retry: "never", recovery: "re_evaluate" }),
  POLICY_RECEIPT_EXPIRED: Object.freeze({ retry: "same_input", recovery: "re_evaluate" }),
  POLICY_RECEIPT_REVOKED: Object.freeze({ retry: "never", recovery: "re_evaluate" }),
  POLICY_RECEIPT_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  POLICY_RECEIPT_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  POLICY_RECEIPT_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  POLICY_RECEIPT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
});
const ISSUED_ERRORS = new WeakSet<object>();

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  return TEXT_ENCODER.encode(value).byteLength >= minimum && TEXT_ENCODER.encode(value).byteLength <= maximum;
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length
      || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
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
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1 || !keys.includes("length")) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isApprovalPolicy(value: unknown): value is ApprovalPolicy {
  return value === "untrusted" || value === "on_request" || value === "never";
}

function isDecision(value: unknown): value is PolicyDecisionKind {
  return value === "allow" || value === "ask" || value === "deny";
}

function isReason(value: unknown): value is PolicyDecisionReasonCode {
  return value === "HARD_DENY_MATCHED"
    || value === "POLICY_RULE_DENY"
    || value === "POLICY_RULE_ASK"
    || value === "POLICY_RULE_ALLOW"
    || value === "POLICY_DEFAULT_DENY"
    || value === "POLICY_APPROVAL_DISABLED";
}

function isStatus(value: unknown): value is PolicyReceiptStatus {
  return value === "active" || value === "expired" || value === "revoked";
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && !Object.is(value, -0);
}

function isTtl(value: unknown): value is number {
  return isSafeInteger(value) && value >= MINIMUM_TTL_MS && value <= MAXIMUM_TTL_MS;
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string"
    && hasUtf8Length(value, 1, 256)
    && SAFE_ASCII_PATTERN.test(value);
}

function isOperation(value: unknown): value is PolicyReceiptOperation {
  return value === "issue" || value === "inspect" || value === "revoke" || value === "assert";
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function exactRefJson(ref: ExactRef<string>): string {
  return `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`;
}

export function capabilityJson(capability: CapabilityDescriptor): string {
  return `{"kind":${JSON.stringify(capability.kind)},"operation":${JSON.stringify(capability.operation)}}`;
}

function copyReceiptRef(input: unknown): ExactRef<"policy-receipt"> | undefined {
  const decoded = decodeExactRefV1(input, "policy-receipt");
  return decoded.status === "ok" ? decoded.value : undefined;
}

function copyCapability(input: unknown): CapabilityDescriptor | undefined {
  try {
    return canonicalizeCapabilityDescriptor(input);
  } catch {
    return undefined;
  }
}

export function createPolicyReceiptError(
  code: PolicyReceiptErrorCode,
  operation: PolicyReceiptOperation,
): PolicyReceiptError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as PolicyReceiptError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: false, value: "PolicyReceiptError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: policy.retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: policy.recovery, writable: false },
    operation: { configurable: false, enumerable: true, value: operation, writable: false },
  });
  ISSUED_ERRORS.add(error);
  return Object.freeze(error);
}

function immutableData(
  input: object,
  key: string,
  enumerable: boolean,
): PropertyDescriptor | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return descriptor
    && "value" in descriptor
    && descriptor.configurable === false
    && descriptor.enumerable === enumerable
    && descriptor.writable === false
    ? descriptor
    : undefined;
}

export function readPolicyReceiptError(input: unknown): Readonly<{
  code: PolicyReceiptErrorCode;
  operation?: PolicyReceiptOperation;
}> | undefined {
  try {
    if (
      typeof input !== "object"
      || input === null
      || !ISSUED_ERRORS.has(input)
      || Object.getPrototypeOf(input) !== Error.prototype
      || !Object.isFrozen(input)
    ) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.some((key) => typeof key !== "string")) return undefined;
    const code = immutableData(input, "code", true)?.value;
    const operation = immutableData(input, "operation", true)?.value;
    if (
      !ERROR_CODES.includes(code as PolicyReceiptErrorCode)
      || !isOperation(operation)
    ) {
      return undefined;
    }
    const expectedKeys = ["stack", "message", "name", "code", "retry", "recovery", "operation"];
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(key as string))) {
      return undefined;
    }
    const policy = ERROR_POLICY[code as PolicyReceiptErrorCode];
    if (
      immutableData(input, "stack", false)?.value !== undefined
      || immutableData(input, "message", false)?.value !== code
      || immutableData(input, "name", false)?.value !== "PolicyReceiptError"
      || immutableData(input, "retry", true)?.value !== policy.retry
      || immutableData(input, "recovery", true)?.value !== policy.recovery
    ) {
      return undefined;
    }
    return Object.freeze({ code: code as PolicyReceiptErrorCode, operation });
  } catch {
    return undefined;
  }
}

export function isPolicyReceiptError(input: unknown): input is PolicyReceiptError {
  return readPolicyReceiptError(input) !== undefined;
}

export function projectPolicyReceiptError(
  input: unknown,
  fallback: PolicyReceiptErrorCode,
  operation: PolicyReceiptOperation,
): PolicyReceiptError {
  const issued = readPolicyReceiptError(input);
  return issued
    ? createPolicyReceiptError(issued.code, operation)
    : createPolicyReceiptError(fallback, operation);
}

function inputError(operation: PolicyReceiptOperation): never {
  throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", operation);
}

export function errorPolicy(
  code: PolicyReceiptErrorCode,
): Readonly<{ retry: PolicyReceiptRetry; recovery: PolicyReceiptRecovery }> {
  return ERROR_POLICY[code];
}

export function isPolicyReceiptErrorCode(value: unknown): value is PolicyReceiptErrorCode {
  return typeof value === "string" && ERROR_CODES.includes(value as PolicyReceiptErrorCode);
}

function copyRule(input: unknown, operation: PolicyReceiptOperation): PermissionRuleSnapshot {
  try {
    return canonicalizePermissionRuleSnapshot(input);
  } catch {
    return inputError(operation);
  }
}

export function decodeIssuePolicyReceiptInput(
  input: unknown,
  operation: PolicyReceiptOperation = "issue",
): IssuePolicyReceiptInputV1 {
  const values = readExact(input, ISSUE_INPUT_KEYS);
  if (!values || values[0] !== 1 || !isApprovalPolicy(values[1]) || !isTtl(values[5]) || !isIdempotencyKey(values[6])) {
    return inputError(operation);
  }
  let capability: CapabilityDescriptor;
  let target: PolicyTarget;
  try {
    capability = canonicalizeCapabilityDescriptor(values[2]);
    target = canonicalizePolicyTarget(values[3]);
  } catch {
    return inputError(operation);
  }
  if (capability.kind !== target.kind) return inputError(operation);
  const rawRules = readDenseArray(values[4]);
  if (!rawRules || rawRules.length > MAXIMUM_RULE_COUNT) return inputError(operation);
  const rules: PermissionRuleSnapshot[] = [];
  for (const raw of rawRules) {
    rules.push(copyRule(raw, operation));
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    approvalPolicy: values[1],
    capability,
    target,
    rules: Object.freeze(rules),
    ttlMs: values[5],
    idempotencyKey: values[6],
  });
}

export function decodePolicyReceiptIssueFacts(
  input: unknown,
  operation: PolicyReceiptOperation = "issue",
): PolicyReceiptIssueFactsV1 {
  const values = readExact(input, ISSUE_FACTS_KEYS);
  const capability = values ? copyCapability(values[6]) : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "policy-receipt-v1"
    || values[2] !== "policy-v1"
    || !isDecision(values[3])
    || !isReason(values[4])
    || typeof values[5] !== "boolean"
    || !capability
    || !isDigest(values[7])
    || !isDigest(values[8])
    || !isTtl(values[9])
    || !isIdempotencyKey(values[10])
  ) {
    return inputError(operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    receiptVersion: "policy-receipt-v1" as const,
    evaluatorVersion: "policy-v1" as const,
    decision: values[3],
    reasonCode: values[4],
    hard: values[5],
    capability,
    targetFingerprint: values[7],
    rulesFingerprint: values[8],
    ttlMs: values[9],
    idempotencyKey: values[10],
  });
}

export function decodePolicyReceiptInspectInput(
  input: unknown,
  operation: PolicyReceiptOperation = "inspect",
): PolicyReceiptInspectInputV1 {
  const values = readExact(input, INSPECT_KEYS);
  const ref = values ? copyReceiptRef(values[1]) : undefined;
  if (!values || values[0] !== 1 || !ref) return inputError(operation);
  return Object.freeze({ schemaVersion: 1 as const, ref });
}

export function decodePolicyReceiptRevokeInput(
  input: unknown,
  operation: PolicyReceiptOperation = "revoke",
): PolicyReceiptRevokeInputV1 {
  const values = readExact(input, REVOKE_KEYS);
  const ref = values ? copyReceiptRef(values[1]) : undefined;
  if (!values || values[0] !== 1 || !ref || !isIdempotencyKey(values[2])) {
    return inputError(operation);
  }
  return Object.freeze({ schemaVersion: 1 as const, ref, idempotencyKey: values[2] });
}

export function copyPolicyReceiptSnapshot(
  input: unknown,
  operation: PolicyReceiptOperation,
): PolicyReceiptSnapshotV1 {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyReceiptRef(values[2]) : undefined;
  const capability = values ? copyCapability(values[7]) : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "policy-receipt-v1"
    || !ref
    || values[3] !== "policy-v1"
    || !isDecision(values[4])
    || !isReason(values[5])
    || typeof values[6] !== "boolean"
    || !capability
    || !isDigest(values[8])
    || !isDigest(values[9])
    || !isSafeInteger(values[10])
    || !isSafeInteger(values[11])
    || values[10] < 0
    || values[11] < values[10]
    || !isStatus(values[12])
    || !isDigest(values[13])
  ) {
    throw createPolicyReceiptError("POLICY_RECEIPT_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    receiptVersion: "policy-receipt-v1" as const,
    ref,
    evaluatorVersion: "policy-v1" as const,
    decision: values[4],
    reasonCode: values[5],
    hard: values[6],
    capability,
    targetFingerprint: values[8],
    rulesFingerprint: values[9],
    issuedAtMonotonicMs: values[10],
    expiresAtMonotonicMs: values[11],
    status: values[12],
    receiptDigest: values[13],
  });
}

export function fingerprintPolicyReceiptRules(
  input: unknown,
  operation: PolicyReceiptOperation = "issue",
): `sha256:${string}` {
  const rawRules = readDenseArray(input);
  if (!rawRules || rawRules.length > MAXIMUM_RULE_COUNT) return inputError(operation);
  const items: Array<Readonly<{ ref: ExactRef<"permission-rule">; fingerprint: `sha256:${string}` }>> = [];
  for (const raw of rawRules) {
    const rule = copyRule(raw, operation);
    items.push({
      ref: rule.ref,
      fingerprint: rule.fingerprint,
    });
  }
  items.sort((left, right) => {
    const kind = compareCodeUnits(left.ref.kind, right.ref.kind);
    if (kind !== 0) return kind;
    const id = compareCodeUnits(left.ref.id, right.ref.id);
    if (id !== 0) return id;
    return left.ref.revision - right.ref.revision;
  });
  const collapsed: typeof items = [];
  for (const item of items) {
    const previous = collapsed[collapsed.length - 1];
    if (previous && sameRef(previous.ref, item.ref)) {
      if (previous.fingerprint !== item.fingerprint) return inputError(operation);
      continue;
    }
    collapsed.push(item);
  }
  const body = `{"schemaVersion":1,"rules":[${collapsed.map((item) => (
    `{"ref":${exactRefJson(item.ref)},"fingerprint":${JSON.stringify(item.fingerprint)}}`
  )).join(",")}]}`;
  return sha256Digest(TEXT_ENCODER.encode(RULES_PREFIX + body));
}

export function fingerprintPolicyReceiptIssue(facts: PolicyReceiptIssueFactsV1): `sha256:${string}` {
  const body = `{"schemaVersion":1,"receiptVersion":"policy-receipt-v1","evaluatorVersion":"policy-v1","decision":${JSON.stringify(facts.decision)},"reasonCode":${JSON.stringify(facts.reasonCode)},"hard":${facts.hard ? "true" : "false"},"capability":${capabilityJson(facts.capability)},"targetFingerprint":${JSON.stringify(facts.targetFingerprint)},"rulesFingerprint":${JSON.stringify(facts.rulesFingerprint)},"ttlMs":${facts.ttlMs}}`;
  return sha256Digest(TEXT_ENCODER.encode(ISSUE_PREFIX + body));
}

export function fingerprintPolicyReceipt(input: Readonly<{
  ref: ExactRef<"policy-receipt">;
  decision: PolicyDecisionKind;
  reasonCode: PolicyDecisionReasonCode;
  hard: boolean;
  capability: CapabilityDescriptor;
  targetFingerprint: `sha256:${string}`;
  rulesFingerprint: `sha256:${string}`;
  issuedAtMonotonicMs: number;
  expiresAtMonotonicMs: number;
  ownerDigest: `sha256:${string}`;
  runtimeInstance: string;
  hostInstanceEpoch: string;
}>): `sha256:${string}` {
  const body = `{"schemaVersion":1,"receiptVersion":"policy-receipt-v1","ref":${exactRefJson(input.ref)},"evaluatorVersion":"policy-v1","decision":${JSON.stringify(input.decision)},"reasonCode":${JSON.stringify(input.reasonCode)},"hard":${input.hard ? "true" : "false"},"capability":${capabilityJson(input.capability)},"targetFingerprint":${JSON.stringify(input.targetFingerprint)},"rulesFingerprint":${JSON.stringify(input.rulesFingerprint)},"issuedAtMonotonicMs":${input.issuedAtMonotonicMs},"expiresAtMonotonicMs":${input.expiresAtMonotonicMs},"issuedStatus":"active","ownerDigest":${JSON.stringify(input.ownerDigest)},"runtimeInstance":${JSON.stringify(input.runtimeInstance)},"hostInstanceEpoch":${JSON.stringify(input.hostInstanceEpoch)}}`;
  return sha256Digest(TEXT_ENCODER.encode(RECEIPT_PREFIX + body));
}

export function freezePolicyReceiptSnapshot(input: PolicyReceiptSnapshotV1): PolicyReceiptSnapshotV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    receiptVersion: "policy-receipt-v1" as const,
    ref: Object.freeze({ kind: "policy-receipt" as const, id: input.ref.id, revision: input.ref.revision }),
    evaluatorVersion: "policy-v1" as const,
    decision: input.decision,
    reasonCode: input.reasonCode,
    hard: input.hard,
    capability: Object.freeze({ kind: input.capability.kind, operation: input.capability.operation }) as CapabilityDescriptor,
    targetFingerprint: input.targetFingerprint,
    rulesFingerprint: input.rulesFingerprint,
    issuedAtMonotonicMs: input.issuedAtMonotonicMs,
    expiresAtMonotonicMs: input.expiresAtMonotonicMs,
    status: input.status,
    receiptDigest: input.receiptDigest,
  });
}
