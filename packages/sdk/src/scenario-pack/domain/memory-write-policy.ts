export type ScenarioPackMemoryWritePolicyV1 = "deny" | "explicit-only" | "policy-governed";

export type ScenarioPackMemoryWritePolicyValueV1 = Readonly<{
  readonly writePolicy: ScenarioPackMemoryWritePolicyV1;
}>;

export type ScenarioPackMemoryWritePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ScenarioPackMemoryWritePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SCENARIO_PACK_INVALID_MANIFEST" }>;

const POLICIES = Object.freeze(["deny", "explicit-only", "policy-governed"] as const);
const ROOT_KEYS = Object.freeze(["writePolicy"] as const);
const FORBIDDEN = Object.freeze([
  "scopes",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "autoRefinePolicyRef",
  "injectDefault",
] as const);

function invalid(): ScenarioPackMemoryWritePolicyResultV1 {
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

function isPolicy(value: unknown): value is ScenarioPackMemoryWritePolicyV1 {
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

export function classifyScenarioPackMemoryWritePolicyV1(
  input: unknown,
): ScenarioPackMemoryWritePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const writePolicy = root.get("writePolicy");
    if (!isPolicy(writePolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ writePolicy }),
    });
  } catch {
    return invalid();
  }
}
