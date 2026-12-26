export { dispatchOutcomeUnknown, effectNotAuthorized } from "./dispatch.js";
export {
  DEFAULT_POSTURE,
  resolvePosture,
  type Posture,
  type PostureInput,
  type SandboxPosture,
} from "./posture.js";
export {
  approvalPolicyRules,
  DEFAULT_APPROVAL,
  resolveApprovalPolicy,
  type ApprovalPolicy,
  type ApprovalStance,
  type ApprovalTier,
} from "./approval-policy.js";
export {
  alwaysDenies,
  dryRun,
  evaluate,
  DESTRUCTIVE_DATA_SOURCE_LABEL,
  OUTCOME_SEVERITY,
  freezeRules,
  EFFECT_KINDS,
  effectKindOf,
  normalizeRule,
  type DecisionVia,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicyRule,
  narrowestMatch,
  pathSegments,
  stricter,
  tightening,
  type RuleScope,
  type CommandExecutionMode,
  type PolicySubject,
  type PolicyTarget,
  type RuleMatcher,
  type RuleEffect,
  type RuleSource,
  type SurfaceKind,
} from "./rules.js";
export { assertScope, DESKTOP_NO_APP_SCOPE } from "./surface-scope.js";
export {
  type PermissionAnswer,
  type PermissionCandidate,
  type PermissionCheck,
  type PermissionCoverage,
  type PermissionGrant,
  type PermissionIdentity,
  type PermissionIssue,
  type PermissionPort,
  type PermissionRevocation,
  type PermissionTarget,
  type PermissionWiring,
} from "./permission-port.js";
export {
  createPendingLedger,
  type ApprovalAnswer,
  type ApprovalReply,
  QUESTIONNAIRE_LIMITS,
  isPendingQuestionType,
  PENDING_QUESTION_TYPES,
  validateQuestionnaireAnswer,
  type PendingQuestionType,
  type PendingReference,
  type QuestionnaireProblem,
  type QuestionnaireProblemReason,
  type QuestionnaireValue,
  assertBeforeAnswer,
  type ChoiceAnswer,
  type ConfirmationAnswer,
  type Pending,
  type PendingAnswer,
  type PendingAbout,
  type PendingKind,
  type PendingLedger,
  type PendingOption,
  type PendingQuestion,
  type QuestionnaireAnswer,
  type QuestionnairePick,
  type PendingOutcome,
  type PendingAnswerOptions,
  type PendingRequest,
  type PendingSettlement,
  type PendingState,
  type TextAnswer,
} from "./pending.js";
// 问卷的冻结与上界：模型参数的解析（composition）要按同一份规则核。
export { pickAnswers, questionFields, assertQuestionsAreBounded, freezeQuestions, freezeReferenceKinds, QUESTION_ID_PATTERN, resolveQuestionnaireLimits, type QuestionnaireLimits } from "./questionnaire.js";
// 归属的判据：工作区把门给的归属与它自己的兜底合起来时，按同一把尺收（`workspace/core/mutate-context.ts`）。
// 归属上编号的长度上限与判据：引擎盖章（`tool/core/invoke.ts` 的 `originNow`）用同一把尺，盖不出收不下的值。
export { freezeOrigin, ORIGIN_STAMP_CHARS, originStamp } from "./pending-state.js";
export {
  createEffectChain,
  observeDispatchedWrites,
  type Effect,
  confirmedHappenedBy,
  type EffectConfirmation,
  type EffectProof,
  type DispatchAuthority,
  type EffectChain,
  type EffectGate,
  type EffectOrigin,
  type EffectScopeAuthority,
  type EffectProposal,
  type EffectReceipt,
  type EffectRecoveryReport,
  type UnreadableRecord,
  type EffectRun,
  type LateOutcome,
  type EffectState,
  type HostRecheck,
} from "./chain.js";
export { createStoredPolicy, type StoredPolicy } from "./stored-policy.js";
export {
  freezePolicy,
  isPolicySnapshot,
  loadPolicySnapshot,
  type PolicySnapshot,
  type PolicySnapshotStore,
} from "./snapshot.js";
export { assertSynchronousPreparation, isUncertainPolicyCommit } from "./effect-persistence.js";

export { appEffects, type AppEffects, type AppEffectProposal } from "./app-effects.js";
export { answeredQuestion, requireAgentQuestion, submittedAnswer } from "./pending-wait.js";
export { parentAnswer } from "./pending-state.js";
