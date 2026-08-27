import type { ExactRef } from "../../../kernel/identity.js";

export type UiActionIntentEffectClassV1 =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";

export type UiActionIntentCoreV1 = Readonly<{
  readonly ref: ExactRef<"ui-action-intent">;
  readonly effectClass: UiActionIntentEffectClassV1;
  readonly permissionInputRef: ExactRef<"permission-input">;
}>;

export type UiActionIntentCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionIntentCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["ref", "effectClass", "permissionInputRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "targetFingerprint",
  "observationFingerprint",
  "preview",
  "expiresAt",
  "abortSignal",
  "action",
  "bounds",
  "wait",
  "grantRef",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const INTENT_KIND = "ui-action-intent";
const PERMISSION_KIND = "permission-input";

function invalid(): UiActionIntentCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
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

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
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

function isEffectClass(value: unknown): value is UiActionIntentEffectClassV1 {
  return typeof value === "string" && (EFFECT_CLASSES as readonly string[]).includes(value);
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

function readExactRef<K extends string>(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateUiActionIntentCoreV1(input: unknown): UiActionIntentCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const ref = readExactRef(root.get("ref"), INTENT_KIND);
    if (!ref) return invalid();
    const effectClass = root.get("effectClass");
    if (!isEffectClass(effectClass)) return invalid();
    const permissionInputRef = readExactRef(root.get("permissionInputRef"), PERMISSION_KIND);
    if (!permissionInputRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref,
        effectClass,
        permissionInputRef,
      }),
    });
  } catch {
    return invalid();
  }
}
