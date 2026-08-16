export type SessionPersistenceV1 = "ephemeral" | "encrypted";

export type SessionPersistenceValueV1 = Readonly<{
  readonly persistence: SessionPersistenceV1;
}>;

export type SessionPersistenceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SessionPersistenceValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const PERSISTENCES = Object.freeze(["ephemeral", "encrypted"] as const);
const ROOT_KEYS = Object.freeze(["persistence"] as const);
const FORBIDDEN = Object.freeze([
  "state",
  "keyRef",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "owner",
  "title",
] as const);

function invalid(): SessionPersistenceResultV1 {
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

function isPersistence(value: unknown): value is SessionPersistenceV1 {
  return typeof value === "string" && (PERSISTENCES as readonly string[]).includes(value);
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

export function classifySessionPersistenceV1(input: unknown): SessionPersistenceResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const persistence = root.get("persistence");
    if (!isPersistence(persistence)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ persistence }),
    });
  } catch {
    return invalid();
  }
}
