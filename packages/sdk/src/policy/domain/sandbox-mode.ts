export type SandboxModeV1 = "read_only" | "workspace_write" | "danger_full_access";

export type SandboxModeValueV1 = Readonly<{
  readonly sandboxMode: SandboxModeV1;
}>;

export type SandboxModeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SandboxModeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "POLICY_INPUT_INVALID" }>;

const MODES = Object.freeze(["read_only", "workspace_write", "danger_full_access"] as const);
const ROOT_KEYS = Object.freeze(["sandboxMode"] as const);
const FORBIDDEN = Object.freeze([
  "posture",
  "approval",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "lease",
  "root",
] as const);

function invalid(): SandboxModeResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isMode(value: unknown): value is SandboxModeV1 {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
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

export function classifySandboxModeV1(input: unknown): SandboxModeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const sandboxMode = root.get("sandboxMode");
    if (!isMode(sandboxMode)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ sandboxMode }),
    });
  } catch {
    return invalid();
  }
}
