import type { ExactRef } from "../../../kernel/identity.js";

export type RootPurpose = "agent-workspace" | "read-context";
export type RootCapability = "read" | "write" | "execute";

export interface RootGrantV1 {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly purpose: RootPurpose;
  readonly capabilities: readonly RootCapability[];
  readonly safeDisplayName: string;
}

export type RootSelectionOutcomeV1 =
  | Readonly<{ readonly kind: "selected"; readonly grant: RootGrantV1 }>
  | Readonly<{ readonly kind: "cancelled" }>;

export interface RequestRootGrantInputV1 {
  readonly schemaVersion: 1;
  readonly purpose: RootPurpose;
  readonly capabilities: readonly RootCapability[];
  readonly idempotencyKey: string;
}

export interface ReauthorizeRootInputV1 extends RequestRootGrantInputV1 {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly expectedRevision: number;
}

export interface InspectRootInputV1 {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
}

export type RootSnapshotV1 =
  | Readonly<{ readonly kind: "active"; readonly grant: RootGrantV1 }>
  | Readonly<{
    readonly kind: "reauthorization-required";
    readonly rootRef: ExactRef<"authorized-root">;
    readonly reason: "revoked" | "host-restarted-or-unknown";
  }>;

export interface RevokeRootInputV1 {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface RootRevocationReceiptV1 {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly revokedRevision: number;
  readonly state: "revoked";
}

export interface AuthorizedRootPort {
  requestGrant(input: RequestRootGrantInputV1): Promise<RootSelectionOutcomeV1>;
  reauthorize(input: ReauthorizeRootInputV1): Promise<RootSelectionOutcomeV1>;
  inspect(input: InspectRootInputV1): Promise<RootSnapshotV1>;
  revoke(input: RevokeRootInputV1): Promise<RootRevocationReceiptV1>;
}

export type AuthorizedRootErrorCode =
  | "ROOT_INPUT_INVALID"
  | "ROOT_NATIVE_PICKER_UNAVAILABLE"
  | "ROOT_SELECTION_DENIED"
  | "ROOT_GRANT_REQUIRED"
  | "ROOT_GRANT_REVOKED"
  | "ROOT_REVISION_CONFLICT"
  | "ROOT_IDEMPOTENCY_CONFLICT"
  | "ROOT_PROTOCOL_INVALID";

export type AuthorizedRootOperation = "request" | "inspect" | "reauthorize" | "revoke";

export interface AuthorizedRootError extends Error {
  readonly code: AuthorizedRootErrorCode;
  readonly retry: "never" | "same_input" | "after_restart";
  readonly recovery:
    | "fix_input"
    | "retry_picker"
    | "select_another_root"
    | "reauthorize"
    | "inspect_root"
    | "reopen_runtime";
  readonly operation: AuthorizedRootOperation;
  readonly currentRevision?: number;
}
