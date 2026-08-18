import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import { compileApplySandboxIntentV1 } from "../../policy/domain/apply-sandbox-intent.js";
import { compileRevokeSandboxLeaseInputV1 } from "../../policy/domain/sandbox-lease-intent.js";
import { classifySandboxModeV1, type SandboxModeV1 } from "../../policy/domain/sandbox-mode.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  HostSandboxCapabilitiesSnapshotV1,
  HostSandboxOperationV1,
  HostSandboxPort,
  SandboxLeaseAssertFactV1,
  SandboxLeaseSnapshotV1,
} from "../../policy/ports/host-sandbox-port.js";

export type HostSandboxBridge = Readonly<{
  hostSandboxCapabilities(input: unknown): Promise<unknown>;
  hostSandboxApply(input: unknown): Promise<unknown>;
  hostSandboxAssert(input: unknown): Promise<unknown>;
  hostSandboxRevoke(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): HostSandboxBridge;
}>;

export type SandboxPortErrorCodeV1 =
  | "SANDBOX_INPUT_INVALID"
  | "SANDBOX_LEASE_NOT_FOUND"
  | "SANDBOX_LEASE_EXPIRED"
  | "SANDBOX_LEASE_REVOKED"
  | "SANDBOX_ASSERT_MISMATCH"
  | "SANDBOX_AUTHORITY_INVALID"
  | "SANDBOX_IDEMPOTENCY_CONFLICT"
  | "SANDBOX_UNAVAILABLE"
  | "SANDBOX_PROTOCOL_INVALID";

export type SandboxPortErrorV1 = Readonly<{
  readonly code: SandboxPortErrorCodeV1;
  readonly retry: "never" | "after_restart";
  readonly recovery: "fix_input" | "reopen_runtime";
  readonly operation: HostSandboxOperationV1;
}>;

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "leaseVersion",
  "ref",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
] as const);

const FACT_KEYS = Object.freeze([
  "schemaVersion",
  "leaseVersion",
  "ref",
  "status",
] as const);

const CAPABILITY_KEYS = Object.freeze([
  "schemaVersion",
  "hostSandboxVersion",
  "osAdapter",
  "provenBoundaries",
] as const);

const ASSERT_INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
] as const);

const SANDBOX_POLICY = Object.freeze({
  SANDBOX_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_EXPIRED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_ASSERT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  SANDBOX_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  SANDBOX_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
} as const);

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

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

function isSandboxCode(code: unknown): code is SandboxPortErrorCodeV1 {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(SANDBOX_POLICY, code);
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

function createSandboxError(
  code: SandboxPortErrorCodeV1,
  operation: HostSandboxOperationV1,
): SandboxPortErrorV1 {
  const policy = SANDBOX_POLICY[code];
  return Object.freeze({
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    operation,
  });
}

function parseHostSandboxError(input: unknown): RuntimeHostError | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || typeof values[0] !== "string") return undefined;
  const code = values[0];
  if (
    code !== "HOST_RESPONSE_INVALID"
    && code !== "HOST_TRANSPORT_UNAVAILABLE"
    && code !== "HOST_CAPABILITY_MISSING"
    && code !== "HOST_COMMAND_MISSING"
    && code !== "CLOCK_UNSAFE"
  ) {
    return undefined;
  }
  const expected = createRuntimeHostError(code);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function parseDomainWireError(
  input: unknown,
  operation: HostSandboxOperationV1,
): SandboxPortErrorV1 | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isSandboxCode(values[0])) return undefined;
  const expected = createSandboxError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isMonotonicMs(value: unknown): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && Number.isSafeInteger(value)
    && !Object.is(value, -0)
    && value >= 0;
}

function isMode(value: unknown): value is SandboxModeV1 {
  return value === "read_only" || value === "workspace_write" || value === "danger_full_access";
}

function copySnapshot(
  input: unknown,
  operation: HostSandboxOperationV1,
): SandboxLeaseSnapshotV1 {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyRef(values[2], "sandbox-lease") : undefined;
  const rootRef = values ? copyRef(values[3], "authorized-root") : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "sandbox-lease-v1"
    || !ref
    || !rootRef
    || !isMode(values[4])
    || !isDigest(values[5])
    || !isMonotonicMs(values[6])
    || !isMonotonicMs(values[7])
    || (values[8] !== "active" && values[8] !== "expired" && values[8] !== "revoked")
  ) {
    throw createSandboxError("SANDBOX_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    leaseVersion: "sandbox-lease-v1" as const,
    ref,
    rootRef,
    mode: values[4],
    expectedCapabilityDigest: values[5],
    issuedAtMonotonicMs: values[6],
    expiresAtMonotonicMs: values[7],
    status: values[8],
  });
}

