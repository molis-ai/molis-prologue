export type InterventionPermissionImpactV1 = "none" | "narrowing";

export type InterventionPermissionImpactValueV1 = Readonly<{
  readonly permissionImpact: InterventionPermissionImpactV1;
}>;

export type InterventionPermissionImpactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: InterventionPermissionImpactValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const IMPACTS = Object.freeze(["none", "narrowing"] as const);
const ROOT_KEYS = Object.freeze(["permissionImpact"] as const);
const FORBIDDEN = Object.freeze([
  "actionFingerprint",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "childRef",
  "expiresAt",
] as const);

function invalid(): InterventionPermissionImpactResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isImpact(value: unknown): value is InterventionPermissionImpactV1 {
  return typeof value === "string" && (IMPACTS as readonly string[]).includes(value);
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

export function classifyInterventionPermissionImpactV1(
  input: unknown,
): InterventionPermissionImpactResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const permissionImpact = root.get("permissionImpact");
    if (!isImpact(permissionImpact)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ permissionImpact }),
    });
  } catch {
    return invalid();
  }
}
