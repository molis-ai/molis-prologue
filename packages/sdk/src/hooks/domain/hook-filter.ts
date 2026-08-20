export type HookFilterV1 = Readonly<{
  readonly subjectKinds?: readonly string[];
  readonly operationKinds?: readonly string[];
  readonly reasonCodes?: readonly string[];
}>;

export type HookFilterValueV1 = Readonly<{
  readonly filter: HookFilterV1;
}>;

export type HookFilterResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookFilterValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "HOOK_OUTPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["filter"] as const);
const FILTER_KEYS = Object.freeze(["subjectKinds", "operationKinds", "reasonCodes"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "events",
  "handler",
  "timeoutMs",
  "retrySafety",
  "deliveryKey",
] as const);
const ARRAY_LIMIT = 64;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HookFilterResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isFilterToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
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

function readTokenArray(value: unknown): readonly string[] | undefined {
  const raw = readDenseArray(value, ARRAY_LIMIT);
  if (raw === undefined) return undefined;
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isFilterToken(item) || seen.has(item)) return undefined;
    seen.add(item);
    tokens.push(item);
  }
  return Object.freeze(tokens);
}

export function validateHookFilterV1(input: unknown): HookFilterResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const closed = readClosedOwn(root.get("filter"), FILTER_KEYS, Object.freeze([]));
    if (!closed) return invalid();
    const filter: {
      subjectKinds?: readonly string[];
      operationKinds?: readonly string[];
      reasonCodes?: readonly string[];
    } = {};
    for (const key of FILTER_KEYS) {
      if (!closed.has(key)) continue;
      const tokens = readTokenArray(closed.get(key));
      if (tokens === undefined) return invalid();
      filter[key] = tokens;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        filter: Object.freeze(filter),
      }),
    });
  } catch {
    return invalid();
  }
}
