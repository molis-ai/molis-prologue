export type ContextProvenanceKindV1 =
  | "explicit-resource"
  | "authorized-root"
  | "memory"
  | "transcript"
  | "rule";

export type ContextPackReduceErrorCodeV1 =
  | "CONTEXT_PACK_INPUT_INVALID"
  | "CONTEXT_BUDGET_INVALID"
  | "CONTEXT_REQUIRED_ENTRY_TOO_LARGE"
  | "TOKEN_COUNT_OVERFLOW";

export type ContextPackEntryV1 = Readonly<{
  readonly tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly required: boolean;
  readonly tokens: number;
  readonly priority: number;
  readonly provenanceKind: ContextProvenanceKindV1;
  readonly ref: string;
}>;

export type ContextPackBudgetV1 = Readonly<{
  readonly maxTokens: number;
  readonly reservedOutputTokens: number;
}>;

export type ContextPackOmissionV1 = Readonly<{
  readonly tier: ContextPackEntryV1["tier"];
  readonly reasonCode: "budget";
  readonly count: number;
  readonly tokens: number;
}>;

export type ContextPackReduceValueV1 = Readonly<{
  readonly packed: readonly ContextPackEntryV1[];
  readonly omitted: readonly ContextPackOmissionV1[];
  readonly totalTokens: number;
}>;

export type ContextPackReduceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextPackReduceValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: ContextPackReduceErrorCodeV1 }>;

const KINDS = Object.freeze([
  "explicit-resource",
  "authorized-root",
  "memory",
  "transcript",
  "rule",
] as const);
const ROOT_KEYS = Object.freeze(["entries", "budget"] as const);
const BUDGET_KEYS = Object.freeze(["maxTokens", "reservedOutputTokens"] as const);
const ENTRY_KEYS = Object.freeze([
  "tier",
  "required",
  "tokens",
  "priority",
  "provenanceKind",
  "ref",
] as const);
const TIERS = Object.freeze([1, 2, 3, 4, 5, 6, 7] as const);

function invalid(): ContextPackReduceResultV1 {
  return Object.freeze({ status: "error" as const, code: "CONTEXT_PACK_INPUT_INVALID" as const });
}

function badBudget(): ContextPackReduceResultV1 {
  return Object.freeze({ status: "error" as const, code: "CONTEXT_BUDGET_INVALID" as const });
}

function tooLarge(): ContextPackReduceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTEXT_REQUIRED_ENTRY_TOO_LARGE" as const,
  });
}

function overflow(): ContextPackReduceResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOKEN_COUNT_OVERFLOW" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isNonNegInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isPriority(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function isTier(value: unknown): value is ContextPackEntryV1["tier"] {
  return typeof value === "number" && (TIERS as readonly number[]).includes(value);
}

function isKind(value: unknown): value is ContextProvenanceKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && !value.includes("\0");
}

function kindRank(kind: ContextProvenanceKindV1): number {
  return KINDS.indexOf(kind);
}

