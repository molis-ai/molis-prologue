import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import {
  compileInspectAuthorizationGrantInputV1,
  compileIssueAuthorizationGrantIntentV1,
  compileRevokeAuthorizationGrantInputV1,
  type AuthorizationGrantSnapshotV1,
  type AuthorizationGrantStatusV1,
} from "../../agent/domain/authorization-grant-intent.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  AuthorizationGrantOperationV1,
  AuthorizationGrantPort,
} from "../../agent/ports/authorization-grant-port.js";
import type {
  EffectCapabilityV1,
  EffectClassV1,
  EffectImplementationKindV1,
} from "../../agent/domain/effect.js";

export type AuthorizationGrantBridge = Readonly<{
  authorizationGrantIssue(input: unknown): Promise<unknown>;
  authorizationGrantInspect(input: unknown): Promise<unknown>;
  authorizationGrantRevoke(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): AuthorizationGrantBridge;
}>;

export type GrantPortErrorCodeV1 =
  | "GRANT_INPUT_INVALID"
  | "GRANT_NOT_FOUND"
  | "GRANT_REVOKED"
  | "GRANT_MISMATCH"
  | "GRANT_EXPIRED"
  | "GRANT_NONCE_CONSUMED"
  | "GRANT_IDEMPOTENCY_CONFLICT"
  | "GRANT_STALE"
  | "GRANT_AUTHORITY_INVALID"
  | "GRANT_UNAVAILABLE"
  | "GRANT_PROTOCOL_INVALID";

export type GrantPortErrorV1 = Readonly<{
  readonly code: GrantPortErrorCodeV1;
  readonly retry: "never" | "after_restart";
  readonly recovery: "fix_input" | "reopen_runtime";
  readonly operation: AuthorizationGrantOperationV1;
}>;

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "grantVersion",
  "ref",
  "ownerNamespaceDigest",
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
  "channelProofDigest",
  "nonceConsumed",
  "status",
] as const);
const CAPABILITY_KEYS = Object.freeze(["kind", "operation"] as const);
const GRANT_POLICY = Object.freeze({
  GRANT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_EXPIRED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_NONCE_CONSUMED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  GRANT_STALE: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  GRANT_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  GRANT_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  GRANT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
} as const);
const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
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

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length
      || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isGrantCode(code: unknown): code is GrantPortErrorCodeV1 {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(GRANT_POLICY, code);
}

function isRuntimeHostError(input: unknown): input is RuntimeHostError {
  try {
    if (typeof input !== "object" || input === null) return false;
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") {
      return false;
    }
    return descriptor.value.startsWith("HOST_")
      || descriptor.value.startsWith("RUNTIME_")
      || descriptor.value === "CLOCK_UNSAFE";
  } catch {
    return false;
  }
}

function createGrantError(
  code: GrantPortErrorCodeV1,
  operation: AuthorizationGrantOperationV1,
): GrantPortErrorV1 {
  const policy = GRANT_POLICY[code];
  return Object.freeze({
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    operation,
  });
}

function parseHostGrantError(input: unknown): RuntimeHostError | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || typeof values[0] !== "string") return undefined;
  const code = values[0];
  if (
    code !== "HOST_RESPONSE_INVALID"
    && code !== "HOST_TRANSPORT_UNAVAILABLE"
    && code !== "HOST_CAPABILITY_MISSING"
    && code !== "HOST_COMMAND_MISSING"
  ) {
    return undefined;
  }
  const expected = createRuntimeHostError(code);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function parseDomainWireError(
  input: unknown,
  operation: AuthorizationGrantOperationV1,
): GrantPortErrorV1 | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isGrantCode(values[0])) return undefined;
  const expected = createGrantError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function isHash(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && HASH_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isInteger(value)
    && Number.isSafeInteger(value)
    && !Object.is(value, -0)
    && value >= 1
    && value <= 2147483647
  );
}

function isEffectClass(value: unknown): value is EffectClassV1 {
  return typeof value === "string" && (EFFECT_CLASSES as readonly string[]).includes(value);
}

function isImplementationKind(value: unknown): value is EffectImplementationKindV1 {
  return typeof value === "string" && (IMPLEMENTATION_KINDS as readonly string[]).includes(value);
}

function isStatus(value: unknown): value is AuthorizationGrantStatusV1 {
  return value === "active" || value === "revoked";
}

