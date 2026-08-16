export type PluginSecretSetupStatusV1 = "configured" | "missing" | "denied" | "unavailable";

export type PluginSecretSetupStatusValueV1 = Readonly<{
  readonly status: PluginSecretSetupStatusV1;
}>;

export type PluginSecretSetupStatusResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PluginSecretSetupStatusValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PLUGIN_INVALID_MANIFEST" }>;

const STATUSES = Object.freeze(["configured", "missing", "denied", "unavailable"] as const);
const ROOT_KEYS = Object.freeze(["status"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "value",
  "path",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "injectionName",
] as const);

function invalid(): PluginSecretSetupStatusResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLUGIN_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isSetupStatus(value: unknown): value is PluginSecretSetupStatusV1 {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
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

export function classifyPluginSecretSetupStatusV1(input: unknown): PluginSecretSetupStatusResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const setupStatus = root.get("status");
    if (!isSetupStatus(setupStatus)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ status: setupStatus }),
    });
  } catch {
    return invalid();
  }
}
