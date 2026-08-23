import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type ExecuteProgramCwdKindV1 = "directory";
export type ExecuteProgramSizeClassV1 = "empty" | "bounded" | "large";

export type ExecuteProgramCwdRefV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: ExecuteProgramCwdKindV1;
  readonly sizeClass: ExecuteProgramSizeClassV1;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}>;

export type ExecuteProgramExecutableV1 = Readonly<{
  readonly basename: string;
}>;

export type ExecuteProgramSpecV1 = Readonly<{
  readonly executable: ExecuteProgramExecutableV1;
  readonly argv: readonly string[];
  readonly cwdRef: ExecuteProgramCwdRefV1;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly outputLimitBytes: number;
}>;

export type ExecuteProgramIntentV1 = Readonly<{
  readonly kind: "execute-program";
  readonly spec: ExecuteProgramSpecV1;
}>;

export type ExecuteProgramIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ExecuteProgramIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "COMMAND_INTENT_INVALID" }>;

export const EXECUTE_PROGRAM_BASENAME_MAX_UTF8 = 128;
export const EXECUTE_PROGRAM_ARGV_MAX = 64;
export const EXECUTE_PROGRAM_ARG_MAX_UTF8 = 4096;
export const EXECUTE_PROGRAM_ARGV_TOTAL_MAX_UTF8 = 32768;
export const EXECUTE_PROGRAM_ENV_MAX = 16;
export const EXECUTE_PROGRAM_ENV_VALUE_MAX_UTF8 = 256;
export const EXECUTE_PROGRAM_TIMEOUT_MAX_MS = 600000;
export const EXECUTE_PROGRAM_OUTPUT_MAX_BYTES = 16777216;
export const EXECUTE_PROGRAM_DISPLAY_MAX_UTF8 = 4351;
export const EXECUTE_PROGRAM_GRANT_REVISION_MAX = 2147483647;
export const EXECUTE_PROGRAM_MTIME_MAX = 9007199254740991;

const ROOT_KEYS = Object.freeze(["kind", "spec"] as const);
const SPEC_KEYS = Object.freeze([
  "executable",
  "argv",
  "cwdRef",
  "env",
  "timeoutMs",
  "outputLimitBytes",
] as const);
const EXECUTABLE_KEYS = Object.freeze(["basename"] as const);
const CWD_KEYS = Object.freeze([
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
  "command",
  "path",
  "fetch",
  "execute",
] as const);
const ENV_FORBIDDEN = Object.freeze(["origin", "fetch", "shell"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ExecuteProgramIntentResultV1 {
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

function isBasename(value: unknown): value is string {
  if (!isIdentity(value, 1, EXECUTE_PROGRAM_BASENAME_MAX_UTF8)) return false;
  return !value.includes("/") && !value.includes("\\");
}

function isSafeRelativeDisplay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (hasUnpairedSurrogate(value) || hasC0(value) || value.normalize("NFC") !== value) {
    return false;
  }
  const bytes = utf8Length(value);
  return bytes >= 1 && bytes <= EXECUTE_PROGRAM_DISPLAY_MAX_UTF8;
}

function readExact<K extends "authorized-root" | "opaque-path">(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function readCwdRef(input: unknown): ExecuteProgramCwdRefV1 | undefined {
  const values = readClosedOwn(input, CWD_KEYS);
  if (!values || values.size !== CWD_KEYS.length || values.get("schemaVersion") !== 1) {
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
  if (!isSafeIntegerInRange(grantRevision, 1, EXECUTE_PROGRAM_GRANT_REVISION_MAX)) return undefined;
  if (grantRevision !== rootRef.revision) return undefined;
  if (kind !== "directory") return undefined;
  if (sizeClass !== "empty" && sizeClass !== "bounded" && sizeClass !== "large") return undefined;
  if (mtimeMs !== null && !isSafeIntegerInRange(mtimeMs, 0, EXECUTE_PROGRAM_MTIME_MAX)) {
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
    kind,
    sizeClass,
    mtimeMs,
    identityFingerprint,
    safeRelativeDisplay,
  });
}

function readExecutable(input: unknown): ExecuteProgramExecutableV1 | undefined {
  const values = readClosedOwn(input, EXECUTABLE_KEYS);
  if (!values || values.size !== 1) return undefined;
  const basename = values.get("basename");
  if (!isBasename(basename)) return undefined;
  return Object.freeze({ basename });
}

function readArgv(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  if (input.length > EXECUTE_PROGRAM_ARGV_MAX) return undefined;
  const items: string[] = [];
  let total = 0;
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return undefined;
    const item = input[index];
    if (!isIdentity(item, 1, EXECUTE_PROGRAM_ARG_MAX_UTF8)) return undefined;
    total += utf8Length(item);
    if (total > EXECUTE_PROGRAM_ARGV_TOTAL_MAX_UTF8) return undefined;
    items.push(item);
  }
  return Object.freeze(items);
}

function readEnv(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length > EXECUTE_PROGRAM_ENV_MAX) return undefined;
    const env: Record<string, string> = {};
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      if ((ENV_FORBIDDEN as readonly string[]).includes(key)) return undefined;
      if (!isIdentity(key, 1, EXECUTE_PROGRAM_ENV_VALUE_MAX_UTF8)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      const value = descriptor.value;
      if (!isIdentity(value, 1, EXECUTE_PROGRAM_ENV_VALUE_MAX_UTF8)) return undefined;
      env[key] = value;
    }
    return Object.freeze(env);
  } catch {
    return undefined;
  }
}

function readSpec(input: unknown): ExecuteProgramSpecV1 | undefined {
  const values = readClosedOwn(input, SPEC_KEYS, FORBIDDEN);
  if (!values || values.size !== SPEC_KEYS.length) return undefined;
  const executable = readExecutable(values.get("executable"));
  const argv = readArgv(values.get("argv"));
  const cwdRef = readCwdRef(values.get("cwdRef"));
  const env = readEnv(values.get("env"));
  const timeoutMs = values.get("timeoutMs");
  const outputLimitBytes = values.get("outputLimitBytes");
  if (!executable || !argv || !cwdRef || !env) return undefined;
  if (!isSafeIntegerInRange(timeoutMs, 1, EXECUTE_PROGRAM_TIMEOUT_MAX_MS)) return undefined;
  if (!isSafeIntegerInRange(outputLimitBytes, 1, EXECUTE_PROGRAM_OUTPUT_MAX_BYTES)) return undefined;
  return Object.freeze({
    executable,
    argv,
    cwdRef,
    env,
    timeoutMs,
    outputLimitBytes,
  });
}

export function compileExecuteProgramIntentV1(input: unknown): ExecuteProgramIntentResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  if (root.get("kind") !== "execute-program") return invalid();
  const spec = readSpec(root.get("spec"));
  if (!spec) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      kind: "execute-program" as const,
      spec,
    }),
  });
}
