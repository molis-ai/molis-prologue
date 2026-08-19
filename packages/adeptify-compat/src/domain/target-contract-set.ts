import {
  closeAdeptifySurfaceInventoryV1,
  type SurfaceInventoryErrorCodeV1,
} from "./surface-inventory.js";

export type TargetContractSetErrorCodeV1 =
  | SurfaceInventoryErrorCodeV1
  | "MIGRATION_TARGET_CONTRACT_MISSING"
  | "MIGRATION_TARGET_CONTRACT_UNFROZEN"
  | "MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN";

export type TargetContractSetValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly catalogRevision: string;
  readonly targetContractCount: number;
  readonly targetBehaviorCount: number;
  readonly missingCount: 0;
  readonly forbiddenPatternCount: 0;
  readonly entrypointCount: 5;
  readonly uniqueSymbolCount: 289;
}>;

export type TargetContractSetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: TargetContractSetValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: TargetContractSetErrorCodeV1 }>;

const WRAPPER_KEYS = Object.freeze([
  "surfaceDisposition",
  "consumerSourceLock",
  "contractCatalog",
] as const);
const CATALOG_KEYS = Object.freeze(["catalogRevision", "contractIds", "behaviorIds"] as const);
const SURFACE_ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "capturedAt",
  "source",
  "entrypoints",
  "groups",
  "closure",
] as const);
const GROUP_KEYS = Object.freeze([
  "groupId",
  "symbols",
  "sourceEntrypoints",
  "disposition",
  "functionalCoverage",
  "canonicalExposure",
  "migrationMechanism",
  "consumerCompatEligible",
  "targetItems",
  "targetContractIds",
  "targetBehaviorIds",
  "canonicalReplacement",
  "rationale",
] as const);
const CTR_PATTERN = /^CTR-ITEM-\d{2}-\d{3}$/;
const BEH_PATTERN = /^BEH-ITEM-\d{2}-\d{3}$/;
const MAX_REVISION = 64;

type Closed = ReadonlyMap<string, unknown>;

function error(code: TargetContractSetErrorCodeV1): TargetContractSetResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown, required: readonly string[]): Closed | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== required.length) return undefined;
    for (let index = 0; index < required.length; index += 1) {
      const expected = required[index];
      const actual = keys[index];
      if (typeof expected !== "string" || actual !== expected) return undefined;
    }
    for (const key of keys) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      if (descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readClosedAnyOrder(input: unknown, required: readonly string[]): Closed | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      if (descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const lengthDescriptor = Reflect.getOwnPropertyDescriptor(input, "length");
  if (lengthDescriptor === undefined || !isDataDescriptor(lengthDescriptor)) return undefined;
  const length = lengthDescriptor.value;
  if (typeof length !== "number" || !Number.isInteger(length) || Object.is(length, -0) || length < 0) {
    return undefined;
  }
  const keys = Reflect.ownKeys(input);
  if (keys.length !== length + 1) return undefined;
  const items: unknown[] = [];
  for (const key of keys) {
    if (key === "length") continue;
    if (typeof key !== "string") return undefined;
    const index = Number(key);
    if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= length) {
      return undefined;
    }
    const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    items[index] = descriptor.value;
  }
  if (items.length !== length) return undefined;
  return items;
}

function isSortedUnique(values: readonly string[]): boolean {
  for (let index = 1; index < values.length; index += 1) {
    const prev = values[index - 1];
    const next = values[index];
    if (prev === undefined || next === undefined || next <= prev) return false;
  }
  return true;
}

function asStringList(input: unknown): readonly string[] | undefined {
  const rows = readDenseArray(input);
  if (rows === undefined) return undefined;
  const values: string[] = [];
  for (const row of rows) {
    if (typeof row !== "string") return undefined;
    values.push(row);
  }
  return values;
}

function isFrozenRevision(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_REVISION &&
    !/[\s*~]/.test(value)
  );
}

function hasForbiddenPattern(value: string, pattern: RegExp): boolean {
  return value.includes("*") || value.includes("~") || !pattern.test(value);
}

export function closeAdeptifyTargetContractSetV1(input: unknown): TargetContractSetResultV1 {
  const wrapper = readClosed(input, WRAPPER_KEYS);
  if (!wrapper) return error("MIGRATION_ENTRY_INVALID");
  const inventory = closeAdeptifySurfaceInventoryV1({
    surfaceDisposition: wrapper.get("surfaceDisposition"),
    consumerSourceLock: wrapper.get("consumerSourceLock"),
  });
  if (inventory.status === "error") return error(inventory.code);
  const catalog = readClosed(wrapper.get("contractCatalog"), CATALOG_KEYS);
  if (!catalog) return error("MIGRATION_ENTRY_INVALID");
  const catalogRevision = catalog.get("catalogRevision");
  if (typeof catalogRevision !== "string") return error("MIGRATION_ENTRY_INVALID");
  if (!isFrozenRevision(catalogRevision)) return error("MIGRATION_TARGET_CONTRACT_UNFROZEN");
  const contractIds = asStringList(catalog.get("contractIds"));
  const behaviorIds = asStringList(catalog.get("behaviorIds"));
  if (contractIds === undefined || behaviorIds === undefined) return error("MIGRATION_ENTRY_INVALID");
  if (!isSortedUnique(contractIds) || !isSortedUnique(behaviorIds)) {
    return error("MIGRATION_ENTRY_INVALID");
  }
  for (const id of contractIds) {
    if (hasForbiddenPattern(id, CTR_PATTERN)) {
      return error("MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN");
    }
  }
  for (const id of behaviorIds) {
    if (hasForbiddenPattern(id, BEH_PATTERN)) {
      return error("MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN");
    }
  }
  const catalogContracts = new Set(contractIds);
  const catalogBehaviors = new Set(behaviorIds);
  const surface = readClosedAnyOrder(wrapper.get("surfaceDisposition"), SURFACE_ROOT_KEYS);
  if (!surface) return error("MIGRATION_ENTRY_INVALID");
  const groups = readDenseArray(surface.get("groups"));
  if (!groups) return error("MIGRATION_ENTRY_INVALID");
  const declaredContracts = new Set<string>();
  const declaredBehaviors = new Set<string>();
  for (const row of groups) {
    const parsed = readClosedAnyOrder(row, GROUP_KEYS);
    if (!parsed) return error("MIGRATION_ENTRY_INVALID");
    const targetContractIds = asStringList(parsed.get("targetContractIds"));
    const targetBehaviorIds = asStringList(parsed.get("targetBehaviorIds"));
    if (targetContractIds === undefined || targetBehaviorIds === undefined) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    for (const id of targetContractIds) {
      declaredContracts.add(id);
      if (!catalogContracts.has(id)) return error("MIGRATION_TARGET_CONTRACT_MISSING");
    }
    for (const id of targetBehaviorIds) {
      declaredBehaviors.add(id);
      if (!catalogBehaviors.has(id)) return error("MIGRATION_TARGET_CONTRACT_MISSING");
    }
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      catalogRevision,
      targetContractCount: declaredContracts.size,
      targetBehaviorCount: declaredBehaviors.size,
      missingCount: 0 as const,
      forbiddenPatternCount: 0 as const,
      entrypointCount: inventory.value.entrypointCount,
      uniqueSymbolCount: inventory.value.uniqueSymbolCount,
    }),
  });
}
