export type ScenarioPackMemoryScopeV1 = "session" | "character" | "app" | "owner";

export type ScenarioPackMemoryScopeValueV1 = Readonly<{
  readonly scope: ScenarioPackMemoryScopeV1;
}>;

export type ScenarioPackMemoryScopeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ScenarioPackMemoryScopeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SCENARIO_PACK_INVALID_MANIFEST" }>;

const SCOPES = Object.freeze(["session", "character", "app", "owner"] as const);
const ROOT_KEYS = Object.freeze(["scope"] as const);
const FORBIDDEN = Object.freeze([
  "scopes",
  "writePolicy",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "autoRefinePolicyRef",
] as const);

function invalid(): ScenarioPackMemoryScopeResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SCENARIO_PACK_INVALID_MANIFEST" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isScope(value: unknown): value is ScenarioPackMemoryScopeV1 {
  return typeof value === "string" && (SCOPES as readonly string[]).includes(value);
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

export function classifyScenarioPackMemoryScopeV1(input: unknown): ScenarioPackMemoryScopeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const scope = root.get("scope");
    if (!isScope(scope)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ scope }),
    });
  } catch {
    return invalid();
  }
}
