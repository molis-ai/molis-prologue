import type { ExactRef } from "../../kernel/identity.js";
import {
  copyExactRefArrayForDomain,
  isDomainFingerprint,
  readClosedDataObject,
  snapshotValue,
  type Sha256Fingerprint,
} from "./attempt.js";

export type UsageSettleBindingValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
}>;

export type UsageSettleBindingResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: UsageSettleBindingValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "usageReceiptRefs",
  "usageReceiptDigests",
] as const);

function invalid(): UsageSettleBindingResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function copyFingerprintArrayForDomain(
  input: unknown,
  expectedLength: number,
): readonly Sha256Fingerprint[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return undefined;
  }
  if (input.length !== expectedLength) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const digests: Sha256Fingerprint[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      if (!isDomainFingerprint(descriptor.value)) {
        return undefined;
      }
      digests.push(descriptor.value);
    }
    return Object.freeze(digests);
  } catch {
    return undefined;
  }
}

export function compileUsageSettleBindingV1(
  input: unknown,
): UsageSettleBindingResultV1 {
  try {
    const snapshot = readClosedDataObject(input, ROOT_KEYS);
    if (!snapshot) return invalid();
    if (snapshotValue(snapshot, "schemaVersion") !== 1) return invalid();
    const usageReceiptRefs = copyExactRefArrayForDomain(
      snapshotValue(snapshot, "usageReceiptRefs"),
      "usage-receipt",
    );
    if (!usageReceiptRefs) return invalid();
    for (const ref of usageReceiptRefs) {
      if (ref.revision !== 1) return invalid();
    }
    const usageReceiptDigests = copyFingerprintArrayForDomain(
      snapshotValue(snapshot, "usageReceiptDigests"),
      usageReceiptRefs.length,
    );
    if (!usageReceiptDigests) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        usageReceiptRefs,
        usageReceiptDigests,
      }),
    });
  } catch {
    return invalid();
  }
}
