export type McpConnectionStateV1 =
  | "configured"
  | "connecting"
  | "ready"
  | "degraded"
  | "closed";

export type McpConnectionTransitionV1 = Readonly<{
  readonly from: McpConnectionStateV1;
  readonly to: McpConnectionStateV1;
}>;

export type McpConnectionTransitionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpConnectionTransitionV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const STATES = Object.freeze([
  "configured",
  "connecting",
  "ready",
  "degraded",
  "closed",
] as const);
const ROOT_KEYS = Object.freeze(["from", "to"] as const);
const FORBIDDEN = Object.freeze(["fingerprint", "callback", "execute", "grant", "latest"] as const);
const EDGES = Object.freeze(
  new Set<string>([
    "configured\0connecting",
    "connecting\0ready",
    "connecting\0degraded",
    "connecting\0closed",
    "ready\0degraded",
    "degraded\0ready",
    "configured\0closed",
    "ready\0closed",
    "degraded\0closed",
  ]),
);

function invalid(): McpConnectionTransitionResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is McpConnectionStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function classifyMcpConnectionTransitionV1(input: unknown): McpConnectionTransitionResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const from = root.get("from");
    const to = root.get("to");
    if (!isState(from) || !isState(to)) return invalid();
    if (!EDGES.has(`${from}\0${to}`)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ from, to }),
    });
  } catch {
    return invalid();
  }
}
