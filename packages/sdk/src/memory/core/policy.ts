import { DEFAULT_MEMORY_CONTENT_LIMITS, type MemoryContentLimits } from "./content.js";
import { DEFAULT_MEMORY_FORMATION_LIMITS, type MemoryFormationLimits } from "./formation.js";
import { createPrologueError } from "../../kernel/core/index.js";

export type MemoryPreset = "off" | "manual" | "reviewed" | "assisted";
/** What an App matrix grants: read (task or management), write (create, edit, propose, delete) and approve (accept/promote). */
export type MemoryPolicyAction = "read" | "write" | "approve";
/** SDK-internal operation kinds; the App and its matrix only ever see the three policy actions. */
export type MemoryOperation = "save" | "propose" | "accept" | "promote" | "read" | "manage-read" | "delete";
export function policyActionOf(operation: MemoryOperation): MemoryPolicyAction {
  return operation === "read" || operation === "manage-read" ? "read" : operation === "accept" || operation === "promote" ? "approve" : "write";
}
export type MemoryReadMode = "explicit" | "task" | "resident";
export type MemoryFormationTrigger = "explicit" | "run-end" | "session-end" | "app-scheduled";
export type MemoryRetentionMode = "session" | "expiry" | "persistent";
export type MemoryApprovalRequirement = "person" | "person-or-policy";

export interface MemoryCategoryValue {
  readonly id: string;
  readonly label: string;
  readonly enabled?: boolean;
}
export interface MemoryCategory {
  readonly label?: string;
  readonly values: readonly MemoryCategoryValue[];
  readonly default?: string;
}
export interface MemoryTaxonomy {
  readonly version: number;
  readonly scenes: Omit<MemoryCategory, "default"> & { readonly default?: readonly string[] };
  readonly kinds: MemoryCategory;
  readonly lifecycles: Omit<MemoryCategory, "values"> & {
    readonly values: readonly (MemoryCategoryValue & { readonly retention: MemoryRetentionMode })[];
  };
  readonly extra?: readonly (Omit<MemoryCategory, "default"> & { readonly id: string; readonly cardinality: "one" | "many"; readonly default?: string | readonly string[] })[];
}
/** kind stays in MemoryMeta.kind; it is never copied into classification. */
export interface MemoryClassification {
  readonly scenes: readonly string[];
  readonly lifecycle: string;
  readonly extra?: Readonly<Record<string, string | readonly string[]>>;
}
export interface ClassifiedMemory {
  readonly kind: string;
  readonly classification: MemoryClassification;
}
export interface MemoryClassificationInput {
  readonly kind?: string;
  readonly classification?: Partial<MemoryClassification>;
}
export interface MemoryClassFilter {
  readonly scenes?: readonly string[];
  readonly kinds?: readonly string[];
  readonly lifecycles?: readonly string[];
  readonly extra?: Readonly<Record<string, readonly string[]>>;
}
export interface MemoryPolicySelector {
  readonly consumers?: readonly string[];
  /** Current trusted scene, not every scene attached to a memory. */
  readonly scenes?: readonly string[];
  readonly kinds?: readonly string[];
  readonly lifecycles?: readonly string[];
  readonly extra?: Readonly<Record<string, readonly string[]>>;
}
export interface MemoryPolicyBudgets {
  readonly maxCandidates: number;
  readonly maxScanned: number;
  readonly maxItems: number;
  readonly budgetTokens: number;
  readonly maxChars: number;
  readonly timeoutMs: number;
}
export type MemoryReadFallback = false | Readonly<{
  algorithm: "keyword";
  on: readonly ("unavailable" | "failed")[];
}>;
export interface MemoryPolicyRecipe {
  readonly actions?: readonly MemoryPolicyAction[];
  readonly deniedActions?: readonly MemoryPolicyAction[];
  /** An empty list disables extraction independently of explicit save. */
  readonly formation?: readonly MemoryFormationTrigger[];
  readonly read?: Readonly<{
    modes?: readonly MemoryReadMode[];
    algorithm?: string;
    fallback?: MemoryReadFallback;
    visible?: MemoryClassFilter;
  }>;
  readonly write?: Readonly<{
    classes?: MemoryClassFilter;
    approval?: MemoryApprovalRequirement;
    sources?: readonly string[];
    keyDomains?: readonly string[];
    modes?: readonly ("append" | "reject" | "replace")[];
  }>;
  readonly budgets?: Partial<MemoryPolicyBudgets>;
  readonly retention?: Readonly<{ mode?: MemoryRetentionMode; maxTtlMs?: number }>;
}
export interface MemoryPolicyRow extends MemoryPolicyRecipe {
  readonly id: string;
  readonly selector: MemoryPolicySelector;
}
export interface MemoryPolicyLimits extends MemoryContentLimits {
  readonly maxExtraDimensions: number;
  readonly maxValuesPerDimension: number;
  readonly maxValuesPerMemory: number;
  readonly maxRows: number;
  readonly maxPageItems: number;
  readonly maxScanRecords: number;
  readonly maxBatchItems: number;
  readonly maxRevisionsPerEntry: number;
  readonly maxKeywords: number;
  /** Optional caller-owned cap on evidence text length; omitted means no SDK business cap (bounded by contentLimits). */
  readonly maxEvidenceText?: number;
}
export interface MemoryPolicyConfig {
  readonly version: number;
  readonly keyDomains?: readonly string[];
  readonly formation?: Partial<MemoryFormationLimits>;
  readonly taxonomy: MemoryTaxonomy;
  readonly preset?: MemoryPreset;
  readonly matrix: Readonly<{ default?: MemoryPolicyRecipe; rows?: readonly MemoryPolicyRow[] }>;
  readonly budgets?: Partial<MemoryPolicyBudgets>;
  readonly limits?: Partial<MemoryPolicyLimits>;
}
export interface MemoryPolicyAssembly {
  /** Supplied by Runtime assembly; never read from query/metadata/model arguments. */
  readonly appId: string;
  /** Only algorithms actually wired to the current reader. An absent list declares none. */
  readonly recallAlgorithms?: readonly string[];
}
export interface MemoryPolicyContext extends ClassifiedMemory {
  readonly consumer: string;
  readonly currentScene: string;
}
export interface ResolvedMemoryPolicy {
  readonly appId: string;
  readonly policyVersion: number;
  readonly taxonomyVersion: number;
  readonly matchedRows: readonly string[];
  readonly usedDefault: boolean;
  readonly actions: readonly MemoryPolicyAction[];
  readonly formation: readonly MemoryFormationTrigger[];
  readonly read: Readonly<{ modes: readonly MemoryReadMode[]; algorithm?: string; fallback: MemoryReadFallback; visible: MemoryClassFilter }>;
  readonly write: Readonly<{ classes: MemoryClassFilter; approval: MemoryApprovalRequirement; sources?: readonly string[]; keyDomains: readonly string[]; modes: readonly ("append" | "reject" | "replace")[] }>;
  readonly budgets: Partial<MemoryPolicyBudgets>;
  readonly retention: Readonly<{ mode: MemoryRetentionMode; maxTtlMs?: number }>;
}
/** Read-only permission for an existing row without inventing its class or retention. */
export type ResolvedMemoryReadPolicy = Pick<ResolvedMemoryPolicy,
  "appId" | "policyVersion" | "taxonomyVersion" | "matchedRows" | "usedDefault" | "read" | "budgets">;
