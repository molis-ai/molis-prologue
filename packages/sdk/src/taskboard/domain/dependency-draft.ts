export type DependencyDraftValueV1 = Readonly<{
  readonly fromClientNodeKey: string;
  readonly toClientNodeKey: string;
}>;

export type DependencyDraftResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DependencyDraftValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "DEPENDENCY_INVALID" }>;

const ROOT_KEYS = Object.freeze(["fromClientNodeKey", "toClientNodeKey"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "id",
  "state",
  "latest",
  "owner",
  "boardRef",
  "nodes",
  "kind",
] as const);
const KEY_MAX = 64;

function invalid(): DependencyDraftResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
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

function isClientNodeKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= KEY_MAX &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value)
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

export function validateDependencyDraftV1(input: unknown): DependencyDraftResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    const fromClientNodeKey = root.get("fromClientNodeKey");
    const toClientNodeKey = root.get("toClientNodeKey");
    if (!isClientNodeKey(fromClientNodeKey) || !isClientNodeKey(toClientNodeKey)) {
      return invalid();
    }
    if (fromClientNodeKey === toClientNodeKey) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        fromClientNodeKey,
        toClientNodeKey,
      }),
    });
  } catch {
    return invalid();
  }
}
