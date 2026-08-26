import { sha256Digest } from "../../../../kernel/sha256.js";
import {
  classifySessionPersistenceV1,
  classifySessionStateV1,
} from "../../../core/index.js";

export type SessionPurgePreviewDigestValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly impactDigest: `sha256:${string}`;
}>;

export type SessionPurgePreviewDigestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionPurgePreviewDigestValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const sessionPurgePreviewDigestRootKeys = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "sessionId",
  "sessionRevision",
  "sessionState",
  "persistence",
  "operationCount",
  "resourceCount",
  "encryptedContentCount",
  "keyDestructionRequired",
  "operationImpactDigest",
  "resourceImpactDigest",
  "referenceGenerationDigest",
  "expiresAtMs",
] as const);

const sessionPurgePreviewDigestForbidden = Object.freeze([
  "title",
  "favorite",
  "tagsAny",
  "cursor",
  "purge",
  "Date",
] as const);

const sessionPurgePreviewDigestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const sessionPurgePreviewDigestDigestPattern = /^sha256:[a-f0-9]{64}$/;
const sessionPurgePreviewDigestTextEncoder = new TextEncoder();
const sessionPurgePreviewDigestMaxSafe = 9007199254740991;
const sessionPurgePreviewDigestTag = "prologue-session-purge-preview-v1";

function sessionPurgePreviewDigestInvalid(): SessionPurgePreviewDigestResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionPurgePreviewDigestIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionPurgePreviewDigestReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionPurgePreviewDigestRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionPurgePreviewDigestForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionPurgePreviewDigestIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionPurgePreviewDigestRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionPurgePreviewDigestIsDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && sessionPurgePreviewDigestDigestPattern.test(value);
}

function sessionPurgePreviewDigestIsSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    sessionPurgePreviewDigestIdPattern.test(value) &&
    sessionPurgePreviewDigestTextEncoder.encode(value).byteLength >= 1 &&
    sessionPurgePreviewDigestTextEncoder.encode(value).byteLength <= 256
  );
}

function sessionPurgePreviewDigestIsInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function sessionPurgePreviewDigestCanonicalInt(value: number): string {
  return value === 0 ? "0" : String(value);
}

export function compileSessionPurgePreviewDigestV1(
  input: unknown,
): SessionPurgePreviewDigestResultV1 {
  try {
    const root = sessionPurgePreviewDigestReadClosed(input);
    if (!root) return sessionPurgePreviewDigestInvalid();
    if (root.get("schemaVersion") !== 1) return sessionPurgePreviewDigestInvalid();
    const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
    const sessionId = root.get("sessionId");
    const sessionRevision = root.get("sessionRevision");
    const sessionState = root.get("sessionState");
    const persistence = root.get("persistence");
    const operationCount = root.get("operationCount");
    const resourceCount = root.get("resourceCount");
    const encryptedContentCount = root.get("encryptedContentCount");
    const keyDestructionRequired = root.get("keyDestructionRequired");
    const operationImpactDigest = root.get("operationImpactDigest");
    const resourceImpactDigest = root.get("resourceImpactDigest");
    const referenceGenerationDigest = root.get("referenceGenerationDigest");
    const expiresAtMs = root.get("expiresAtMs");
    if (
      !sessionPurgePreviewDigestIsDigest(ownerNamespaceDigest) ||
      !sessionPurgePreviewDigestIsSessionId(sessionId) ||
      !sessionPurgePreviewDigestIsInt(sessionRevision, 1, 2147483647) ||
      !sessionPurgePreviewDigestIsInt(operationCount, 0, sessionPurgePreviewDigestMaxSafe) ||
      !sessionPurgePreviewDigestIsInt(resourceCount, 0, sessionPurgePreviewDigestMaxSafe) ||
      !sessionPurgePreviewDigestIsInt(encryptedContentCount, 0, sessionPurgePreviewDigestMaxSafe) ||
      typeof keyDestructionRequired !== "boolean" ||
      keyDestructionRequired !== encryptedContentCount > 0 ||
      !sessionPurgePreviewDigestIsDigest(operationImpactDigest) ||
      !sessionPurgePreviewDigestIsDigest(resourceImpactDigest) ||
      !sessionPurgePreviewDigestIsDigest(referenceGenerationDigest) ||
      !sessionPurgePreviewDigestIsInt(expiresAtMs, 0, sessionPurgePreviewDigestMaxSafe)
    ) {
      return sessionPurgePreviewDigestInvalid();
    }
    const state = classifySessionStateV1({ state: sessionState });
    if (state.status !== "ok") return sessionPurgePreviewDigestInvalid();
    const persist = classifySessionPersistenceV1({ persistence });
    if (persist.status !== "ok") return sessionPurgePreviewDigestInvalid();
    const preimage = [
      sessionPurgePreviewDigestTag,
      ownerNamespaceDigest,
      sessionId,
      sessionPurgePreviewDigestCanonicalInt(sessionRevision),
      state.value.state,
      persist.value.persistence,
      sessionPurgePreviewDigestCanonicalInt(operationCount),
      sessionPurgePreviewDigestCanonicalInt(resourceCount),
      sessionPurgePreviewDigestCanonicalInt(encryptedContentCount),
      keyDestructionRequired ? "1" : "0",
      operationImpactDigest,
      resourceImpactDigest,
      referenceGenerationDigest,
      sessionPurgePreviewDigestCanonicalInt(expiresAtMs),
    ].join("\0");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        impactDigest: sha256Digest(sessionPurgePreviewDigestTextEncoder.encode(preimage)),
      }),
    });
  } catch {
    return sessionPurgePreviewDigestInvalid();
  }
}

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

