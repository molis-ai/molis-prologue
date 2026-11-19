export { assertCapability, buildCapabilityReport, type CapabilityReport } from "./capability.js";
export {
  assertAppMaySetSlots,
  assertSlotReady,
  slotImpl,
  ASSEMBLED_ONLY_SLOTS,
  type AssembledOnlySlot,
} from "./slots.js";
export { createSeededRandom, createSystemRandom } from "./random.js";
export {
  ScopedStorage,
  createScopedStorageReader,
  type ScopedStorageReader,
  type StorageGuard,
  type StorageWriteContext,
  type StorageWriteEntry,
  type StorageWriteOperation,
} from "./scope.js";
export { runIdempotent,
  findIdempotent, inspectIdempotent, type IdempotentOutcome, type IdempotentInspection } from "./idempotency.js";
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
  createRegistryReader,
  scopeKey,
  registryRecordId,
  type RegistryRow,
  type RegistryRowState,
  type RegistryScope,
  type RegistryStore,
  type RegistryObservation,
  type RegistryWriteReceipt,
  type RegistryScanPage,
  type RegistryScanCost,
} from "./registry-store.js";
