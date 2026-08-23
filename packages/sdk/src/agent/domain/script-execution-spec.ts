import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type ScriptCwdKindV1 = "directory";
export type ScriptOutputKindV1 = "file" | "absent-leaf";
export type ScriptSizeClassV1 = "empty" | "bounded" | "large";
export type ScriptSourceMediaTypeV1 = "text/javascript" | "text/x-python";

export type ScriptOpaquePathRefV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: ScriptCwdKindV1 | ScriptOutputKindV1;
  readonly sizeClass: ScriptSizeClassV1;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}>;

export type ScriptCwdRefV1 = ScriptOpaquePathRefV1 & Readonly<{ readonly kind: ScriptCwdKindV1 }>;
export type ScriptOutputRefV1 = ScriptOpaquePathRefV1 & Readonly<{ readonly kind: ScriptOutputKindV1 }>;

export type ScriptExecutionSpecV1 = Readonly<{
  readonly interpreterRef: ExactRef<"script-interpreter">;
  readonly sourceRef: ExactRef<"result-resource">;
  readonly sourceMediaType: ScriptSourceMediaTypeV1;
  readonly argv: readonly string[];
  readonly cwdRef: ScriptCwdRefV1;
  readonly env: Readonly<Record<string, string>>;
  readonly declaredOutputRefs: readonly ScriptOutputRefV1[];
  readonly timeoutMs: number;
  readonly outputLimitBytes: number;
}>;

export type ScriptExecutionSpecResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ScriptExecutionSpecV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "COMMAND_INTENT_INVALID" }>;

export const SCRIPT_ARGV_MAX = 64;
export const SCRIPT_ARG_MAX_UTF8 = 4096;
export const SCRIPT_ARGV_TOTAL_MAX_UTF8 = 32768;
export const SCRIPT_ENV_MAX = 16;
export const SCRIPT_ENV_VALUE_MAX_UTF8 = 256;
export const SCRIPT_OUTPUT_REFS_MAX = 16;
export const SCRIPT_TIMEOUT_MAX_MS = 120000;
export const SCRIPT_OUTPUT_MAX_BYTES = 4194304;
export const SCRIPT_DISPLAY_MAX_UTF8 = 4351;
export const SCRIPT_GRANT_REVISION_MAX = 2147483647;
export const SCRIPT_MTIME_MAX = 9007199254740991;

