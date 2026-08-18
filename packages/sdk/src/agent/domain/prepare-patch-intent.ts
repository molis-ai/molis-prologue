import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type PreparePatchTargetKindV1 = "file" | "absent-leaf";
export type PreparePatchSizeClassV1 = "empty" | "bounded" | "large";

export type PreparePatchTargetRefV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: PreparePatchTargetKindV1;
  readonly sizeClass: PreparePatchSizeClassV1;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}>;

export type PreparePatchBodyV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly grammar: "replace-text-v1";
  readonly text: string;
}>;

export type PreparePatchIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly targetRef: PreparePatchTargetRefV1;
  readonly baseFingerprint: `sha256:${string}`;
  readonly patch: PreparePatchBodyV1;
  readonly operationRef: ExactRef<"operation">;
  readonly idempotencyKey: string;
}>;

export type PreparePatchIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PreparePatchIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

export const PREPARE_PATCH_TEXT_MAX_UTF8 = 1048576;
export const PREPARE_PATCH_DISPLAY_MAX_UTF8 = 4351;
export const PREPARE_PATCH_GRANT_REVISION_MAX = 2147483647;
export const PREPARE_PATCH_MTIME_MAX = 9007199254740991;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "targetRef",
  "baseFingerprint",
  "patch",
  "operationRef",
  "idempotencyKey",
] as const);
const TARGET_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "rootRef",
  "grantRevision",
  "kind",
  "sizeClass",
  "mtimeMs",
  "identityFingerprint",
  "safeRelativeDisplay",
] as const);
const PATCH_KEYS = Object.freeze(["schemaVersion", "grammar", "text"] as const);
const FORBIDDEN = Object.freeze([
  "lease",
  "fence",
  "checkpoint",
  "secret",
  "commit",
  "execute",
  "path",
  "url",
  "cwd",
  "argv",
  "apply",
  "queue",
  "grant",
  "policy",
  "origin",
  "fetch",
  "content",
  "text",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PreparePatchIntentResultV1 {
  return Object.freeze({ status: "error" as const, code: "PATCH_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = [],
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function hasC0(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

function hasNul(value: string): boolean {
  return value.includes("\0");
}

function hasUnpairedSurrogate(value: string): boolean {
  return UNPAIRED_SURROGATE.test(value);
}

function isSafeIntegerInRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= min &&
    value <= max
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = utf8Length(value);
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function isSafeRelativeDisplay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (hasUnpairedSurrogate(value) || hasC0(value) || value.normalize("NFC") !== value) {
    return false;
  }
  const bytes = utf8Length(value);
  return bytes >= 1 && bytes <= PREPARE_PATCH_DISPLAY_MAX_UTF8;
}

function isPatchText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (hasUnpairedSurrogate(value) || hasNul(value)) return false;
  const bytes = utf8Length(value);
  return bytes >= 0 && bytes <= PREPARE_PATCH_TEXT_MAX_UTF8;
}

function readExact<K extends "authorized-root" | "opaque-path" | "operation">(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function sameRoot(
  left: ExactRef<"authorized-root">,
  right: ExactRef<"authorized-root">,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readTargetRef(
  input: unknown,
  rootRef: ExactRef<"authorized-root">,
): PreparePatchTargetRefV1 | undefined {
  const values = readClosedOwn(input, TARGET_KEYS);
  if (!values || values.size !== TARGET_KEYS.length || values.get("schemaVersion") !== 1) {
    return undefined;
  }
  const ref = readExact(values.get("ref"), "opaque-path");
  const targetRoot = readExact(values.get("rootRef"), "authorized-root");
  const grantRevision = values.get("grantRevision");
  const kind = values.get("kind");
  const sizeClass = values.get("sizeClass");
  const mtimeMs = values.get("mtimeMs");
  const identityFingerprint = values.get("identityFingerprint");
  const safeRelativeDisplay = values.get("safeRelativeDisplay");
  if (!ref || !targetRoot || !sameRoot(rootRef, targetRoot)) return undefined;
  if (!isSafeIntegerInRange(grantRevision, 1, PREPARE_PATCH_GRANT_REVISION_MAX)) return undefined;
  if (grantRevision !== rootRef.revision) return undefined;
  if (kind !== "file" && kind !== "absent-leaf") return undefined;
  if (sizeClass !== "empty" && sizeClass !== "bounded" && sizeClass !== "large") return undefined;
  if (mtimeMs !== null && !isSafeIntegerInRange(mtimeMs, 0, PREPARE_PATCH_MTIME_MAX)) {
    return undefined;
  }
  if (!isDigest(identityFingerprint) || !isSafeRelativeDisplay(safeRelativeDisplay)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef: targetRoot,
    grantRevision,
    kind,
    sizeClass,
    mtimeMs,
    identityFingerprint,
    safeRelativeDisplay,
  });
}

function readPatch(input: unknown): PreparePatchBodyV1 | undefined {
  const values = readClosedOwn(input, PATCH_KEYS);
  if (!values || values.size !== 3 || values.get("schemaVersion") !== 1) return undefined;
  if (values.get("grammar") !== "replace-text-v1") return undefined;
  const text = values.get("text");
  if (!isPatchText(text)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    grammar: "replace-text-v1" as const,
    text,
  });
}

export function compilePreparePatchIntentV1(input: unknown): PreparePatchIntentResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const rootRef = readExact(root.get("rootRef"), "authorized-root");
  const operationRef = readExact(root.get("operationRef"), "operation");
  const baseFingerprint = root.get("baseFingerprint");
  const idempotencyKey = root.get("idempotencyKey");
  if (!rootRef || !operationRef || !isDigest(baseFingerprint) || !isIdempotencyKey(idempotencyKey)) {
    return invalid();
  }
  const targetRef = readTargetRef(root.get("targetRef"), rootRef);
  const patch = readPatch(root.get("patch"));
  if (!targetRef || !patch) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      rootRef,
      targetRef,
      baseFingerprint,
      patch,
      operationRef,
      idempotencyKey,
    }),
  });
}
