import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import {
  createPolicyDomainError,
  type ApprovalPolicy,
  type PolicyDomainErrorReason,
  type SandboxMode,
} from "./policy.js";

export type SecurityPosture = "strict" | "auto" | "dangerous";

export interface PermissionProfileRequest {
  readonly schemaVersion: 1;
  readonly posture: SecurityPosture;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

export interface ResolvedPermissionProfile {
  readonly schemaVersion: 1;
  readonly resolverVersion: "permission-profile-v1";
  readonly posture: SecurityPosture;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

const REQUEST_KEYS = ["schemaVersion", "posture", "ruleSetRefs"] as const;
const MAXIMUM_RULE_SET_REF_COUNT = 64;
const TOO_MANY_RULE_SET_REFS = Symbol("too-many-rule-set-refs");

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

function readDenseArray(
  input: unknown,
): readonly unknown[] | typeof TOO_MANY_RULE_SET_REFS | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) return undefined;
    const length = lengthDescriptor.value as number;
    if (length > MAXIMUM_RULE_SET_REF_COUNT) return TOO_MANY_RULE_SET_REFS;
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
    return values;
  } catch {
    return undefined;
  }
}

function isSecurityPosture(input: unknown): input is SecurityPosture {
  return input === "strict" || input === "auto" || input === "dangerous";
}

function copyPermissionRuleSetRef(input: unknown): ExactRef<"permission-rule-set"> {
  const decoded = decodeExactRefV1(input, "permission-rule-set");
  if (decoded.status !== "ok") return invalid("invalid_value");
  return Object.freeze({
    kind: "permission-rule-set" as const,
    id: decoded.value.id,
    revision: decoded.value.revision,
  });
}

export function canonicalizePermissionProfileRequest(
  input: unknown,
): PermissionProfileRequest {
  const values = readExactDataValues(input, REQUEST_KEYS);
  if (!values) return invalid("invalid_shape");
  const schemaVersion = values[0];
  const posture = values[1];
  if (schemaVersion !== 1 || !isSecurityPosture(posture)) return invalid("invalid_value");
  const rawRefs = readDenseArray(values[2]);
  if (rawRefs === TOO_MANY_RULE_SET_REFS) return invalid("invalid_value");
  if (!rawRefs) return invalid("invalid_shape");
  const ruleSetRefs = Object.freeze(rawRefs.map(copyPermissionRuleSetRef));
  return Object.freeze({
    schemaVersion: 1 as const,
    posture,
    ruleSetRefs,
  });
}

export function comparePermissionRuleSetRefs(
  left: ExactRef<"permission-rule-set">,
  right: ExactRef<"permission-rule-set">,
): -1 | 0 | 1 {
  const validatedLeft = copyPermissionRuleSetRef(left);
  const validatedRight = copyPermissionRuleSetRef(right);
  if (validatedLeft.kind < validatedRight.kind) return -1;
  if (validatedLeft.kind > validatedRight.kind) return 1;
  if (validatedLeft.id < validatedRight.id) return -1;
  if (validatedLeft.id > validatedRight.id) return 1;
  if (validatedLeft.revision < validatedRight.revision) return -1;
  if (validatedLeft.revision > validatedRight.revision) return 1;
  return 0;
}
