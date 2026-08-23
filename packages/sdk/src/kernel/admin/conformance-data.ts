/**
 * ITEM-06-owned canonical data-only values, delegated to a neutral kernel path
 * so production Admin registration does not load the testing conformance kit.
 * This module owns no runner, adapter, Host, or I/O.
 */

export type AdminConformanceExcludedHostClaims = readonly [
  "host_runtime_identity_authenticity",
  "cross_process_mutation_durability",
  "host_cursor_unforgeability_single_use_restart",
  "cross_record_reference_tombstone_atomicity",
  "multi_resource_freeze_transaction_atomicity",
  "dispatch_fence_record_guard_atomicity",
  "os_sandbox_and_secret_enforcement",
];

export const ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS: AdminConformanceExcludedHostClaims =
  Object.freeze([
    "host_runtime_identity_authenticity",
    "cross_process_mutation_durability",
    "host_cursor_unforgeability_single_use_restart",
    "cross_record_reference_tombstone_atomicity",
    "multi_resource_freeze_transaction_atomicity",
    "dispatch_fence_record_guard_atomicity",
    "os_sandbox_and_secret_enforcement",
  ] as const);

export type DeepFreezeDataOpaqueBag = Readonly<{
  has(value: unknown): boolean;
}>;

export function deepFreezeData<T>(value: T, opaque?: DeepFreezeDataOpaqueBag): T {
  if (opaque?.has(value as unknown) || typeof value === "function") {
    return value;
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    // ECMAScript rejects Object.freeze on non-empty typed arrays. Their safety
    // boundary is a detached copy, not an impossible freeze claim.
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreezeData(item, opaque);
    }
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value as object)) {
    const desc = Object.getOwnPropertyDescriptor(value as object, key);
    if (desc && "value" in desc) {
      deepFreezeData(desc.value, opaque);
    }
  }
  return Object.freeze(value);
}
