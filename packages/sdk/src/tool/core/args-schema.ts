import { createPrologueError } from "../../kernel/core/index.js";
import type { EffectKind } from "../../effect-policy/core/index.js";
import { resolvePreset } from "../../runtime/core/index.js";
import { resolveSystemTools } from "./system.js";

const EFFECT_SEVERITY: Readonly<Record<EffectKind, number>> = Object.freeze({
  "safe-read": 0,
  "user-visible": 1,
  "mutate-local": 2,
  "mutate-external": 3,
  unknown: 4,
});

let cachedSystemEffectKinds: ReadonlyMap<string, EffectKind> | undefined;

function systemEffectKindOf(name: string): EffectKind | undefined {
  if (cachedSystemEffectKinds === undefined) {
    cachedSystemEffectKinds = new Map(
      resolveSystemTools({ assembled: resolvePreset("local-agent", []) }).map((one) => [
        one.name,
        one.registration.effectKind,
      ]),
    );
  }
  return cachedSystemEffectKinds.get(name);
}

/** Monotonic check: shadowing a reserved system tool may only strictly tighten its effectKind, never weaken or match it. */
export function isStrictlyTighterEffect(candidate: EffectKind, baseline: EffectKind): boolean {
  return EFFECT_SEVERITY[candidate] > EFFECT_SEVERITY[baseline];
}

/** True if registering a catalog entry with `name` and `effectKind` is forbidden because it shadows a system tool without strictly tightening it. */
export function forbidsSystemShadow(name: string, effectKind: EffectKind): boolean {
  const baseline = systemEffectKindOf(name);
  return baseline !== undefined && !isStrictlyTighterEffect(effectKind, baseline);
}

function matchesSchemaType(value: unknown, expected: string): boolean {
  switch (expected) {
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isSafeInteger(value);
    case "boolean": return typeof value === "boolean";
    case "array": return Array.isArray(value);
    case "object": return typeof value === "object" && value !== null && !Array.isArray(value);
    case "null": return value === null;
    default: return true;
  }
}

/**
 * Whitelist-strip arguments the schema does not declare.
 *
 * A schema that lists `properties` and does not open itself (`additionalProperties` neither `true` nor a schema)
 * is a closed contract: keys outside it are dropped, not refused, so the executor never receives a model-added
 * field it did not ask for. A schema without `properties`, or one that opens itself, keeps every key.
 */
export function stripUndeclaredArgs<T>(parameters: Readonly<Record<string, unknown>> | undefined, args: T): T {
  if (typeof args !== "object" || args === null || Array.isArray(args) || parameters === undefined) return args;
  const properties = (parameters as { properties?: unknown }).properties;
  if (typeof properties !== "object" || properties === null || Array.isArray(properties)) return args;
  const open = (parameters as { additionalProperties?: unknown }).additionalProperties;
  if (open === true || (typeof open === "object" && open !== null)) return args;
  const declared = Object.keys(properties);
  const entries = Object.entries(args as Record<string, unknown>);
  if (entries.every(([key]) => declared.includes(key))) return args;
  return Object.fromEntries(entries.filter(([key]) => declared.includes(key))) as T;
}

/** Validate declared property types and enums without coupling `tool` to `model`. */
export function checkDeclaredPropertyTypes(
  toolName: string,
  parameters: Readonly<Record<string, unknown>>,
  args: Readonly<Record<string, unknown>>,
  options?: { readonly checkEnum?: boolean },
): void {
  const properties = (parameters as { properties?: unknown }).properties;
  if (typeof properties !== "object" || properties === null || Array.isArray(properties)) return;
  const checkEnum = options?.checkEnum !== false;
  for (const [name, rawSchema] of Object.entries(properties as Record<string, unknown>)) {
    if (!Object.prototype.hasOwnProperty.call(args, name)) continue;
    const value = args[name];
    if (value === undefined) continue;
    if (typeof rawSchema !== "object" || rawSchema === null || Array.isArray(rawSchema)) continue;
    const schema = rawSchema as { type?: unknown; enum?: unknown };
    if (typeof schema.type === "string" && !matchesSchemaType(value, schema.type)) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        `Argument "${name}" for "${toolName}" must be of type ${schema.type}.`,
      );
    }
    if (Array.isArray(schema.type) && !schema.type.some((t) => typeof t === "string" && matchesSchemaType(value, t))) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        `Argument "${name}" for "${toolName}" has an unsupported type.`,
      );
    }
    if (checkEnum && Array.isArray(schema.enum) && !schema.enum.some((allowed) => Object.is(allowed, value))) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        `Argument "${name}" for "${toolName}" is not one of the allowed values.`,
      );
    }
  }
}
