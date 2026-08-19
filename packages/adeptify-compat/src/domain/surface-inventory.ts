export type SurfaceInventoryErrorCodeV1 =
  | "MIGRATION_ENTRY_INVALID"
  | "MIGRATION_DISPOSITION_INVALID"
  | "MIGRATION_MECHANISM_INVALID"
  | "MIGRATION_SURFACE_DUPLICATE"
  | "MIGRATION_EXPORT_UNCLASSIFIED"
  | "MIGRATION_CONSUMER_SYMBOL_UNMAPPED"
  | "MIGRATION_SOURCE_ROLE_MISMATCH"
  | "MIGRATION_MANIFEST_STALE";

export type SurfaceInventoryValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly entrypointCount: 5;
  readonly exportedRowCount: 442;
  readonly uniqueSymbolCount: 289;
  readonly groupCount: 28;
  readonly sourceBaselineCount: 2;
  readonly consumerIds: readonly ["collision", "elsewhere", "flyleaf", "pocket-museum"];
  readonly unclassifiedCount: 0;
  readonly duplicateAssignmentCount: 0;
  readonly unmigratableConsumerSymbolCount: 0;
  readonly consumerProductionImportCount: number;
}>;

export type SurfaceInventoryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SurfaceInventoryValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SurfaceInventoryErrorCodeV1 }>;

