export {
  DEFAULT_RESOURCE_LIMITS,
  type AppResources,
  type ResourceChunk,
  type ResourceDeclaration,
  type ResourceHandle,
  type ResourceLimits,
  type ResourceMediaKind,
  type ResourceStage,
} from "../core/index.js";
export {
  DEFAULT_INTAKE_LIMITS,
  type IntakeBatch,
  type IntakeBatchState,
  type IntakeItem,
  type IntakeLimits,
} from "../core/index.js";
export {
  type DerivationKind,
  type LineageEdge,
  type LineageNode,
  type LineageWalk,
  type ResourceRole,
} from "../core/index.js";
export {
  type CollectReceipt,
  type Lease,
  type ResourceLife,
  type ResourceLifeState,
} from "../core/index.js";
export {
  parseDocument,
  pickParser,
  DEFAULT_PARSE_LIMITS,
  type DocumentParser,
  type ParsedDocument,
  type ParseLimits,
} from "../core/index.js";
export { createBasicTextDocumentParser } from "../plugin/basic-text-parser.js";
