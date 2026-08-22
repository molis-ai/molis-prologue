import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import {
  computeEffectCanonicalInputHashV1,
  computeEffectIdentityFingerprintV1,
  computeEffectRequestFingerprintV1,
  type EffectIdentityFingerprintValueV1,
  type EffectRequestFingerprintValueV1,
} from "../../kernel/effect-identity.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../kernel/identity.js";

export type EffectIdentityBindingErrorCodeV1 =
  | "RUNTIME_OPTIONS_INVALID"
  | "EFFECT_INVALID"
  | "EFFECT_PERMISSION_SNAPSHOT_STALE"
  | "EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE";

export type BindVerifiedEffectIdentityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: Readonly<{
        readonly compute: (input: unknown) => Promise<ComputeVerifiedEffectIdentityResultV1>;
      }>;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "RUNTIME_OPTIONS_INVALID" }>;

export type ComputeVerifiedEffectIdentityResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: Readonly<{
        readonly schemaVersion: 1;
        readonly identity: EffectIdentityFingerprintValueV1;
        readonly request: EffectRequestFingerprintValueV1;
      }>;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code:
        | "EFFECT_INVALID"
        | "EFFECT_PERMISSION_SNAPSHOT_STALE"
        | "EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE";
    }>;

const FACTORY_KEYS = Object.freeze(["schemaVersion", "revalidate"] as const);
const COMPUTE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "sessionRef",
  "operationRef",
  "capability",
  "implementationRef",
  "canonicalInput",
  "contextRef",
  "permissionSnapshotRef",
  "effectRef",
  "effectClass",
  "expiresAt",
] as const);
const COMPUTE_FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "publication",
  "candidateRef",
  "contentHash",
  "policyReceiptRef",
  "inputHash",
  "ownerNamespaceDigest",
  "identityFingerprint",
  "requestFingerprint",
  "policyRequestFingerprint",
  "verified",
  "value",
  "current",
  "issue",
  "execute",
  "path",
  "origin",
  "fetch",
  "Date",
] as const);
const HAND_KEYS = Object.freeze(["schemaVersion", "snapshotVersion", "ref", "hash"] as const);
const HAND_FORBIDDEN = Object.freeze([
  "value",
  "candidateRef",
  "contentHash",
  "publication",
  "contextRef",
  "current",
  "verified",
  "owner",
  "execute",
  "path",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const CAPABILITY_KEYS = Object.freeze(["kind", "operation"] as const);
const IMPLEMENTATION_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const IMPLEMENTATION_KINDS = Object.freeze([
  "tool",
  "mcp-tool",
  "hook",
  "artifact-driver",
  "data-source-driver",
  "command",
  "script",
] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const);
const STALE_CODES = Object.freeze([
  "PERMISSION_SNAPSHOT_SOURCE_STALE",
  "PERMISSION_SNAPSHOT_NOT_FOUND",
] as const);
const INVALID_CODES = Object.freeze([
  "PERMISSION_SNAPSHOT_INPUT_INVALID",
  "PERMISSION_SNAPSHOT_NOT_SUBSET",
] as const);
const UNAVAILABLE_CODES = Object.freeze([
  "PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE",
  "PERMISSION_SNAPSHOT_INTEGRITY_INVALID",
  "PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SNAPSHOT_VERSION = "permission-snapshot-v1";
const CONTEXT_KIND = "agent-run";
const SNAPSHOT_KIND = "permission-snapshot";

type ClosedMap = ReadonlyMap<string, unknown>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = [],
): ClosedMap | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (forbidden as readonly string[]).includes(key)) {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function bindFail(): BindVerifiedEffectIdentityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function computeFail(
  code:
    | "EFFECT_INVALID"
    | "EFFECT_PERMISSION_SNAPSHOT_STALE"
    | "EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE",
): ComputeVerifiedEffectIdentityResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && Object.is(left.revision, right.revision);
}

function readExact<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function readOwner(input: unknown): OwnerScope | undefined {
  const values = readClosed(input, OWNER_KEYS);
  if (!values || values.size !== 2) return undefined;
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return undefined;
  }
  return owner;
}

function readCapability(
  input: unknown,
): Readonly<{ readonly kind: string; readonly operation: string }> | undefined {
  const values = readClosed(input, CAPABILITY_KEYS);
  if (!values || values.size !== 2) return undefined;
  const kind = values.get("kind");
  const operation = values.get("operation");
  if (kind === "path") {
    if (
      operation === "read" ||
      operation === "list" ||
      operation === "search" ||
      operation === "create" ||
      operation === "write" ||
      operation === "delete"
    ) {
      return Object.freeze({ kind, operation });
    }
    return undefined;
  }
  if (kind === "process" && operation === "execute") return Object.freeze({ kind, operation });
  if (kind === "network" && operation === "connect") return Object.freeze({ kind, operation });
  if (kind === "tool" && operation === "invoke") return Object.freeze({ kind, operation });
  return undefined;
}

function readImplementationRef(input: unknown): ExactRef<string> | undefined {
  const values = readClosed(input, IMPLEMENTATION_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  if (typeof kind !== "string" || !(IMPLEMENTATION_KINDS as readonly string[]).includes(kind)) {
    return undefined;
  }
  return readExact(input, kind);
}

function captureRevalidate(
  input: unknown,
): ((payload: unknown) => unknown) | undefined {
  const root = readClosed(input, FACTORY_KEYS);
  if (!root || root.size !== 2 || !Object.is(root.get("schemaVersion"), 1)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(input, "revalidate");
  if (
    descriptor === undefined ||
    !isDataDescriptor(descriptor) ||
    descriptor.enumerable !== true ||
    typeof descriptor.value !== "function"
  ) {
    return undefined;
  }
  return Function.prototype.bind.call(descriptor.value, input) as (payload: unknown) => unknown;
}

function ownCode(error: unknown): string | null {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return null;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "string"
    ) {
      return null;
    }
    return descriptor.value;
  } catch {
    return null;
  }
}

function mapRevalidateThrow(error: unknown): ComputeVerifiedEffectIdentityResultV1 {
  const code = ownCode(error);
  if (code !== null && (STALE_CODES as readonly string[]).includes(code)) {
    return computeFail("EFFECT_PERMISSION_SNAPSHOT_STALE");
  }
  if (code !== null && (INVALID_CODES as readonly string[]).includes(code)) {
    return computeFail("EFFECT_INVALID");
  }
  if (code !== null && (UNAVAILABLE_CODES as readonly string[]).includes(code)) {
    return computeFail("EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE");
  }
  return computeFail("EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE");
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  try {
    return typeof Reflect.get(value, "then") === "function";
  } catch {
    return false;
  }
}

function readHand(
  input: unknown,
): Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: `sha256:${string}`;
}> | undefined {
  const root = readClosed(input, HAND_KEYS, HAND_FORBIDDEN);
  if (!root || root.size !== 4 || !Object.is(root.get("schemaVersion"), 1)) return undefined;
  if (root.get("snapshotVersion") !== SNAPSHOT_VERSION) return undefined;
  const ref = readExact(root.get("ref"), SNAPSHOT_KIND);
  const hash = root.get("hash");
  if (!ref || !Object.is(ref.revision, 1) || !isDigest(hash) || hash !== ref.id) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: SNAPSHOT_VERSION,
    ref,
    hash,
  });
}

