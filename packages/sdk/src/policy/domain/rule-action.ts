export type RuleActionV1 = "allow" | "ask" | "deny";

export type RuleActionValueV1 = Readonly<{
  readonly action: RuleActionV1;
}>;

export type RuleActionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RuleActionValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "POLICY_INPUT_INVALID" }>;

const ACTIONS = Object.freeze(["allow", "ask", "deny"] as const);
const ROOT_KEYS = Object.freeze(["action"] as const);
const FORBIDDEN = Object.freeze([
  "hard",
  "source",
  "sandboxMode",
  "approvalPolicy",
  "posture",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): RuleActionResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isAction(value: unknown): value is RuleActionV1 {
  return typeof value === "string" && (ACTIONS as readonly string[]).includes(value);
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

export function classifyRuleActionV1(input: unknown): RuleActionResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const action = root.get("action");
    if (!isAction(action)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ action }),
    });
  } catch {
    return invalid();
  }
}