export interface CompiledMemoryPolicy {
  readonly appId: string;
  readonly version: number;
  readonly taxonomy: MemoryTaxonomy;
  readonly contentLimits: MemoryContentLimits;
  readonly formationLimits: MemoryFormationLimits;
  readonly maxEvidenceText?: number;
  readonly managementLimits: Pick<MemoryPolicyLimits, "maxPageItems" | "maxScanRecords" | "maxBatchItems" | "maxRevisionsPerEntry" | "maxKeywords">;
  /** Defaults apply to new writes only. Existing unknown/unclassified data is not silently adopted. */
  validateClassification(input: MemoryClassificationInput, purpose?: "write" | "existing"): ClassifiedMemory;
  /** Caller binds consumer/currentScene and rechecks live grants before use/commit. This is not authentication. */
  resolve(context: MemoryPolicyContext, restrictions?: readonly MemoryPolicyRecipe[]): ResolvedMemoryPolicy;
  resolveUnclassifiedRead(context: Pick<MemoryPolicyContext, "consumer" | "currentScene"> & { readonly kind?: string }): ResolvedMemoryReadPolicy | undefined;
  /** Unknown/disabled legacy classifications remain manageable under the caller's independent authority. */
  managementActions(context: MemoryClassificationInput & { readonly consumer: string; readonly currentScene: string }, restrictions?: readonly MemoryPolicyRecipe[]): readonly MemoryPolicyAction[];
  /** Computes a conservative shared work ceiling before any retrieval I/O. */
  readPlan(context: { readonly consumer: string; readonly currentScene: string; readonly filter: MemoryClassFilter; readonly mode: MemoryReadMode }): MemoryReadPlan;
}
export interface MemoryReadPlan {
  readonly algorithms: readonly string[];
  /** Conservative permission for additional scans; each obtained candidate still needs its own grant. */
  readonly fallbacks: readonly Readonly<{ algorithm: string; on: readonly ("unavailable" | "failed")[] }>[];
  readonly policyVersion: number;
  readonly taxonomyVersion: number;
  readonly available: boolean;
  readonly budgets: Pick<MemoryPolicyBudgets, "maxScanned" | "maxCandidates" | "maxItems" | "maxChars" | "timeoutMs">;
}

export const DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY = 20;
export const DEFAULT_MEMORY_MAX_KEYWORDS = 60;
export const DEFAULT_MEMORY_POLICY_BUDGETS: MemoryPolicyBudgets = Object.freeze({
  maxCandidates: 100, maxScanned: 1000, maxItems: 8, budgetTokens: 2048, maxChars: 32768, timeoutMs: 10000,
});
export const DEFAULT_MEMORY_POLICY_LIMITS: MemoryPolicyLimits = Object.freeze({
  ...DEFAULT_MEMORY_CONTENT_LIMITS,
  maxExtraDimensions: 8, maxValuesPerDimension: 128, maxValuesPerMemory: 20, maxRows: 128,
  maxPageItems: 100, maxScanRecords: 1000, maxBatchItems: 100, maxRevisionsPerEntry: DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY, maxKeywords: DEFAULT_MEMORY_MAX_KEYWORDS,
});
export const DEFAULT_MEMORY_PRESET: MemoryPreset = "manual";
export const DEFAULT_MEMORY_POLICY_CONFIG = Object.freeze({
  preset: DEFAULT_MEMORY_PRESET, budgets: DEFAULT_MEMORY_POLICY_BUDGETS, limits: DEFAULT_MEMORY_POLICY_LIMITS,
});
/** Out-of-the-box taxonomy for an App that brings none: one scene, one kind and one persistent lifecycle. */
export const DEFAULT_MEMORY_TAXONOMY: MemoryTaxonomy = Object.freeze({
  version: 1,
  scenes: Object.freeze({ values: Object.freeze([Object.freeze({ id: "general", label: "General" })]), default: Object.freeze(["general"]) }),
  kinds: Object.freeze({ values: Object.freeze([Object.freeze({ id: "note", label: "Note" })]), default: "note" }),
  lifecycles: Object.freeze({ values: Object.freeze([Object.freeze({ id: "long-term", label: "Long term", retention: "persistent" as const })]), default: "long-term" }),
});

export function resolveMemoryPolicyConfig(input: MemoryPolicyConfig): MemoryPolicyConfig & Required<Pick<MemoryPolicyConfig, "preset" | "budgets" | "limits">> {
  return copy({
    ...input, preset: input.preset ?? DEFAULT_MEMORY_PRESET,
    budgets: { ...DEFAULT_MEMORY_POLICY_BUDGETS, ...clean(input.budgets ?? {}) },
    limits: { ...DEFAULT_MEMORY_POLICY_LIMITS, ...clean(input.limits ?? {}) },
  });
}

const ACTIONS: readonly MemoryPolicyAction[] = ["read", "write", "approve"];
/** Management can always read; deletion is never blocked by the matrix (the App authority still decides). */
const MANAGE: readonly MemoryPolicyAction[] = ["read"];
const MODES: readonly MemoryReadMode[] = ["explicit", "task", "resident"];
const TRIGGERS: readonly MemoryFormationTrigger[] = ["explicit", "run-end", "session-end", "app-scheduled"];
const RETENTIONS: readonly MemoryRetentionMode[] = ["session", "expiry", "persistent"];
const BUDGET_KEYS = Object.keys(DEFAULT_MEMORY_POLICY_BUDGETS) as (keyof MemoryPolicyBudgets)[];
const RECIPE_KEYS = ["actions", "deniedActions", "formation", "read", "write", "budgets", "retention"];
const FILTER_KEYS = ["scenes", "kinds", "lifecycles", "extra"];
const PRESETS: Readonly<Record<MemoryPreset, MemoryPolicyRecipe>> = {
  off: { actions: MANAGE, formation: [], read: { modes: [] }, write: { approval: "person" } },
  manual: { actions: ACTIONS, formation: [], read: { modes: ["explicit"] }, write: { approval: "person" } },
  reviewed: { actions: ACTIONS, formation: ["explicit", "run-end"], read: { modes: ["explicit", "task"] }, write: { approval: "person" } },
  assisted: { actions: ACTIONS, formation: ["explicit", "run-end"], read: { modes: ["explicit", "task"] }, write: { approval: "person-or-policy" } },
};

