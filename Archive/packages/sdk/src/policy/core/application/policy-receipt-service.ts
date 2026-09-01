import { evaluatePolicy } from "./policy-evaluator.js";
import type { PolicyReceiptPort } from "../ports/policy-receipt-port.js";
import {
  createPolicyReceiptError,
  decodeIssuePolicyReceiptInput,
  decodePolicyReceiptInspectInput,
  decodePolicyReceiptRevokeInput,
  fingerprintPolicyReceiptRules,
  isPolicyReceiptError,
  type PolicyReceiptSnapshotV1,
} from "../domain/policy-receipt.js";

const FACTORY_KEYS = ["receiptPort"] as const;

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

export function createPolicyReceiptService(input: unknown): Readonly<{
  issue(input: unknown): Promise<PolicyReceiptSnapshotV1>;
  inspect(input: unknown): Promise<PolicyReceiptSnapshotV1>;
  revoke(input: unknown): Promise<PolicyReceiptSnapshotV1>;
}> {
  const values = readExact(input, FACTORY_KEYS);
  const port = values?.[0];
  if (!values || typeof port !== "object" || port === null) {
    throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
  }
  const issue = Object.getOwnPropertyDescriptor(port, "issue");
  const inspect = Object.getOwnPropertyDescriptor(port, "inspect");
  const revoke = Object.getOwnPropertyDescriptor(port, "revoke");
  if (
    !issue || !inspect || !revoke
    || !("value" in issue) || !("value" in inspect) || !("value" in revoke)
    || typeof issue.value !== "function"
    || typeof inspect.value !== "function"
    || typeof revoke.value !== "function"
  ) {
    throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
  }
  const receiptPort = Object.freeze({
    issue: issue.value as PolicyReceiptPort["issue"],
    inspect: inspect.value as PolicyReceiptPort["inspect"],
    revoke: revoke.value as PolicyReceiptPort["revoke"],
  });

  return Object.freeze({
    async issue(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodeIssuePolicyReceiptInput(rawInput, "issue");
      let evaluation;
      try {
        evaluation = evaluatePolicy(Object.freeze({
          schemaVersion: 1 as const,
          approvalPolicy: decoded.approvalPolicy,
          capability: decoded.capability,
          target: decoded.target,
          rules: decoded.rules,
        }));
      } catch (error) {
        if (isPolicyReceiptError(error)) throw error;
        throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
      }
      const rulesFingerprint = fingerprintPolicyReceiptRules(decoded.rules, "issue");
      return receiptPort.issue(Object.freeze({
        schemaVersion: 1 as const,
        receiptVersion: "policy-receipt-v1" as const,
        evaluatorVersion: "policy-v1" as const,
        decision: evaluation.decision,
        reasonCode: evaluation.reasonCode,
        hard: evaluation.hard,
        capability: decoded.capability,
        targetFingerprint: evaluation.targetFingerprint,
        rulesFingerprint,
        ttlMs: decoded.ttlMs,
        idempotencyKey: decoded.idempotencyKey,
      }));
    },
    async inspect(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptInspectInput(rawInput, "inspect");
      return receiptPort.inspect(Object.freeze({
        schemaVersion: 1 as const,
        ref: decoded.ref,
      }));
    },
    async revoke(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptRevokeInput(rawInput, "revoke");
      return receiptPort.revoke(Object.freeze({
        schemaVersion: 1 as const,
        ref: decoded.ref,
        idempotencyKey: decoded.idempotencyKey,
      }));
    },
  });
}
