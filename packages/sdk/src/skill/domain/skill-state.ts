export type SkillStateV1 = "active" | "disabled" | "tombstoned";

export type SkillStateValueV1 = Readonly<{
  readonly state: SkillStateV1;
}>;

export type SkillStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const STATES = Object.freeze(["active", "disabled", "tombstoned"] as const);
const ROOT_KEYS = Object.freeze(["state"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "contentHash",
  "callback",
  "execute",
  "grant",
  "latest",
] as const);

function invalid(): SkillStateResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is SkillStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function classifySkillStateV1(input: unknown): SkillStateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const state = root.get("state");
    if (!isState(state)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalid();
  }
}
