export { assertPatternIsSafe, MAX_FIND } from "../core/index.js";
export { MAX_READ_LINES, sliceLines } from "../core/index.js";
export type { LineWindow, WorkspaceRead } from "../core/index.js";
export { isReadOnlyMetadata, READ_ONLY_METADATA } from "../core/index.js";
export type { AuthorizedRoot, Workspace, WorkspaceReader } from "../core/index.js";
export type {
  CommandPlan,
  CommandReview,
  PatchPlan,
  PatchReview,
  RewindReview,
  WorkspaceCommandReceipt,
  WorkspaceCommandRecord,
  WorkspaceMutator,
  WorkspaceRewindReceipt,
} from "../core/index.js";
export { WORKSPACE_COMMAND_KIND, WORKSPACE_COMMAND_RECEIPT_KIND, WORKSPACE_REWIND_KIND } from "../core/index.js";
export {
  createObservationLog,
  unifiedDiff,
  HUNK_CONTEXT,
  MAX_HUNKS,
  MAX_HUNK_LINES,
  type Hunk,
  type ObservationLog,
  type UnifiedDiff,
} from "../core/index.js";
// 写前扫密钥的内置名单公开出去：App 能看见自己装的 Runtime 会拦什么，也能核「错误里没有内容」。
export { HARD_SECRET_PATTERNS, type SecretFinding, type SecretPattern } from "../core/index.js";