function copyCapability(input: unknown): EffectCapabilityV1 | undefined {
  const values = readExact(input, CAPABILITY_KEYS);
  if (!values) return undefined;
  const kind = values[0];
  const operation = values[1];
  if (kind === "path") {
    if (
      operation !== "read"
      && operation !== "list"
      && operation !== "search"
      && operation !== "create"
      && operation !== "write"
      && operation !== "delete"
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
  const values = readExact(input, ["kind", "id", "revision"]);
  if (!values || !isImplementationKind(values[0])) return undefined;
  return copyRef(
    Object.freeze({ kind: values[0], id: values[1], revision: values[2] }),
    values[0],
  );
}

function copySnapshot(
  input: unknown,
  operation: AuthorizationGrantOperationV1,
): AuthorizationGrantSnapshotV1 {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyRef(values[2], "authorization-grant") : undefined;
  const sessionRef = values ? copyRef(values[4], "session") : undefined;
  const operationRef = values ? copyRef(values[5], "operation") : undefined;
  const effectRef = values ? copyRef(values[6], "effect") : undefined;
  const capability = values ? copyCapability(values[8]) : undefined;
  const implementationRef = values ? copyImplementationRef(values[9]) : undefined;
  const pendingIssuanceRef = values ? copyRef(values[12], "pending") : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "authorization-grant-v1"
    || !ref
    || ref.revision !== 1
    || !isHash(values[3])
    || !sessionRef
    || !operationRef
    || !effectRef
    || !isEffectClass(values[7])
    || !capability
    || !implementationRef
    || !isHash(values[10])
    || !isHash(values[11])
    || !pendingIssuanceRef
    || pendingIssuanceRef.revision !== 1
    || !isRevision(values[13])
    || typeof values[14] !== "string"
    || !EXPIRES_AT_PATTERN.test(values[14])
    || !isHash(values[15])
    || typeof values[16] !== "boolean"
    || !isStatus(values[17])
  ) {
    throw createGrantError("GRANT_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    grantVersion: "authorization-grant-v1" as const,
    ref,
    ownerNamespaceDigest: values[3],
    sessionRef,
    operationRef,
    effectRef,
    effectClass: values[7],
    capability,
    implementationRef,
    inputHash: values[10],
    permissionSnapshotHash: values[11],
    pendingIssuanceRef,
    respondedPendingRevision: values[13],
    expiresAt: values[14],
    channelProofDigest: values[15],
    nonceConsumed: values[16],
    status: values[17],
  });
}

export async function decodeAuthorizationGrantTransport(
  result: Promise<unknown>,
  operation: AuthorizationGrantOperationV1,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isGrantPortError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostGrantError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWireError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function isGrantPortError(input: unknown): input is GrantPortErrorV1 {
  const values = readExact(input, ["code", "retry", "recovery", "operation"]);
  if (!values || !isGrantCode(values[0])) return false;
  const expected = createGrantError(values[0], values[3] as AuthorizationGrantOperationV1);
  return values[1] === expected.retry
    && values[2] === expected.recovery
    && (values[3] === "issue" || values[3] === "inspect" || values[3] === "revoke");
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createGrantError("GRANT_INPUT_INVALID", "issue");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

export function createTauriAuthorizationGrantPort(input: unknown): AuthorizationGrantPort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: AuthorizationGrantOperationV1): never {
    if (isRuntimeHostError(error)) throw error;
    if (isGrantPortError(error)) {
      if (error.operation === operation) throw error;
      throw createGrantError(error.code, operation);
    }
    throw createGrantError("GRANT_UNAVAILABLE", operation);
  }

  async function invoke(
    operation: AuthorizationGrantOperationV1,
    call: (bridge: AuthorizationGrantBridge) => Promise<unknown>,
  ): Promise<AuthorizationGrantSnapshotV1> {
    try {
      const bridge = dependencies.getBridge();
      return copySnapshot(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async issue(rawInput: unknown): Promise<AuthorizationGrantSnapshotV1> {
      const compiled = compileIssueAuthorizationGrantIntentV1(rawInput);
      if (compiled.status !== "ok") throw createGrantError("GRANT_INPUT_INVALID", "issue");
      return invoke("issue", (bridge) => bridge.authorizationGrantIssue(compiled.value));
    },
    async inspect(rawInput: unknown): Promise<AuthorizationGrantSnapshotV1> {
      const compiled = compileInspectAuthorizationGrantInputV1(rawInput);
      if (compiled.status !== "ok") throw createGrantError("GRANT_INPUT_INVALID", "inspect");
      return invoke("inspect", (bridge) => bridge.authorizationGrantInspect(compiled.value));
    },
    async revoke(rawInput: unknown): Promise<AuthorizationGrantSnapshotV1> {
      const compiled = compileRevokeAuthorizationGrantInputV1(rawInput);
      if (compiled.status !== "ok") throw createGrantError("GRANT_INPUT_INVALID", "revoke");
      return invoke("revoke", (bridge) => bridge.authorizationGrantRevoke(compiled.value));
    },
  });
}