function invalid(where: string): never {
  throw createPrologueError("RUNTIME_OPTIONS_INVALID", `Memory policy invalid: ${where}`);
}
function classificationInvalid(where: string): never {
  throw createPrologueError("MEMORY_META_INVALID", `Memory classification invalid: ${where}`);
}
function object(value: unknown, keys: readonly string[], where: string): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
    || Object.keys(value).some((key) => !keys.includes(key))) invalid(where);
}
function id(value: unknown, where: string): asserts value is string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) invalid(where);
}
function label(value: unknown, where: string): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 200) invalid(where);
}
function integer(value: unknown, where: string, min = 0): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < min) invalid(where);
}
function list(value: unknown, where: string, max: number, allowed?: readonly string[]): asserts value is readonly string[] {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length) invalid(where);
  for (const item of value) {
    id(item, where);
    if (allowed !== undefined && !allowed.includes(item)) invalid(where);
  }
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}
function copy<T>(value: T): T { return freeze(structuredClone(value)); }
function clean<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
}
function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}
function intersection<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): readonly T[] | undefined {
  return left === undefined ? right : right === undefined ? left : left.filter((item) => right.includes(item));
}
function overlap(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  return left?.length !== 0 && right?.length !== 0 && (left === undefined || right === undefined || left.some((item) => right.includes(item)));
}
function mergeFilter(left: MemoryClassFilter | undefined, right: MemoryClassFilter | undefined): MemoryClassFilter {
  const extra: Record<string, readonly string[]> = {};
  for (const key of new Set([...Object.keys(left?.extra ?? {}), ...Object.keys(right?.extra ?? {})])) {
    extra[key] = intersection(own(left?.extra, key), own(right?.extra, key))!;
  }
  return clean({
    scenes: intersection(left?.scenes, right?.scenes),
    kinds: intersection(left?.kinds, right?.kinds),
    lifecycles: intersection(left?.lifecycles, right?.lifecycles),
    ...(Object.keys(extra).length === 0 ? {} : { extra }),
  });
}
function overwrite(base: MemoryPolicyRecipe, next: MemoryPolicyRecipe): MemoryPolicyRecipe {
  // Values inherit field-by-field; selectors/id are deliberately not recipe fields.
  return clean({
    actions: next.actions ?? base.actions,
    deniedActions: next.deniedActions ?? base.deniedActions,
    formation: next.formation ?? base.formation,
    read: { ...base.read, ...clean(next.read ?? {}), fallback: next.read?.fallback ?? base.read?.fallback ?? false, visible: { ...base.read?.visible, ...clean(next.read?.visible ?? {}), extra: { ...base.read?.visible?.extra, ...next.read?.visible?.extra } } },
    write: { ...base.write, ...clean(next.write ?? {}), classes: { ...base.write?.classes, ...clean(next.write?.classes ?? {}), extra: { ...base.write?.classes?.extra, ...next.write?.classes?.extra } } },
    budgets: { ...base.budgets, ...clean(next.budgets ?? {}) },
    retention: { ...base.retention, ...clean(next.retention ?? {}) },
  });
}
function intersectFallback(left: MemoryReadFallback | undefined, right: MemoryReadFallback | undefined): MemoryReadFallback | undefined {
  if (left === false || right === false) return false;
  if (left === undefined) return right;
  if (right === undefined) return left;
  const on = left.on.filter(reason => right.on.includes(reason));
  return on.length === 0 ? false : { algorithm: "keyword", on };
}
function intersect(left: MemoryPolicyRecipe, right: MemoryPolicyRecipe): MemoryPolicyRecipe {
  if (left.read?.algorithm !== undefined && right.read?.algorithm !== undefined && left.read.algorithm !== right.read.algorithm) invalid("conflicting recall algorithms");
  if (left.retention?.mode !== undefined && right.retention?.mode !== undefined && left.retention.mode !== right.retention.mode) invalid("conflicting retention modes");
  const budgets: Partial<Record<keyof MemoryPolicyBudgets, number>> = {};
  for (const key of BUDGET_KEYS) {
    const value = Math.min(left.budgets?.[key] ?? Infinity, right.budgets?.[key] ?? Infinity);
    if (Number.isFinite(value)) budgets[key] = value;
  }
  const ttl = Math.min(left.retention?.maxTtlMs ?? Infinity, right.retention?.maxTtlMs ?? Infinity);
  return clean({
    actions: intersection(left.actions, right.actions),
    deniedActions: [...new Set([...(left.deniedActions ?? []), ...(right.deniedActions ?? [])])],
    formation: intersection(left.formation, right.formation),
    read: clean({ modes: intersection(left.read?.modes, right.read?.modes), algorithm: left.read?.algorithm ?? right.read?.algorithm, fallback: intersectFallback(left.read?.fallback, right.read?.fallback), visible: mergeFilter(left.read?.visible, right.read?.visible) }),
    write: clean({
      classes: mergeFilter(left.write?.classes, right.write?.classes),
      approval: left.write?.approval === "person" || right.write?.approval === "person" ? "person" : left.write?.approval ?? right.write?.approval,
      sources: intersection(left.write?.sources, right.write?.sources),
      keyDomains: intersection(left.write?.keyDomains, right.write?.keyDomains),
      modes: intersection(left.write?.modes, right.write?.modes),
    }),
    budgets,
    retention: clean({ mode: left.retention?.mode ?? right.retention?.mode, ...(Number.isFinite(ttl) ? { maxTtlMs: ttl } : {}) }),
  });
}
function actionsOf(recipe: MemoryPolicyRecipe): readonly MemoryPolicyAction[] {
  return (recipe.actions ?? ACTIONS).filter((action) => !recipe.deniedActions?.includes(action));
}
function matchesFilter(filter: MemoryClassFilter | undefined, value: ClassifiedMemory, allValues = false): boolean {
  if (filter?.scenes !== undefined && !(allValues
    ? value.classification.scenes.every((scene) => filter.scenes!.includes(scene))
    : value.classification.scenes.some((scene) => filter.scenes!.includes(scene)))) return false;
  if (filter?.kinds !== undefined && !filter.kinds.includes(value.kind)) return false;
  if (filter?.lifecycles !== undefined && !filter.lifecycles.includes(value.classification.lifecycle)) return false;
  return Object.entries(filter?.extra ?? {}).every(([key, allowed]) => {
    const selected = own(value.classification.extra, key);
    return selected !== undefined && (typeof selected === "string" ? allowed.includes(selected)
      : allValues ? selected.length > 0 && selected.every((item) => allowed.includes(item)) : selected.some((item) => allowed.includes(item)));
  });
}

