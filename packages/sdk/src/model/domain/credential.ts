import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { AdminDeleteReceipt } from "../../kernel/admin/mutation-service.js";
import type { AdminSnapshot } from "../../kernel/admin/snapshot.js";
import type { AdminError } from "../../kernel/admin/errors.js";

// ---------------------------------------------------------------------------
// Public / internal Credential types (CTR-ITEM-03-002)
// ---------------------------------------------------------------------------

export type CredentialState = "ready" | "reauth_required" | "unavailable" | "deleted";
export type CredentialLiveState = Exclude<CredentialState, "deleted">;

export type CredentialPhase =
  | "provisioning"
  | "ready"
  | "reauth_required"
  | "rotation_pending"
  | "cleanup_pending"
  | "deletion_pending";

export type CredentialSnapshot =
  | Readonly<{
    ref: ExactRef<"credential">;
    providerId: string;
    label: string;
    state: CredentialLiveState;
    createdAtMs: number;
    updatedAtMs: number;
  }>
  | Readonly<{
    /** The exact same-owner ref supplied to inspect/replay; not recovered metadata. */
    ref: ExactRef<"credential">;
    state: "deleted";
  }>;

export type CredentialLiveSnapshot = Extract<
  CredentialSnapshot,
  Readonly<{ state: CredentialLiveState }>
>;

export type CredentialMutationReceipt =
  | Readonly<{
    ref: ExactRef<"credential">;
    state: "ready";
    receiptDigest: `sha256:${string}`;
    keyDestroyed?: never;
    cleanup?: never;
  }>
  | Readonly<{
    ref: ExactRef<"credential">;
    state: "deleted";
    receiptDigest: `sha256:${string}`;
    keyDestroyed: true;
    cleanup: "complete";
  }>;

export type CredentialErrorCode =
  | "CREDENTIAL_INVALID"
  | "CREDENTIAL_NOT_FOUND"
  | "CREDENTIAL_UNAVAILABLE"
  | "CREDENTIAL_REVISION_CONFLICT"
  | "REAUTH_REQUIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";

export type ModelDomainErrorRetry = "never" | "same_operation" | "after_reauth";
export type ModelDomainErrorRecovery =
  | "fix_input"
  | "refresh_ref"
  | "reconcile"
  | "reauthenticate";

/** Shared Model-domain error shape; Credential codes use this factory only. */
export interface ModelDomainError extends Error {
  readonly name: "ModelDomainError";
  readonly code: string;
  readonly retry: ModelDomainErrorRetry;
  readonly recovery: ModelDomainErrorRecovery;
}

export interface CredentialDefinitionV1 {
  readonly schemaVersion: 1;
  readonly providerId: string;
  readonly label: string;
  readonly phase: CredentialPhase;
  readonly activeSecureContentRef?: ExactRef<"secure-content">;
  readonly pendingSecureContentRef?: ExactRef<"secure-content">;
  readonly retiringSecureContentRef?: ExactRef<"secure-content">;
  readonly hostReceiptDigest?: `sha256:${string}`;
  readonly lastSafeFailureRef?: string;
}

export type CredentialPatchV1 =
  | Readonly<{
    kind: "commit_provision";
    activeSecureContentRef: ExactRef<"secure-content">;
    hostReceiptDigest: `sha256:${string}`;
  }>
  | Readonly<{ kind: "record_provision_failure"; lastSafeFailureRef: string }>
  | Readonly<{
    kind: "begin_rotation";
    activeSecureContentRef: ExactRef<"secure-content">;
    /** Safe deterministic operation marker; never derived from plaintext. */
    lastSafeFailureRef: string;
  }>
  | Readonly<{
    kind: "commit_rotation";
    activeSecureContentRef: ExactRef<"secure-content">;
    retiringSecureContentRef: ExactRef<"secure-content">;
    hostReceiptDigest: `sha256:${string}`;
  }>
  | Readonly<{
    kind: "restore_rotation";
    activeSecureContentRef: ExactRef<"secure-content">;
    lastSafeFailureRef: string;
  }>
  | Readonly<{
    kind: "complete_cleanup";
    destroyedSecureContentRef: ExactRef<"secure-content">;
    hostReceiptDigest: `sha256:${string}`;
  }>
  | Readonly<{
    kind: "begin_delete";
    activeSecureContentRef: ExactRef<"secure-content">;
  }>
  | Readonly<{ kind: "require_reauth"; lastSafeFailureRef: string }>;

