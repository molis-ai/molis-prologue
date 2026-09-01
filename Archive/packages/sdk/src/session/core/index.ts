export {
  compileUsageSettleBindingV1,
  copyAttemptRecordForDomain,
  copyExactRefArrayForDomain,
  copyExactRefForDomain,
  copyFingerprintArrayForDomain,
  copyOperationRecordForDomain,
  createOperation,
  isAttemptState,
  isDomainFingerprint,
  isDomainId,
  isDomainRevision,
  isDomainTime,
  isSafeDomainText,
  projectAttemptSnapshot,
  projectOperationSnapshot,
  readClosedDataObject,
  retryOperationAsNew,
  snapshotHas,
  snapshotValue,
  transitionOperation,
  validateAttemptRef,
} from "./domain/operation-aggregate.js";
export type {
  AttemptRecordV1,
  AttemptRefValidationResult,
  AttemptSnapshot,
  AttemptState,
  AttemptTerminalV1,
  ClosedDataSnapshot,
  CreateOperationInputV1,
  OperationAttemptCommandV1,
  OperationDomainErrorCode,
  OperationDomainResult,
  OperationKind,
  OperationMutationProposalV1,
  OperationRecordV1,
  OperationSnapshot,
  OperationState,
  OperationTerminalV1,
  ProjectAttemptSnapshotInputV1,
  RetryOperationAsNewInputV1,
  Sha256Fingerprint,
  TransitionOperationInputV1,
  UsageSettleBindingResultV1,
  UsageSettleBindingValueV1,
} from "./domain/operation-aggregate.js";
export {
  classifyAttemptStateV1,
  classifyOperationKindV1,
} from "./domain/operation-classification.js";
export type {
  AttemptStateResultV1,
  AttemptStateV1,
  AttemptStateValueV1,
  OperationKindResultV1,
  OperationKindV1,
  OperationKindValueV1,
} from "./domain/operation-classification.js";
export { validateOperationRef } from "./domain/operation-ref.js";
export type { OperationRefValidationResult } from "./domain/operation-ref.js";
export {
  createSessionCore,
  projectP0SessionSnapshot,
  transitionSessionCore,
} from "./domain/session-lifecycle.js";
export type {
  CreateSessionCoreInput,
  ProjectP0SessionSnapshotInput,
  SessionCoreRecord,
  SessionDomainErrorCode,
  SessionDomainResult,
  SessionKeyDestructionProof,
  SessionKeyDisposition,
  SessionPersistence,
  SessionSnapshot,
  SessionState,
  SessionStateCommand,
  TransitionSessionCoreInput,
} from "./domain/session-lifecycle.js";
export {
  classifySessionPersistenceV1,
  classifySessionStateV1,
} from "./domain/session-classification.js";
export type {
  SessionPersistenceResultV1,
  SessionPersistenceV1,
  SessionPersistenceValueV1,
  SessionStateResultV1,
  SessionStateV1,
  SessionStateValueV1,
} from "./domain/session-classification.js";
export { createSessionApplicationService } from "./application/session-service.js";
export type {
  SessionApplicationService,
  SessionArchiveInput,
  SessionBeginPurgeInput,
  SessionCreateInput,
  SessionFinishPurgeInput,
  SessionMutationReceipt,
  SessionRecoveryInspection,
} from "./application/session-service.js";
export type { SessionEffectsPort } from "./ports/session-effects.js";
export type {
  SessionCommandEnvelope,
  SessionCommandKind,
  SessionCommandRecord,
  SessionCommandStage,
  SessionCreateClaim,
  SessionRepository,
  SessionStoredEnvelope,
  SessionStoredRecord,
} from "./ports/session-repository.js";
export {
  buildRecoveryCapabilityTruthV1,
  buildRecoveryOperationObservationV1,
  buildRecoveryResourceProjectionV1,
  createRecoveryClassifier,
} from "./domain/recovery.js";
export type {
  RecoveryAttemptFactV1,
  RecoveryCapabilityRequestV1,
  RecoveryCapabilityTruthSeedV1,
  RecoveryCapabilityTruthV1,
  RecoveryCapabilityVerdict,
  RecoveryClassification,
  RecoveryClassifier,
  RecoveryDecision,
  RecoveryEventSummaryV1,
  RecoveryExternalOutcomeV1,
  RecoveryHealth,
  RecoveryInspectionContext,
  RecoveryOperationFactV1,
  RecoveryOperationObservationV1,
  RecoveryOperationObservationSeedV1,
  RecoveryReasonCode,
  RecoveryResourceSummaryV1,
  RecoveryResourceProjectionInputV1,
  RecoveryResourceReadVerdictV1,
  RecoverySourceCoverage,
  RecoveryStatusScope,
} from "./domain/recovery.js";
export {
  buildRecoveryStatusWindowV1,
  createRecoveryStatusApi,
} from "./application/recovery-status.js";
export type {
  RecoveryStatusApi,
  RecoveryStatusItem,
  RecoveryStatusKind,
  RecoveryStatusSnapshot,
  RecoveryStatusWindowSeedV1,
} from "./application/recovery-status.js";
export type {
  RecoveryCapabilityTruthPort,
  RecoveryStatusClockPort,
  RecoveryStatusClockReadingV1,
  RecoveryStatusSourcePort,
  RecoveryStatusWindowV1,
  RecoveryWindowCountsV1,
} from "./ports/recovery-status.js";
export {
  attachCanonicalEventCursor,
  decodeCanonicalEvent,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  measureCanonicalSafeEventPayloadBytes,
  validateCanonicalEventIntent,
} from "./domain/event.js";
export type {
  CanonicalEvent,
  CanonicalEventId,
  CanonicalEventIntentV1,
  CanonicalEventPayloadDescriptor,
  CanonicalEventPayloadRegistry,
  CanonicalEventRecordV1,
  CanonicalEventSourceV1,
  EventCursor,
  EventDigest,
  EventValidationVerdict,
  SafeEventValue,
} from "./domain/event.js";
export {
  createCanonicalEventJournal,
  createCanonicalEventRecoveryInspectionReaderV1,
} from "./application/event-journal.js";
export type {
  AppendCanonicalEventInput,
  CanonicalEventJournal,
  CanonicalEventJournalWriter,
  CanonicalEventPage,
  CanonicalEventPageReader,
  CanonicalEventRecoveryInspectionKindV1,
  CanonicalEventRecoveryInspectionReaderV1,
  CanonicalEventRecoveryInspectionV1,
  CanonicalEventRecoveryIntentRowV1,
  CanonicalEventReceipt,
  ReadCanonicalEventsInput,
} from "./application/event-journal.js";
export {
  DEFAULT_EVENT_SUBSCRIPTION_BUFFER_LIMIT,
  MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME,
  MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM,
  MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT,
  MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES,
  createCanonicalEventSubscriber,
} from "./application/event-subscription.js";
export type {
  CanonicalEventReader,
  CanonicalEventSubscriber,
  CanonicalEventSubscription,
  SubscribeCanonicalEventsInput,
} from "./application/event-subscription.js";
export type { EventJournalStorePort } from "./ports/event-journal-store.js";
export type {
  M2SessionHostCapabilityTruthPortV1,
  M2SessionHostCapabilityTruthV1,
  M2SessionHostCapabilityV1,
} from "./ports/m2-session-host-capability-truth.js";
export type {
  EventJournalWakeOutcome,
  EventJournalWakePort,
} from "./ports/event-subscription-wake.js";
export {
  RESULT_RESOURCE_CHUNK_BYTES,
  RESULT_RESOURCE_INDEX_ENTRIES_PER_PAGE,
  RESULT_RESOURCE_MAX_BIND_REFS,
  RESULT_RESOURCE_MAX_LINEAGE_REFS,
  RESULT_RESOURCE_MAX_LIST_LIMIT,
  RESULT_RESOURCE_MAX_MANIFEST_BYTES,
  RESULT_RESOURCE_MAX_RANGE_BYTES,
  RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES,
  RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1,
  computeResultResourceBatchGuardDigest,
  computeResultResourceCommandFingerprint,
  computeResultResourceManifestDigest,
  computeResultResourceUseGuardDigest,
  projectResultResourceSnapshot,
  proposeResultResourceCreate,
  proposeResultResourceRegeneration,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
} from "./domain/result-resource.js";
export type {
  ResultResourceKind,
  ResultResourcePublishedManifestV1,
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  ResultResourceSnapshot,
  ResultResourceUsePurpose,
  Sha256Digest,
} from "./domain/result-resource.js";
export {
  classifyResultResourceKindV1,
  classifyResultResourceUsePurposeV1,
} from "./domain/result-resource-classification.js";
export type {
  ResultResourceKindResultV1,
  ResultResourceKindValueV1,
  ResultResourceUsePurposeResultV1,
  ResultResourceUsePurposeValueV1,
} from "./domain/result-resource-classification.js";
export {
  acceptResultResourceCleanup,
  acceptResultResourceKeyDestruction,
  computeExplicitReasonBindingDigest,
  computeExpiredReasonBindingDigest,
  computeOrphanReasonBindingDigest,
  computeResultResourceGcCandidateKey,
  computeResultResourceGcScopeDigest,
  computeResultResourceOrphanPurgeFingerprint,
  computeResultResourcePurgeFingerprint,
  computeResultResourceRetentionValueDigest,
  computeResultResourceSetRetentionFingerprint,
  computeSessionPurgeReasonBindingDigest,
  encodeExactResourceRef,
  encodeExactSessionRef,
  proposeResultResourceRetentionMutation,
} from "./domain/result-resource-retention.js";
export type { ResultResourceKeyDestructionProof } from "./domain/result-resource-retention.js";
export { compilePreparedInputResourceWriteIntentV1 } from "./domain/prepared-input-write-intent.js";
export type {
  PreparedInputResourceWriteIntentResultV1,
  PreparedInputResourceWriteIntentValueV1,
} from "./domain/prepared-input-write-intent.js";
export { compilePreparedInputResourcePersistRecordV1 } from "./domain/prepared-input-persist-record.js";
export type {
  PreparedInputResourcePersistRecordResultV1,
  PreparedInputResourcePersistRecordValueV1,
} from "./domain/prepared-input-persist-record.js";
export {
  compilePromptIntentResourcePersistRecordV1,
  compilePromptIntentResourceWriteIntentV1,
} from "./domain/prompt-intent-resource.js";
export type {
  PromptIntentResourcePersistRecordResultV1,
  PromptIntentResourcePersistRecordValueV1,
  PromptIntentResourceWriteIntentResultV1,
  PromptIntentResourceWriteIntentValueV1,
} from "./domain/prompt-intent-resource.js";
export {
  createPreparedInputResourceWriter,
  createPromptIntentResourceWriter,
  createResultResourceApplicationService,
} from "./application/result-resource-service.js";
export type {
  PreparedInputRecoverInput,
  PreparedInputRecoverReceipt,
  PreparedInputResourceWriter,
  PreparedInputWriteInput,
  PreparedInputWriteReceipt,
  PromptIntentRecoverInput,
  PromptIntentRecoverReceipt,
  PromptIntentResourceWriter,
  PromptIntentWriteInput,
  PromptIntentWriteReceipt,
  ResultResourceApi,
  ResultResourceCreateInput,
  ResultResourceListInput,
  ResultResourcePage,
  ResultResourceReadInput,
  ResultResourceRegenerateInput,
} from "./application/result-resource-service.js";
export { createResultResourceRetentionApplication } from "./application/result-resource-retention.js";
export type {
  ResultResourcePurgeReceipt,
  ResultResourceRetentionApplication,
  ResultResourceRetentionMutationReceipt,
} from "./application/result-resource-retention.js";
export type {
  AttemptResourceFence,
  PreparedAttemptBindingPort,
  PreparedAttemptResourceBinding,
  ResultResourceAttemptBindingPort,
  ResultResourceClockPort,
  ResultResourceReadStream,
  ResultResourceSessionBindingPort,
  ResultResourceValidationReadPort,
  SessionResourceBinding,
} from "./ports/result-resource-prerequisites.js";
export type {
  OperationDispatchResourceUseV1,
  ResourceUsePurposeV1,
  ResultResourceUseBinding,
  ResultResourceUseBindingPort,
} from "./ports/result-resource-use.js";
export type {
  ResultResourceStageRef,
  ResultResourceStoreCapabilities,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "./ports/result-resource-store.js";
export {
  brandResultResourceGcCursor,
  brandResultResourceGcLeaseToken,
  brandResultResourceOrphanStageRef,
  resultResourceGcLeaseTokenBrand,
} from "./ports/result-resource-retention.js";
export type {
  ResultResourceDestroyedProof,
  ResultResourceDestructionInspection,
  ResultResourceGcCandidate,
  ResultResourceGcCursor,
  ResultResourceGcLeasePort,
  ResultResourceGcLeaseToken,
  ResultResourceGcReceipt,
  ResultResourceGcScope,
  ResultResourceOrphanDestroyedProof,
  ResultResourceOrphanDestructionInspection,
  ResultResourceOrphanStageRef,
  ResultResourcePurgeEffectsPort,
  ResultResourceRetentionStorePort,
  ResultResourceSessionPurgeImpact,
  ResultResourceSessionPurgePort,
  RetentionCommandInspection,
  StoredResourcePurgeReceiptV1,
  StoredRetentionMutationReceiptV1,
} from "./ports/result-resource-retention.js";
export {
  classifyProductFunctionPreparationDeadlineV1,
  classifyProductFunctionPreparationStageEdgeV1,
  compileProductFunctionPreparationBeginIntentV1,
  proposeProductFunctionPreparationBeginV1,
  proposeProductFunctionPreparationFinalizeV1,
  proposeProductFunctionPreparationStageV1,
} from "./domain/operation-preparation.js";
export type {
  ProductFunctionPreparationBeginIntentResultV1,
  ProductFunctionPreparationBeginIntentValueV1,
  ProductFunctionPreparationBeginProposalResultV1,
  ProductFunctionPreparationBeginProposalValueV1,
  ProductFunctionPreparationDeadlineOutcomeV1,
  ProductFunctionPreparationDeadlineResultV1,
  ProductFunctionPreparationDeadlineValueV1,
  ProductFunctionPreparationFactKindV1,
  ProductFunctionPreparationFinalizeProposalResultV1,
  ProductFunctionPreparationFinalizeProposalValueV1,
  ProductFunctionPreparationStageEdgeResultV1,
  ProductFunctionPreparationStageEdgeValueV1,
  ProductFunctionPreparationStageFactV1,
  ProductFunctionPreparationStageProposalResultV1,
  ProductFunctionPreparationStageProposalValueV1,
  ProductFunctionPreparationStageV1,
} from "./domain/operation-preparation.js";
export {
  createOperationApplicationService,
  projectProductFunctionPreparationCancelledSignal,
} from "./application/operation-service.js";
export type {
  BeginProductFunctionPreparationInput,
  BeginProductFunctionRunInput,
  CancelOperationInput,
  CheckProductFunctionPreparationDeadlineInput,
  FailAttemptPreparationInput,
  FailOperationValidationInput,
  FailProductFunctionPreparationInput,
  FenceProductFunctionBuilderInvocationInput,
  FinalizeProductFunctionPreparationBindingInput,
  FinalizeProductFunctionPreparationBindingObjectInput,
  FinalizeProductFunctionPreparationInput,
  InspectProductFunctionPreparationInput,
  InspectRetryableAttemptFailureInput,
  MarkAttemptUnknownInput,
  MarkDispatchedInput,
  MarkReceivingInput,
  OperationApplicationService,
  OperationCommandPort,
  OperationListInput,
  OperationListPage,
  OperationMutationDisposition,
  OperationMutationReceipt,
  OperationQueryApi,
  OperationTerminalProjection,
  PrepareAttemptInput,
  PrepareOperationInput,
  ProductFunctionDispatchAuthInspectV1,
  ProductFunctionDispatchHeaderInspectV1,
  ProductFunctionDispatchPrepareInspectV1,
  ProductFunctionDispatchProfileInspectV1,
  ProductFunctionDispatchRouteInspectV1,
  ProductFunctionPreparationBindingDigestV1,
  ProductFunctionPreparationCancelledSignalReceipt,
  ProductFunctionPreparationDeadlineCheckReceipt,
  ProductFunctionPreparationDeadlineClockReceipt,
  ProductFunctionPreparationInspectReceipt,
  ProductFunctionPreparationLiveSignalReceipt,
  ProductFunctionPreparedAttemptInspectV1,
  ProductFunctionPreparedRequestInspectV1,
  ProductFunctionRunBeginOutcomeV1,
  ProductFunctionRunBeginReceipt,
  ProductFunctionRunInspectProjectionV1,
  ProductFunctionRunLeaseReleaseReceipt,
  ReconcileAttemptInput,
  ReconcileAttemptOutcome,
  RecordProductFunctionDispatchAuthInput,
  RecordProductFunctionDispatchHeaderInput,
  RecordProductFunctionDispatchPrepareInput,
  RecordProductFunctionDispatchProfileInput,
  RecordProductFunctionDispatchRouteInput,
  RecordProductFunctionExecuteIntentInput,
  RecordProductFunctionPreparationStageInput,
  RecordProductFunctionPreparedAttemptInput,
  RecordProductFunctionPreparedRequestInput,
  RecordProductFunctionPromptInput,
  ReleaseProductFunctionRunLeaseInput,
  RetryableAttemptFailureProjection,
  RetryOperationInput,
  SettleAttemptInput,
  SettleAttemptOutcome,
} from "./application/operation-service.js";
export type { OperationEffectsPort } from "./ports/operation-effects.js";
export type { OperationDispatchUseFencePort } from "./ports/operation-resource-use.js";
export type {
  OperationAcceptedClockV1,
  OperationCommandFactPayloadV1,
  OperationCommandFactV1,
  OperationCommandKindV1,
  OperationMutationGuard,
  OperationPreparationBeginTotalPayloadV1,
  OperationPreparationFinalizeBindingPayloadV1,
  OperationPreparationStageFactV1,
  OperationPreparationStagePayloadV1,
  OperationRepository,
  OperationRepositoryListInput,
  OperationRepositoryPage,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
  ProductFunctionBuilderFencePayloadV1,
  ProductFunctionBuilderInvocationFactV1,
  ProductFunctionDispatchAuthPayloadV1,
  ProductFunctionDispatchHeaderPayloadV1,
  ProductFunctionDispatchPreparePayloadV1,
  ProductFunctionDispatchProfilePayloadV1,
  ProductFunctionDispatchRoutePayloadV1,
  ProductFunctionExecuteIntentPayloadV1,
  ProductFunctionPreparedAttemptPayloadV1,
  ProductFunctionPreparedRequestPayloadV1,
  ProductFunctionPromptPersistPayloadV1,
  ProductFunctionRunBeginPayloadV1,
} from "./ports/operation-repository.js";