function copyFact(
  input: unknown,
  operation: HostSandboxOperationV1,
): SandboxLeaseAssertFactV1 {
  const values = readExact(input, FACT_KEYS);
  const ref = values ? copyRef(values[2], "sandbox-lease") : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "sandbox-lease-v1"
    || !ref
    || values[3] !== "active"
  ) {
    throw createSandboxError("SANDBOX_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    leaseVersion: "sandbox-lease-v1" as const,
    ref,
    status: "active" as const,
  });
}

function copyCapabilities(
  input: unknown,
  operation: HostSandboxOperationV1,
): HostSandboxCapabilitiesSnapshotV1 {
  const values = readExact(input, CAPABILITY_KEYS);
  if (
    !values
    || values[0] !== 1
    || values[1] !== "host-sandbox-v1"
    || values[2] !== "none"
    || !Array.isArray(values[3])
    || values[3].length !== 0
  ) {
    throw createSandboxError("SANDBOX_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    hostSandboxVersion: "host-sandbox-v1" as const,
    osAdapter: "none" as const,
    provenBoundaries: Object.freeze([]) as readonly [],
  });
}

export async function decodeHostSandboxTransport(
  result: Promise<unknown>,
  operation: HostSandboxOperationV1,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isSandboxPortError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostSandboxError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWireError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function isSandboxPortError(input: unknown): input is SandboxPortErrorV1 {
  const values = readExact(input, ["code", "retry", "recovery", "operation"]);
  if (!values || !isSandboxCode(values[0])) return false;
  const expected = createSandboxError(values[0], values[3] as HostSandboxOperationV1);
  return values[1] === expected.retry
    && values[2] === expected.recovery
    && (
      values[3] === "capabilities"
      || values[3] === "apply"
      || values[3] === "assert"
      || values[3] === "revoke"
    );
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createSandboxError("SANDBOX_INPUT_INVALID", "apply");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

function compileAssertInput(input: unknown): unknown {
  const values = readExact(input, ASSERT_INPUT_KEYS);
  const ref = values ? copyRef(values[1], "sandbox-lease") : undefined;
  const rootRef = values ? copyRef(values[2], "authorized-root") : undefined;
  const mode = values
    ? classifySandboxModeV1(Object.freeze({ sandboxMode: values[3] }))
    : undefined;
  if (
    !values
    || values[0] !== 1
    || !ref
    || !rootRef
    || !mode
    || mode.status !== "ok"
    || !isDigest(values[4])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef,
    mode: mode.value.sandboxMode,
    expectedCapabilityDigest: values[4],
  });
}

function compileCapabilitiesInput(input: unknown): unknown {
  const values = readExact(input, ["schemaVersion"]);
  if (!values || values[0] !== 1) return undefined;
  return Object.freeze({ schemaVersion: 1 as const });
}

export function createTauriHostSandboxPort(input: unknown): HostSandboxPort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: HostSandboxOperationV1): never {
    if (isRuntimeHostError(error)) throw error;
    if (isSandboxPortError(error)) {
      if (error.operation === operation) throw error;
      throw createSandboxError(error.code, operation);
    }
    throw createSandboxError("SANDBOX_UNAVAILABLE", operation);
  }

  async function invoke<T>(
    operation: HostSandboxOperationV1,
    call: (bridge: HostSandboxBridge) => Promise<unknown>,
    copy: (value: unknown, operation: HostSandboxOperationV1) => T,
  ): Promise<T> {
    try {
      const bridge = dependencies.getBridge();
      return copy(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async capabilities(rawInput: unknown): Promise<HostSandboxCapabilitiesSnapshotV1> {
      const compiled = compileCapabilitiesInput(rawInput);
      if (!compiled) throw createSandboxError("SANDBOX_INPUT_INVALID", "capabilities");
      return invoke("capabilities", (bridge) => bridge.hostSandboxCapabilities(compiled), copyCapabilities);
    },
    async apply(rawInput: unknown): Promise<SandboxLeaseSnapshotV1> {
      const compiled = compileApplySandboxIntentV1(rawInput);
      if (compiled.status !== "ok") throw createSandboxError("SANDBOX_INPUT_INVALID", "apply");
      return invoke("apply", (bridge) => bridge.hostSandboxApply(compiled.value), copySnapshot);
    },
    async assert(rawInput: unknown): Promise<SandboxLeaseAssertFactV1> {
      const compiled = compileAssertInput(rawInput);
      if (!compiled) throw createSandboxError("SANDBOX_INPUT_INVALID", "assert");
      return invoke("assert", (bridge) => bridge.hostSandboxAssert(compiled), copyFact);
    },
    async revoke(rawInput: unknown): Promise<SandboxLeaseSnapshotV1> {
      const compiled = compileRevokeSandboxLeaseInputV1(rawInput);
      if (compiled.status !== "ok") throw createSandboxError("SANDBOX_INPUT_INVALID", "revoke");
      return invoke("revoke", (bridge) => bridge.hostSandboxRevoke(compiled.value), copySnapshot);
    },
  });
}
