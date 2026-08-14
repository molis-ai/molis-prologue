import type {
  CanonicalStoreCodec,
  CanonicalStoreData,
  StoreCommit,
  StoreCommitReceipt,
} from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { AdminReferenceTruthAdapter } from "../../kernel/admin/delete-policy.js";
import type { PermissionRuleSetDefinitionV1 } from "../domain/rule-set.js";

export interface PermissionSnapshotRuleSetBindingV1 {
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly contentDigest: `sha256:${string}`;
}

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
