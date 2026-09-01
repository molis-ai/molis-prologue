import {
  classifyFiniteStepBindingFromV1,
  type FiniteStepBindingFromV1,
} from "./binding-from.js";

export type FiniteSkillBindingV1 = Readonly<{
  readonly from: FiniteStepBindingFromV1;
  readonly sourcePointer: string;
  readonly targetPointer: string;
}>;

export type FiniteSkillBindingResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteSkillBindingV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["binding"] as const);
const BINDING_KEYS = Object.freeze(["from", "sourcePointer", "targetPointer"] as const);
const FORBIDDEN = Object.freeze([
  "dependsOn",
  "capabilityRef",
  "onError",
  "deadlineMs",
  "id",
  "steps",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FiniteSkillBindingResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

export function validateFiniteSkillBindingV1(input: unknown): FiniteSkillBindingResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("binding")) return invalid();
    const binding = readClosedOwn(root.get("binding"), BINDING_KEYS);
    if (
      !binding ||
      binding.size !== 3 ||
      !binding.has("from") ||
      !binding.has("sourcePointer") ||
      !binding.has("targetPointer")
    ) {
      return invalid();
    }
    const fromResult = classifyFiniteStepBindingFromV1(binding.get("from"));
    if (fromResult.status === "error") return fromResult;
    const sourcePointer = binding.get("sourcePointer");
    const targetPointer = binding.get("targetPointer");
    if (!isIdentityString(sourcePointer) || !isIdentityString(targetPointer)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        from: fromResult.value.from,
        sourcePointer,
        targetPointer,
      }),
    });
  } catch {
    return invalid();
  }
}
