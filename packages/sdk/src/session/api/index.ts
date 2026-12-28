export type { SessionOpeningRead, SessionOpeningReader, SessionOpeningOmission } from "../core/opening.js";
export type { SessionPurgeReceipt } from "../core/purge.js";
export { isTerminalEventType, isTerminalRunState } from "../core/run.js";
export { projectInputReceipts, type InputQuestionReceipt, type InputReceipt, type InputReceiptState } from "../core/input-receipts.js";
export type { InputRef } from "../core/input-ref.js";
export { readRecordedStretch, type RecordedRound, type RecordedStep } from "../core/stretch.js";
export type {
  InputQueueView,
  SessionInputLocation,
  QueuedInputRequest,
  QueuedInput,
  QueuedInputCarry,
  QueuedInputReceipt,
  SettledInput,
} from "../core/input-queue.js";
export type { Run, RunState, TerminalRunState } from "../core/run.js";
export type {
  InjectionReceipt,
  PurgePreview,
  Session,
  SessionPage,
  SessionState,
  SessionSummary,
} from "../core/session.js";
export type {
  ConversationFact,
  ConversationTurn,
  ConversationUserMessage,
  SessionConversation,
} from "../core/conversation.js";
export {
  boundSummary,
  buildExport,
  EXPORT_FORMAT_VERSION,
  readExport,
  redactText,
  REDACTED,
  REDACTED_PATH,
  selectInheritedRuns,
  type BranchSummarizer,
  type ContextInheritance,
  type ForkInput,
  type ForkReceipt,
  type SessionExport,
} from "../core/index.js";
export {
  type SessionSearchHit,
  type SessionSearchQuery,
  type SessionSearchReport,
  type SessionSearchRole,
} from "../core/index.js";
export {
  type SessionMetadata,
  type SessionMetadataPatch,
} from "../core/index.js";
export {
  applyRewind,
  planRewind,
  type LedgerSlice,
  type RewindPlan,
  type RewindReceipt,
  type RewindScope,
  type RewindTarget,
  type RewindWorkspacePort,
  type SessionRewind,
} from "../core/index.js";
export {
  DEFAULT_MAX_STALLED_TURNS,
  DEFAULT_OBJECTIVE_LIMITS,
  type ObjectiveLimits,
  type ObjectiveCheck, type ObjectiveVerification,
  type ObjectiveCondition,
  type ObjectiveInput,
  type ObjectiveState,
  type SessionObjective,
} from "../core/index.js";

export type { InterruptedRun, RunRecoveryOperation, RunRecoveryView, SessionRecoveryReport, UnreadableRunView } from "../core/recovery.js";
// App 自有条目：随会话落盘、分叉、导出，模型永远看不见。
export {
  MAX_ENTRY_KEY_CHARS,
  type EntryValue,
  type SessionEntry,
  type SessionEntryAbout,
  type SessionEntryInput,
} from "../core/index.js";
export { collectRun, type RunCompletion } from "../core/collect-run.js";
