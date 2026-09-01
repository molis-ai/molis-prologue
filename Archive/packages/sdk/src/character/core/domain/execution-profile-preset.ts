export type ExecutionProfilePresetV1 = "default" | "worker" | "explorer";

export type ExecutionProfilePresetValueV1 = Readonly<{
  readonly preset: ExecutionProfilePresetV1;
}>;

export type ExecutionProfilePresetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ExecutionProfilePresetValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHARACTER_INPUT_INVALID" }>;

const PRESETS = Object.freeze(["default", "worker", "explorer"] as const);
const ROOT_KEYS = Object.freeze(["preset"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "characterRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "bindings",
  "latest",
  "effort",
  "sandbox",
] as const);

function invalid(): ExecutionProfilePresetResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPreset(value: unknown): value is ExecutionProfilePresetV1 {
  return typeof value === "string" && (PRESETS as readonly string[]).includes(value);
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

export function classifyExecutionProfilePresetV1(input: unknown): ExecutionProfilePresetResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const preset = root.get("preset");
    if (!isPreset(preset)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ preset }),
    });
  } catch {
    return invalid();
  }
}
