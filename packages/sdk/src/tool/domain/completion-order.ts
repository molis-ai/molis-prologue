export type ToolCompletionFactV1 = Readonly<{
  readonly ref: string;
  readonly logicalIndex: number;
  readonly occurredAtMs: number;
}>;

export type ToolCompletionOrderValueV1 = Readonly<{
  readonly commitRefs: readonly string[];
}>;

export type ToolCompletionOrderResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ToolCompletionOrderValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "TOOL_SCHEDULE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["completions"] as const);
const COMPLETION_KEYS = Object.freeze(["ref", "logicalIndex", "occurredAtMs"] as const);
const FORBIDDEN = Object.freeze([
  "path",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "clock",
  "dispatch",
  "waves",
  "siblingFailurePolicy",
] as const);

function invalid(): ToolCompletionOrderResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_SCHEDULE_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLogicalIndex(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function isOccurredAtMs(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function isRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && !value.includes("\0");
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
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

function decodeCompletion(input: unknown): ToolCompletionFactV1 | undefined {
  const values = readClosed(input, COMPLETION_KEYS);
  if (!values) return undefined;
  const ref = values.get("ref");
  const logicalIndex = values.get("logicalIndex");
  const occurredAtMs = values.get("occurredAtMs");
  if (!isRef(ref) || !isLogicalIndex(logicalIndex) || !isOccurredAtMs(occurredAtMs)) {
    return undefined;
  }
  return Object.freeze({ ref, logicalIndex, occurredAtMs });
}

function decodeCompletions(input: unknown): ToolCompletionFactV1[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const completions: ToolCompletionFactV1[] = [];
  const indexes = new Set<number>();
  const refs = new Set<string>();
  for (let index = 0; index < input.length; index += 1) {
    const completion = decodeCompletion(input[index]);
    if (!completion) return undefined;
    if (indexes.has(completion.logicalIndex) || refs.has(completion.ref)) return undefined;
    indexes.add(completion.logicalIndex);
    refs.add(completion.ref);
    completions.push(completion);
  }
  return completions;
}

function compareLogicalIndex(left: ToolCompletionFactV1, right: ToolCompletionFactV1): number {
  return left.logicalIndex - right.logicalIndex;
}

export function classifyToolCompletionOrderV1(input: unknown): ToolCompletionOrderResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const completions = decodeCompletions(root.get("completions"));
    if (!completions) return invalid();
    const commitRefs = completions.slice().sort(compareLogicalIndex).map((row) => row.ref);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        commitRefs: Object.freeze(commitRefs),
      }),
    });
  } catch {
    return invalid();
  }
}