export function bindVerifiedEffectIdentityV1(
  input: unknown,
): BindVerifiedEffectIdentityResultV1 {
  const revalidate = captureRevalidate(input);
  if (!revalidate) return bindFail();

  const compute = async (raw: unknown): Promise<ComputeVerifiedEffectIdentityResultV1> => {
    const root = readClosed(raw, COMPUTE_KEYS, COMPUTE_FORBIDDEN);
    if (!root || !Object.is(root.get("schemaVersion"), 1)) return computeFail("EFFECT_INVALID");
    if (root.size !== 11 && root.size !== 12) return computeFail("EFFECT_INVALID");
    if (root.size === 12 && !root.has("expiresAt")) return computeFail("EFFECT_INVALID");
    if (root.size === 11 && root.has("expiresAt")) return computeFail("EFFECT_INVALID");
    const owner = readOwner(root.get("owner"));
    const sessionRef = readExact(root.get("sessionRef"), "session");
    const operationRef = readExact(root.get("operationRef"), "operation");
    const capability = readCapability(root.get("capability"));
    const implementationRef = readImplementationRef(root.get("implementationRef"));
    const contextRef = readExact(root.get("contextRef"), CONTEXT_KIND);
    const permissionSnapshotRef = readExact(root.get("permissionSnapshotRef"), SNAPSHOT_KIND);
    const effectRef = readExact(root.get("effectRef"), "effect");
    const effectClass = root.get("effectClass");
    if (
      !owner ||
      !sessionRef ||
      !operationRef ||
      !capability ||
      !implementationRef ||
      !contextRef ||
      !permissionSnapshotRef ||
      !Object.is(permissionSnapshotRef.revision, 1) ||
      !effectRef ||
      typeof effectClass !== "string" ||
      !(EFFECT_CLASSES as readonly string[]).includes(effectClass)
    ) {
      return computeFail("EFFECT_INVALID");
    }
    let expiresAt: string | undefined;
    if (root.has("expiresAt")) {
      const rawExpiry = root.get("expiresAt");
      if (typeof rawExpiry !== "string" || !EXPIRES_AT_PATTERN.test(rawExpiry)) {
        return computeFail("EFFECT_INVALID");
      }
      expiresAt = rawExpiry;
    }
    const inputHash = computeEffectCanonicalInputHashV1(Object.freeze({
      schemaVersion: 1 as const,
      canonicalInput: root.get("canonicalInput"),
    }));
    if (inputHash.status !== "ok") return computeFail("EFFECT_INVALID");
    let verifiedRaw: unknown;
    try {
      const pending = revalidate(Object.freeze({
        schemaVersion: 1 as const,
        contextRef: cloneRef(contextRef),
        ref: cloneRef(permissionSnapshotRef),
      }));
      if (!isThenable(pending)) return computeFail("EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE");
      verifiedRaw = await pending;
    } catch (error) {
      return mapRevalidateThrow(error);
    }
    const hand = readHand(verifiedRaw);
    if (!hand) return computeFail("EFFECT_INVALID");
    if (!sameRef(hand.ref, permissionSnapshotRef)) {
      return computeFail("EFFECT_PERMISSION_SNAPSHOT_STALE");
    }
    const identity = computeEffectIdentityFingerprintV1(Object.freeze({
      schemaVersion: 1 as const,
      owner,
      sessionRef,
      operationRef,
      capability,
      implementationRef,
      canonicalInput: root.get("canonicalInput"),
      permissionSnapshotHash: hand.hash,
    }));
    if (identity.status !== "ok") return computeFail("EFFECT_INVALID");
    const requestInput = expiresAt === undefined
      ? Object.freeze({
          schemaVersion: 1 as const,
          identityFingerprint: identity.value.fingerprint,
          effectRef,
          effectClass,
        })
      : Object.freeze({
          schemaVersion: 1 as const,
          identityFingerprint: identity.value.fingerprint,
          effectRef,
          effectClass,
          expiresAt,
        });
    const request = computeEffectRequestFingerprintV1(requestInput);
    if (request.status !== "ok") return computeFail("EFFECT_INVALID");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        identity: identity.value,
        request: request.value,
      }),
    });
  };

  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      compute,
    }),
  });
}
