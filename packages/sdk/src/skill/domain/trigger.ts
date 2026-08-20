export type SkillTriggerV1 = Readonly<{
  readonly trigger: Readonly<{
    readonly userInvocable: boolean;
    readonly autoInvocable: boolean;
  }>;
}>;

export type SkillTriggerResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillTriggerV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["trigger"] as const);
const TRIGGER_KEYS = Object.freeze(["userInvocable", "autoInvocable"] as const);
const FORBIDDEN = Object.freeze([
  "execution",
  "idempotency",
  "timeoutMs",
  "requiredSecrets",
  "schemaVersion",
  "id",
  "permissions",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "persist",
  "schedule",
] as const);

function invalid(): SkillTriggerResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

export function validateSkillTriggerV1(input: unknown): SkillTriggerResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("trigger")) return invalid();
    const trigger = readClosedOwn(root.get("trigger"), TRIGGER_KEYS);
    if (!trigger || trigger.size !== 2) return invalid();
    for (const key of TRIGGER_KEYS) {
      if (!trigger.has(key)) return invalid();
    }
    const userInvocable = trigger.get("userInvocable");
    const autoInvocable = trigger.get("autoInvocable");
    if (typeof userInvocable !== "boolean" || typeof autoInvocable !== "boolean") {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        trigger: Object.freeze({
          userInvocable,
          autoInvocable,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
