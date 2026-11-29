export type {
  InputHandlingItem,
  InputImpact,
  InputKind,
  InputPointer,
  InputTarget,
  InputTreatment,
  ModelEvent,
  ModelMessage,
  ModelProtocol,
  ModelTarget,
  NativeContentBlock,
  ResourceBinding,
  StartRunInput,
  SteerSource,
  SystemZone,
  InputOriginal,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../core/index.js";
export type {
  ModelCapabilities,
  ModelCatalog,
  ModelEntry,
  ModelEntryInput,
  ModelReadiness,
  ModelReadinessReport,
  ModelResolution,
} from "../core/index.js";
// 连通探测的固定内容。公开出去，好让消费者能核「探测确实没自定义提示」。
export { PROBE_MAX_TOKENS, PROBE_PROMPT } from "../core/index.js";
// 退避决策公开出去：App 想自己算「还该不该再发一次」，用同一份判据。
export { canSendAgain, decideRetry } from "../core/index.js";
export type { RetryDecision, RetryPolicy, RetrySignal } from "../core/index.js";
export type {
  ModelKnob,
  ModelParams,
  ProtocolAdapter,
  ProtocolCapabilities,
  ReasoningEffort,
  SelectAdapter,
  ThinkingBudget,
  WireRequest,
} from "../core/index.js";
// 协议缝的公开面：消费者可以自带 adapter，也可以只是核一下旋钮支不支持。
export {
  ALL_KNOBS,
  assertParamsSupported,
  REASONING_EFFORTS,
  createAdapterRegistry,
  MAX_REQUEST_BYTES,
  prepareWire,
} from "../core/index.js";
export {
  BUILT_IN_ADAPTERS,
  isSupportedProtocol,
  listBuiltInProtocols,
} from "../plugin/registry.js";
export {
  addCounts,
  createUsageLedger,
  decidePromptCache,
  UNKNOWN_COUNT,
  unknownUsage,
} from "../core/index.js";
export type {
  PromptCacheDecision,
  PromptCacheMode,
  PromptCacheState,
  TokenCount,
  UsageBudget,
  UsageLedger,
  UsageReceipt,
  UsageSource,
  WireCache,
} from "../core/index.js";
export { repairArguments } from "../core/index.js";
export {
  assertSchemaSupported,
  assertStructuredSupported,
  checkLocalStructure,
  decodeJsonOutput,
  type JsonOutput,
  validateAgainst,
  type JsonSchema,
  type SchemaViolation,
  type StructuredMode,
  type StructuredRequest,
} from "../core/index.js";
export { readReportedUsage } from "../core/index.js";
export { MAX_USAGE_ENTRIES, type UsageEntry } from "../core/index.js";
export {
  createImageAdapterRegistry,
  type ImageAdapter,
  type ImageBody,
  type ImageOutcome,
  type ImagePayload,
  type ImageRequest,
  type ImageSpend,
} from "../core/index.js";
export { OPENAI_IMAGES } from "../plugin/openai-images.js";
export {
  assertSpeechRequest,
  createSpeechAdapterRegistry,
  createTranscriptAdapterRegistry,
  type AudioPayload,
  type SelectSpeechAdapter,
  type SelectTranscriptAdapter,
  type SpeechAdapter,
  type SpeechBody,
  type SpeechFormat,
  type SpeechOutcome,
  type SpeechRequest,
  type SpeechSpend,
  type TranscriptAdapter,
  type TranscriptOutcome,
  type TranscriptRequest,
  type TranscriptSegment,
} from "../core/index.js";
export { OPENAI_SPEECH, OPENAI_TRANSCRIPTIONS } from "../plugin/openai-speech.js";
export {
  BUILT_IN_IMAGE_ADAPTERS,
  BUILT_IN_SPEECH_ADAPTERS,
  BUILT_IN_TRANSCRIPT_ADAPTERS,
} from "../plugin/registry.js";
export type {
  ImageDefaults,
  ImageGenerateInput,
  ImageReceipt,
  ImageSurface,
  SpeakInput,
  SpeechDefaults,
  SpeechReceipt,
  SpeechSurface,
  TranscribeInput,
  TranscriptDefaults,
  TranscriptReceipt,
  TypeSafeInput,
  TypeSafeSurface,
} from "../core/index.js";