const ROOT_KEYS = Object.freeze([
  "interpreterRef",
  "sourceRef",
  "sourceMediaType",
  "argv",
  "cwdRef",
  "env",
  "declaredOutputRefs",
  "timeoutMs",
  "outputLimitBytes",
] as const);
const PATH_KEYS = Object.freeze([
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
const FORBIDDEN = Object.freeze([
  "shell",
  "eval",
  "-e",
  "-c",
  "origin",
  "path",
  "execute",
  "fetch",
] as const);
const ENV_FORBIDDEN = Object.freeze(["origin", "fetch", "shell"] as const);
const MEDIA_TYPES = Object.freeze(["text/javascript", "text/x-python"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ScriptExecutionSpecResultV1 {
  return Object.freeze({ status: "error" as const, code: "COMMAND_INTENT_INVALID" as const });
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

function isIdentity(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string") return false;
  if (hasNul(value) || hasUnpairedSurrogate(value)) return false;
  const bytes = utf8Length(value);
  return bytes >= min && bytes <= max;
}

function isSafeRelativeDisplay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (hasUnpairedSurrogate(value) || hasC0(value) || value.normalize("NFC") !== value) {
    return false;
  }
  const bytes = utf8Length(value);
  return bytes >= 1 && bytes <= SCRIPT_DISPLAY_MAX_UTF8;
}

function readExact<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function readPathRef(
  input: unknown,
  allowedKinds: readonly string[],
): ScriptOpaquePathRefV1 | undefined {
  const values = readClosedOwn(input, PATH_KEYS);
  if (!values || values.size !== PATH_KEYS.length || values.get("schemaVersion") !== 1) {
    return undefined;
  }
  const ref = readExact(values.get("ref"), "opaque-path");
  const rootRef = readExact(values.get("rootRef"), "authorized-root");
  const grantRevision = values.get("grantRevision");
  const kind = values.get("kind");
  const sizeClass = values.get("sizeClass");
  const mtimeMs = values.get("mtimeMs");
  const identityFingerprint = values.get("identityFingerprint");
  const safeRelativeDisplay = values.get("safeRelativeDisplay");
  if (!ref || !rootRef) return undefined;
  if (!isSafeIntegerInRange(grantRevision, 1, SCRIPT_GRANT_REVISION_MAX)) return undefined;
  if (grantRevision !== rootRef.revision) return undefined;
  if (typeof kind !== "string" || !allowedKinds.includes(kind)) return undefined;
  if (sizeClass !== "empty" && sizeClass !== "bounded" && sizeClass !== "large") return undefined;
  if (mtimeMs !== null && !isSafeIntegerInRange(mtimeMs, 0, SCRIPT_MTIME_MAX)) {
    return undefined;
  }
  if (!isDigest(identityFingerprint) || !isSafeRelativeDisplay(safeRelativeDisplay)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef,
    grantRevision,
    kind: kind as ScriptCwdKindV1 | ScriptOutputKindV1,
    sizeClass,
    mtimeMs,
    identityFingerprint,
    safeRelativeDisplay,
  });
}

function readArgv(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  if (input.length > SCRIPT_ARGV_MAX) return undefined;
  const items: string[] = [];
  let total = 0;
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return undefined;
    const item = input[index];
    if (!isIdentity(item, 1, SCRIPT_ARG_MAX_UTF8)) return undefined;
    total += utf8Length(item);
    if (total > SCRIPT_ARGV_TOTAL_MAX_UTF8) return undefined;
    items.push(item);
  }
  return Object.freeze(items);
}

function readEnv(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length > SCRIPT_ENV_MAX) return undefined;
    const env: Record<string, string> = {};
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      if ((ENV_FORBIDDEN as readonly string[]).includes(key)) return undefined;
      if (!isIdentity(key, 1, SCRIPT_ENV_VALUE_MAX_UTF8)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      const value = descriptor.value;
      if (!isIdentity(value, 1, SCRIPT_ENV_VALUE_MAX_UTF8)) return undefined;
      env[key] = value;
    }
    return Object.freeze(env);
  } catch {
    return undefined;
  }
}

function readDeclaredOutputs(input: unknown): readonly ScriptOutputRefV1[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  if (input.length > SCRIPT_OUTPUT_REFS_MAX) return undefined;
  const items: ScriptOutputRefV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return undefined;
    const path = readPathRef(input[index], ["file", "absent-leaf"]);
    if (!path || path.kind === "directory") return undefined;
    items.push(path as ScriptOutputRefV1);
  }
  return Object.freeze(items);
}

export function compileScriptExecutionSpecV1(input: unknown): ScriptExecutionSpecResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const interpreterRef = readExact(root.get("interpreterRef"), "script-interpreter");
  const sourceRef = readExact(root.get("sourceRef"), "result-resource");
  const sourceMediaType = root.get("sourceMediaType");
  const argv = readArgv(root.get("argv"));
  const cwd = readPathRef(root.get("cwdRef"), ["directory"]);
  const env = readEnv(root.get("env"));
  const declaredOutputRefs = readDeclaredOutputs(root.get("declaredOutputRefs"));
  const timeoutMs = root.get("timeoutMs");
  const outputLimitBytes = root.get("outputLimitBytes");
  if (!interpreterRef || !sourceRef || !argv || !cwd || !env || !declaredOutputRefs) {
    return invalid();
  }
  if (cwd.kind !== "directory") return invalid();
  if (typeof sourceMediaType !== "string" || !(MEDIA_TYPES as readonly string[]).includes(sourceMediaType)) {
    return invalid();
  }
  if (!isSafeIntegerInRange(timeoutMs, 1, SCRIPT_TIMEOUT_MAX_MS)) return invalid();
  if (!isSafeIntegerInRange(outputLimitBytes, 1, SCRIPT_OUTPUT_MAX_BYTES)) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      interpreterRef,
      sourceRef,
      sourceMediaType: sourceMediaType as ScriptSourceMediaTypeV1,
      argv,
      cwdRef: cwd as ScriptCwdRefV1,
      env,
      declaredOutputRefs,
      timeoutMs,
      outputLimitBytes,
    }),
  });
}
