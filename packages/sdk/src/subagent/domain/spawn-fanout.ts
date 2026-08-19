export type SpawnFanoutValueV1 = Readonly<{
  readonly parentDepth: 0;
  readonly activeChildCount: number;
  readonly maxDepth: 1;
  readonly maxConcurrent: 8;
}>;

export type SpawnFanoutResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SpawnFanoutValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["parentDepth", "activeChildCount"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "budget",
  "callback",
  "execute",
  "grant",
  "path",
  "latest",
  "owner",
  "childRef",
  "parentLink",
] as const);
const MAX_CONCURRENT = 8;
const CHILD_COUNT_MAX = 7;

function invalid(): SpawnFanoutResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SUBAGENT_ASSIGNMENT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isNonNegativeInt(value: unknown, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= maximum
  );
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

export function validateSpawnFanoutV1(input: unknown): SpawnFanoutResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    const parentDepth = root.get("parentDepth");
    const activeChildCount = root.get("activeChildCount");
    if (parentDepth !== 0 || Object.is(parentDepth, -0)) return invalid();
    if (!isNonNegativeInt(activeChildCount, CHILD_COUNT_MAX)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        parentDepth: 0 as const,
        activeChildCount,
        maxDepth: 1 as const,
        maxConcurrent: MAX_CONCURRENT,
      }),
    });
  } catch {
    return invalid();
  }
}
