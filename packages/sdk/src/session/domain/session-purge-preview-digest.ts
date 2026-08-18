import { sha256Digest } from "../../kernel/sha256.js";
import { classifySessionPersistenceV1 } from "./session-persistence.js";
import { classifySessionStateV1 } from "./session-state.js";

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

const ROOT_KEYS = Object.freeze([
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

const FORBIDDEN = Object.freeze([
  "title",
  "favorite",
  "tagsAny",
  "cursor",
  "purge",
  "Date",
] as const);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_SAFE = 9007199254740991;
const TAG = "prologue-session-purge-preview-v1";

function invalid(): SessionPurgePreviewDigestResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ID_PATTERN.test(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function isInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function canonicalInt(value: number): string {
  return value === 0 ? "0" : String(value);
}

export function compileSessionPurgePreviewDigestV1(
  input: unknown,
): SessionPurgePreviewDigestResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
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
      !isDigest(ownerNamespaceDigest) ||
      !isSessionId(sessionId) ||
      !isInt(sessionRevision, 1, 2147483647) ||
      !isInt(operationCount, 0, MAX_SAFE) ||
      !isInt(resourceCount, 0, MAX_SAFE) ||
      !isInt(encryptedContentCount, 0, MAX_SAFE) ||
      typeof keyDestructionRequired !== "boolean" ||
      keyDestructionRequired !== encryptedContentCount > 0 ||
      !isDigest(operationImpactDigest) ||
      !isDigest(resourceImpactDigest) ||
      !isDigest(referenceGenerationDigest) ||
      !isInt(expiresAtMs, 0, MAX_SAFE)
    ) {
      return invalid();
    }
    const state = classifySessionStateV1({ state: sessionState });
    if (state.status !== "ok") return invalid();
    const persist = classifySessionPersistenceV1({ persistence });
    if (persist.status !== "ok") return invalid();
    const preimage = [
      TAG,
      ownerNamespaceDigest,
      sessionId,
      canonicalInt(sessionRevision),
      state.value.state,
      persist.value.persistence,
      canonicalInt(operationCount),
      canonicalInt(resourceCount),
      canonicalInt(encryptedContentCount),
      keyDestructionRequired ? "1" : "0",
      operationImpactDigest,
      resourceImpactDigest,
      referenceGenerationDigest,
      canonicalInt(expiresAtMs),
    ].join("\0");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        impactDigest: sha256Digest(TEXT_ENCODER.encode(preimage)),
      }),
    });
  } catch {
    return invalid();
  }
}