const sessionPurgePreviewExpiryCompileKeys = Object.freeze(["schemaVersion", "nowMs"] as const);
const sessionPurgePreviewExpiryClassifyKeys = Object.freeze(["schemaVersion", "nowMs", "expiresAtMs"] as const);
const sessionPurgePreviewExpiryForbidden = Object.freeze(["Date", "title", "cursor", "purge"] as const);
const sessionPurgePreviewExpiryMaxSafe = 9007199254740991;

function sessionPurgePreviewExpiryInvalid(): SessionPurgePreviewExpiryCompileResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionPurgePreviewExpiryClassifyError(
  code: "SESSION_INVALID" | "SESSION_PURGE_PREVIEW_STALE",
): SessionPurgePreviewExpiryClassifyResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionPurgePreviewExpiryIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionPurgePreviewExpiryReadClosed(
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
        (sessionPurgePreviewExpiryForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionPurgePreviewExpiryIsDataDescriptor(descriptor) ||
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

function sessionPurgePreviewExpiryIsTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= sessionPurgePreviewExpiryMaxSafe
  );
}

export function compileSessionPurgePreviewExpiryV1(
  input: unknown,
): SessionPurgePreviewExpiryCompileResultV1 {
  try {
    const root = sessionPurgePreviewExpiryReadClosed(input, sessionPurgePreviewExpiryCompileKeys);
    if (!root) return sessionPurgePreviewExpiryInvalid();
    if (root.get("schemaVersion") !== 1) return sessionPurgePreviewExpiryInvalid();
    const nowMs = root.get("nowMs");
    if (!sessionPurgePreviewExpiryIsTime(nowMs)) return sessionPurgePreviewExpiryInvalid();
    if (nowMs > sessionPurgePreviewExpiryMaxSafe - SESSION_PURGE_PREVIEW_TTL_MS) return sessionPurgePreviewExpiryInvalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        expiresAtMs: nowMs + SESSION_PURGE_PREVIEW_TTL_MS,
      }),
    });
  } catch {
    return sessionPurgePreviewExpiryInvalid();
  }
}

export function classifySessionPurgePreviewExpiryV1(
  input: unknown,
): SessionPurgePreviewExpiryClassifyResultV1 {
  try {
    const root = sessionPurgePreviewExpiryReadClosed(input, sessionPurgePreviewExpiryClassifyKeys);
    if (!root) return sessionPurgePreviewExpiryClassifyError("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionPurgePreviewExpiryClassifyError("SESSION_INVALID");
    const nowMs = root.get("nowMs");
    const expiresAtMs = root.get("expiresAtMs");
    if (!sessionPurgePreviewExpiryIsTime(nowMs) || !sessionPurgePreviewExpiryIsTime(expiresAtMs)) {
      return sessionPurgePreviewExpiryClassifyError("SESSION_INVALID");
    }
    if (nowMs >= expiresAtMs) {
      return sessionPurgePreviewExpiryClassifyError("SESSION_PURGE_PREVIEW_STALE");
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stale: false as const,
      }),
    });
  } catch {
    return sessionPurgePreviewExpiryClassifyError("SESSION_INVALID");
  }
}
