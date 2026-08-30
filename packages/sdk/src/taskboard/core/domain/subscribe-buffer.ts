export type BoardSubscribeBufferV1 = Readonly<{
  readonly bufferSize: number;
}>;

export type BoardSubscribeBufferResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardSubscribeBufferV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBSCRIPTION_INVALID" }>;

export const BOARD_SUBSCRIBE_BUFFER_MIN = 1;
export const BOARD_SUBSCRIBE_BUFFER_MAX = 256;

const ROOT_KEYS = Object.freeze(["bufferSize"] as const);
const FORBIDDEN = Object.freeze([
  "boardRef",
  "afterCursor",
  "signal",
  "persist",
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "limit",
] as const);

function invalid(): BoardSubscribeBufferResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBSCRIPTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isBufferInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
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

export function validateBoardSubscribeBufferV1(input: unknown): BoardSubscribeBufferResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    if (!root.has("bufferSize")) return invalid();
    const bufferSize = root.get("bufferSize");
    if (!isBufferInteger(bufferSize)) return invalid();
    if (bufferSize < BOARD_SUBSCRIBE_BUFFER_MIN || bufferSize > BOARD_SUBSCRIBE_BUFFER_MAX) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ bufferSize }),
    });
  } catch {
    return invalid();
  }
}
