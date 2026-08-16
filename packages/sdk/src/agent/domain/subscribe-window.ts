export type AgentSubscribeWindowV1 = Readonly<{
  readonly limit: number;
  readonly bufferSize: number;
}>;

export type AgentSubscribeWindowResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentSubscribeWindowV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EVENT_INPUT_INVALID" }>;

export const AGENT_SUBSCRIBE_WINDOW_MIN = 1;
export const AGENT_SUBSCRIBE_WINDOW_MAX = 1000;

const ROOT_KEYS = Object.freeze(["limit", "bufferSize"] as const);
const FORBIDDEN = Object.freeze([
  "runRef",
  "afterCursor",
  "signal",
  "cursor",
  "sequence",
  "pending",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);

function invalid(): AgentSubscribeWindowResultV1 {
  return Object.freeze({ status: "error" as const, code: "EVENT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isWindowInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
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

export function validateAgentSubscribeWindowV1(input: unknown): AgentSubscribeWindowResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const limit = root.get("limit");
    const bufferSize = root.get("bufferSize");
    if (!isWindowInteger(limit) || !isWindowInteger(bufferSize)) return invalid();
    if (limit < AGENT_SUBSCRIBE_WINDOW_MIN || limit > AGENT_SUBSCRIBE_WINDOW_MAX) {
      return invalid();
    }
    if (bufferSize < AGENT_SUBSCRIBE_WINDOW_MIN || bufferSize > AGENT_SUBSCRIBE_WINDOW_MAX) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ limit, bufferSize }),
    });
  } catch {
    return invalid();
  }
}
