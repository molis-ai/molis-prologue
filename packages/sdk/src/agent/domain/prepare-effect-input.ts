import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import {
  computeEffectCanonicalInputHashV1,
} from "../../kernel/effect-identity.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  EffectCapabilityV1,
  EffectClassV1,
  EffectImplementationKindV1,
} from "./effect.js";

export type PreparedEffectInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: EffectCapabilityV1;
  readonly implementationRef: ExactRef<EffectImplementationKindV1>;
  readonly effectClass: EffectClassV1;
  readonly permissionSnapshotRef: ExactRef<"permission-snapshot">;
  readonly idempotencyKey: string;
  readonly inputHash: `sha256:${string}`;
  readonly expiresAt?: string;
}>;

export type PrepareEffectInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PreparedEffectInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const REQUIRED_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationRef",
  "capability",
  "implementationRef",
  "effectClass",
  "canonicalInput",
  "permissionSnapshotRef",
  "idempotencyKey",
] as const);
const OPTIONAL_KEYS = Object.freeze(["expiresAt"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "identityFingerprint",
  "requestFingerprint",
  "policyRequestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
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
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const);
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const ALLOWED_KEYS = Object.freeze([...REQUIRED_KEYS, ...OPTIONAL_KEYS]);

function invalid(): PrepareEffectInputResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_INVALID" as const,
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

function isImplementationKind(value: unknown): value is EffectImplementationKindV1 {
  return typeof value === "string" &&
    (IMPLEMENTATION_KINDS as readonly string[]).includes(value);
}

function isEffectClass(value: unknown): value is EffectClassV1 {
  return typeof value === "string" &&
    (EFFECT_CLASSES as readonly string[]).includes(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function isExpiresAtLiteral(value: unknown): value is string {
  return typeof value === "string" && EXPIRES_AT_PATTERN.test(value);
}

function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, expectedKind);
  } catch {
    return undefined;
  }
}

function readCapability(input: unknown): EffectCapabilityV1 | undefined {
  const snapshot = readClosedOwn(input, ["kind", "operation"]);
  if (!snapshot || snapshot.size !== 2) return undefined;
  const kind = snapshot.get("kind");
  const operation = snapshot.get("operation");
  if (kind === "path") {
    if (operation === "read" || operation === "list" || operation === "search" ||
      operation === "create" || operation === "write" || operation === "delete") {
      return Object.freeze({ kind, operation });
    }
    return undefined;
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

function readImplementationRef(
  input: unknown,
): ExactRef<EffectImplementationKindV1> | undefined {
  const snapshot = readClosedOwn(input, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.size !== 3) return undefined;
  const kind = snapshot.get("kind");
  if (!isImplementationKind(kind)) return undefined;
  return readRef(input, kind);
}

export function compilePrepareEffectInputV1(input: unknown): PrepareEffectInputResultV1 {
  const root = readClosedOwn(input, ALLOWED_KEYS);
  if (!root) return invalid();
  for (const key of REQUIRED_KEYS) {
    if (!root.has(key)) return invalid();
  }
  if (root.get("schemaVersion") !== 1) return invalid();
  if (root.size !== REQUIRED_KEYS.length && root.size !== REQUIRED_KEYS.length + 1) {
    return invalid();
  }
  if (root.size === REQUIRED_KEYS.length + 1 && !root.has("expiresAt")) return invalid();
  const sessionRef = readRef(root.get("sessionRef"), "session");
  const operationRef = readRef(root.get("operationRef"), "operation");
  const permissionSnapshotRef = readRef(root.get("permissionSnapshotRef"), "permission-snapshot");
  const implementationRef = readImplementationRef(root.get("implementationRef"));
  const capability = readCapability(root.get("capability"));
  const effectClass = root.get("effectClass");
  const idempotencyKey = root.get("idempotencyKey");
  if (
    !sessionRef ||
    !operationRef ||
    !permissionSnapshotRef ||
    !implementationRef ||
    !capability ||
    !isEffectClass(effectClass) ||
    !isIdempotencyKey(idempotencyKey)
  ) {
    return invalid();
  }
  let expiresAt: string | undefined;
  if (root.has("expiresAt")) {
    const rawExpiresAt = root.get("expiresAt");
    if (!isExpiresAtLiteral(rawExpiresAt)) return invalid();
    expiresAt = rawExpiresAt;
  }
  const hashed = computeEffectCanonicalInputHashV1(Object.freeze({
    schemaVersion: 1,
    canonicalInput: root.get("canonicalInput"),
  }));
  if (hashed.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      sessionRef,
      operationRef,
      capability,
      implementationRef,
      effectClass,
      permissionSnapshotRef,
      idempotencyKey,
      inputHash: hashed.value.inputHash,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    }),
  });
}
