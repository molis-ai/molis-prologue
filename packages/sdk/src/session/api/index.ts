export type { SessionOpeningRead, SessionOpeningReader, SessionOpeningOmission } from "../core/opening.js";
export type { SessionPurgeReceipt } from "../core/purge.js";
export { isTerminalEventType, isTerminalRunState } from "../core/run.js";
export { projectInputReceipts, type InputHandling, type InputQuestionReceipt, type InputReceipt, type InputReceiptState } from "../core/input-receipts.js";
export type { InputRef } from "../core/input-ref.js";
export type {
  InputQueueView,
  SessionInputLocation,
  QueuedInputRequest,
  QueuedInput,
  QueuedInputCarry,
  QueuedInputReceipt,
  SettledInput,
} from "../core/input-queue.js";
export type { Run, RunDriver, RunState, TerminalRunState } from "../core/run.js";
export type {
  Injection,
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
  assertSummaryIsBounded,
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
  SESSION_SEARCH_MAX_EXCERPT_CHARS,
  SESSION_SEARCH_MAX_HITS,
  SESSION_SEARCH_MAX_SESSIONS,
  type SessionSearchHit,
  type SessionSearchQuery,
  type SessionSearchReport,
  type SessionSearchRole,
} from "../core/index.js";
export {
  MAX_TAG_CHARS,
  MAX_TAGS,
  MAX_TITLE_CHARS,
  type SessionMetadata,
  type SessionMetadataPatch,
} from "../core/index.js";
export {
  applyRewind,
  planRewind,
  type LedgerSlice,
  type RewindPlan,
  type RewindReceipt,
  type RewindTarget,
  type RewindWorkspacePort,
  type SessionRewind,
} from "../core/index.js";
export {
  DEFAULT_MAX_STALLED_TURNS,
  MAX_OBJECTIVE_CHARS,
  MAX_OBJECTIVE_CONDITIONS,
  type ObjectiveCondition,
  type ObjectiveInput,
  type ObjectiveState,
  type SessionObjective,
} from "../core/index.js";
export {
  assertAnchorUsable,
  createInterventionStore,
  MAX_INTERVENTION_CHARS,
  weave,
  type Anchor,
  type Intervention,
  type InterventionReceipt,
  type InterventionState,
  type InterventionStore,
} from "../core/index.js";

export type { InterruptedRun, RunRecoveryOperation, RunRecoveryView, SessionRecoveryReport } from "../core/recovery.js";
// App 自有条目：随会话落盘、分叉、导出，模型永远看不见。
export {
  MAX_ENTRY_KEY_CHARS,
  type EntryValue,
  type SessionEntry,
  type SessionEntryAbout,
  type SessionEntryInput,
} from "../core/index.js";
export { collectRun, type RunCompletion } from "../core/collect-run.js";
