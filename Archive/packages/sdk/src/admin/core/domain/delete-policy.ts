import type {
  StoreCommit,
  StoreCommitReceipt,
} from "../../../kernel/store.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { DeletePolicy } from "./commands.js";
import { createAdminError, type AdminError } from "./errors.js";
import { validateExactRef } from "./exact-ref.js";
import type { AdminStoredRecord } from "./stored-record.js";

export interface ReferenceGuardSnapshot<K extends string> {
  readonly targetRef: ExactRef<K>;
  readonly guardRevision: number;
  readonly referenceCount: number;
  readonly referenceSetDigest: `sha256:${string}`;
}

export type DeletePolicyVerdict<K extends string> =
  | Readonly<{
      outcome: "allow_tombstone";
      policy: DeletePolicy;
      guard: ReferenceGuardSnapshot<K>;
    }>
  | Readonly<{
      outcome: "deny_in_use";
      policy: "deny_while_referenced";
      guard: ReferenceGuardSnapshot<K>;
      error: AdminError;
    }>;

export type GuardedTombstoneCommitResult<K extends string> =
  | Readonly<{
      outcome: "committed";
      storeReceipt: StoreCommitReceipt;
      committedGuard: ReferenceGuardSnapshot<K>;
    }>
  | Readonly<{ outcome: "references_present"; referenceCount: number }>
  | Readonly<{ outcome: "guard_changed" }>
  | Readonly<{ outcome: "resource_conflict"; currentRevision: number }>
  | Readonly<{ outcome: "target_tombstoned" }>;

export interface AdminReferenceTruthAdapter<K extends string, T> {
  inspect(input: Readonly<{
    targetRef: ExactRef<K>;
    commandFingerprint: `sha256:${string}`;
  }>): Promise<ReferenceGuardSnapshot<K>>;

  commitTombstone(input: Readonly<{
    policy: DeletePolicy;
    prepared: ReferenceGuardSnapshot<K>;
    commit: StoreCommit<AdminStoredRecord<K, T>>;
  }>): Promise<GuardedTombstoneCommitResult<K>>;
}

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const INPUT_KEYS = Object.freeze(["policy", "guard"] as const);
const GUARD_KEYS = Object.freeze([
  "targetRef",
  "guardRevision",
  "referenceCount",
  "referenceSetDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function readClosedDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) {
        return undefined;
      }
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

function isBoundedCount(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= 2_147_483_647;
}

function isPolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" &&
    (POLICIES as readonly string[]).includes(value);
}

function copyGuard<K extends string>(input: unknown): ReferenceGuardSnapshot<K> {
  const values = readClosedDataValues(input, GUARD_KEYS);
  if (!values) {
    return rejectContract();
  }
  const rawRef = values[0];
  const refValues = readClosedDataValues(rawRef, REF_KEYS);
  const kind = refValues?.[0];
  if (typeof kind !== "string" ||
    !isBoundedCount(values[1]) ||
    !isBoundedCount(values[2]) ||
    typeof values[3] !== "string" ||
    !DIGEST_PATTERN.test(values[3])) {
    return rejectContract();
  }

  let targetRef: ExactRef<string>;
  try {
    targetRef = validateExactRef(rawRef, kind);
  } catch {
    return rejectContract();
  }
  return Object.freeze({
    targetRef: Object.freeze({
      kind: targetRef.kind as K,
      id: targetRef.id,
      revision: targetRef.revision,
    }),
    guardRevision: values[1],
    referenceCount: values[2],
    referenceSetDigest: values[3] as `sha256:${string}`,
  });
}

export function evaluateDeletePolicy<K extends string>(input: Readonly<{
  policy: DeletePolicy;
  guard: ReferenceGuardSnapshot<K>;
}>): DeletePolicyVerdict<K> {
  const values = readClosedDataValues(input, INPUT_KEYS);
  if (!values || !isPolicy(values[0])) {
    return rejectContract();
  }
  const policy = values[0];
  const guard = copyGuard<K>(values[1]);

  if (policy === "deny_while_referenced" && guard.referenceCount > 0) {
    return Object.freeze({
      outcome: "deny_in_use" as const,
      policy,
      guard,
      error: createAdminError({ code: "RESOURCE_IN_USE" }),
    });
  }
  return Object.freeze({
    outcome: "allow_tombstone" as const,
    policy,
    guard,
  });
}