interface PolicyDefinition {
  readonly config: ReturnType<typeof resolveMemoryPolicyConfig>;
  readonly limits: MemoryPolicyLimits;
  readonly dimensionIds: readonly string[];
  readonly valuesByDimension: ReadonlyMap<string, readonly MemoryCategoryValue[]>;
  readonly checkRecipe: (recipe: MemoryPolicyRecipe) => void;
  readonly checkReadCapabilities: (recipe: MemoryPolicyRecipe) => void;
  readonly checkFilter: (filter: MemoryClassFilter) => void;
}
interface CompiledMatrix {
  readonly definition: PolicyDefinition;
  readonly appId: string;
  readonly base: MemoryPolicyRecipe;
  readonly defaultRecipe: MemoryPolicyRecipe;
  readonly compiledRows: readonly { readonly row: MemoryPolicyRow; readonly recipe: MemoryPolicyRecipe }[];
}

function validateAssembly(assembly: MemoryPolicyAssembly): MemoryPolicyAssembly {
  object(assembly, ["appId", "recallAlgorithms"], "assembly");
  id(assembly.appId, "appId");
  if (assembly.recallAlgorithms !== undefined) list(assembly.recallAlgorithms, "assembly.recallAlgorithms", DEFAULT_MEMORY_POLICY_LIMITS.maxValuesPerDimension);
  return copy(assembly);
}

const FORMATION_LIMIT_KEYS = ["maxSources", "maxSlots", "maxDrafts", "maxSourceChars", "maxDraftChars", "maxQuoteChars", "timeoutMs"] as const;
const OPTIONAL_FORMATION_LIMIT_KEYS = new Set(["maxDrafts", "maxDraftChars", "maxQuoteChars"]);
const POLICY_LIMIT_KEYS = [...Object.keys(DEFAULT_MEMORY_POLICY_LIMITS), "maxEvidenceText"] as const;

function optionalCap(value: unknown, where: string): number | undefined {
  if (value === undefined || value === Number.POSITIVE_INFINITY) return undefined;
  integer(value, where, 1);
  return value;
}

