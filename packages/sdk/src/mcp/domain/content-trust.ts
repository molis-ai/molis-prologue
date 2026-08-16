export type McpContentTrustV1 = "untrusted-mcp-resource" | "untrusted-mcp-prompt";

export type McpContentTrustValueV1 = Readonly<{
  readonly trust: McpContentTrustV1;
}>;

export type McpContentTrustResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpContentTrustValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const TRUSTS = Object.freeze(["untrusted-mcp-resource", "untrusted-mcp-prompt"] as const);
const ROOT_KEYS = Object.freeze(["trust"] as const);
const FORBIDDEN = Object.freeze([
  "uri",
  "locator",
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "kind",
  "default",
] as const);

function invalid(): McpContentTrustResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isTrust(value: unknown): value is McpContentTrustV1 {
  return typeof value === "string" && (TRUSTS as readonly string[]).includes(value);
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

export function classifyMcpContentTrustV1(input: unknown): McpContentTrustResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const trust = root.get("trust");
    if (!isTrust(trust)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ trust }),
    });
  } catch {
    return invalid();
  }
}
