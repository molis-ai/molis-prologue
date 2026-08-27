import type { ExactRef } from "../../../kernel/identity.js";

export type OpaquePathKind = "file" | "directory" | "absent-leaf";
export type OpaquePathSizeClass = "empty" | "bounded" | "large";

export interface OpaquePathRef {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: OpaquePathKind;
  readonly sizeClass: OpaquePathSizeClass;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}

export type FilePageCursor = Readonly<{
  readonly schemaVersion: 1;
  readonly token: string;
}>;

export type FileNameQuery = Readonly<{
  readonly grammar: "literal-utf8-v1";
  readonly pattern: string;
}>;

export type FileGrepQuery = FileNameQuery;

export interface ListFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly limit: number;
  readonly byteBudget: number;
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

export interface FindFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly query: FileNameQuery;
  readonly limit: number;
  readonly byteBudget: number;
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

export interface GrepFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly query: FileGrepQuery;
  readonly limit: number;
  readonly byteBudget: number;
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

export interface ReadTextInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly byteBudget: number;
  readonly expectedFingerprint?: `sha256:${string}`;
}

export interface OpaquePathPage {
  readonly schemaVersion: 1;
  readonly items: readonly OpaquePathRef[];
  readonly nextCursor: FilePageCursor | null;
  readonly exhausted: boolean;
  readonly scannedFileCount: number;
  readonly scannedByteCount: number;
}

export interface GrepMatch {
  readonly schemaVersion: 1;
  readonly path: OpaquePathRef;
  readonly line: number;
  readonly column: number;
  readonly excerpt: string;
}

export interface GrepResultPage {
  readonly schemaVersion: 1;
  readonly items: readonly GrepMatch[];
  readonly nextCursor: FilePageCursor | null;
  readonly exhausted: boolean;
  readonly scannedFileCount: number;
  readonly scannedByteCount: number;
}

export interface BoundedText {
  readonly kind: "text";
  readonly schemaVersion: 1;
  readonly path: OpaquePathRef;
  readonly text: string;
  readonly byteLength: number;
  readonly truncated: false;
}

export type BoundedTextOrResource = BoundedText;

export interface PreparePatchInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly targetRef: OpaquePathRef;
  readonly baseFingerprint: `sha256:${string}`;
  readonly patch: Readonly<{
    readonly schemaVersion: 1;
    readonly grammar: "replace-text-v1";
    readonly text: string;
  }>;
  readonly operationRef: ExactRef<"operation">;
  readonly idempotencyKey: string;
}

export interface CommitPatchInput {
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
}

export type PatchProposal = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "patch-proposal-v1";
  readonly ref: ExactRef<"patch-proposal">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly operationRef: ExactRef<"operation">;
  readonly baseFingerprint: `sha256:${string}`;
  readonly textHash: `sha256:${string}`;
  readonly textLength: number;
  readonly status: "held" | "revoked";
}>;

export type FileCommitReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly classification: "succeeded" | "failed" | "unknown";
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly snapshotRef: ExactRef<"checkpoint-snapshot"> | null;
  readonly writeCount: 0 | 1;
}>;

export interface FilePort {
  list(input: ListFilesInput): Promise<OpaquePathPage>;
  find(input: FindFilesInput): Promise<OpaquePathPage>;
  grep(input: GrepFilesInput): Promise<GrepResultPage>;
  readText(input: ReadTextInput): Promise<BoundedTextOrResource>;
  preparePatch(input: PreparePatchInput): Promise<PatchProposal>;
  commitPatch(input: CommitPatchInput): Promise<FileCommitReceiptV1>;
}

export type FileReadPort = Pick<FilePort, "list" | "find" | "grep" | "readText">;
export type FileWritePort = Pick<FilePort, "preparePatch" | "commitPatch">;

export type FileReadErrorCode =
  | "FILE_INPUT_INVALID"
  | "FILE_CURSOR_INVALID"
  | "FILE_POLICY_DENIED"
  | "FILE_TOO_LARGE"
  | "PATH_OUTSIDE_ROOT"
  | "PATH_STALE"
  | "PATH_UNSUPPORTED_TYPE"
  | "ROOT_INPUT_INVALID"
  | "ROOT_GRANT_REQUIRED"
  | "ROOT_GRANT_REVOKED"
  | "ROOT_REVISION_CONFLICT"
  | "ROOT_NATIVE_PICKER_UNAVAILABLE"
  | "ROOT_PROTOCOL_INVALID";

export type FileReadOperation = "list" | "find" | "grep" | "readText";

export interface FileReadError extends Error {
  readonly code: FileReadErrorCode;
  readonly retry: "never" | "same_input" | "after_restart";
  readonly recovery: "fix_input" | "none" | "resume" | "reauthorize" | "inspect_root" | "retry_picker" | "reopen_runtime";
  readonly operation: FileReadOperation;
  readonly currentRevision?: number;
}

export type FileWriteErrorCode =
  | "PATCH_INVALID"
  | "PATCH_CONFLICT"
  | "PATCH_PROPOSAL_NOT_FOUND"
  | "PATCH_PROPOSAL_REVOKED"
  | "PATCH_IDEMPOTENCY_CONFLICT"
  | "PATCH_UNAVAILABLE"
  | "PATCH_AUTHORITY_INVALID"
  | "PATCH_PROTOCOL_INVALID"
  | "PATCH_ASSERT_MISMATCH"
  | "FILE_POLICY_DENIED"
  | "PATH_OUTSIDE_ROOT"
  | "PATH_STALE"
  | "PATH_UNSUPPORTED_TYPE"
  | "ROOT_INPUT_INVALID"
  | "ROOT_GRANT_REQUIRED"
  | "ROOT_GRANT_REVOKED"
  | "ROOT_REVISION_CONFLICT"
  | "SANDBOX_LEASE_NOT_FOUND"
  | "SANDBOX_LEASE_EXPIRED"
  | "SANDBOX_LEASE_REVOKED"
  | "SANDBOX_ASSERT_MISMATCH"
  | "CHECKPOINT_REQUIRED"
  | "SECRET_SCAN_REQUIRED";

export type FileWriteOperation = "preparePatch" | "commitPatch";

export interface FileWriteError extends Error {
  readonly code: FileWriteErrorCode;
  readonly retry: "never" | "same_input" | "after_restart";
  readonly recovery: "fix_input" | "none" | "resume" | "reauthorize" | "inspect_root" | "reopen_runtime";
  readonly operation: FileWriteOperation;
  readonly currentRevision?: number;
}
