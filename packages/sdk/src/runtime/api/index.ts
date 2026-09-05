export {
  DEFAULT_MODULE_CONFIG,
  resolveModuleConfig,
  type ModuleConfig,
  type ResolvedConfig,
} from "../core/index.js";
export {
  resolveSlots,
  SLOT_NAMES,
  assertCapability,
  createSeededRandom,
  createSystemRandom,
  HARD_BOUNDARIES,
  ScopedStorage,
} from "../core/index.js";
export type {
  AssemblyReceipt,
  ResolvedSlot,
  RuntimeDefaults,
  SlotDescriptor,
  SlotName,
  SlotState,
  AssembledModules,
  CapabilityReport,
  HardBoundary,
  IdempotentOutcome,
  RuntimePreset,
} from "../core/index.js";
export {
  createRegistryStore,
  scopeKey,
  type RegistryRow,
  type RegistryRowState,
  type RegistryScope,
  type RegistryStore,
  type RegistryWriteReceipt,
} from "../core/index.js";
