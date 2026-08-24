import type { ExactRef } from "../../../kernel/identity.js";
import type {
  PermissionSnapshotV1,
  PublishedPermissionSnapshotV1,
} from "../domain/permission-snapshot-content.js";
import type { PermissionSourceBindingV1 } from "../domain/permission-snapshot-hash.js";

export type PermissionSnapshotCodecV1 = Readonly<{
  readonly codecId: string;
  readonly codecVersion: number;
  encode(value: unknown): Uint8Array;
  decode(bytes: Uint8Array): unknown;
}>;

export type PermissionCompositionIssueViewV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
  readonly binding: PermissionSourceBindingV1;
  readonly character: ExactRef<"character"> | null;
  readonly skill: readonly ExactRef<"skill">[] | null;
  readonly start: ExactRef<"agent-start-permission-source"> | null;
  readonly parent: null;
}>;

export type PermissionCompositionSlotsReadPort = Readonly<{
  get(input: Readonly<{
    schemaVersion: 1;
    compositionRef: ExactRef<"agent-resolution-receipt">;
  }>): Promise<
    | { readonly status: "ok"; readonly value: PermissionCompositionIssueViewV1 }
    | { readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }
  >;
}>;

export type HostPhysicalCapabilityCurrentPort = Readonly<{
  current(): PermissionSourceBindingV1;
}>;

export type PermissionSnapshotCurrentBindingViewV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly contextRef: ExactRef<"agent-run">;
  readonly currentRef: ExactRef<"permission-snapshot">;
  readonly relationRevision: number;
}>;

export type PermissionSnapshotCurrentBindingReadPort = Readonly<{
  inspect(input: Readonly<{
    schemaVersion: 1;
    contextRef: ExactRef<"agent-run">;
  }>): Promise<PermissionSnapshotCurrentBindingViewV1>;
}>;

export type PermissionSnapshotCandidatePersistResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: Readonly<{
        readonly publication: PublishedPermissionSnapshotV1;
        readonly storeReceipt: object;
      }>;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

export type PermissionSnapshotCandidateGetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

export type PermissionSnapshotCandidatePortV1 = Readonly<{
  persist(input: unknown): Promise<PermissionSnapshotCandidatePersistResultV1>;
  get(input: unknown): Promise<PermissionSnapshotCandidateGetResultV1>;
}>;