/** Validate the App vocabulary and every declared recipe before freezing their shared definition. */
function definePolicy(input: MemoryPolicyConfig, assembly: MemoryPolicyAssembly): PolicyDefinition {
  object(input, ["version", "taxonomy", "preset", "matrix", "budgets", "limits", "keyDomains", "formation"], "config");
  integer(input.version, "version", 1);
  if (input.preset !== undefined && !Object.hasOwn(PRESETS, input.preset)) invalid("preset");
  const formation: Partial<MemoryFormationLimits> = {};
  if (input.formation !== undefined) {
    object(input.formation, FORMATION_LIMIT_KEYS, "formation");
    for (const [key, value] of Object.entries(input.formation)) {
      if (OPTIONAL_FORMATION_LIMIT_KEYS.has(key)) {
        const cap = optionalCap(value, `formation.${key}`);
        if (cap !== undefined) (formation as Record<string, number>)[key] = cap;
      } else if (value !== undefined) {
        integer(value, `formation.${key}`, 1);
        (formation as Record<string, number>)[key] = value;
      }
    }
  }
  if (input.limits !== undefined) object(input.limits, POLICY_LIMIT_KEYS, "limits");
  const maxEvidenceText = optionalCap(input.limits?.maxEvidenceText, "limits.maxEvidenceText");
  const { maxEvidenceText: _ignoredEvidenceLimit, ...rawLimits } = input.limits ?? {};
  const limits: MemoryPolicyLimits = {
    ...DEFAULT_MEMORY_POLICY_LIMITS,
    ...clean(rawLimits),
    ...(maxEvidenceText === undefined ? {} : { maxEvidenceText }),
  };
  for (const [key, value] of Object.entries(limits)) {
    if (key === "maxEvidenceText") continue;
    integer(value, `limits.${key}`, key === "maxExtraDimensions" ? 0 : 1);
  }
  if (input.keyDomains !== undefined) list(input.keyDomains, "keyDomains", limits.maxValuesPerDimension);
  const taxonomy = input.taxonomy;
  object(taxonomy, ["version", "scenes", "kinds", "lifecycles", "extra"], "taxonomy");
  integer(taxonomy.version, "taxonomy.version", 1);
  const dimensions = taxonomy.extra ?? [];
  if (!Array.isArray(dimensions) || dimensions.length > limits.maxExtraDimensions) invalid("taxonomy.extra");
  const names = new Set(["scenes", "kind", "kinds", "type", "lifecycle", "lifecycles", "extra", "version"]);
  for (const dimension of dimensions) {
    object(dimension, ["id", "label", "values", "default", "cardinality"], "taxonomy.extra dimension");
    id(dimension.id, "dimension.id");
    if (names.has(dimension.id)) invalid("duplicate/reserved dimension");
    names.add(dimension.id);
    label(dimension.label, "dimension.label");
    if (dimension.cardinality !== "one" && dimension.cardinality !== "many") invalid("dimension.cardinality");
  }
  const categories: Record<string, { readonly values: readonly MemoryCategoryValue[]; readonly label?: string; readonly default?: string | readonly string[] }> = {
    scenes: taxonomy.scenes, kinds: taxonomy.kinds, lifecycles: taxonomy.lifecycles, ...Object.fromEntries(dimensions.map((one) => [one.id, one])),
  };
  for (const [name, category] of Object.entries(categories)) {
    object(category, name === "scenes" || name === "kinds" || name === "lifecycles" ? ["label", "values", "default"] : ["id", "label", "values", "default", "cardinality"], "taxonomy category");
    if (category.label !== undefined) label(category.label, "category.label");
    if (!Array.isArray(category.values) || category.values.length === 0 || category.values.length > limits.maxValuesPerDimension) invalid("category.values");
    const ids = new Set<string>();
    for (const value of category.values) {
      object(value, name === "lifecycles" ? ["id", "label", "enabled", "retention"] : ["id", "label", "enabled"], "category.value");
      id(value.id, "value.id");
      label(value.label, "value.label");
      if (ids.has(value.id)) invalid("duplicate category value");
      ids.add(value.id);
      if (value.enabled !== undefined && typeof value.enabled !== "boolean") invalid("value.enabled");
      if (name === "lifecycles" && !RETENTIONS.includes((value as { retention: MemoryRetentionMode }).retention)) invalid("lifecycle.retention");
    }
    if (category.default !== undefined) {
      const many = name === "scenes" || dimensions.some((one) => one.id === name && one.cardinality === "many");
      if (many !== Array.isArray(category.default)) invalid("category.default cardinality");
      const defaults = typeof category.default === "string" ? [category.default] : category.default;
      list(defaults, "category.default", limits.maxValuesPerMemory, [...ids]);
      if (defaults.length === 0 || defaults.some((value) => category.values.find((one) => one.id === value)?.enabled === false)) invalid("category.default disabled/empty");
    }
  }
  const dimensionIds = dimensions.map((one) => one.id);
  const categoryValues = Object.fromEntries(Object.entries(categories).map(([name, category]) => [name, category.values.map((one) => one.id)]));
  function checkFilter(filter: MemoryClassFilter, selector = false): void {
    object(filter, selector ? [...FILTER_KEYS, "consumers"] : FILTER_KEYS, "classification filter");
    for (const name of ["scenes", "kinds", "lifecycles"] as const) {
      if (filter[name] !== undefined) list(filter[name], `filter.${name}`, limits.maxValuesPerDimension, categoryValues[name]);
    }
    if (filter.extra !== undefined) {
      object(filter.extra, dimensionIds, "filter.extra");
      for (const [name, values] of Object.entries(filter.extra)) list(values, "filter.extra values", limits.maxValuesPerDimension, categoryValues[name]);
    }
  }
  function checkBudgets(budgets: Partial<MemoryPolicyBudgets>): void {
    object(budgets, BUDGET_KEYS, "budgets");
    for (const value of Object.values(budgets)) if (value !== undefined) integer(value, "budget");
  }
  function checkRecipe(recipe: MemoryPolicyRecipe, row = false): void {
    object(recipe, row ? [...RECIPE_KEYS, "id", "selector"] : RECIPE_KEYS, "recipe");
    if (recipe.actions !== undefined) {
      list(recipe.actions, "actions", ACTIONS.length, ACTIONS);
    }
    if (recipe.deniedActions !== undefined) list(recipe.deniedActions, "deniedActions", ACTIONS.length, ACTIONS);
    if (recipe.formation !== undefined) {
      list(recipe.formation, "formation", TRIGGERS.length, TRIGGERS);
    }
    if (recipe.read !== undefined) {
      object(recipe.read, ["modes", "algorithm", "fallback", "visible"], "read");
      if (recipe.read.modes !== undefined) list(recipe.read.modes, "read.modes", MODES.length, MODES);
      if (recipe.read.algorithm !== undefined) {
        id(recipe.read.algorithm, "read.algorithm");
      }
      if (recipe.read.fallback !== undefined && recipe.read.fallback !== false) {
        object(recipe.read.fallback, ["algorithm", "on"], "read.fallback");
        if (recipe.read.fallback.algorithm !== "keyword") invalid("read.fallback.algorithm");
        list(recipe.read.fallback.on, "read.fallback.on", 2, ["unavailable", "failed"]);
        if (recipe.read.fallback.on.length === 0) invalid("read.fallback.on empty");
      }
      if (recipe.read.visible !== undefined) checkFilter(recipe.read.visible);
    }
    if (recipe.write !== undefined) {
      object(recipe.write, ["classes", "approval", "sources", "keyDomains", "modes"], "write");
      if (recipe.write.classes !== undefined) checkFilter(recipe.write.classes);
      if (recipe.write.approval !== undefined && recipe.write.approval !== "person" && recipe.write.approval !== "person-or-policy") invalid("write.approval");
      if (recipe.write.sources !== undefined) list(recipe.write.sources, "write.sources", limits.maxValuesPerDimension);
      if (recipe.write.keyDomains !== undefined) list(recipe.write.keyDomains, "write.keyDomains", limits.maxValuesPerDimension, input.keyDomains ?? []);
      if (recipe.write.modes !== undefined) list(recipe.write.modes, "write.modes", 3, ["append", "reject", "replace"]);
    }
    if (recipe.budgets !== undefined) checkBudgets(recipe.budgets);
    if (recipe.retention !== undefined) {
      object(recipe.retention, ["mode", "maxTtlMs"], "retention");
      if (recipe.retention.mode !== undefined && !RETENTIONS.includes(recipe.retention.mode)) invalid("retention.mode");
      if (recipe.retention.maxTtlMs !== undefined) integer(recipe.retention.maxTtlMs, "retention.maxTtlMs");
    }
  }
  if (input.budgets !== undefined) checkBudgets(input.budgets);
  object(input.matrix, ["default", "rows"], "matrix");
  if (input.matrix.default !== undefined) checkRecipe(input.matrix.default);
  const rows = input.matrix.rows ?? [];
  if (!Array.isArray(rows) || rows.length > limits.maxRows) invalid("matrix.rows");
  const rowIds = new Set<string>();
  for (const row of rows) {
    checkRecipe(row, true);
    id(row.id, "row.id");
    if (rowIds.has(row.id)) invalid("duplicate row.id");
    rowIds.add(row.id);
    checkFilter(row.selector, true);
    if (row.selector.consumers !== undefined) list(row.selector.consumers, "selector.consumers", limits.maxValuesPerDimension);
  }
  const config = resolveMemoryPolicyConfig({ ...input, ...(input.formation === undefined ? {} : { formation }) });
  const valuesByDimension = new Map<string, readonly MemoryCategoryValue[]>([
    ["scenes", config.taxonomy.scenes.values], ["kinds", config.taxonomy.kinds.values], ["lifecycles", config.taxonomy.lifecycles.values],
    ...(config.taxonomy.extra ?? []).map((dimension): [string, readonly MemoryCategoryValue[]] => [dimension.id, dimension.values]),
  ]);
  const checkReadCapabilities = (recipe: MemoryPolicyRecipe): void => {
    const algorithm = recipe.read?.algorithm, fallback = recipe.read?.fallback;
    if (fallback && (algorithm === undefined || algorithm === "keyword" || !assembly.recallAlgorithms?.includes("keyword"))) invalid("recall fallback unavailable");
    if (algorithm !== undefined && !assembly.recallAlgorithms?.includes(algorithm)
      && !(algorithm === "vector" && fallback && fallback.on.includes("unavailable"))) invalid(`recall algorithm ${algorithm} unavailable`);
  };
  return { config, limits, dimensionIds, valuesByDimension, checkRecipe, checkFilter, checkReadCapabilities };
}

