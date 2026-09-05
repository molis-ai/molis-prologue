export {
  DEFAULT_MODULE_CONFIG,
  resolveModuleConfig,
  type ModuleConfig,
  type ResolvedConfig,
} from "./config.js";
export { assertCapability, buildCapabilityReport, type CapabilityReport } from "./capability.js";
export {
  assertAppMaySetSlots,
  assertSlotReady,
  slotImpl,
  ASSEMBLED_ONLY_SLOTS,
  type AssembledOnlySlot,
} from "./slots.js";
export { createSeededRandom, createSystemRandom } from "./random.js";
export { ScopedStorage } from "./scope.js";
export { runIdempotent,
  findIdempotent, type IdempotentOutcome } from "./idempotency.js";
export {
  assertAssembled,
  HARD_BOUNDARIES,
  resolvePreset,
  type AssembledModules,
  type RuntimeDefaults,
  DEFAULT_RUNTIME_DEFAULTS,
  type HardBoundary,
  type RuntimePreset,
} from "./preset.js";
export {
  resolveSlots,
  SLOT_NAMES,
  type AssemblyReceipt,
  type ResolvedSlot,
  type SlotDescriptor,
  type SlotName,
  type SlotState,
} from "./slots.js";
export {
  createRegistryStore,
  scopeKey,
  type RegistryRow,
  type RegistryRowState,
  type RegistryScope,
  type RegistryStore,
  type RegistryWriteReceipt,
} from "./registry-store.js";
