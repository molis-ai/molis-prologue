export type McpServerLimitsV1 = Readonly<{
  readonly messageBytes: number;
  readonly schemaBytes: number;
  readonly timeoutMs: number;
}>;

export type McpServerLimitsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpServerLimitsV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

export const MCP_MESSAGE_BYTES_MIN = 1024;
export const MCP_MESSAGE_BYTES_MAX = 8388608;
export const MCP_SCHEMA_BYTES_MIN = 1024;
export const MCP_SCHEMA_BYTES_MAX = 1048576;
export const MCP_TIMEOUT_MS_MIN = 100;
export const MCP_TIMEOUT_MS_MAX = 300000;

const ROOT_KEYS = Object.freeze(["messageBytes", "schemaBytes", "timeoutMs"] as const);
const FORBIDDEN = Object.freeze([
  "resourceBytes",
  "promptBytes",
  "pageLimit",
  "buffer",
  "autoAllow",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "default",
  "kind",
  "trust",
] as const);

function invalid(): McpServerLimitsResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLimitInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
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

export function validateMcpServerLimitsV1(input: unknown): McpServerLimitsResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const messageBytes = root.get("messageBytes");
    const schemaBytes = root.get("schemaBytes");
    const timeoutMs = root.get("timeoutMs");
    if (!isLimitInteger(messageBytes) || !isLimitInteger(schemaBytes) || !isLimitInteger(timeoutMs)) {
      return invalid();
    }
    if (
      !inRange(messageBytes, MCP_MESSAGE_BYTES_MIN, MCP_MESSAGE_BYTES_MAX) ||
      !inRange(schemaBytes, MCP_SCHEMA_BYTES_MIN, MCP_SCHEMA_BYTES_MAX) ||
      !inRange(timeoutMs, MCP_TIMEOUT_MS_MIN, MCP_TIMEOUT_MS_MAX)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ messageBytes, schemaBytes, timeoutMs }),
    });
  } catch {
    return invalid();
  }
}
