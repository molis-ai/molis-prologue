export type SkillIdempotencyV1 = "none" | "caller_key" | "pure";

export type SkillIdempotencyValueV1 = Readonly<{
  readonly idempotency: SkillIdempotencyV1;
}>;

export type SkillIdempotencyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillIdempotencyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const MODES = Object.freeze(["none", "caller_key", "pure"] as const);
const ROOT_KEYS = Object.freeze(["idempotency"] as const);
const FORBIDDEN = Object.freeze([
  "idempotencyKey",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "steps",
  "contentRef",
] as const);

function invalid(): SkillIdempotencyResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isMode(value: unknown): value is SkillIdempotencyV1 {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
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

export function classifySkillIdempotencyV1(input: unknown): SkillIdempotencyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const idempotency = root.get("idempotency");
    if (!isMode(idempotency)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ idempotency }),
    });
  } catch {
    return invalid();
  }
}
