import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  EffectCapabilityV1,
  EffectClassV1,
  EffectImplementationKindV1,
} from "./effect.js";

export type IssueAuthorizationGrantIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectClass: EffectClassV1;
  readonly capability: EffectCapabilityV1;
  readonly implementationRef: ExactRef<EffectImplementationKindV1>;
  readonly inputHash: `sha256:${string}`;
  readonly permissionSnapshotHash: `sha256:${string}`;
  readonly pendingIssuanceRef: ExactRef<"pending">;
  readonly respondedPendingRevision: number;
  readonly expiresAt: string;
  readonly idempotencyKey: string;
}>;

export type InspectAuthorizationGrantInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"authorization-grant">;
}>;

export type RevokeAuthorizationGrantInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"authorization-grant">;
  readonly idempotencyKey: string;
}>;

export type AuthorizationGrantStatusV1 = "active" | "revoked";

export type AuthorizationGrantSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly grantVersion: "authorization-grant-v1";
  readonly ref: ExactRef<"authorization-grant">;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectClass: EffectClassV1;
  readonly capability: EffectCapabilityV1;
  readonly implementationRef: ExactRef<EffectImplementationKindV1>;
  readonly inputHash: `sha256:${string}`;
  readonly permissionSnapshotHash: `sha256:${string}`;
  readonly pendingIssuanceRef: ExactRef<"pending">;
  readonly respondedPendingRevision: number;
  readonly expiresAt: string;
  readonly channelProofDigest: `sha256:${string}`;
  readonly nonceConsumed: boolean;
  readonly status: AuthorizationGrantStatusV1;
}>;

export type IssueAuthorizationGrantIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: IssueAuthorizationGrantIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "GRANT_INPUT_INVALID" }>;

export type InspectAuthorizationGrantInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: InspectAuthorizationGrantInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "GRANT_INPUT_INVALID" }>;

export type RevokeAuthorizationGrantInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RevokeAuthorizationGrantInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "GRANT_INPUT_INVALID" }>;

const ISSUE_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationRef",
  "effectRef",
  "effectClass",
  "capability",
  "implementationRef",
  "inputHash",
  "permissionSnapshotHash",
  "pendingIssuanceRef",
  "respondedPendingRevision",
  "expiresAt",
  "idempotencyKey",
] as const);
const INSPECT_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REVOKE_KEYS = Object.freeze(["schemaVersion", "ref", "idempotencyKey"] as const);
const CAPABILITY_KEYS = Object.freeze(["kind", "operation"] as const);
const FORBIDDEN = Object.freeze([
  "digest",
  "callback",
  "receipt",
  "event",
  "owner",
  "app",
  "principal",
  "nonce",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "Date",
] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const);
const IMPLEMENTATION_KINDS = Object.freeze([
  "tool",
  "mcp-tool",
  "hook",
  "artifact-driver",
  "data-source-driver",
  "command",
  "script",
] as const);
const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const REVISION_MIN = 1;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalidIssue(): IssueAuthorizationGrantIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "GRANT_INPUT_INVALID" as const,
  });
}

function invalidInspect(): InspectAuthorizationGrantInputResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "GRANT_INPUT_INVALID" as const,
  });
}

function invalidRevoke(): RevokeAuthorizationGrantInputResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "GRANT_INPUT_INVALID" as const,
  });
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

function isHash(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && HASH_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= REVISION_MIN &&
    value <= REVISION_MAX
  );
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function isCanonicalUtc(value: unknown): value is string {
  if (typeof value !== "string" || !EXPIRES_AT_PATTERN.test(value)) return false;
  try {
    const parsed = new Date(value);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value;
  } catch {
    return false;
  }
}

function isEffectClass(value: unknown): value is EffectClassV1 {
  return typeof value === "string" && (EFFECT_CLASSES as readonly string[]).includes(value);
}

function isImplementationKind(value: unknown): value is EffectImplementationKindV1 {
  return typeof value === "string" && (IMPLEMENTATION_KINDS as readonly string[]).includes(value);
}

function readRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function copyCapability(input: unknown): EffectCapabilityV1 | undefined {
  const snapshot = readClosedOwn(input, CAPABILITY_KEYS);
  if (!snapshot || snapshot.size !== 2) return undefined;
  const kind = snapshot.get("kind");
  const operation = snapshot.get("operation");
  if (kind === "path") {
    if (
      operation !== "read" &&
      operation !== "list" &&
      operation !== "search" &&
      operation !== "create" &&
      operation !== "write" &&
      operation !== "delete"
    ) {
      return undefined;
    }
    return Object.freeze({ kind, operation });
  }
  if (kind === "process" && operation === "execute") {
    return Object.freeze({ kind, operation });
  }
  if (kind === "network" && operation === "connect") {
    return Object.freeze({ kind, operation });
  }
  if (kind === "tool" && operation === "invoke") {
    return Object.freeze({ kind, operation });
  }
  return undefined;
}

function copyImplementationRef(
  input: unknown,
): ExactRef<EffectImplementationKindV1> | undefined {
  const snapshot = readClosedOwn(input, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.size !== 3) return undefined;
  const kind = snapshot.get("kind");
  if (!isImplementationKind(kind)) return undefined;
  return readRef(
    Object.freeze({
      kind,
      id: snapshot.get("id"),
      revision: snapshot.get("revision"),
    }),
    kind,
  );
}

export function compileIssueAuthorizationGrantIntentV1(
  input: unknown,
): IssueAuthorizationGrantIntentResultV1 {
  const root = readClosedOwn(input, ISSUE_KEYS);
  if (!root || root.size !== ISSUE_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalidIssue();
  }
  const sessionRef = readRef(root.get("sessionRef"), "session");
  const operationRef = readRef(root.get("operationRef"), "operation");
  const effectRef = readRef(root.get("effectRef"), "effect");
  const effectClass = root.get("effectClass");
  const capability = copyCapability(root.get("capability"));
  const implementationRef = copyImplementationRef(root.get("implementationRef"));
  const inputHash = root.get("inputHash");
  const permissionSnapshotHash = root.get("permissionSnapshotHash");
  const pendingIssuanceRef = readRef(root.get("pendingIssuanceRef"), "pending");
  const respondedPendingRevision = root.get("respondedPendingRevision");
  const expiresAt = root.get("expiresAt");
  const idempotencyKey = root.get("idempotencyKey");
  if (
    !sessionRef ||
    !operationRef ||
    !effectRef ||
    !isEffectClass(effectClass) ||
    !capability ||
    !implementationRef ||
    !isHash(inputHash) ||
    !isHash(permissionSnapshotHash) ||
    !pendingIssuanceRef ||
    pendingIssuanceRef.revision !== 1 ||
    !isRevision(respondedPendingRevision) ||
    !isCanonicalUtc(expiresAt) ||
    !isIdempotencyKey(idempotencyKey)
  ) {
    return invalidIssue();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      sessionRef,
      operationRef,
      effectRef,
      effectClass,
      capability,
      implementationRef,
      inputHash,
      permissionSnapshotHash,
      pendingIssuanceRef,
      respondedPendingRevision,
      expiresAt,
      idempotencyKey,
    }),
  });
}

export function compileInspectAuthorizationGrantInputV1(
  input: unknown,
): InspectAuthorizationGrantInputResultV1 {
  const root = readClosedOwn(input, INSPECT_KEYS);
  if (!root || root.size !== 2 || root.get("schemaVersion") !== 1) return invalidInspect();
  const ref = readRef(root.get("ref"), "authorization-grant");
  if (!ref || ref.revision !== 1) return invalidInspect();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ schemaVersion: 1 as const, ref }),
  });
}

export function compileRevokeAuthorizationGrantInputV1(
  input: unknown,
): RevokeAuthorizationGrantInputResultV1 {
  const root = readClosedOwn(input, REVOKE_KEYS);
  if (!root || root.size !== 3 || root.get("schemaVersion") !== 1) return invalidRevoke();
  const ref = readRef(root.get("ref"), "authorization-grant");
  const idempotencyKey = root.get("idempotencyKey");
  if (!ref || ref.revision !== 1 || !isIdempotencyKey(idempotencyKey)) return invalidRevoke();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ schemaVersion: 1 as const, ref, idempotencyKey }),
  });
}
