import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import { compileIssueDispatchFenceIntentV1 } from "../../agent/domain/dispatch-fence-intent.js";
import {
  compileInspectDispatchFenceInputV1,
  compileRevokeDispatchFenceInputV1,
} from "../../agent/domain/dispatch-fence-revoke.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  DispatchFenceOperationV1,
  DispatchFencePort,
  DispatchFenceSnapshotV1,
} from "../../agent/ports/dispatch-fence-port.js";

export type DispatchFenceBridge = Readonly<{
  dispatchFenceIssue(input: unknown): Promise<unknown>;
  dispatchFenceInspect(input: unknown): Promise<unknown>;
  dispatchFenceRevoke(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): DispatchFenceBridge;
}>;

export type FencePortErrorCodeV1 =
  | "FENCE_INPUT_INVALID"
  | "FENCE_NOT_FOUND"
  | "FENCE_REVOKED"
  | "FENCE_MISMATCH"
  | "FENCE_AUTHORITY_INVALID"
  | "FENCE_IDEMPOTENCY_CONFLICT"
  | "FENCE_UNAVAILABLE"
  | "FENCE_PROTOCOL_INVALID";

export type FencePortErrorV1 = Readonly<{
  readonly code: FencePortErrorCodeV1;
  readonly retry: "never" | "after_restart";
  readonly recovery: "fix_input" | "reopen_runtime";
  readonly operation: DispatchFenceOperationV1;
}>;

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "fenceVersion",
  "ref",
  "effectRef",
  "effectRevision",
  "inputHash",
  "status",
] as const);

const FENCE_POLICY = Object.freeze({
  FENCE_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FENCE_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FENCE_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FENCE_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FENCE_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  FENCE_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FENCE_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  FENCE_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
} as const);

const INPUT_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;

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

function isFenceCode(code: unknown): code is FencePortErrorCodeV1 {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(FENCE_POLICY, code);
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

function createFenceError(
  code: FencePortErrorCodeV1,
  operation: DispatchFenceOperationV1,
): FencePortErrorV1 {
  const policy = FENCE_POLICY[code];
  return Object.freeze({
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    operation,
  });
}

function parseHostFenceError(input: unknown): RuntimeHostError | undefined {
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
  operation: DispatchFenceOperationV1,
): FencePortErrorV1 | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isFenceCode(values[0])) return undefined;
  const expected = createFenceError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function copySnapshot(
  input: unknown,
  operation: DispatchFenceOperationV1,
): DispatchFenceSnapshotV1 {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyRef(values[2], "dispatch-fence") : undefined;
  const effectRef = values ? copyRef(values[3], "effect") : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "dispatch-fence-v1"
    || !ref
    || !effectRef
    || typeof values[4] !== "number"
    || !Number.isInteger(values[4])
    || values[4] !== effectRef.revision
    || typeof values[5] !== "string"
    || !INPUT_HASH_PATTERN.test(values[5])
    || (values[6] !== "active" && values[6] !== "revoked")
  ) {
    throw createFenceError("FENCE_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    fenceVersion: "dispatch-fence-v1" as const,
    ref,
    effectRef,
    effectRevision: values[4],
    inputHash: values[5] as `sha256:${string}`,
    status: values[6],
  });
}

export async function decodeDispatchFenceTransport(
  result: Promise<unknown>,
  operation: DispatchFenceOperationV1,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isFencePortError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostFenceError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWireError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function isFencePortError(input: unknown): input is FencePortErrorV1 {
  const values = readExact(input, ["code", "retry", "recovery", "operation"]);
  if (!values || !isFenceCode(values[0])) return false;
  const expected = createFenceError(values[0], values[3] as DispatchFenceOperationV1);
  return values[1] === expected.retry
    && values[2] === expected.recovery
    && (values[3] === "issue" || values[3] === "inspect" || values[3] === "revoke");
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createFenceError("FENCE_INPUT_INVALID", "issue");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

export function createTauriDispatchFencePort(input: unknown): DispatchFencePort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: DispatchFenceOperationV1): never {
    if (isRuntimeHostError(error)) throw error;
    if (isFencePortError(error)) {
      if (error.operation === operation) throw error;
      throw createFenceError(error.code, operation);
    }
    throw createFenceError("FENCE_UNAVAILABLE", operation);
  }

  async function invoke(
    operation: DispatchFenceOperationV1,
    call: (bridge: DispatchFenceBridge) => Promise<unknown>,
  ): Promise<DispatchFenceSnapshotV1> {
    try {
      const bridge = dependencies.getBridge();
      return copySnapshot(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async issue(rawInput: unknown): Promise<DispatchFenceSnapshotV1> {
      const compiled = compileIssueDispatchFenceIntentV1(rawInput);
      if (compiled.status !== "ok") throw createFenceError("FENCE_INPUT_INVALID", "issue");
      return invoke("issue", (bridge) => bridge.dispatchFenceIssue(compiled.value));
    },
    async inspect(rawInput: unknown): Promise<DispatchFenceSnapshotV1> {
      const compiled = compileInspectDispatchFenceInputV1(rawInput);
      if (compiled.status !== "ok") throw createFenceError("FENCE_INPUT_INVALID", "inspect");
      return invoke("inspect", (bridge) => bridge.dispatchFenceInspect(compiled.value));
    },
    async revoke(rawInput: unknown): Promise<DispatchFenceSnapshotV1> {
      const compiled = compileRevokeDispatchFenceInputV1(rawInput);
      if (compiled.status !== "ok") throw createFenceError("FENCE_INPUT_INVALID", "revoke");
      return invoke("revoke", (bridge) => bridge.dispatchFenceRevoke(compiled.value));
    },
  });
}
