export type SecurityPostureV1 = "strict" | "auto" | "dangerous";

export type SecurityPostureValueV1 = Readonly<{
  readonly posture: SecurityPostureV1;
}>;

export type SecurityPostureResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SecurityPostureValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "POLICY_INPUT_INVALID" }>;

const POSTURES = Object.freeze(["strict", "auto", "dangerous"] as const);
const ROOT_KEYS = Object.freeze(["posture"] as const);
const FORBIDDEN = Object.freeze([
  "sandboxMode",
  "approvalPolicy",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "lease",
  "root",
] as const);

function invalid(): SecurityPostureResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPosture(value: unknown): value is SecurityPostureV1 {
  return typeof value === "string" && (POSTURES as readonly string[]).includes(value);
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

export function classifySecurityPostureV1(input: unknown): SecurityPostureResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const posture = root.get("posture");
    if (!isPosture(posture)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ posture }),
    });
  } catch {
    return invalid();
  }
}
