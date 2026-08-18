import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type CommitPatchIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly expectedProposalRevision: number;
  readonly expectedTargetFingerprint: `sha256:${string}`;
  readonly effectRef: ExactRef<"effect">;
  readonly authorizationGrantRef: ExactRef<"authorization-grant">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly checkpointRef: ExactRef<"checkpoint">;
  readonly secretScanDecisionRef: ExactRef<"secret-scan-decision">;
}>;

export type CommitPatchIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CommitPatchIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

type CommitRefKind =
  | "patch-proposal"
  | "effect"
  | "authorization-grant"
  | "policy-receipt"
  | "sandbox-lease"
  | "dispatch-fence"
  | "checkpoint"
  | "secret-scan-decision";

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "proposalRef",
  "expectedProposalRevision",
  "expectedTargetFingerprint",
  "effectRef",
  "authorizationGrantRef",
  "policyReceiptRef",
  "sandboxLeaseRef",
  "dispatchFenceRef",
  "checkpointRef",
  "secretScanDecisionRef",
] as const);
const FORBIDDEN = Object.freeze([
  "path",
  "url",
  "cwd",
  "argv",
  "apply",
  "queue",
  "prepare",
  "patch",
  "text",
  "execute",
  "fetch",
  "origin",
  "content",
  "lease",
  "grant",
  "policy",
  "secret",
  "touch",
  "command",
  "idempotencyKey",
  "rootRef",
  "targetRef",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPECTED_PROPOSAL_REVISION_MAX = 2147483647;

function invalid(): CommitPatchIntentResultV1 {
  return Object.freeze({ status: "error" as const, code: "PATCH_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isExpectedProposalRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= EXPECTED_PROPOSAL_REVISION_MAX
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readExact<K extends CommitRefKind>(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  if (Array.isArray(input)) return undefined;
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

export function compileCommitPatchIntentV1(input: unknown): CommitPatchIntentResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const proposalRef = readExact(root.get("proposalRef"), "patch-proposal");
  const effectRef = readExact(root.get("effectRef"), "effect");
  const authorizationGrantRef = readExact(root.get("authorizationGrantRef"), "authorization-grant");
  const policyReceiptRef = readExact(root.get("policyReceiptRef"), "policy-receipt");
  const sandboxLeaseRef = readExact(root.get("sandboxLeaseRef"), "sandbox-lease");
  const dispatchFenceRef = readExact(root.get("dispatchFenceRef"), "dispatch-fence");
  const checkpointRef = readExact(root.get("checkpointRef"), "checkpoint");
  const secretScanDecisionRef = readExact(root.get("secretScanDecisionRef"), "secret-scan-decision");
  if (
    !proposalRef ||
    !effectRef ||
    !authorizationGrantRef ||
    !policyReceiptRef ||
    !sandboxLeaseRef ||
    !dispatchFenceRef ||
    !checkpointRef ||
    !secretScanDecisionRef
  ) {
    return invalid();
  }
  const expectedProposalRevision = root.get("expectedProposalRevision");
  if (
    !isExpectedProposalRevision(expectedProposalRevision) ||
    expectedProposalRevision !== proposalRef.revision
  ) {
    return invalid();
  }
  const expectedTargetFingerprint = root.get("expectedTargetFingerprint");
  if (!isDigest(expectedTargetFingerprint)) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      proposalRef,
      expectedProposalRevision,
      expectedTargetFingerprint,
      effectRef,
      authorizationGrantRef,
      policyReceiptRef,
      sandboxLeaseRef,
      dispatchFenceRef,
      checkpointRef,
      secretScanDecisionRef,
    }),
  });
}
