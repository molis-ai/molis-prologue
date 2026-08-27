import type {
  ExactRef,
  JournalStorePort,
  OwnerScope,
  PrologueHost,
  SecureContentDestroyReceipt,
} from "./contract.js";
import type {
  AtomicCommitRecoveryInput,
  AtomicCommitRecoveryInspection,
} from "../kernel/store.js";
import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";

export const RECOVERY_INSPECTION: unique symbol = Symbol("prologue.recovery-inspection");
export {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
} from "../kernel/store.js";
export type {
  AtomicCommitRecoveryInput,
  AtomicCommitRecoveryInspection,
  AtomicRecoveryReceipt,
  AtomicTargetFact,
  RecoveryInspectableAtomicStore,
} from "../kernel/store.js";

export type SchemaApplyRecoveryInput = Readonly<{
  owner: OwnerScope;
  namespace: string;
  currentVersion: number;
  targetVersion: number;
  stepIds: readonly string[];
  idempotencyKey: string;
}>;

export type SchemaApplyRecoveryInspection =
  | Readonly<{
    kind: "absent";
    state: Readonly<{
      currentVersion: number;
      integrityDigest: `sha256:${string}`;
    }>;
  }>
  | Readonly<{
    kind: "committed";
    receipt: Readonly<{
      currentVersion: number;
      targetVersion: number;
      stepReceipts: readonly Readonly<{
        stepId: string;
        state: "verified";
        digest: `sha256:${string}`;
      }>[];
    }>;
  }>
  | Readonly<{ kind: "conflict" }>;

export type SecureDestroyRecoveryInput = Readonly<{
  owner: OwnerScope;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
}>;

export type SecureDestroyRecoveryInspection =
  | Readonly<{ kind: "not_committed"; activeRevision: number }>
  | Readonly<{ kind: "committed"; receipt: SecureContentDestroyReceipt }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export type SecureContentStageRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  aadDigest: `sha256:${string}`;
  contentDigest: `sha256:${string}`;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type SecureContentStageRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
    kind: "committed";
    receipt: Readonly<{ ref: ExactRef<"secure-content">; digest: `sha256:${string}` }>;
    state: "unpublished" | "active" | "destroyed";
  }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export type SecureContentPublishRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type SecureContentPublishRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
    kind: "committed";
    receipt: Readonly<{ ref: ExactRef<"secure-content">; digest: `sha256:${string}` }>;
  }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

function digestParts(tag: string, parts: readonly string[]): `sha256:${string}` {
  return sha256Digest(new TextEncoder().encode(tag + parts.join("\0")));
}

export function computeSecureContentStageRecoveryInputFingerprintV1(
  input: Omit<SecureContentStageRecoveryInputV1, "inputFingerprint">,
): `sha256:${string}` {
  return digestParts("prologue-secure-stage-input-v1\0", [
    deriveOwnerNamespaceDigest(input.owner),
    input.aadDigest,
    input.contentDigest,
    input.idempotencyKey,
  ]);
}

export function computeSecureContentPublishRecoveryInputFingerprintV1(
  input: Omit<SecureContentPublishRecoveryInputV1, "inputFingerprint">,
): `sha256:${string}` {
  return digestParts("prologue-secure-publish-input-v1\0", [
    deriveOwnerNamespaceDigest(input.owner),
    input.ref.kind,
    input.ref.id,
    String(input.ref.revision),
    String(input.expectedRevision),
    input.idempotencyKey,
  ]);
}

export interface MutationRecoveryInspectionPort {
  inspectAtomicCommit(input: AtomicCommitRecoveryInput): Promise<AtomicCommitRecoveryInspection>;
  inspectJournalAppend(
    input: Parameters<JournalStorePort["inspectAppend"]>[0],
  ): ReturnType<JournalStorePort["inspectAppend"]>;
  inspectSchemaApply(input: SchemaApplyRecoveryInput): Promise<SchemaApplyRecoveryInspection>;
  inspectSecureDestroy(input: SecureDestroyRecoveryInput): Promise<SecureDestroyRecoveryInspection>;
  inspectSecureStage(input: SecureContentStageRecoveryInputV1): Promise<SecureContentStageRecoveryInspectionV1>;
  inspectSecurePublish(input: SecureContentPublishRecoveryInputV1): Promise<SecureContentPublishRecoveryInspectionV1>;
}

export interface RecoveryCapableHost extends PrologueHost {
  readonly [RECOVERY_INSPECTION]: MutationRecoveryInspectionPort;
}

const COMPANION_METHODS = Object.freeze([
  "inspectAtomicCommit",
  "inspectJournalAppend",
  "inspectSchemaApply",
  "inspectSecureDestroy",
  "inspectSecureStage",
  "inspectSecurePublish",
] as const);

export function getMutationRecoveryInspection(
  host: PrologueHost,
): MutationRecoveryInspectionPort | undefined {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(host, RECOVERY_INSPECTION);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== false ||
      descriptor.writable !== false ||
      descriptor.configurable !== false
    ) {
      return undefined;
    }
    const companion = descriptor.value;
    if (
      typeof companion !== "object" ||
      companion === null ||
      Object.getPrototypeOf(companion) !== Object.prototype ||
      !Object.isFrozen(companion) ||
      Object.getOwnPropertySymbols(companion).length !== 0
    ) {
      return undefined;
    }
    const names = Object.getOwnPropertyNames(companion);
    if (
      names.length !== COMPANION_METHODS.length ||
      !COMPANION_METHODS.every((name) => names.includes(name))
    ) {
      return undefined;
    }
    for (const name of COMPANION_METHODS) {
      const method = Object.getOwnPropertyDescriptor(companion, name);
      if (
        !method ||
        !("value" in method) ||
        typeof method.value !== "function" ||
        method.enumerable !== true ||
        method.writable !== false ||
        method.configurable !== false
      ) {
        return undefined;
      }
    }
    return companion as MutationRecoveryInspectionPort;
  } catch {
    return undefined;
  }
}
