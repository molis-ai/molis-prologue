import type { ExactRef } from "../../../kernel/identity.js";

export type FiniteStepCapabilityKindV1 =
  | "product-function"
  | "tool"
  | "mcp-tool"
  | "pure-transform";

export type FiniteStepCapabilityRefV1 = ExactRef<FiniteStepCapabilityKindV1>;

export type FiniteStepCapabilityRefValueV1 = Readonly<{
  readonly capabilityRef: FiniteStepCapabilityRefV1;
}>;

export type FiniteStepCapabilityRefResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteStepCapabilityRefValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["capabilityRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const KINDS = Object.freeze([
  "product-function",
  "tool",
  "mcp-tool",
  "pure-transform",
] as const);
const FORBIDDEN = Object.freeze([
  "steps",
  "id",
  "dependsOn",
  "onError",
  "deadlineMs",
  "path",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FiniteStepCapabilityRefResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isCapabilityKind(value: unknown): value is FiniteStepCapabilityKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

export function validateFiniteStepCapabilityRefV1(
  input: unknown,
): FiniteStepCapabilityRefResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("capabilityRef")) return invalid();
    const ref = readClosedOwn(root.get("capabilityRef"), REF_KEYS, Object.freeze([]));
    if (!ref || ref.size !== 3) return invalid();
    const kind = ref.get("kind");
    const id = ref.get("id");
    const revision = ref.get("revision");
    if (!isCapabilityKind(kind) || !isExactId(id) || !isExactRevision(revision)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        capabilityRef: Object.freeze({ kind, id, revision }),
      }),
    });
  } catch {
    return invalid();
  }
}