/** Plan only over declared rows; many-valued dimensions conservatively retain possible overlaps. */
function planRead(matrix: CompiledMatrix, context: Parameters<CompiledMemoryPolicy["readPlan"]>[0]): MemoryReadPlan {
  const { definition, compiledRows, defaultRecipe } = matrix;
  const { config, valuesByDimension } = definition;
  definition.checkFilter(context.filter);
  id(context.consumer, "trusted consumer"); id(context.currentScene, "trusted currentScene");
  const scene = config.taxonomy.scenes.values.find((one) => one.id === context.currentScene);
  if (scene === undefined || !MODES.includes(context.mode)) invalid("read context");
  const allowed = (name: string, wanted?: readonly string[]): readonly string[] =>
    (valuesByDimension.get(name) ?? []).filter((one) => one.enabled !== false && (wanted === undefined || wanted.includes(one.id))).map((one) => one.id);
  const filter: MemoryClassFilter = { kinds: allowed("kinds", context.filter.kinds),
    lifecycles: allowed("lifecycles", context.filter.lifecycles), scenes: allowed("scenes", context.filter.scenes),
    extra: Object.fromEntries(Object.entries(context.filter.extra ?? {}).map(([name, values]) => [name, allowed(name, values)])) };
  const possible = (candidate: MemoryClassFilter | undefined): boolean => {
    if (!overlap(candidate?.kinds, filter.kinds) || !overlap(candidate?.lifecycles, filter.lifecycles)) return false;
    // Scene membership and many-valued extra fields may satisfy two disjoint sets.
    if (candidate?.scenes !== undefined && allowed("scenes", candidate.scenes).length === 0) return false;
    return Object.entries(candidate?.extra ?? {}).every(([name, values]) => {
      if (allowed(name, values).length === 0) return false;
      const dimension = config.taxonomy.extra?.find((one) => one.id === name);
      return dimension?.cardinality === "many" || overlap(values, filter.extra?.[name]);
    });
  };
  const rows = compiledRows.filter(({ row }) => (row.selector.consumers === undefined || row.selector.consumers.includes(context.consumer))
    && (row.selector.scenes === undefined || row.selector.scenes.includes(context.currentScene))
    && possible(clean({ kinds: row.selector.kinds, lifecycles: row.selector.lifecycles, extra: row.selector.extra })));
  const covers = (selector: MemoryPolicySelector): boolean => {
    const all = (selected: readonly string[], wanted?: readonly string[]) => wanted === undefined || selected.every((one) => wanted.includes(one));
    return all(filter.kinds!, selector.kinds) && all(filter.lifecycles!, selector.lifecycles)
      && Object.entries(selector.extra ?? {}).every(([name, values]) => filter.extra?.[name] !== undefined && all(filter.extra[name]!, values));
  };
  const recipes = rows.map((one) => one.recipe);
  // Unless one rule covers the whole request, an uncovered default region may exist.
  if (config.matrix.default !== undefined && !rows.some(({ row }) => covers(row.selector))) recipes.push(defaultRecipe);
  const classified = filter.scenes!.length > 0 && filter.kinds!.length > 0 && filter.lifecycles!.length > 0
    && Object.values(filter.extra ?? {}).every((values) => values.length > 0);
  const eligible: Pick<MemoryPolicyRecipe, "read" | "budgets">[] = classified ? recipes.filter((recipe) => actionsOf(recipe).includes("read") && recipe.read?.modes?.includes(context.mode)
    && possible({ ...recipe.read.visible, scenes: recipe.read.visible?.scenes ?? [context.currentScene] })) : [];
  if (context.mode !== "resident" && context.filter.scenes === undefined && context.filter.lifecycles === undefined && Object.keys(context.filter.extra ?? {}).length === 0) {
    // Kind is the only known classification dimension: no Cartesian expansion or invented defaults.
    for (const kind of filter.kinds!) {
      const read = resolveUnclassifiedRead(matrix, { ...context, kind });
      if (read?.read.modes.includes(context.mode)) eligible.push(read);
    }
  }
  const available = config.preset !== "off" && scene.enabled !== false && eligible.length > 0;
  const keys = ["maxScanned", "maxCandidates", "maxItems", "maxChars", "timeoutMs"] as const;
  const budgets = Object.fromEntries(keys.map((key) => {
    return [key, available ? Math.min(...eligible.map((one) => one.budgets?.[key] ?? DEFAULT_MEMORY_POLICY_BUDGETS[key])) : 0];
  })) as MemoryReadPlan["budgets"];
  const algorithms = [...new Set(eligible.map(recipe => recipe.read?.algorithm ?? "keyword"))];
  // A plan cannot inspect data to decide whether it has permission to start that inspection.
  // Intersect every still-possible recipe for this algorithm, including read denials.
  const fallbacks = algorithms.flatMap(algorithm => {
    const relevant = [...recipes, ...eligible].filter(recipe => (recipe.read?.algorithm ?? "keyword") === algorithm);
    const on = (["unavailable", "failed"] as const).filter(reason => relevant.length > 0 && relevant.every(recipe => {
      const fallback = recipe.read?.fallback;
      return actionsOf(recipe).includes("read") && recipe.read?.modes?.includes(context.mode)
        && possible(recipe.read.visible) && fallback && fallback.on.includes(reason);
    }));
    return on.length === 0 ? [] : [{ algorithm, on }];
  });
  return copy({ policyVersion: config.version, taxonomyVersion: config.taxonomy.version, available, budgets, algorithms, fallbacks });
}

/** Compile row interactions once; request resolution never depends on table order. */
function compileMatrix(definition: PolicyDefinition, assembly: MemoryPolicyAssembly): CompiledMatrix {
  const { config } = definition;
  const preset = config.preset ?? DEFAULT_MEMORY_PRESET;
  const base = overwrite(PRESETS[preset], { budgets: config.budgets });
  const defaultRecipe = overwrite(base, config.matrix.default ?? {});
  const compiledRows = (config.matrix.rows ?? []).map((row) => ({ row, recipe: overwrite(defaultRecipe, row) }));
  function checkCapabilities(recipe: MemoryPolicyRecipe): void {
    definition.checkReadCapabilities(recipe);
  }
  if (config.matrix.default !== undefined) checkCapabilities(defaultRecipe);
  for (const { recipe } of compiledRows) checkCapabilities(recipe);
  function selectorsOverlap(a: MemoryPolicySelector, b: MemoryPolicySelector): boolean {
    if (!["consumers", "scenes", "kinds", "lifecycles"].every((key) => overlap(a[key as keyof Omit<MemoryPolicySelector, "extra">], b[key as keyof Omit<MemoryPolicySelector, "extra">]))) return false;
    return (config.taxonomy.extra ?? []).every((dimension) => dimension.cardinality === "many"
      ? own(a.extra, dimension.id)?.length !== 0 && own(b.extra, dimension.id)?.length !== 0
      : overlap(own(a.extra, dimension.id), own(b.extra, dimension.id)));
  }
  for (let i = 0; i < compiledRows.length; i += 1) {
    for (const right of compiledRows.slice(i + 1)) {
      const left = compiledRows[i]!;
      if (!selectorsOverlap(left.row.selector, right.row.selector)) continue;
      const algorithmConflict = left.recipe.read?.algorithm !== undefined && right.recipe.read?.algorithm !== undefined && left.recipe.read.algorithm !== right.recipe.read.algorithm;
      const retentionConflict = left.recipe.retention?.mode !== undefined && right.recipe.retention?.mode !== undefined && left.recipe.retention.mode !== right.recipe.retention.mode;
      if (algorithmConflict || retentionConflict) invalid(`conflict between rows ${left.row.id} and ${right.row.id}`);
      checkCapabilities(intersect(left.recipe, right.recipe));
    }
  }
  function checkRetention(recipe: MemoryPolicyRecipe, lifecycles: readonly string[] | undefined): void {
    for (const lifecycle of config.taxonomy.lifecycles.values) {
      if (lifecycles !== undefined && !lifecycles.includes(lifecycle.id)) continue;
      if (recipe.retention?.mode !== undefined && recipe.retention.mode !== lifecycle.retention) invalid("retention differs from selected lifecycle");
      if (lifecycle.retention === "persistent" && recipe.retention?.maxTtlMs !== undefined) invalid("persistent lifecycle with expiry limit");
    }
  }
  if (config.matrix.default !== undefined) checkRetention(defaultRecipe, undefined);
  for (const { row, recipe } of compiledRows) checkRetention(recipe, row.selector.lifecycles);
  return { definition, appId: assembly.appId, base, defaultRecipe, compiledRows };
}

