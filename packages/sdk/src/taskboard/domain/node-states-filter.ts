export type BoardNodeStateV1 =
  | "created"
  | "waiting-dependencies"
  | "ready"
  | "running"
  | "waiting-children"
  | "waiting-user"
  | "blocked"
  | "succeeded"
  | "failed"
  | "cancelled";

export type BoardNodeStatesFilterValueV1 = Readonly<{
  readonly states: readonly BoardNodeStateV1[];
}>;

export type BoardNodeStatesFilterResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardNodeStatesFilterValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "LIMIT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["states"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "afterCursor",
  "fingerprint",
  "callback",
  "grant",
  "limit",
  "boardRef",
  "latest",
  "owner",
] as const);
const NODE_STATES = Object.freeze([
  "created",
  "waiting-dependencies",
  "ready",
  "running",
  "waiting-children",
  "waiting-user",
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
] as const);
const STATE_LIMIT = 11;

function invalid(): BoardNodeStatesFilterResultV1 {
  return Object.freeze({ status: "error" as const, code: "LIMIT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isNodeState(value: unknown): value is BoardNodeStateV1 {
  return typeof value === "string" && (NODE_STATES as readonly string[]).includes(value);
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

export function validateBoardNodeStatesFilterV1(input: unknown): BoardNodeStatesFilterResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const raw = readDenseArray(root.get("states"), STATE_LIMIT);
    if (raw === undefined) return invalid();
    const states: BoardNodeStateV1[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (!isNodeState(item) || seen.has(item)) return invalid();
      seen.add(item);
      states.push(item);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        states: Object.freeze(states),
      }),
    });
  } catch {
    return invalid();
  }
}
