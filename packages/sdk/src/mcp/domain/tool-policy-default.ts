export type McpToolPolicyDefaultV1 = "ask" | "deny";

export type McpToolPolicyDefaultValueV1 = Readonly<{
  readonly default: McpToolPolicyDefaultV1;
}>;

export type McpToolPolicyDefaultResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpToolPolicyDefaultValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const DEFAULTS = Object.freeze(["ask", "deny"] as const);
const ROOT_KEYS = Object.freeze(["default"] as const);
const FORBIDDEN = Object.freeze([
  "autoAllow",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "transport",
] as const);

function invalid(): McpToolPolicyDefaultResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isDefault(value: unknown): value is McpToolPolicyDefaultV1 {
  return typeof value === "string" && (DEFAULTS as readonly string[]).includes(value);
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

export function classifyMcpToolPolicyDefaultV1(input: unknown): McpToolPolicyDefaultResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const policyDefault = root.get("default");
    if (!isDefault(policyDefault)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ default: policyDefault }),
    });
  } catch {
    return invalid();
  }
}
