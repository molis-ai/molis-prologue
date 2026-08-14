import type {
  AtomicStorePort,
  ExactRef,
  JournalStorePort,
  OwnerScope,
  PrologueHost,
  SecureContentDestroyReceipt,
} from "./contract.js";

export const RECOVERY_INSPECTION: unique symbol = Symbol("prologue.recovery-inspection");
export const ATOMIC_COMMIT_RECOVERY_INSPECTION: unique symbol = Symbol(
  "prologue.atomic-commit-recovery-inspection",
);

export type AtomicCommitRecoveryInput = Readonly<{
  owner: OwnerScope;
  kind: string;
  id: string;
  expectedRevision: number;
  codecId: string;
  codecVersion: number;
  valueDigest: `sha256:${string}` | null;
  leaseKey?: string;
  leaseFence?: bigint;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type AtomicTargetFact =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
    kind: "live";
    revision: number;
    codecId: string;
    codecVersion: number;
    valueDigest: `sha256:${string}`;
  }>
  | Readonly<{
    kind: "tombstone";
    revision: number;
    codecId: string;
    codecVersion: number;
  }>;

export type AtomicRecoveryReceipt = Readonly<{
  ref: ExactRef<string>;
  previousRevision: number;
  revision: number;
  inputFingerprint: `sha256:${string}`;
  valueDigest: `sha256:${string}` | null;
}>;

export type AtomicCommitRecoveryInspection =
  | Readonly<{ kind: "absent"; current: AtomicTargetFact }>
  | Readonly<{ kind: "committed"; receipt: AtomicRecoveryReceipt }>
  | Readonly<{ kind: "conflict" }>;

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

export interface MutationRecoveryInspectionPort {
  inspectAtomicCommit(input: AtomicCommitRecoveryInput): Promise<AtomicCommitRecoveryInspection>;
  inspectJournalAppend(
    input: Parameters<JournalStorePort["inspectAppend"]>[0],
  ): ReturnType<JournalStorePort["inspectAppend"]>;
  inspectSchemaApply(input: SchemaApplyRecoveryInput): Promise<SchemaApplyRecoveryInspection>;
  inspectSecureDestroy(input: SecureDestroyRecoveryInput): Promise<SecureDestroyRecoveryInspection>;
}

export interface RecoveryCapableHost extends PrologueHost {
  readonly [RECOVERY_INSPECTION]: MutationRecoveryInspectionPort;
}

export type RecoveryInspectableAtomicStore = AtomicStorePort & Readonly<{
  [ATOMIC_COMMIT_RECOVERY_INSPECTION]: MutationRecoveryInspectionPort["inspectAtomicCommit"];
}>;

const COMPANION_METHODS = Object.freeze([
  "inspectAtomicCommit",
  "inspectJournalAppend",
  "inspectSchemaApply",
  "inspectSecureDestroy",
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