const WRAPPER_KEYS = Object.freeze(["surfaceDisposition", "consumerSourceLock"] as const);
const FORBIDDEN = Object.freeze([
  "apiReportText",
  "repositoryPath",
  "repositoryRoot",
  "head",
  "git",
  "path",
  "execute",
  "callback",
  "catalog",
  "recipe",
  "tarball",
  "digest",
  "fs",
] as const);
const SURFACE_ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "capturedAt",
  "source",
  "entrypoints",
  "groups",
  "closure",
] as const);
const LOCK_ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "capturedAt",
  "sourceBaselines",
  "consumers",
] as const);
const SOURCE_KEYS = Object.freeze([
  "repositoryId",
  "repositoryPath",
  "currentRevision",
  "baselineRevision",
  "packageRelativePath",
  "apiReportRelativePath",
  "apiReportDigest",
  "packageName",
  "packageVersion",
] as const);
const CLOSURE_KEYS = Object.freeze([
  "expectedEntrypoints",
  "expectedExportedRows",
  "expectedUniqueSymbols",
  "expectedGroupCount",
  "symbolSetDigest",
  "unclassifiedSymbols",
  "duplicateGroupAssignments",
  "consumerSymbolsWithoutMigration",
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
const ENTRYPOINT_KEYS = Object.freeze([
  "specifier",
  "exportedSymbols",
  "declarationGraphDigest",
  "policy",
  "replacementSpecifiers",
] as const);
const BASELINE_KEYS = Object.freeze([
  "sourceId",
  "repositoryRoot",
  "revision",
  "role",
  "scope",
] as const);
const CONSUMER_KEYS = Object.freeze([
  "consumerId",
  "repositoryRoot",
  "revision",
  "dependency",
  "scan",
  "productionImports",
  "targetContracts",
  "targetBehaviors",
  "behaviorChanges",
  "externalExecution",
] as const);
const IMPORT_KEYS = Object.freeze(["file", "specifier", "symbols"] as const);
const CONSUMER_IDS = Object.freeze([
  "collision",
  "elsewhere",
  "flyleaf",
  "pocket-museum",
] as const);
const CURRENT_PIN = "02401953a1a0bcf0962a35b8ad7382fb6529e621";
const NEXUS_PIN = "409f9ff2efb1b8748aeff363757e4fcfd7c71271";
const CONSUMER_PINS = Object.freeze({
  elsewhere: "ebd723d0c14b4925b475939fc797decb29bb31b2",
  "pocket-museum": "606cf6b9062dc0c82082af16fa6f17954ecf90dd",
  collision: "4e631dfb9264e9df83b3f906dd1bde3c73bb4058",
  flyleaf: "979ece14263947702c1bd58e90d3d3a4907941a4",
} as const);
const DISPOSITIONS = Object.freeze(["vendor", "reshape", "app-owned", "drop"] as const);
const COVERAGES = Object.freeze([
  "equivalent",
  "expanded",
  "superseded-for-safety",
  "product-owned",
] as const);
const EXPOSURES = Object.freeze([
  "public",
  "public-subpath",
  "internal-port",
  "test-only",
  "none",
] as const);
const MECHANISMS = Object.freeze(["canonical", "consumer-compat", "none"] as const);
const ITEM_PATTERN = /^ITEM-\d{2}$/;
const CTR_PATTERN = /^CTR-ITEM-\d{2}-\d{3}$/;
const BEH_PATTERN = /^BEH-ITEM-\d{2}-\d{3}$/;

type Closed = ReadonlyMap<string, unknown>;

function error(code: SurfaceInventoryErrorCodeV1): SurfaceInventoryResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): Closed | undefined {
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
      if (typeof key !== "string" || !allow.has(key)) {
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
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readClosedAnyOrder(
  input: unknown,
  required: readonly string[],
): Closed | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) {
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

function isLiteral<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function isMigratable(group: Readonly<{
  disposition: string;
  migrationMechanism: string;
  canonicalExposure: string;
}>): boolean {
  return (
    group.disposition !== "drop" &&
    group.migrationMechanism !== "none" &&
    group.canonicalExposure !== "none"
  );
}

export function closeAdeptifySurfaceInventoryV1(input: unknown): SurfaceInventoryResultV1 {
  const wrapper = readClosed(input, WRAPPER_KEYS);
  if (!wrapper) return error("MIGRATION_ENTRY_INVALID");
  const surface = readClosedAnyOrder(wrapper.get("surfaceDisposition"), SURFACE_ROOT_KEYS);
  const lock = readClosedAnyOrder(wrapper.get("consumerSourceLock"), LOCK_ROOT_KEYS);
  if (!surface || !lock) return error("MIGRATION_ENTRY_INVALID");
  if (surface.get("schemaVersion") !== "1.0.0") return error("MIGRATION_ENTRY_INVALID");
  if (lock.get("schemaVersion") !== 1) return error("MIGRATION_ENTRY_INVALID");
  const source = readClosedAnyOrder(surface.get("source"), SOURCE_KEYS);
  const closure = readClosedAnyOrder(surface.get("closure"), CLOSURE_KEYS);
  if (!source || !closure) return error("MIGRATION_ENTRY_INVALID");
  const currentRevision = source.get("currentRevision");
  const baselineRevision = source.get("baselineRevision");
  if (typeof currentRevision !== "string" || typeof baselineRevision !== "string") {
    return error("MIGRATION_ENTRY_INVALID");
  }
  if (currentRevision !== CURRENT_PIN || baselineRevision !== NEXUS_PIN) {
    return error("MIGRATION_MANIFEST_STALE");
  }
  const entrypoints = readDenseArray(surface.get("entrypoints"));
  const groups = readDenseArray(surface.get("groups"));
  if (!entrypoints || !groups) return error("MIGRATION_ENTRY_INVALID");
  if (
    closure.get("expectedEntrypoints") !== 5 ||
    closure.get("expectedExportedRows") !== 442 ||
    closure.get("expectedUniqueSymbols") !== 289 ||
    closure.get("expectedGroupCount") !== 28 ||
    closure.get("unclassifiedSymbols") !== 0 ||
    closure.get("duplicateGroupAssignments") !== 0 ||
    closure.get("consumerSymbolsWithoutMigration") !== 0
  ) {
    return error("MIGRATION_EXPORT_UNCLASSIFIED");
  }
  if (entrypoints.length !== 5 || groups.length !== 28) return error("MIGRATION_EXPORT_UNCLASSIFIED");
  let exportedRows = 0;
  for (const row of entrypoints) {
    const parsed = readClosedAnyOrder(row, ENTRYPOINT_KEYS);
    if (!parsed) return error("MIGRATION_ENTRY_INVALID");
    const count = parsed.get("exportedSymbols");
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    exportedRows += count;
  }
  if (exportedRows !== 442) return error("MIGRATION_EXPORT_UNCLASSIFIED");
  const symbolOwner = new Map<string, {
    disposition: string;
    migrationMechanism: string;
    canonicalExposure: string;
    consumerCompatEligible: boolean;
  }>();
  const groupIds: string[] = [];
  for (const row of groups) {
    const parsed = readClosedAnyOrder(row, GROUP_KEYS);
    if (!parsed) return error("MIGRATION_ENTRY_INVALID");
    const groupId = parsed.get("groupId");
    if (typeof groupId !== "string" || groupIds.includes(groupId)) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    groupIds.push(groupId);
    const disposition = parsed.get("disposition");
    const coverage = parsed.get("functionalCoverage");
    const exposure = parsed.get("canonicalExposure");
    const mechanism = parsed.get("migrationMechanism");
    const eligible = parsed.get("consumerCompatEligible");
    if (!isLiteral(disposition, DISPOSITIONS)) return error("MIGRATION_DISPOSITION_INVALID");
    if (!isLiteral(coverage, COVERAGES)) return error("MIGRATION_DISPOSITION_INVALID");
    if (!isLiteral(exposure, EXPOSURES)) return error("MIGRATION_MECHANISM_INVALID");
    if (!isLiteral(mechanism, MECHANISMS)) return error("MIGRATION_MECHANISM_INVALID");
    if (typeof eligible !== "boolean") return error("MIGRATION_ENTRY_INVALID");
    if (disposition === "drop") {
      if (
        mechanism !== "none" ||
        exposure !== "none" ||
        eligible !== false ||
        coverage !== "superseded-for-safety"
      ) {
        return error("MIGRATION_DISPOSITION_INVALID");
      }
    }
    if (eligible === true && (exposure === "none" || mechanism === "none")) {
      return error("MIGRATION_DISPOSITION_INVALID");
    }
    const symbols = asStringList(parsed.get("symbols"));
    const sourceEntrypoints = asStringList(parsed.get("sourceEntrypoints"));
    const targetItems = asStringList(parsed.get("targetItems"));
    const targetContractIds = asStringList(parsed.get("targetContractIds"));
    const targetBehaviorIds = asStringList(parsed.get("targetBehaviorIds"));
    if (
      symbols === undefined ||
      sourceEntrypoints === undefined ||
      targetItems === undefined ||
      targetContractIds === undefined ||
      targetBehaviorIds === undefined
    ) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    for (const item of targetItems) {
      if (!ITEM_PATTERN.test(item)) return error("MIGRATION_ENTRY_INVALID");
    }
    for (const item of targetContractIds) {
      if (!CTR_PATTERN.test(item)) return error("MIGRATION_ENTRY_INVALID");
    }
    for (const item of targetBehaviorIds) {
      if (!BEH_PATTERN.test(item)) return error("MIGRATION_ENTRY_INVALID");
    }
    for (const symbol of symbols) {
      if (symbolOwner.has(symbol)) return error("MIGRATION_SURFACE_DUPLICATE");
      symbolOwner.set(symbol, {
        disposition,
        migrationMechanism: mechanism,
        canonicalExposure: exposure,
        consumerCompatEligible: eligible,
      });
    }
    if (
      !isSortedUnique(symbols) ||
      !isSortedUnique(sourceEntrypoints) ||
      !isSortedUnique(targetItems) ||
      !isSortedUnique(targetContractIds) ||
      !isSortedUnique(targetBehaviorIds)
    ) {
      return error("MIGRATION_ENTRY_INVALID");
    }
  }
  if (!isSortedUnique(groupIds)) return error("MIGRATION_ENTRY_INVALID");
  if (symbolOwner.size !== 289) return error("MIGRATION_EXPORT_UNCLASSIFIED");
  const baselines = readDenseArray(lock.get("sourceBaselines"));
  const consumers = readDenseArray(lock.get("consumers"));
  if (!baselines || !consumers) return error("MIGRATION_ENTRY_INVALID");
  if (baselines.length !== 2) return error("MIGRATION_SOURCE_ROLE_MISMATCH");
  const roles = new Set<string>();
  for (const row of baselines) {
    const parsed = readClosedAnyOrder(row, BASELINE_KEYS);
    if (!parsed) return error("MIGRATION_ENTRY_INVALID");
    const role = parsed.get("role");
    const revision = parsed.get("revision");
    if (typeof role !== "string" || typeof revision !== "string") return error("MIGRATION_ENTRY_INVALID");
    roles.add(role);
    if (role === "current-sdk-host-migration" && revision !== currentRevision) {
      return error("MIGRATION_MANIFEST_STALE");
    }
    if (role === "frozen-nexus-capability-mine" && revision !== baselineRevision) {
      return error("MIGRATION_MANIFEST_STALE");
    }
  }
  if (
    roles.size !== 2 ||
    !roles.has("current-sdk-host-migration") ||
    !roles.has("frozen-nexus-capability-mine")
  ) {
    return error("MIGRATION_SOURCE_ROLE_MISMATCH");
  }
  if (consumers.length !== 4) return error("MIGRATION_ENTRY_INVALID");
  const seenConsumers = new Set<string>();
  let importCount = 0;
  for (const row of consumers) {
    const parsed = readClosedAnyOrder(row, CONSUMER_KEYS);
    if (!parsed) return error("MIGRATION_ENTRY_INVALID");
    const consumerId = parsed.get("consumerId");
    const revision = parsed.get("revision");
    const externalExecution = parsed.get("externalExecution");
    if (typeof consumerId !== "string" || typeof revision !== "string") {
      return error("MIGRATION_ENTRY_INVALID");
    }
    if (!(consumerId in CONSUMER_PINS) || seenConsumers.has(consumerId)) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    seenConsumers.add(consumerId);
    const expectedPin = CONSUMER_PINS[consumerId as keyof typeof CONSUMER_PINS];
    if (revision !== expectedPin) return error("MIGRATION_MANIFEST_STALE");
    if (
      typeof externalExecution !== "object" ||
      externalExecution === null ||
      Array.isArray(externalExecution) ||
      Object.getPrototypeOf(externalExecution) !== Object.prototype
    ) {
      return error("MIGRATION_ENTRY_INVALID");
    }
    const imports = readDenseArray(parsed.get("productionImports"));
    if (!imports) return error("MIGRATION_ENTRY_INVALID");
    importCount += imports.length;
    for (const item of imports) {
      const parsedImport = readClosedAnyOrder(item, IMPORT_KEYS);
      if (!parsedImport) return error("MIGRATION_ENTRY_INVALID");
      const symbols = asStringList(parsedImport.get("symbols"));
      if (symbols === undefined) return error("MIGRATION_ENTRY_INVALID");
      for (const symbol of symbols) {
        const owner = symbolOwner.get(symbol);
        if (owner === undefined || !isMigratable(owner)) {
          return error("MIGRATION_CONSUMER_SYMBOL_UNMAPPED");
        }
      }
    }
  }
  if (seenConsumers.size !== 4) return error("MIGRATION_ENTRY_INVALID");
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      entrypointCount: 5 as const,
      exportedRowCount: 442 as const,
      uniqueSymbolCount: 289 as const,
      groupCount: 28 as const,
      sourceBaselineCount: 2 as const,
      consumerIds: CONSUMER_IDS,
      unclassifiedCount: 0 as const,
      duplicateAssignmentCount: 0 as const,
      unmigratableConsumerSymbolCount: 0 as const,
      consumerProductionImportCount: importCount,
    }),
  });
}
