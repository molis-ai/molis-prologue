import type {
  CanonicalStoreCodec,
  CanonicalStoreData,
  StoreCommit,
  StoreCommitReceipt,
} from "../../kernel/store.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { AdminReferenceTruthAdapter } from "../../admin/core/index.js";
import type {
  PermissionRuleSetDefinitionV1,
  PermissionSnapshotRuleSetBindingV1,
} from "../core/index.js";

export type { PermissionSnapshotRuleSetBindingV1 } from "../core/index.js";
export type {
  AdminReferenceTruthAdapter,
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "../../admin/core/index.js";
export type { DeletePolicy } from "../../admin/core/index.js";
export type { AdminStoredRecord } from "../../admin/core/index.js";

export interface PermissionSnapshotRelationPublicationV1 {
  readonly storeReceipt: StoreCommitReceipt;
  readonly edgeCount: number;
  readonly edgeSetDigest: `sha256:${string}`;
}

export interface PermissionSnapshotRelationRecordV1<T extends CanonicalStoreData> {
  readonly snapshot: Readonly<{
    readonly ref: ExactRef<"permission-snapshot">;
    readonly codecId: string;
    readonly codecVersion: number;
    readonly value: Readonly<T>;
    readonly valueDigest: `sha256:${string}`;
  }>;
  readonly ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  readonly edgeCount: number;
  readonly edgeSetDigest: `sha256:${string}`;
}

export interface PermissionSnapshotRelationPort
  extends AdminReferenceTruthAdapter<
    "permission-rule-set",
    PermissionRuleSetDefinitionV1
  > {
  publish<T extends CanonicalStoreData>(input: Readonly<{
    snapshotCommit: StoreCommit<T>;
    ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  }>): Promise<PermissionSnapshotRelationPublicationV1>;
  get<T extends CanonicalStoreData>(input: Readonly<{
    snapshotRef: ExactRef<"permission-snapshot">;
    codec: CanonicalStoreCodec<T>;
  }>): Promise<PermissionSnapshotRelationRecordV1<T>>;
}
