export type RuleSourceV1 = "managed" | "runtime" | "project" | "user";

export type RuleSourceValueV1 = Readonly<{
  readonly source: RuleSourceV1;
}>;

export type RuleSourceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RuleSourceValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "POLICY_INPUT_INVALID" }>;

const SOURCES = Object.freeze(["managed", "runtime", "project", "user"] as const);
const ROOT_KEYS = Object.freeze(["source"] as const);
const FORBIDDEN = Object.freeze([
  "action",
  "hard",
  "sandboxMode",
  "approvalPolicy",
  "posture",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): RuleSourceResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isSource(value: unknown): value is RuleSourceV1 {
  return typeof value === "string" && (SOURCES as readonly string[]).includes(value);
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

export function classifyRuleSourceV1(input: unknown): RuleSourceResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const source = root.get("source");
    if (!isSource(source)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ source }),
    });
  } catch {
    return invalid();
  }
}
