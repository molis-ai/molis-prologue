export const SESSION_PURGE_PREVIEW_TTL_MS = 300000;

export type SessionPurgePreviewExpiryValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly expiresAtMs: number;
}>;

export type SessionPurgePreviewExpiryFreshV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly stale: false;
}>;

export type SessionPurgePreviewExpiryCompileResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionPurgePreviewExpiryValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

export type SessionPurgePreviewExpiryClassifyResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionPurgePreviewExpiryFreshV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_PURGE_PREVIEW_STALE";
    }>;

const COMPILE_KEYS = Object.freeze(["schemaVersion", "nowMs"] as const);
const CLASSIFY_KEYS = Object.freeze(["schemaVersion", "nowMs", "expiresAtMs"] as const);
const FORBIDDEN = Object.freeze(["Date", "title", "cursor", "purge"] as const);
const MAX_SAFE = 9007199254740991;

function invalid(): SessionPurgePreviewExpiryCompileResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function classifyError(
  code: "SESSION_INVALID" | "SESSION_PURGE_PREVIEW_STALE",
): SessionPurgePreviewExpiryClassifyResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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

function isTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_SAFE
  );
}

export function compileSessionPurgePreviewExpiryV1(
  input: unknown,
): SessionPurgePreviewExpiryCompileResultV1 {
  try {
    const root = readClosed(input, COMPILE_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const nowMs = root.get("nowMs");
    if (!isTime(nowMs)) return invalid();
    if (nowMs > MAX_SAFE - SESSION_PURGE_PREVIEW_TTL_MS) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        expiresAtMs: nowMs + SESSION_PURGE_PREVIEW_TTL_MS,
      }),
    });
  } catch {
    return invalid();
  }
}

export function classifySessionPurgePreviewExpiryV1(
  input: unknown,
): SessionPurgePreviewExpiryClassifyResultV1 {
  try {
    const root = readClosed(input, CLASSIFY_KEYS);
    if (!root) return classifyError("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return classifyError("SESSION_INVALID");
    const nowMs = root.get("nowMs");
    const expiresAtMs = root.get("expiresAtMs");
    if (!isTime(nowMs) || !isTime(expiresAtMs)) {
      return classifyError("SESSION_INVALID");
    }
    if (nowMs >= expiresAtMs) {
      return classifyError("SESSION_PURGE_PREVIEW_STALE");
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stale: false as const,
      }),
    });
  } catch {
    return classifyError("SESSION_INVALID");
  }
}
