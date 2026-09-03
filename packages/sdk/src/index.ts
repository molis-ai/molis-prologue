export {
  createRuntime,
  type AgentContextOptions,
  type CreateRuntimeInput,
  type Runtime,
  type RuntimeState,
  type ShutdownReceipt,
} from "./composition/api/index.js";
/**
 * 根入口是 **host-agnostic** 的：它不含任何 Host 实现。
 *
 * 具体 Host 各自一个子入口——`@prologue/sdk/node` 与 `@prologue/sdk/tauri`。
 * 这样一个 WebView 消费者不会因为根入口而被拖进 `node:fs`。
 */
export { HOST_CAPABILITIES } from "./host/api/index.js";
export { createSeededRandom, createSystemRandom } from "./runtime/api/index.js";
export { HARD_BOUNDARIES } from "./runtime/api/index.js";
export type {
  AssembledModules,
  CapabilityReport,
  IdempotentOutcome,
  RandomSource,
  RuntimePreset,
} from "./runtime/api/index.js";
export type {
  CredentialSnapshot,
  CredentialWriteInput,
  HostCapability,
  HostCapabilityManifest,
  HostCapabilityState,
  HostCapabilityTable,
  NetworkAllowance,
  NetworkChannel,
  PrologueHost,
  WorkspaceGrant,
} from "./host/api/index.js";
export type { PurgePreview, Run, RunState, Session, SessionState } from "./session/api/index.js";
export type {
  ModelCapabilities,
  ModelCatalog,
  ModelEntry,
  ModelEntryInput,
  ModelEvent,
  ModelMessage,
  ModelProtocol,
  ModelResolution,
  ModelKnob,
  ModelParams,
  ProtocolAdapter,
  SelectAdapter,
  StartRunInput,
  ToolCall,
  WireRequest,
} from "./model/api/index.js";
// 协议是插件缝：消费者可以自带 adapter 装进名单，也可以只核旋钮支不支持。
export {
  ALL_KNOBS,
  assertParamsSupported,
  BUILT_IN_ADAPTERS,
  createAdapterRegistry,
  MAX_REQUEST_BYTES,
  prepareWire,
} from "./model/api/index.js";
export {
  createAuditProjection,
  createEvidenceLedger,
  isPublicErrorClean,
} from "./observability/api/index.js";
export type {
  ChangeEvidence,
  CheckEvidence,
  CompletionEvidence,
  EvidenceClaim,
  EvidenceGap,
  EvidenceLedger,
} from "./observability/api/index.js";
export type { AuditEntry, AuditKind, AuditSink } from "./observability/api/index.js";
export type {
  AppIdentity,
  ExactRef,
  OwnerScope,
  PrologueError,
  PrologueErrorCode,
  RuntimeIdentity,
  SecretIngress,
} from "./kernel/api/index.js";
export {
  beginIntake,
  createLineageGraph,
  createResourceLifecycle,
  createResourceStore,
  DEFAULT_INTAKE_LIMITS,
  DEFAULT_RESOURCE_LIMITS,
} from "./resource/api/index.js";
export type {
  CollectReceipt,
  DerivationKind,
  Lease,
  LineageEdge,
  LineageGraph,
  LineageNode,
  LineageWalk,
  ResourceLife,
  ResourceLifecycle,
  ResourceLifeState,
  ResourceRole,
} from "./resource/api/index.js";
export type {
  IntakeBatch,
  IntakeBatchState,
  IntakeItem,
  IntakeLimits,
} from "./resource/api/index.js";
export type {
  ResourceChunk,
  ResourceDeclaration,
  ResourceHandle,
  ResourceLimits,
  ResourceMediaKind,
  ResourceStage,
  ResourceStore,
} from "./resource/api/index.js";
export {
  DEFAULT_POSTURE,
  dryRun,
  isPlanPosture,
  resolvePosture,
} from "./effect-policy/api/index.js";
export type {
  ApprovalAnswer,
  ApprovalPosture,
  Effect,
  EffectChain,
  EffectKind,
  EffectProposal,
  EffectReceipt,
  EffectState,
  Pending,
  PendingAnswer,
  PendingKind,
  PendingState,
  PolicyDecision,
  PolicyOutcome,
  PolicyRule,
  PolicyTarget,
  Posture,
  PostureInput,
  RuleEffect,
  RuleSource,
  SandboxPosture,
} from "./effect-policy/api/index.js";
export {
  createToolCatalog,
  DEFAULT_TOOL_LIMITS,
  OBSERVATION_LIMITS,
  SYSTEM_TOOL_NAMES,
} from "./tool/api/index.js";
export type {
  SystemToolAvailability,
  SystemToolName,
  ToolCallRequest,
  ToolCatalog,
  ToolInvoker,
  ToolObservation,
  ToolRegistration,
  ToolRunner,
} from "./tool/api/index.js";
export { isReadOnlyMetadata, READ_ONLY_METADATA } from "./workspace/api/index.js";
export type {
  AuthorizedRoot,
  CommandPlan,
  PatchPlan,
  Workspace,
  WorkspaceMutator,
  WorkspaceReader,
} from "./workspace/api/index.js";
export {
  contextItem,
  createBudgetLedger,
  createConservativeCounter,
  createIgnoreRules,
  createProviderCounter,
  DEFAULT_INSTRUCTION_NAMES,
  HARD_SENSITIVE,
  packContext,
  resolveNestedRules,
  selectInstructions,
  trustFor,
} from "./context/api/index.js";
export type {
  BudgetLedger,
  ContextItem,
  ContextPack,
  ContextSource,
  ContextTrust,
  CountBasis,
  IgnoreRules,
  InstructionFile,
  NestedRule,
  TokenCounter,
} from "./context/api/index.js";
export {
  assertModeAvailable,
  createAgentControl,
  freezeStart,
  isToolAllowed,
  KNOWN_MODE_NAMES,
  leavePlan,
  resolveModeLimits,
} from "./agent/api/index.js";
export type {
  AgentControl,
  AgentControlState,
  AgentMode,
  AgentStartInput,
  FrozenStart,
  LeavePlanTicket,
  ModeLimits,
  SteerInput,
} from "./agent/api/index.js";
export {
  createFunctionEngine,
  createFunctionRegistry,
} from "./function/api/index.js";
export type {
  FunctionCaller,
  FunctionContract,
  FunctionContractInput,
  FunctionEngine,
  FunctionReceipt,
  FunctionRegistry,
  FunctionRunInput,
  FunctionValidators,
  ValidationResult,
} from "./function/api/index.js";
export { assertHeaderIsSafe, createCollectionRegistry, migrateCollection } from "./app-data/api/index.js";
export type {
  AppDataCollection,
  Collection,
  CollectionInput,
  CollectionRegistry,
  CollectionSensitivity,
  ListPage,
  MigrateReceipt,
  Migrator,
  QuarantinedRow,
  RecordHeader,
  WriteInput,
} from "./app-data/api/index.js";
export {
  buildExport,
  digestOf,
  EXPORT_FORMAT_VERSION,
  MAX_BRANCH_SUMMARY_CHARS,
  readExport,
  redactText,
  REDACTED,
  REDACTED_PATH,
} from "./session/api/index.js";
export type {
  BranchSummarizer,
  ContextInheritance,
  ForkInput,
  ForkReceipt,
  SessionExport,
} from "./session/api/index.js";
export { addCounts, createUsageLedger, decidePromptCache, UNKNOWN_COUNT, unknownUsage } from "./model/api/index.js";
export type {
  PromptCacheDecision,
  PromptCacheMode,
  PromptCacheState,
  TokenCount,
  UsageBudget,
  UsageLedger,
  UsageReceipt,
  UsageSource,
} from "./model/api/index.js";
export { assertInvariantsHeld, compact } from "./context/api/index.js";
export type { CompactionInput, CompactionInvariants, CompactionReceipt } from "./context/api/index.js";
export { assertFixtureUsable, checkReplay, classifyTerminal } from "./observability/api/index.js";
export type { Fixture, ReplayOutcome, TerminalClass } from "./observability/api/index.js";
export { createHookBus } from "./hooks/api/index.js";
export type {
  HookBus,
  HookContext,
  HookEvent,
  HookHandler,
  HookOutcome,
  HookRegistration,
  HookVerdict,
} from "./hooks/api/index.js";
export {
  assertIndexFrozen,
  assertIntentUnchanged,
  createSkillRegistry,
  DEFAULT_SKILL_DIRS,
  discoverSkills,
  fingerprintIntent,
  prepareSkillIntent,
} from "./skill/api/index.js";
export type {
  DirectoryReader,
  DiscoveryIndex,
  Skill,
  SkillBodyReader,
  SkillCandidate,
  SkillCatalogEntry,
  SkillIntent,
  SkillInvocationMode,
  SkillManifest,
  SkillReceipt,
  SkillRegistry,
  SkillShape,
} from "./skill/api/index.js";
export {
  assertShapeUnchanged,
  createMcpRegistry,
  elicitationToPending,
  fingerprintShape,
  prepareMcpCall,
  redactMcpError,
} from "./mcp/api/index.js";
export type {
  McpCallProposal,
  McpConnection,
  McpConnectionInput,
  McpElicitation,
  McpHandshake,
  McpHealth,
  McpRegistry,
  McpSnapshot,
  McpToolSpec,
  McpTransport,
} from "./mcp/api/index.js";
export {
  assertNoImplicitInheritance,
  assertReportIsBounded,
  createSubagentTracker,
  DEFAULT_SUBAGENT_LIMITS,
  intersectPermissions,
  MAX_REPORT_SUMMARY_CHARS,
} from "./orchestration/api/index.js";
export type {
  EffectivePermissions,
  SubagentLimits,
  SubagentReport,
  SubagentRequest,
  SubagentState,
  SubagentTracker,
} from "./orchestration/api/index.js";
export {
  createGoalRegistry,
  createTaskBoardStore,
  DEFAULT_BOARD_LIMITS,
} from "./orchestration/api/index.js";
export type {
  AcceptanceCheck,
  AcceptanceOutcome,
  BoardLimits,
  BoardProposal,
  ExecutionBinding,
  FailurePolicy,
  Goal,
  GoalInput,
  GoalRegistry,
  GoalState,
  NodeProposal,
  NodeState,
  TaskBoard,
  TaskBoardStore,
  TaskNode,
} from "./orchestration/api/index.js";
export { createDeliveryBox, DEFAULT_DELIVERY_LIMITS } from "./delivery/api/index.js";
export type {
  DeliveryBox,
  DeliveryLimits,
  Envelope,
  EnvelopeInput,
  EnvelopeKind,
  EnvelopeState,
} from "./delivery/api/index.js";
export {
  BUILT_IN_CHARACTERS,
  createCharacterRegistry,
  defaultExecutor,
} from "./character/api/index.js";
export type {
  Character,
  CharacterInput,
  CharacterRegistry,
  CharacterState,
  FrozenCharacter,
} from "./character/api/index.js";
export { createExtractionInbox, createMemoryStore } from "./memory/api/index.js";
export type {
  ExtractionInbox,
  MemoryCandidate,
  MemoryEntry,
  MemoryInput,
  MemoryScope,
  MemoryStore,
  RecallHit,
  RecallQuery,
  RecallResult,
  VectorBackend,
} from "./memory/api/index.js";
export { BUILT_IN_ARTIFACT_TYPES, createArtifactRegistry } from "./artifact/api/index.js";
export type {
  Artifact,
  ArtifactRegistry,
  ArtifactState,
  ArtifactType,
  MutationPreview,
} from "./artifact/api/index.js";
export { createSourceRegistry, DEFAULT_SOURCE_LIMITS } from "./source/api/index.js";
export type {
  Chunk,
  IndexBuild,
  SearchHit,
  SearchResult,
  Source,
  SourceCitation,
  SourceInput,
  SourceKind,
  SourceLimits,
  SourceRegistry,
} from "./source/api/index.js";
