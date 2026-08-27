export type MemoryEntryStateV1 = "active" | "tombstoned" | "purge_pending" | "purged";

export type MemoryEntryStateValueV1 = Readonly<{
  readonly state: MemoryEntryStateV1;
}>;

export type MemoryEntryStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryEntryStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const STATES = Object.freeze(["active", "tombstoned", "purge_pending", "purged"] as const);
const ROOT_KEYS = Object.freeze(["state"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "latest",
  "content",
  "cursor",
  "preview",
  "retention",
] as const);

function invalid(): MemoryEntryStateResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is MemoryEntryStateV1 {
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

export function classifyMemoryEntryStateV1(input: unknown): MemoryEntryStateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const state = root.get("state");
    if (!isState(state)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalid();
  }
}