function classificationValues(value: ClassifiedMemory): Readonly<Record<string, readonly string[]>> {
  return { scenes: value.classification.scenes, kinds: [value.kind], lifecycles: [value.classification.lifecycle],
    ...Object.fromEntries(Object.entries(value.classification.extra ?? {}).map(([key, item]) => [key, typeof item === "string" ? [item] : item])) };
}
function validateClassification(definition: PolicyDefinition, value: MemoryClassificationInput, purpose: "write" | "existing" = "write"): ClassifiedMemory {
  const { config, limits, dimensionIds, valuesByDimension } = definition;
  // Translate malformed/unknown metadata to the existing metadata error contract.
  try {
    object(value, ["kind", "classification"], "classification input");
    if (value.classification !== undefined) object(value.classification, ["scenes", "lifecycle", "extra"], "classification");
    const useDefaults = purpose === "write";
    const kind = value.kind ?? (useDefaults ? config.taxonomy.kinds.default : undefined);
    const scenes = value.classification?.scenes ?? (useDefaults ? config.taxonomy.scenes.default : undefined);
    const lifecycle = value.classification?.lifecycle ?? (useDefaults ? config.taxonomy.lifecycles.default : undefined);
    id(kind, "kind missing/invalid");
    id(lifecycle, "lifecycle missing/invalid");
    list(scenes, "scenes missing/invalid", limits.maxValuesPerMemory);
    if (scenes.length === 0) invalid("scenes empty");
    const extra: Record<string, string | readonly string[]> = { ...value.classification?.extra };
    if (value.classification?.extra !== undefined) object(value.classification.extra, dimensionIds, "extra");
    for (const dimension of config.taxonomy.extra ?? []) if (own(extra, dimension.id) === undefined && useDefaults && dimension.default !== undefined) extra[dimension.id] = dimension.default;
    const selected: Record<string, readonly string[]> = { kinds: [kind], scenes, lifecycles: [lifecycle] };
    for (const [name, item] of Object.entries(extra)) {
      const dimension = config.taxonomy.extra!.find((one) => one.id === name)!;
      if ((dimension.cardinality === "many") !== Array.isArray(item)) invalid("extra cardinality");
      selected[name] = typeof item === "string" ? [item] : item;
    }
    let count = 0;
    for (const [name, values] of Object.entries(selected)) {
      list(values, "classification values", limits.maxValuesPerMemory);
      if (values.length === 0) invalid("classification empty values");
      count += values.length;
      for (const item of values) {
        const definition = valuesByDimension.get(name);
        const found = definition?.find((one) => one.id === item);
        if (found === undefined) invalid("unknown category value");
        if (purpose === "write" && found.enabled === false) invalid("disabled category value");
      }
    }
    if (count > limits.maxValuesPerMemory) invalid("classification value limit");
    return copy({ kind, classification: { scenes, lifecycle, ...(Object.keys(extra).length === 0 ? {} : { extra }) } });
  } catch (error) {
    if (error instanceof Error && "safeMessage" in error && typeof error.safeMessage === "string") classificationInvalid(error.safeMessage.replace("Memory policy invalid: ", ""));
    classificationInvalid("shape");
  }
}

function resolvePolicy(matrix: CompiledMatrix, context: MemoryPolicyContext, restrictions: readonly MemoryPolicyRecipe[]): ResolvedMemoryPolicy {
  const { definition, appId, base, defaultRecipe, compiledRows } = matrix;
  const { config, valuesByDimension, checkRecipe } = definition;
  const preset = config.preset;
  id(context.consumer, "trusted consumer");
  id(context.currentScene, "trusted currentScene");
  if (!config.taxonomy.scenes.values.some((one) => one.id === context.currentScene)) invalid("unknown currentScene");
  const value = validateClassification(definition, { kind: context.kind, classification: context.classification }, "existing");
  const matches = compiledRows.filter(({ row }) => (row.selector.consumers === undefined || row.selector.consumers.includes(context.consumer))
    && (row.selector.scenes === undefined || row.selector.scenes.includes(context.currentScene))
    && matchesFilter(clean({ kinds: row.selector.kinds, lifecycles: row.selector.lifecycles, extra: row.selector.extra }), value));
  function currentScene(recipe: MemoryPolicyRecipe): MemoryPolicyRecipe {
    return { ...recipe, read: { ...recipe.read, visible: { ...recipe.read?.visible, scenes: recipe.read?.visible?.scenes ?? [context.currentScene] } }, write: { ...recipe.write, classes: { ...recipe.write?.classes, scenes: recipe.write?.classes?.scenes ?? [context.currentScene] } } };
  }
  let result = matches.length > 0 ? currentScene(matches[0]!.recipe)
    : config.matrix.default !== undefined ? currentScene(defaultRecipe)
      : currentScene(overwrite(base, { actions: MANAGE, formation: [], read: { modes: [] } }));
  for (const match of matches.slice(1)) result = intersect(result, currentScene(match.recipe));
  for (const restriction of restrictions) {
    checkRecipe(restriction);
    definition.checkReadCapabilities({ read: { ...result.read, ...restriction.read } });
    result = intersect({ ...result, read: { ...result.read, fallback: result.read?.fallback ?? false } }, restriction);
  }
  definition.checkReadCapabilities(result);
  const retentionMode = config.taxonomy.lifecycles.values.find((one) => one.id === value.classification.lifecycle)!.retention;
  if (result.retention?.mode !== undefined && result.retention.mode !== retentionMode) invalid("retention differs from lifecycle");
  if (retentionMode === "persistent" && result.retention?.maxTtlMs !== undefined) invalid("persistent lifecycle with expiry limit");
  let actions = actionsOf(result);
  const enabled = config.taxonomy.scenes.values.find((one) => one.id === context.currentScene)?.enabled !== false
    && Object.entries(classificationValues(value)).every(([name, selected]) => selected.every((item) => valuesByDimension.get(name)?.find((one) => one.id === item)?.enabled !== false));
  if (preset === "off" || !enabled) actions = actions.filter((action) => MANAGE.includes(action));
  // "read" also covers management reads: an invisible class only closes task read modes.
  const modes = preset !== "off" && enabled && actions.includes("read") && matchesFilter(result.read?.visible, value) ? result.read?.modes ?? [] : [];
  if (!matchesFilter(result.write?.classes, value, true)) actions = actions.filter((action) => action === "read");
  return copy({
    appId, policyVersion: config.version, taxonomyVersion: config.taxonomy.version,
    matchedRows: matches.map(({ row }) => row.id).sort(), usedDefault: matches.length === 0 && config.matrix.default !== undefined,
    actions, formation: actions.includes("write") ? result.formation ?? [] : [],
    read: { modes, fallback: result.read?.fallback ?? false, ...(result.read?.algorithm === undefined ? {} : { algorithm: result.read.algorithm }), visible: result.read?.visible ?? {} },
    write: { classes: result.write?.classes ?? {}, approval: result.write?.approval ?? "person", ...(result.write?.sources === undefined ? {} : { sources: result.write.sources }), keyDomains: result.write?.keyDomains ?? [], modes: result.write?.modes ?? ["append"] },
    budgets: result.budgets ?? {},
    retention: { mode: retentionMode, ...(result.retention?.maxTtlMs === undefined ? {} : { maxTtlMs: result.retention.maxTtlMs }) },
  });
}

