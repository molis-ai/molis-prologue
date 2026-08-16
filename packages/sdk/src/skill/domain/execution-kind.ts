export type SkillExecutionKindV1 = "finite" | "INLINE" | "FORK";

export type SkillExecutionKindValueV1 = Readonly<{
  readonly kind: SkillExecutionKindV1;
}>;

export type SkillExecutionKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillExecutionKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const KINDS = Object.freeze(["finite", "INLINE", "FORK"] as const);
const ROOT_KEYS = Object.freeze(["kind"] as const);
const FORBIDDEN = Object.freeze([
  "steps",
  "limits",
  "contentRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);

function invalid(): SkillExecutionKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is SkillExecutionKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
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

export function classifySkillExecutionKindV1(input: unknown): SkillExecutionKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind }),
    });
  } catch {
    return invalid();
  }
}
