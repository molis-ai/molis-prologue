import {
  validateUiActionIntentCoreV1,
  type UiActionIntentCoreV1,
} from "./action-intent.js";

export type UiActionIntentExpiryV1 = Readonly<{
  readonly ref: UiActionIntentCoreV1["ref"];
  readonly effectClass: UiActionIntentCoreV1["effectClass"];
  readonly permissionInputRef: UiActionIntentCoreV1["permissionInputRef"];
  readonly expiresAt: string;
}>;

export type UiActionIntentExpiryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionIntentExpiryV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "effectClass",
  "permissionInputRef",
  "expiresAt",
] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "targetFingerprint",
  "observationFingerprint",
  "preview",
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
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): UiActionIntentExpiryResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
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

export function validateUiActionIntentExpiryV1(input: unknown): UiActionIntentExpiryResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const intent = validateUiActionIntentCoreV1(
      Object.freeze({
        ref: root.get("ref"),
        effectClass: root.get("effectClass"),
        permissionInputRef: root.get("permissionInputRef"),
      }),
    );
    if (intent.status === "error") return intent;
    const expiresAt = root.get("expiresAt");
    if (!isIdentityString(expiresAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: intent.value.ref,
        effectClass: intent.value.effectClass,
        permissionInputRef: intent.value.permissionInputRef,
        expiresAt,
      }),
    });
  } catch {
    return invalid();
  }
}
