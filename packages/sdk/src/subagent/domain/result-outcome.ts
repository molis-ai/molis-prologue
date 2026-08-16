export type SubagentResultOutcomeV1 =
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type SubagentResultOutcomeValueV1 = Readonly<{
  readonly outcome: SubagentResultOutcomeV1;
}>;

export type SubagentResultOutcomeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentResultOutcomeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const OUTCOMES = Object.freeze([
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
] as const);
const ROOT_KEYS = Object.freeze(["outcome"] as const);
const FORBIDDEN = Object.freeze([
  "summary",
  "childRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "usage",
] as const);

function invalid(): SubagentResultOutcomeResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isOutcome(value: unknown): value is SubagentResultOutcomeV1 {
  return typeof value === "string" && (OUTCOMES as readonly string[]).includes(value);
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

export function classifySubagentResultOutcomeV1(input: unknown): SubagentResultOutcomeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const outcome = root.get("outcome");
    if (!isOutcome(outcome)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ outcome }),
    });
  } catch {
    return invalid();
  }
}
