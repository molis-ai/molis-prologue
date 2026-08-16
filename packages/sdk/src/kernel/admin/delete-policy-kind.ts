export type DeletePolicyV1 =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced";

export type DeletePolicyValueV1 = Readonly<{
  readonly policy: DeletePolicyV1;
}>;

export type DeletePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeletePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ADMIN_INPUT_INVALID" }>;

const POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const ROOT_KEYS = Object.freeze(["policy"] as const);
const FORBIDDEN = Object.freeze([
  "guard",
  "fingerprint",
  "callback",
  "execute",
  "digest",
  "referenceCount",
  "tombstone",
  "capability",
] as const);

function invalid(): DeletePolicyResultV1 {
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

function isPolicy(value: unknown): value is DeletePolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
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

export function classifyDeletePolicyV1(input: unknown): DeletePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const policy = root.get("policy");
    if (!isPolicy(policy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ policy }),
    });
  } catch {
    return invalid();
  }
}
