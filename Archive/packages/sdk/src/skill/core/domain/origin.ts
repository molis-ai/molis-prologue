export type SkillOriginV1 = "app" | "directory" | "git-pack";

export type SkillOriginValueV1 = Readonly<{
  readonly origin: SkillOriginV1;
}>;

export type SkillOriginResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillOriginValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ORIGINS = Object.freeze(["app", "directory", "git-pack"] as const);
const ROOT_KEYS = Object.freeze(["origin"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "latest",
  "sourceRef",
  "contentRef",
  "path",
] as const);

function invalid(): SkillOriginResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isOrigin(value: unknown): value is SkillOriginV1 {
  return typeof value === "string" && (ORIGINS as readonly string[]).includes(value);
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

export function classifySkillOriginV1(input: unknown): SkillOriginResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const origin = root.get("origin");
    if (!isOrigin(origin)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ origin }),
    });
  } catch {
    return invalid();
  }
}
