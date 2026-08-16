export type ContractDirectionV1 = "input" | "output";

export type ContractDirectionValueV1 = Readonly<{
  readonly direction: ContractDirectionV1;
}>;

export type ContractDirectionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContractDirectionValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_DIRECTION_INVALID" }>;

const DIRECTIONS = Object.freeze(["input", "output"] as const);
const ROOT_KEYS = Object.freeze(["direction"] as const);
const FORBIDDEN = Object.freeze([
  "schema",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "id",
  "dialect",
  "limits",
] as const);

function invalid(): ContractDirectionResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTRACT_DIRECTION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isDirection(value: unknown): value is ContractDirectionV1 {
  return typeof value === "string" && (DIRECTIONS as readonly string[]).includes(value);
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

export function classifyContractDirectionV1(input: unknown): ContractDirectionResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const direction = root.get("direction");
    if (!isDirection(direction)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ direction }),
    });
  } catch {
    return invalid();
  }
}
