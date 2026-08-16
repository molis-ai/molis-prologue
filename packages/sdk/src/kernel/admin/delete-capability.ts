export type AdminDeleteCapabilityV1 = "enabled" | "disabled";

export type AdminDeleteCapabilityValueV1 = Readonly<{
  readonly capability: AdminDeleteCapabilityV1;
}>;

export type AdminDeleteCapabilityResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AdminDeleteCapabilityValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ADMIN_INPUT_INVALID" }>;

const CAPABILITIES = Object.freeze(["enabled", "disabled"] as const);
const ROOT_KEYS = Object.freeze(["capability"] as const);
const FORBIDDEN = Object.freeze([
  "policy",
  "guard",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "referenceCount",
  "tombstone",
] as const);

function invalid(): AdminDeleteCapabilityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "ADMIN_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isCapability(value: unknown): value is AdminDeleteCapabilityV1 {
  return typeof value === "string" && (CAPABILITIES as readonly string[]).includes(value);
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

export function classifyAdminDeleteCapabilityV1(
  input: unknown,
): AdminDeleteCapabilityResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const capability = root.get("capability");
    if (!isCapability(capability)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ capability }),
    });
  } catch {
    return invalid();
  }
}
