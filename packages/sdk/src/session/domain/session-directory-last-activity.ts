export type SessionDirectoryLastActivityValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly lastActivityAtMs: number;
}>;

export type SessionDirectoryLastActivityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryLastActivityValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "sessionUpdatedAtMs",
  "operationUpdatedAtMs",
  "eventOccurredAtMs",
] as const);
const FORBIDDEN = Object.freeze(["title", "cursor", "purge", "Date"] as const);
const MAX_SAFE = 9007199254740991;

function invalid(): SessionDirectoryLastActivityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_SAFE
  );
}

function readTimes(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const times: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      !isTime(descriptor.value)
    ) {
      return undefined;
    }
    times.push(descriptor.value);
  }
  return times;
}

export function compileSessionDirectoryLastActivityV1(
  input: unknown,
): SessionDirectoryLastActivityResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const sessionUpdatedAtMs = root.get("sessionUpdatedAtMs");
    const operations = readTimes(root.get("operationUpdatedAtMs"));
    const events = readTimes(root.get("eventOccurredAtMs"));
    if (!isTime(sessionUpdatedAtMs) || !operations || !events) return invalid();
    let lastActivityAtMs = sessionUpdatedAtMs;
    for (const time of operations) {
      if (time > lastActivityAtMs) lastActivityAtMs = time;
    }
    for (const time of events) {
      if (time > lastActivityAtMs) lastActivityAtMs = time;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        lastActivityAtMs,
      }),
    });
  } catch {
    return invalid();
  }
}