export interface CredentialRecordV1 extends CredentialDefinitionV1 {
  readonly ref: ExactRef<"credential">;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CredentialUseReceipt {
  readonly credentialRef: ExactRef<"credential">;
  readonly credentialUseTokenRef: string;
  readonly expiresAtMs: number;
  readonly receiptDigest: `sha256:${string}`;
}

export type CredentialFilterV1 =
  | Readonly<{ schemaVersion: 1; kind: "all" }>
  | Readonly<{ schemaVersion: 1; kind: "provider"; providerId: string }>
  | Readonly<{ schemaVersion: 1; kind: "phase"; phase: CredentialPhase }>;

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

const TEXT_ENCODER = new TextEncoder();
const PROVIDER_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const CREDENTIAL_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SAFE_FAILURE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const ROTATION_MARKER_PATTERN =
  /^credential-rotation:(ready|reauth_required):(active|failed):(sha256:[0-9a-f]{64})$/;
const LABEL_MAX_UTF8 = 256;
const PHASES = Object.freeze([
  "provisioning",
  "ready",
  "reauth_required",
  "rotation_pending",
  "cleanup_pending",
  "deletion_pending",
] as const);

const ERROR_POLICY = Object.freeze({
  CREDENTIAL_INVALID: Object.freeze({
    retry: "never" as const,
    recovery: "fix_input" as const,
  }),
  CREDENTIAL_NOT_FOUND: Object.freeze({
    retry: "never" as const,
    recovery: "refresh_ref" as const,
  }),
  CREDENTIAL_UNAVAILABLE: Object.freeze({
    retry: "same_operation" as const,
    recovery: "reconcile" as const,
  }),
  CREDENTIAL_REVISION_CONFLICT: Object.freeze({
    retry: "never" as const,
    recovery: "refresh_ref" as const,
  }),
  REAUTH_REQUIRED: Object.freeze({
    retry: "after_reauth" as const,
    recovery: "reauthenticate" as const,
  }),
  IDEMPOTENCY_CONFLICT: Object.freeze({
    retry: "never" as const,
    recovery: "fix_input" as const,
  }),
  RECONCILIATION_REQUIRED: Object.freeze({
    retry: "never" as const,
    recovery: "reconcile" as const,
  }),
} satisfies Readonly<Record<CredentialErrorCode, {
  readonly retry: ModelDomainErrorRetry;
  readonly recovery: ModelDomainErrorRecovery;
}>>);

const ERROR_CODES = Object.freeze(Object.keys(ERROR_POLICY) as CredentialErrorCode[]);

function utf8ByteLength(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isPlainObject(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.getPrototypeOf(input) === Object.prototype;
}

function readClosedKeys(
  input: unknown,
  expected: readonly string[],
): Map<string, unknown> | undefined {
  if (!isPlainObject(input)) return undefined;
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== expected.length) return undefined;
  const result = new Map<string, unknown>();
  for (const key of ownKeys) {
    if (typeof key !== "string") return undefined;
    if (!expected.includes(key)) return undefined;
    const desc = Object.getOwnPropertyDescriptor(input, key);
    if (
      !desc ||
      !("value" in desc) ||
      desc.enumerable !== true ||
      desc.get !== undefined ||
      desc.set !== undefined ||
      desc.value === undefined
    ) {
      return undefined;
    }
    result.set(key, desc.value);
  }
  for (const key of expected) {
    if (!result.has(key)) return undefined;
  }
  return result;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isPhase(value: unknown): value is CredentialPhase {
  return typeof value === "string" && (PHASES as readonly string[]).includes(value);
}

function isSafeIntegerRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

// ---------------------------------------------------------------------------
// Error factory (single Credential policy owner)
// ---------------------------------------------------------------------------

export function createCredentialDomainError(code: CredentialErrorCode): ModelDomainError {
  if (typeof code !== "string" || !(ERROR_CODES as readonly string[]).includes(code)) {
    // Defensive: never invent codes; surface as invalid.
    const fallback = "CREDENTIAL_INVALID" as const;
    return createCredentialDomainError(fallback);
  }
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as ModelDomainError;
  Object.defineProperties(error, {
    name: {
      configurable: false,
      enumerable: true,
      value: "ModelDomainError",
      writable: false,
    },
    message: {
      configurable: false,
      enumerable: false,
      value: code,
      writable: false,
    },
    stack: {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    },
    code: {
      configurable: false,
      enumerable: true,
      value: code,
      writable: false,
    },
    retry: {
      configurable: false,
      enumerable: true,
      value: policy.retry,
      writable: false,
    },
    recovery: {
      configurable: false,
      enumerable: true,
      value: policy.recovery,
      writable: false,
    },
  });
  return Object.freeze(error);
}

export function isCredentialDomainError(error: unknown): error is ModelDomainError & {
  readonly code: CredentialErrorCode;
} {
  if (typeof error !== "object" || error === null) return false;
  const code = Reflect.get(error, "code");
  const name = Reflect.get(error, "name");
  return name === "ModelDomainError" &&
    typeof code === "string" &&
    (ERROR_CODES as readonly string[]).includes(code);
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

export function validateProviderId(input: unknown): string {
  if (typeof input !== "string") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const bytes = utf8ByteLength(input);
  if (bytes < 1 || bytes > 128 || !PROVIDER_ID_PATTERN.test(input)) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return input;
}

export function validateCredentialId(input: unknown): string {
  if (typeof input !== "string") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const bytes = utf8ByteLength(input);
  if (bytes < 1 || bytes > 128 || !CREDENTIAL_ID_PATTERN.test(input)) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return input;
}

export function validateLabel(input: unknown): string {
  if (typeof input !== "string") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const bytes = utf8ByteLength(input);
  if (bytes < 1 || bytes > LABEL_MAX_UTF8) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  // Reject control characters.
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
  return input;
}

export function validateIdempotencyKey(input: unknown): string {
  if (typeof input !== "string") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const bytes = utf8ByteLength(input);
  if (bytes < 1 || bytes > 256 || !IDEMPOTENCY_KEY_PATTERN.test(input)) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return input;
}

export function validateRequestDigest(input: unknown): `sha256:${string}` {
  if (!isDigest(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  return input;
}

export type CredentialRotationMarker = Readonly<{
  previousPhase: "ready" | "reauth_required";
  outcome: "active" | "failed";
  stepKey: `sha256:${string}`;
}>;

export function createCredentialRotationMarker(input: Readonly<{
  previousPhase: "ready" | "reauth_required";
  outcome: "active" | "failed";
  stepKey: `sha256:${string}`;
}>): string {
  if (
    (input.previousPhase !== "ready" && input.previousPhase !== "reauth_required") ||
    (input.outcome !== "active" && input.outcome !== "failed") ||
    !isDigest(input.stepKey)
  ) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return `credential-rotation:${input.previousPhase}:${input.outcome}:${input.stepKey}`;
}

export function parseCredentialRotationMarker(input: unknown): CredentialRotationMarker {
  if (typeof input !== "string") {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  const match = ROTATION_MARKER_PATTERN.exec(input);
  if (!match) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const previousPhase = match[1];
  const outcome = match[2];
  const stepKey = match[3];
  if (
    (previousPhase !== "ready" && previousPhase !== "reauth_required") ||
    (outcome !== "active" && outcome !== "failed") ||
    !isDigest(stepKey)
  ) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return Object.freeze({ previousPhase, outcome, stepKey });
}

export function validateExactCredentialRef(input: unknown): ExactRef<"credential"> {
  if (!isPlainObject(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const values = readClosedKeys(input, ["kind", "id", "revision"]);
  if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
  if (values.get("kind") !== "credential") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const id = values.get("id");
  const revision = values.get("revision");
  if (typeof id !== "string" || !id.startsWith("credential:")) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  if (!isSafeIntegerRevision(revision)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const credentialId = id.slice("credential:".length);
  validateCredentialId(credentialId);
  return Object.freeze({
    kind: "credential" as const,
    id,
    revision,
  });
}

export function validateSecureContentRef(input: unknown): ExactRef<"secure-content"> {
  if (!isPlainObject(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const values = readClosedKeys(input, ["kind", "id", "revision"]);
  if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
  if (values.get("kind") !== "secure-content") throw createCredentialDomainError("CREDENTIAL_INVALID");
  const id = values.get("id");
  const revision = values.get("revision");
  if (typeof id !== "string" || utf8ByteLength(id) < 1 || utf8ByteLength(id) > 256) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  if (!isSafeIntegerRevision(revision)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  return Object.freeze({
    kind: "secure-content" as const,
    id,
    revision,
  });
}

export function credentialResourceId(credentialId: string): string {
  const id = validateCredentialId(credentialId);
  return `credential:${id}`;
}

// ---------------------------------------------------------------------------
// Canonical bytes (closed, deterministic; optional fields as fixed null slots)
// ---------------------------------------------------------------------------

function jsonString(value: string): string {
  return JSON.stringify(value);
}

function refJson(ref: ExactRef<string> | null): string {
  if (ref === null) return "null";
  return `{"kind":${jsonString(ref.kind)},"id":${jsonString(ref.id)},"revision":${ref.revision}}`;
}

function optionalRefJson(ref: ExactRef<string> | undefined): string {
  return ref === undefined ? "null" : refJson(ref);
}

function optionalStringJson(value: string | undefined): string {
  return value === undefined ? "null" : jsonString(value);
}

export function canonicalCredentialDefinitionBytes(
  definition: Readonly<CredentialDefinitionV1>,
): Uint8Array {
  const def = parseCredentialDefinition(definition);
  const json =
    `{"schemaVersion":1,` +
    `"providerId":${jsonString(def.providerId)},` +
    `"label":${jsonString(def.label)},` +
    `"phase":${jsonString(def.phase)},` +
    `"activeSecureContentRef":${optionalRefJson(def.activeSecureContentRef)},` +
    `"pendingSecureContentRef":${optionalRefJson(def.pendingSecureContentRef)},` +
    `"retiringSecureContentRef":${optionalRefJson(def.retiringSecureContentRef)},` +
    `"hostReceiptDigest":${optionalStringJson(def.hostReceiptDigest)},` +
    `"lastSafeFailureRef":${optionalStringJson(def.lastSafeFailureRef)}}`;
  return TEXT_ENCODER.encode(`prologue-credential-definition-v1\0${json}`);
}

export function canonicalCredentialPatchBytes(patch: Readonly<CredentialPatchV1>): Uint8Array {
  const p = parseCredentialPatch(patch);
  let body: string;
  switch (p.kind) {
    case "commit_provision":
      body =
        `{"kind":"commit_provision",` +
        `"activeSecureContentRef":${refJson(p.activeSecureContentRef)},` +
        `"hostReceiptDigest":${jsonString(p.hostReceiptDigest)}}`;
      break;
    case "record_provision_failure":
      body =
        `{"kind":"record_provision_failure",` +
        `"lastSafeFailureRef":${jsonString(p.lastSafeFailureRef)}}`;
      break;
    case "begin_rotation":
      body =
        `{"kind":"begin_rotation",` +
        `"activeSecureContentRef":${refJson(p.activeSecureContentRef)},` +
        `"lastSafeFailureRef":${jsonString(p.lastSafeFailureRef)}}`;
      break;
    case "commit_rotation":
      body =
        `{"kind":"commit_rotation",` +
        `"activeSecureContentRef":${refJson(p.activeSecureContentRef)},` +
        `"retiringSecureContentRef":${refJson(p.retiringSecureContentRef)},` +
        `"hostReceiptDigest":${jsonString(p.hostReceiptDigest)}}`;
      break;
    case "restore_rotation":
      body =
        `{"kind":"restore_rotation",` +
        `"activeSecureContentRef":${refJson(p.activeSecureContentRef)},` +
        `"lastSafeFailureRef":${jsonString(p.lastSafeFailureRef)}}`;
      break;
    case "complete_cleanup":
      body =
        `{"kind":"complete_cleanup",` +
        `"destroyedSecureContentRef":${refJson(p.destroyedSecureContentRef)},` +
        `"hostReceiptDigest":${jsonString(p.hostReceiptDigest)}}`;
      break;
    case "begin_delete":
      body =
        `{"kind":"begin_delete",` +
        `"activeSecureContentRef":${refJson(p.activeSecureContentRef)}}`;
      break;
    case "require_reauth":
      body =
        `{"kind":"require_reauth",` +
        `"lastSafeFailureRef":${jsonString(p.lastSafeFailureRef)}}`;
      break;
    default: {
      const _exhaustive: never = p;
      void _exhaustive;
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
  return TEXT_ENCODER.encode(`prologue-credential-patch-v1\0${body}`);
}

export function canonicalCredentialFilterBytes(filter: Readonly<CredentialFilterV1>): Uint8Array {
  const f = parseCredentialFilter(filter);
  let body: string;
  if (f.kind === "all") {
    body = `{"schemaVersion":1,"kind":"all","providerId":null,"phase":null}`;
  } else if (f.kind === "provider") {
    body =
      `{"schemaVersion":1,"kind":"provider",` +
      `"providerId":${jsonString(f.providerId)},"phase":null}`;
  } else {
    body =
      `{"schemaVersion":1,"kind":"phase",` +
      `"providerId":null,"phase":${jsonString(f.phase)}}`;
  }
  return TEXT_ENCODER.encode(`prologue-credential-filter-v1\0${body}`);
}

export function canonicalCredentialSummaryBytes(
  summary: Readonly<CredentialLiveSnapshot>,
): Uint8Array {
  const s = summary;
  if (s.state === undefined || !("providerId" in s)) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  const body =
    `{"ref":${refJson(s.ref)},` +
    `"providerId":${jsonString(s.providerId)},` +
    `"label":${jsonString(s.label)},` +
    `"state":${jsonString(s.state)},` +
    `"createdAtMs":${s.createdAtMs},` +
    `"updatedAtMs":${s.updatedAtMs}}`;
  return TEXT_ENCODER.encode(`prologue-credential-summary-v1\0${body}`);
}

export function patchTypedPayloadFingerprint(
  patch: Readonly<CredentialPatchV1>,
): `sha256:${string}` {
  return sha256Digest(canonicalCredentialPatchBytes(patch));
}

export function changedFieldsDigestForCreate(): `sha256:${string}` {
  return sha256Digest(TEXT_ENCODER.encode(
    `prologue-credential-changed-fields-v1\0${JSON.stringify([
      "providerId",
      "label",
      "phase",
    ])}`,
  ));
}

export function changedFieldsDigestForPatch(
  patch: Readonly<CredentialPatchV1>,
): `sha256:${string}` {
  const names = patchChangedFieldNames(patch);
  return sha256Digest(TEXT_ENCODER.encode(
    `prologue-credential-changed-fields-v1\0${JSON.stringify(names)}`,
  ));
}

function patchChangedFieldNames(patch: Readonly<CredentialPatchV1>): readonly string[] {
  switch (patch.kind) {
    case "commit_provision":
      return Object.freeze(["phase", "activeSecureContentRef", "hostReceiptDigest"]);
    case "record_provision_failure":
      return Object.freeze(["lastSafeFailureRef"]);
    case "begin_rotation":
      return Object.freeze(["phase", "activeSecureContentRef", "lastSafeFailureRef"]);
    case "commit_rotation":
      return Object.freeze([
        "phase",
        "activeSecureContentRef",
        "retiringSecureContentRef",
        "hostReceiptDigest",
      ]);
    case "restore_rotation":
      return Object.freeze(["phase", "activeSecureContentRef", "lastSafeFailureRef"]);
    case "complete_cleanup":
      return Object.freeze(["phase", "retiringSecureContentRef", "hostReceiptDigest"]);
    case "begin_delete":
      return Object.freeze(["phase", "activeSecureContentRef"]);
    case "require_reauth":
      return Object.freeze(["phase", "lastSafeFailureRef"]);
    default: {
      const _exhaustive: never = patch;
      void _exhaustive;
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
}

// ---------------------------------------------------------------------------
// Parse / freeze definition & patch
// ---------------------------------------------------------------------------

function copySecureRef(
  input: unknown,
  required: boolean,
): ExactRef<"secure-content"> | undefined {
  if (input === undefined || input === null) {
    if (required) throw createCredentialDomainError("CREDENTIAL_INVALID");
    return undefined;
  }
  return validateSecureContentRef(input);
}

export function parseCredentialDefinition(input: unknown): CredentialDefinitionV1 {
  if (!isPlainObject(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const required = ["schemaVersion", "providerId", "label", "phase"] as const;
  for (const key of required) {
    if (!(key in input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  // Reject unknown keys beyond the closed set.
  const allowed = new Set([
    "schemaVersion",
    "providerId",
    "label",
    "phase",
    "activeSecureContentRef",
    "pendingSecureContentRef",
    "retiringSecureContentRef",
    "hostReceiptDigest",
    "lastSafeFailureRef",
  ]);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !allowed.has(key)) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const desc = Object.getOwnPropertyDescriptor(input, key);
    if (
      !desc ||
      !("value" in desc) ||
      desc.enumerable !== true ||
      desc.value === undefined
    ) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
  if (input.schemaVersion !== 1) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const providerId = validateProviderId(input.providerId);
  const label = validateLabel(input.label);
  if (!isPhase(input.phase)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  const phase = input.phase;
  const activeSecureContentRef = "activeSecureContentRef" in input
    ? copySecureRef(input.activeSecureContentRef, false)
    : undefined;
  const pendingSecureContentRef = "pendingSecureContentRef" in input
    ? copySecureRef(input.pendingSecureContentRef, false)
    : undefined;
  const retiringSecureContentRef = "retiringSecureContentRef" in input
    ? copySecureRef(input.retiringSecureContentRef, false)
    : undefined;
  let hostReceiptDigest: `sha256:${string}` | undefined;
  if ("hostReceiptDigest" in input) {
    if (!isDigest(input.hostReceiptDigest)) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    hostReceiptDigest = input.hostReceiptDigest;
  }
  let lastSafeFailureRef: string | undefined;
  if ("lastSafeFailureRef" in input) {
    if (
      typeof input.lastSafeFailureRef !== "string" ||
      !SAFE_FAILURE_REF_PATTERN.test(input.lastSafeFailureRef)
    ) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    lastSafeFailureRef = input.lastSafeFailureRef;
  }
  const result: {
    schemaVersion: 1;
    providerId: string;
    label: string;
    phase: CredentialPhase;
    activeSecureContentRef?: ExactRef<"secure-content">;
    pendingSecureContentRef?: ExactRef<"secure-content">;
    retiringSecureContentRef?: ExactRef<"secure-content">;
    hostReceiptDigest?: `sha256:${string}`;
    lastSafeFailureRef?: string;
  } = {
    schemaVersion: 1,
    providerId,
    label,
    phase,
  };
  if (activeSecureContentRef !== undefined) result.activeSecureContentRef = activeSecureContentRef;
  if (pendingSecureContentRef !== undefined) result.pendingSecureContentRef = pendingSecureContentRef;
  if (retiringSecureContentRef !== undefined) {
    result.retiringSecureContentRef = retiringSecureContentRef;
  }
  if (hostReceiptDigest !== undefined) result.hostReceiptDigest = hostReceiptDigest;
  if (lastSafeFailureRef !== undefined) result.lastSafeFailureRef = lastSafeFailureRef;
  return Object.freeze(result);
}

export function parseCredentialPatch(input: unknown): CredentialPatchV1 {
  if (!isPlainObject(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  if (!("kind" in input) || typeof input.kind !== "string") {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  switch (input.kind) {
    case "commit_provision": {
      const values = readClosedKeys(input, [
        "kind",
        "activeSecureContentRef",
        "hostReceiptDigest",
      ]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const activeSecureContentRef = validateSecureContentRef(values.get("activeSecureContentRef"));
      const hostReceiptDigest = values.get("hostReceiptDigest");
      if (!isDigest(hostReceiptDigest)) throw createCredentialDomainError("CREDENTIAL_INVALID");
      return Object.freeze({
        kind: "commit_provision" as const,
        activeSecureContentRef,
        hostReceiptDigest,
      });
    }
    case "record_provision_failure": {
      const values = readClosedKeys(input, ["kind", "lastSafeFailureRef"]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const lastSafeFailureRef = values.get("lastSafeFailureRef");
      if (
        typeof lastSafeFailureRef !== "string" ||
        !SAFE_FAILURE_REF_PATTERN.test(lastSafeFailureRef)
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        kind: "record_provision_failure" as const,
        lastSafeFailureRef,
      });
    }
    case "begin_rotation": {
      const values = readClosedKeys(input, [
        "kind",
        "activeSecureContentRef",
        "lastSafeFailureRef",
      ]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const lastSafeFailureRef = values.get("lastSafeFailureRef");
      if (
        typeof lastSafeFailureRef !== "string" ||
        !SAFE_FAILURE_REF_PATTERN.test(lastSafeFailureRef) ||
        !ROTATION_MARKER_PATTERN.test(lastSafeFailureRef)
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        kind: "begin_rotation" as const,
        activeSecureContentRef: validateSecureContentRef(values.get("activeSecureContentRef")),
        lastSafeFailureRef,
      });
    }
    case "commit_rotation": {
      const values = readClosedKeys(input, [
        "kind",
        "activeSecureContentRef",
        "retiringSecureContentRef",
        "hostReceiptDigest",
      ]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const hostReceiptDigest = values.get("hostReceiptDigest");
      if (!isDigest(hostReceiptDigest)) throw createCredentialDomainError("CREDENTIAL_INVALID");
      return Object.freeze({
        kind: "commit_rotation" as const,
        activeSecureContentRef: validateSecureContentRef(values.get("activeSecureContentRef")),
        retiringSecureContentRef: validateSecureContentRef(
          values.get("retiringSecureContentRef"),
        ),
        hostReceiptDigest,
      });
    }
    case "restore_rotation": {
      const values = readClosedKeys(input, [
        "kind",
        "activeSecureContentRef",
        "lastSafeFailureRef",
      ]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const lastSafeFailureRef = values.get("lastSafeFailureRef");
      if (
        typeof lastSafeFailureRef !== "string" ||
        !SAFE_FAILURE_REF_PATTERN.test(lastSafeFailureRef)
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        kind: "restore_rotation" as const,
        activeSecureContentRef: validateSecureContentRef(values.get("activeSecureContentRef")),
        lastSafeFailureRef,
      });
    }
    case "complete_cleanup": {
      const values = readClosedKeys(input, [
        "kind",
        "destroyedSecureContentRef",
        "hostReceiptDigest",
      ]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const hostReceiptDigest = values.get("hostReceiptDigest");
      if (!isDigest(hostReceiptDigest)) throw createCredentialDomainError("CREDENTIAL_INVALID");
      return Object.freeze({
        kind: "complete_cleanup" as const,
        destroyedSecureContentRef: validateSecureContentRef(
          values.get("destroyedSecureContentRef"),
        ),
        hostReceiptDigest,
      });
    }
    case "begin_delete": {
      const values = readClosedKeys(input, ["kind", "activeSecureContentRef"]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      return Object.freeze({
        kind: "begin_delete" as const,
        activeSecureContentRef: validateSecureContentRef(values.get("activeSecureContentRef")),
      });
    }
    case "require_reauth": {
      const values = readClosedKeys(input, ["kind", "lastSafeFailureRef"]);
      if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
      const lastSafeFailureRef = values.get("lastSafeFailureRef");
      if (
        typeof lastSafeFailureRef !== "string" ||
        !SAFE_FAILURE_REF_PATTERN.test(lastSafeFailureRef)
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        kind: "require_reauth" as const,
        lastSafeFailureRef,
      });
    }
    default:
      throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
}

export function parseCredentialFilter(input: unknown): CredentialFilterV1 {
  if (!isPlainObject(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  if (input.schemaVersion !== 1) throw createCredentialDomainError("CREDENTIAL_INVALID");
  if (input.kind === "all") {
    const values = readClosedKeys(input, ["schemaVersion", "kind"]);
    if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
    return Object.freeze({ schemaVersion: 1 as const, kind: "all" as const });
  }
  if (input.kind === "provider") {
    const values = readClosedKeys(input, ["schemaVersion", "kind", "providerId"]);
    if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "provider" as const,
      providerId: validateProviderId(values.get("providerId")),
    });
  }
  if (input.kind === "phase") {
    const values = readClosedKeys(input, ["schemaVersion", "kind", "phase"]);
    if (!values) throw createCredentialDomainError("CREDENTIAL_INVALID");
    if (!isPhase(values.get("phase"))) throw createCredentialDomainError("CREDENTIAL_INVALID");
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "phase" as const,
      phase: values.get("phase") as CredentialPhase,
    });
  }
  throw createCredentialDomainError("CREDENTIAL_INVALID");
}

// ---------------------------------------------------------------------------
// Reducer (pure; full next definition)
// ---------------------------------------------------------------------------

export function reduceCredentialDefinition(
  current: Readonly<CredentialDefinitionV1>,
  patch: Readonly<CredentialPatchV1>,
): CredentialDefinitionV1 {
  const cur = parseCredentialDefinition(current);
  const p = parseCredentialPatch(patch);

  switch (p.kind) {
    case "commit_provision": {
      if (cur.phase !== "provisioning") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "ready" as const,
        activeSecureContentRef: p.activeSecureContentRef,
        hostReceiptDigest: p.hostReceiptDigest,
      });
    }
    case "record_provision_failure": {
      if (cur.phase !== "provisioning") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "provisioning" as const,
        lastSafeFailureRef: p.lastSafeFailureRef,
      });
    }
    case "begin_rotation": {
      if (cur.phase !== "ready" && cur.phase !== "reauth_required") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (
        !cur.activeSecureContentRef ||
        cur.activeSecureContentRef.kind !== p.activeSecureContentRef.kind ||
        cur.activeSecureContentRef.id !== p.activeSecureContentRef.id ||
        cur.activeSecureContentRef.revision !== p.activeSecureContentRef.revision
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      const marker = parseCredentialRotationMarker(p.lastSafeFailureRef);
      if (marker.outcome !== "active" || marker.previousPhase !== cur.phase) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "rotation_pending" as const,
        activeSecureContentRef: p.activeSecureContentRef,
        lastSafeFailureRef: p.lastSafeFailureRef,
      });
    }
    case "commit_rotation": {
      if (cur.phase !== "rotation_pending") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (
        !cur.activeSecureContentRef ||
        cur.activeSecureContentRef.id !== p.retiringSecureContentRef.id ||
        cur.activeSecureContentRef.revision !== p.retiringSecureContentRef.revision
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "cleanup_pending" as const,
        activeSecureContentRef: p.activeSecureContentRef,
        retiringSecureContentRef: p.retiringSecureContentRef,
        hostReceiptDigest: p.hostReceiptDigest,
        ...(cur.lastSafeFailureRef === undefined
          ? {}
          : { lastSafeFailureRef: cur.lastSafeFailureRef }),
      });
    }
    case "restore_rotation": {
      if (cur.phase !== "rotation_pending") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (cur.lastSafeFailureRef === undefined) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      const activeMarker = parseCredentialRotationMarker(cur.lastSafeFailureRef);
      const failedMarker = parseCredentialRotationMarker(p.lastSafeFailureRef);
      if (
        activeMarker.outcome !== "active" ||
        failedMarker.outcome !== "failed" ||
        activeMarker.previousPhase !== failedMarker.previousPhase ||
        activeMarker.stepKey !== failedMarker.stepKey
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: activeMarker.previousPhase,
        activeSecureContentRef: p.activeSecureContentRef,
        lastSafeFailureRef: p.lastSafeFailureRef,
      });
    }
    case "complete_cleanup": {
      if (cur.phase !== "cleanup_pending") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (
        !cur.retiringSecureContentRef ||
        cur.retiringSecureContentRef.id !== p.destroyedSecureContentRef.id ||
        cur.retiringSecureContentRef.revision !== p.destroyedSecureContentRef.revision
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (!cur.activeSecureContentRef || cur.hostReceiptDigest === undefined) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "ready" as const,
        activeSecureContentRef: cur.activeSecureContentRef,
        hostReceiptDigest: cur.hostReceiptDigest,
        ...(cur.lastSafeFailureRef === undefined
          ? {}
          : { lastSafeFailureRef: cur.lastSafeFailureRef }),
      });
    }
    case "begin_delete": {
      if (
        cur.phase !== "ready" &&
        cur.phase !== "reauth_required" &&
        cur.phase !== "cleanup_pending"
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (
        !cur.activeSecureContentRef ||
        cur.activeSecureContentRef.id !== p.activeSecureContentRef.id ||
        cur.activeSecureContentRef.revision !== p.activeSecureContentRef.revision
      ) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      const next: {
        schemaVersion: 1;
        providerId: string;
        label: string;
        phase: "deletion_pending";
        activeSecureContentRef: ExactRef<"secure-content">;
        retiringSecureContentRef?: ExactRef<"secure-content">;
      } = {
        schemaVersion: 1,
        providerId: cur.providerId,
        label: cur.label,
        phase: "deletion_pending",
        activeSecureContentRef: p.activeSecureContentRef,
      };
      if (cur.retiringSecureContentRef !== undefined) {
        next.retiringSecureContentRef = cur.retiringSecureContentRef;
      }
      return Object.freeze(next);
    }
    case "require_reauth": {
      if (cur.phase !== "ready" && cur.phase !== "cleanup_pending") {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      if (!cur.activeSecureContentRef) {
        throw createCredentialDomainError("CREDENTIAL_INVALID");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        providerId: cur.providerId,
        label: cur.label,
        phase: "reauth_required" as const,
        activeSecureContentRef: cur.activeSecureContentRef,
        lastSafeFailureRef: p.lastSafeFailureRef,
      });
    }
    default: {
      const _exhaustive: never = p;
      void _exhaustive;
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
}

// ---------------------------------------------------------------------------
// Phase → public state / Admin generic state
// ---------------------------------------------------------------------------

export function projectPublicState(phase: CredentialPhase): CredentialLiveState {
  switch (phase) {
    case "ready":
    case "cleanup_pending":
      return "ready";
    case "reauth_required":
      return "reauth_required";
    case "provisioning":
    case "rotation_pending":
    case "deletion_pending":
      return "unavailable";
    default: {
      const _exhaustive: never = phase;
      void _exhaustive;
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  }
}

/**
 * Registration-fixed closed projection for ITEM-06 generic Admin state.
 * Exhaustive: ready|cleanup_pending → active; remaining four phases → disabled.
 */
export function projectAdminResourceState(
  definition: Readonly<CredentialDefinitionV1>,
): "active" | "disabled" {
  const phase = parseCredentialDefinition(definition).phase;
  switch (phase) {
    case "ready":
    case "cleanup_pending":
      return "active";
    case "provisioning":
    case "reauth_required":
    case "rotation_pending":
    case "deletion_pending":
      return "disabled";
    default: {
      const _exhaustive: never = phase;
      void _exhaustive;
      throw new Error("CONTRACT_MISMATCH");
    }
  }
}

export function projectLiveSnapshot(
  snapshot: Readonly<AdminSnapshot<"credential", CredentialDefinitionV1>>,
): CredentialLiveSnapshot {
  const def = parseCredentialDefinition(snapshot.value);
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    providerId: def.providerId,
    label: def.label,
    state: projectPublicState(def.phase),
    createdAtMs: snapshot.createdAtMs,
    updatedAtMs: snapshot.updatedAtMs,
  });
}

export function projectDeletedSnapshot(
  ref: ExactRef<"credential">,
): Extract<CredentialSnapshot, Readonly<{ state: "deleted" }>> {
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: ref.id,
      revision: ref.revision,
    }),
    state: "deleted" as const,
  });
}

export function projectReadyMutationReceipt(
  ref: ExactRef<"credential">,
  receiptDigest: `sha256:${string}`,
): Extract<CredentialMutationReceipt, Readonly<{ state: "ready" }>> {
  if (!isDigest(receiptDigest)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: ref.id,
      revision: ref.revision,
    }),
    state: "ready" as const,
    receiptDigest,
  });
}

export function projectDeletedMutationReceipt(
  deleteReceipt: Readonly<AdminDeleteReceipt<"credential">>,
): Extract<CredentialMutationReceipt, Readonly<{ state: "deleted" }>> {
  const receiptDigest = computeDeleteReceiptDigest(deleteReceipt);
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: deleteReceipt.tombstoneRef.id,
      revision: deleteReceipt.tombstoneRef.revision,
    }),
    state: "deleted" as const,
    receiptDigest,
    keyDestroyed: true as const,
    cleanup: "complete" as const,
  });
}

export function computeDeleteReceiptDigest(
  deleteReceipt: Readonly<AdminDeleteReceipt<"credential">>,
): `sha256:${string}` {
  const previousRef = deleteReceipt.previousRef;
  const tombstoneRef = deleteReceipt.tombstoneRef;
  const mutationReceiptRef = deleteReceipt.mutationReceiptRef;
  const body =
    `{"previousRef":${refJson(previousRef)},` +
    `"tombstoneRef":${refJson(tombstoneRef)},` +
    `"policy":${jsonString(deleteReceipt.policy)},` +
    `"referenceCountAtCommit":${deleteReceipt.referenceCountAtCommit},` +
    `"commandFingerprint":${jsonString(deleteReceipt.commandFingerprint)},` +
    `"mutationReceiptRef":${refJson(mutationReceiptRef)},` +
    `"keyDestroyed":true,` +
    `"cleanup":"complete"}`;
  return sha256Digest(
    TEXT_ENCODER.encode(`prologue-credential-delete-receipt-v1\0${body}`),
  );
}

// ---------------------------------------------------------------------------
// Step-key derivation (caller key + resource identity + closed step tag)
// ---------------------------------------------------------------------------

export type CredentialStepTag =
  | "create-begin"
  | "create-host-write"
  | "create-finalize"
  | "create-record-failure"
  | "replace-begin"
  | "replace-host-write"
  | "replace-switch"
  | "replace-restore"
  | "replace-cleanup-destroy"
  | "replace-cleanup-finalize"
  | "delete-begin"
  | "delete-host-destroy"
  | "delete-finalize";

export function deriveCredentialStepKey(
  callerIdempotencyKey: string,
  resourceId: string,
  step: CredentialStepTag,
): `sha256:${string}` {
  const key = validateIdempotencyKey(callerIdempotencyKey);
  if (typeof resourceId !== "string" || !resourceId.startsWith("credential:")) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  // Digest form is a valid Admin idempotency key (sha256:<64 hex>).
  return sha256Digest(
    TEXT_ENCODER.encode(
      `prologue-credential-step-key-v1\0${key}\0${resourceId}\0${step}`,
    ),
  );
}

// ---------------------------------------------------------------------------
// Admin error → Credential error mapping
// ---------------------------------------------------------------------------

export function mapAdminErrorToCredential(error: unknown): ModelDomainError {
  if (isCredentialDomainError(error)) {
    return createCredentialDomainError(error.code);
  }
  if (typeof error === "object" && error !== null) {
    const code = Reflect.get(error, "code");
    if (typeof code === "string") {
      switch (code) {
        case "ADMIN_INPUT_INVALID":
        case "QUERY_INVALID":
        case "RESOURCE_ALREADY_EXISTS":
        case "DELETE_NOT_ALLOWED":
          return createCredentialDomainError("CREDENTIAL_INVALID");
        case "RESOURCE_NOT_FOUND":
          return createCredentialDomainError("CREDENTIAL_NOT_FOUND");
        case "RESOURCE_TOMBSTONED":
          // Caller decides live inspect projection vs not-found; default not-found.
          return createCredentialDomainError("CREDENTIAL_NOT_FOUND");
        case "REVISION_CONFLICT":
        case "REF_STALE":
        case "FINGERPRINT_MISMATCH":
          return createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        case "IDEMPOTENCY_CONFLICT":
          return createCredentialDomainError("IDEMPOTENCY_CONFLICT");
        case "RESOURCE_DISABLED":
        case "RESOURCE_IN_USE":
          return createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
        case "CONTRACT_MISMATCH":
        case "STORAGE_CORRUPT":
        case "STORAGE_UNAVAILABLE":
        case "HOST_TRANSPORT_UNAVAILABLE":
        case "HOST_RESPONSE_INVALID":
        case "CLOCK_UNSAFE":
          return createCredentialDomainError("RECONCILIATION_REQUIRED");
        default:
          break;
      }
    }
  }
  return createCredentialDomainError("RECONCILIATION_REQUIRED");
}

export function isAdminTombstonedError(error: unknown): error is AdminError {
  return typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === "RESOURCE_TOMBSTONED";
}

export function canAuthorizePhase(phase: CredentialPhase): boolean {
  return phase === "ready" || phase === "cleanup_pending";
}

export function createProvisioningDefinition(
  providerId: string,
  label: string,
): CredentialDefinitionV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    providerId: validateProviderId(providerId),
    label: validateLabel(label),
    phase: "provisioning" as const,
  });
}
