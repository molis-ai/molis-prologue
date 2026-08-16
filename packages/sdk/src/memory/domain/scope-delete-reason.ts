export type MemoryScopeDeleteReasonV1 = "owner-request" | "scope-retention" | "policy-expiry";

export type MemoryScopeDeleteReasonValueV1 = Readonly<{
  readonly reason: MemoryScopeDeleteReasonV1;
}>;

export type MemoryScopeDeleteReasonResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryScopeDeleteReasonValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const REASONS = Object.freeze(["owner-request", "scope-retention", "policy-expiry"] as const);
const ROOT_KEYS = Object.freeze(["reason"] as const);
const FORBIDDEN = Object.freeze([
  "scope",
  "deadlineAt",
  "preview",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "cursor",
  "content",
] as const);

function invalid(): MemoryScopeDeleteReasonResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isReason(value: unknown): value is MemoryScopeDeleteReasonV1 {
  return typeof value === "string" && (REASONS as readonly string[]).includes(value);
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

export function classifyMemoryScopeDeleteReasonV1(
  input: unknown,
): MemoryScopeDeleteReasonResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const reason = root.get("reason");
    if (!isReason(reason)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ reason }),
    });
  } catch {
    return invalid();
  }
}