function addTokens(left: number, right: number): number | undefined {
  if (left > Number.MAX_SAFE_INTEGER - right) return undefined;
  return left + right;
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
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

function decodeBudget(input: unknown): ContextPackBudgetV1 | ContextPackReduceResultV1 {
  const values = readClosed(input, BUDGET_KEYS);
  if (!values) return invalid();
  const maxTokens = values.get("maxTokens");
  const reservedOutputTokens = values.get("reservedOutputTokens");
  if (!isNonNegInt(maxTokens) || !isNonNegInt(reservedOutputTokens)) return badBudget();
  if (maxTokens - reservedOutputTokens <= 0) return badBudget();
  return Object.freeze({ maxTokens, reservedOutputTokens });
}

function decodeEntry(input: unknown): ContextPackEntryV1 | undefined {
  const values = readClosed(input, ENTRY_KEYS);
  if (!values) return undefined;
  const tier = values.get("tier");
  const required = values.get("required");
  const tokens = values.get("tokens");
  const priority = values.get("priority");
  const provenanceKind = values.get("provenanceKind");
  const ref = values.get("ref");
  if (
    !isTier(tier) ||
    typeof required !== "boolean" ||
    !isNonNegInt(tokens) ||
    !isPriority(priority) ||
    !isKind(provenanceKind) ||
    !isRef(ref)
  ) {
    return undefined;
  }
  if ((tier === 1 || tier === 2 || tier === 3) && required !== true) return undefined;
  return Object.freeze({ tier, required, tokens, priority, provenanceKind, ref });
}

function decodeEntries(input: unknown): ContextPackEntryV1[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const entries: ContextPackEntryV1[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < input.length; index += 1) {
    const entry = decodeEntry(input[index]);
    if (!entry) return undefined;
    if (seen.has(entry.ref)) return undefined;
    seen.add(entry.ref);
    entries.push(entry);
  }
  return entries;
}

function compareEntries(left: ContextPackEntryV1, right: ContextPackEntryV1): number {
  if (left.tier !== right.tier) return left.tier - right.tier;
  if (left.priority !== right.priority) return right.priority - left.priority;
  const leftRank = kindRank(left.provenanceKind);
  const rightRank = kindRank(right.provenanceKind);
  if (leftRank !== rightRank) return leftRank - rightRank;
  if (left.ref < right.ref) return -1;
  if (left.ref > right.ref) return 1;
  return 0;
}

function freezeOmission(
  tier: ContextPackEntryV1["tier"],
  count: number,
  tokens: number,
): ContextPackOmissionV1 {
  return Object.freeze({
    tier,
    reasonCode: "budget" as const,
    count,
    tokens,
  });
}

function ok(
  packed: readonly ContextPackEntryV1[],
  omitted: readonly ContextPackOmissionV1[],
  totalTokens: number,
): ContextPackReduceResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      packed: Object.freeze([...packed]),
      omitted: Object.freeze([...omitted]),
      totalTokens,
    }),
  });
}

export function reduceContextPackV1(input: unknown): ContextPackReduceResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const budget = decodeBudget(root.get("budget"));
    if ("status" in budget) return budget;
    const available = budget.maxTokens - budget.reservedOutputTokens;
    const entries = decodeEntries(root.get("entries"));
    if (!entries) return invalid();
    const ordered = entries.slice().sort(compareEntries);
    let requiredSum = 0;
    for (const entry of ordered) {
      if (!entry.required) continue;
      if (entry.tokens > available) return tooLarge();
      const next = addTokens(requiredSum, entry.tokens);
      if (next === undefined) return overflow();
      requiredSum = next;
    }
    if (requiredSum > available) return tooLarge();
    const packed: ContextPackEntryV1[] = [];
    const omittedBuckets = new Map<ContextPackEntryV1["tier"], { count: number; tokens: number }>();
    let remaining = available - requiredSum;
    let totalTokens = 0;
    for (const entry of ordered) {
      const take = entry.required || entry.tokens <= remaining;
      if (take) {
        const nextTotal = addTokens(totalTokens, entry.tokens);
        if (nextTotal === undefined) return overflow();
        packed.push(entry);
        totalTokens = nextTotal;
        if (!entry.required) remaining -= entry.tokens;
        continue;
      }
      const bucket = omittedBuckets.get(entry.tier) ?? { count: 0, tokens: 0 };
      const nextOmit = addTokens(bucket.tokens, entry.tokens);
      if (nextOmit === undefined) return overflow();
      omittedBuckets.set(entry.tier, { count: bucket.count + 1, tokens: nextOmit });
    }
    const omitted = [...omittedBuckets.keys()]
      .sort((left, right) => left - right)
      .map((tier) => {
        const bucket = omittedBuckets.get(tier);
        return freezeOmission(tier, bucket === undefined ? 0 : bucket.count, bucket === undefined ? 0 : bucket.tokens);
      });
    return ok(packed, omitted, totalTokens);
  } catch {
    return invalid();
  }
}
