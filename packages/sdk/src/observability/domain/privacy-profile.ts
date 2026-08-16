export type PrivacyProfileV1 = "standard" | "private";

export type PrivacyProfileValueV1 = Readonly<{
  readonly privacy: PrivacyProfileV1;
}>;

export type PrivacyProfileResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PrivacyProfileValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "OBS_EVENT_INVALID" }>;

const PROFILES = Object.freeze(["standard", "private"] as const);
const ROOT_KEYS = Object.freeze(["privacy"] as const);
const FORBIDDEN = Object.freeze([
  "event",
  "auditKind",
  "auditGate",
  "payload",
  "fingerprint",
  "callback",
  "execute",
  "content",
  "digest",
  "sourceEventRef",
  "projectionKind",
] as const);

function invalid(): PrivacyProfileResultV1 {
  return Object.freeze({ status: "error" as const, code: "OBS_EVENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPrivacy(value: unknown): value is PrivacyProfileV1 {
  return typeof value === "string" && (PROFILES as readonly string[]).includes(value);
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

export function classifyPrivacyProfileV1(input: unknown): PrivacyProfileResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const privacy = root.get("privacy");
    if (!isPrivacy(privacy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ privacy }),
    });
  } catch {
    return invalid();
  }
}