function resolveUnclassifiedRead(matrix: CompiledMatrix, context: Parameters<CompiledMemoryPolicy["resolveUnclassifiedRead"]>[0]): ResolvedMemoryReadPolicy | undefined {
  const { definition: { config }, appId, compiledRows, defaultRecipe } = matrix;
  id(context.consumer, "trusted consumer"); id(context.currentScene, "trusted currentScene");
  if (config.preset === "off" || !config.taxonomy.scenes.values.some((one) => one.id === context.currentScene && one.enabled !== false)
    || !config.taxonomy.kinds.values.some((one) => one.id === context.kind && one.enabled !== false)) return undefined;
  const matches = compiledRows.filter(({ row }) => (row.selector.consumers === undefined || row.selector.consumers.includes(context.consumer))
    && (row.selector.scenes === undefined || row.selector.scenes.includes(context.currentScene))
    && (row.selector.kinds === undefined || row.selector.kinds.includes(context.kind!)));
  // A missing dimension cannot prove a potentially applicable restriction is irrelevant.
  if (matches.some(({ row }) => row.selector.lifecycles !== undefined || Object.keys(row.selector.extra ?? {}).length > 0)) return undefined;
  const recipes = matches.length > 0 ? matches.map((one) => one.recipe) : config.matrix.default === undefined ? [] : [defaultRecipe];
  if (recipes.length === 0 || recipes.some((recipe) => recipe.read?.visible?.lifecycles !== undefined
    || Object.keys(recipe.read?.visible?.extra ?? {}).length > 0 || recipe.retention?.mode !== undefined || recipe.retention?.maxTtlMs !== undefined)) return undefined;
  const result = recipes.slice(1).reduce(intersect, recipes[0]!);
  if (!actionsOf(result).includes("read") || (result.read?.visible?.kinds !== undefined && !result.read.visible.kinds.includes(context.kind!))) return undefined;
  // A missing classification reads under the same explicit/task modes; resident still needs a classified row.
  const modes = (result.read?.modes ?? []).filter((mode) => mode !== "resident");
  if (modes.length === 0) return undefined;
  return copy({ appId, policyVersion: config.version, taxonomyVersion: config.taxonomy.version,
    matchedRows: matches.map(({ row }) => row.id).sort(), usedDefault: matches.length === 0,
    read: { modes, fallback: result.read?.fallback ?? false, ...(result.read?.algorithm === undefined ? {} : { algorithm: result.read.algorithm }),
      visible: result.read?.visible?.kinds === undefined ? {} : { kinds: result.read.visible.kinds } }, budgets: result.budgets ?? {} });
}

export function compileMemoryPolicy(input: MemoryPolicyConfig, requestedAssembly: MemoryPolicyAssembly): CompiledMemoryPolicy {
  const assembly = validateAssembly(requestedAssembly);
  const definition = definePolicy(input, assembly);
  const matrix = compileMatrix(definition, assembly);
  return Object.freeze({
    appId: assembly.appId,
    version: definition.config.version,
    taxonomy: definition.config.taxonomy,
    contentLimits: Object.freeze({ maxContentChars: definition.limits.maxContentChars,
      maxContentDepth: definition.limits.maxContentDepth, maxContentNodes: definition.limits.maxContentNodes }),
    formationLimits: Object.freeze({ ...DEFAULT_MEMORY_FORMATION_LIMITS, ...clean(definition.config.formation ?? {}) }),
    ...(definition.limits.maxEvidenceText === undefined ? {} : { maxEvidenceText: definition.limits.maxEvidenceText }),
    managementLimits: Object.freeze({ maxPageItems: definition.limits.maxPageItems,
      maxScanRecords: definition.limits.maxScanRecords, maxBatchItems: definition.limits.maxBatchItems,
      maxRevisionsPerEntry: definition.limits.maxRevisionsPerEntry, maxKeywords: definition.limits.maxKeywords }),
    validateClassification: (value: MemoryClassificationInput, purpose?: "write" | "existing") => validateClassification(definition, value, purpose),
    readPlan: (context: Parameters<CompiledMemoryPolicy["readPlan"]>[0]) => planRead(matrix, context),
    resolveUnclassifiedRead: (context: Parameters<CompiledMemoryPolicy["resolveUnclassifiedRead"]>[0]) => resolveUnclassifiedRead(matrix, context),
    managementActions(context: MemoryClassificationInput & { readonly consumer: string; readonly currentScene: string }, restrictions: readonly MemoryPolicyRecipe[] = []): readonly MemoryPolicyAction[] {
      id(context.consumer, "trusted consumer"); id(context.currentScene, "trusted currentScene");
      const value: ClassifiedMemory = { kind: context.kind ?? "", classification: {
        scenes: context.classification?.scenes ?? [], lifecycle: context.classification?.lifecycle ?? "",
        ...(context.classification?.extra === undefined ? {} : { extra: context.classification.extra }),
      } };
      const matches = matrix.compiledRows.filter(({ row }) => (row.selector.consumers === undefined || row.selector.consumers.includes(context.consumer))
        && (row.selector.scenes === undefined || row.selector.scenes.includes(context.currentScene))
        && matchesFilter(clean({ kinds: row.selector.kinds, lifecycles: row.selector.lifecycles, extra: row.selector.extra }), value));
      const recipes = matches.length > 0 ? matches.map((one) => one.recipe)
        : definition.config.matrix.default === undefined ? [] : [matrix.defaultRecipe];
      let actions = MANAGE;
      for (const recipe of recipes) actions = actions.filter((action) => actionsOf(recipe).includes(action));
      for (const restriction of restrictions) {
        definition.checkRecipe(restriction);
        actions = actions.filter((action) => (restriction.actions === undefined || restriction.actions.includes(action)) && !restriction.deniedActions?.includes(action));
      }
      return copy(actions);
    },
    resolve: (context: MemoryPolicyContext, restrictions: readonly MemoryPolicyRecipe[] = []) => resolvePolicy(matrix, context, restrictions),
  });
}
