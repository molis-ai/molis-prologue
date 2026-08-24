import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import { compileExecuteProgramIntentV1 } from "../../agent/domain/execute-program-intent.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  AuthorizedExecutionV1,
  CommandCancelInputV1,
  CommandError,
  CommandErrorCode,
  CommandIntentV1,
  CommandOperation,
  CommandPort,
  HostExecuteReceiptV1,
} from "../../agent/ports/command-port.js";

export type CommandBridge = Readonly<{
  executeProgram(input: unknown): Promise<unknown>;
  cancelProgram(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): CommandBridge;
}>;

const REQUIRED_EXECUTE_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationRef",
  "rootRef",
  "intent",
  "effectRef",
  "policyReceiptRef",
  "sandboxLeaseRef",
  "dispatchFenceRef",
  "canonicalInputHash",
  "idempotencyKey",
] as const);
const OPTIONAL_EXECUTE_KEYS = Object.freeze([
  "authorizationGrantRef",
  "secretInjectionPlan",
] as const);
const CANCEL_KEYS = Object.freeze([
  "schemaVersion",
  "executionRef",
  "expectedRevision",
  "operationRef",
  "idempotencyKey",
] as const);

const COMMAND_POLICY = Object.freeze({
  COMMAND_INTENT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SECRET_INJECTION_UNSUPPORTED: Object.freeze({ retry: "never", recovery: "none" }),
  COMMAND_EXECUTION_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  COMMAND_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  COMMAND_DENIED: Object.freeze({ retry: "never", recovery: "none" }),
  COMMAND_PROTOCOL_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_GRANT_REVOKED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  SANDBOX_LEASE_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_EXPIRED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_ASSERT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  CLOCK_UNSAFE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  PATH_STALE: Object.freeze({ retry: "same_input", recovery: "resume" }),
  PATH_OUTSIDE_ROOT: Object.freeze({ retry: "never", recovery: "none" }),
  PATH_UNSUPPORTED_TYPE: Object.freeze({ retry: "never", recovery: "none" }),
} as const);

const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "classification",
  "exitCode",
  "spawnCount",
  "observedBytes",
  "retainedBytes",
] as const);

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ISSUED_COMMAND_ERRORS = new WeakSet<object>();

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

function isCommandCode(code: unknown): code is CommandErrorCode {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(COMMAND_POLICY, code);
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

function createCommandError(
  code: CommandErrorCode,
  operation: CommandOperation,
  currentRevision?: number,
): CommandError {
  const policy = COMMAND_POLICY[code];
  const error = new Error(code) as CommandError;
  const descriptors: PropertyDescriptorMap = {
    name: { configurable: false, enumerable: false, value: "CommandError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: policy.retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: policy.recovery, writable: false },
    operation: { configurable: false, enumerable: true, value: operation, writable: false },
  };
  if (code === "ROOT_REVISION_CONFLICT" && isRevision(currentRevision)) {
    descriptors.currentRevision = {
      configurable: false,
      enumerable: true,
      value: currentRevision,
      writable: false,
    };
  }
  Object.defineProperties(error, descriptors);
  ISSUED_COMMAND_ERRORS.add(error);
  return Object.freeze(error);
}

function isRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 2_147_483_647;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function parseHostCommandError(input: unknown): RuntimeHostError | undefined {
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

function parseDomainCommandError(
  input: unknown,
  operation: CommandOperation,
): CommandError | undefined {
  const base = readExact(input, ["code", "retry", "recovery"]);
  const withRevision = readExact(input, ["code", "retry", "recovery", "currentRevision"]);
  const values = withRevision ?? base;
  if (!values || !isCommandCode(values[0])) return undefined;
  const expected = createCommandError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  const currentRevision = withRevision?.[3];
  if ((values[0] === "ROOT_REVISION_CONFLICT") !== Boolean(withRevision) || (withRevision && !isRevision(currentRevision))) {
    return undefined;
  }
  return createCommandError(values[0], operation, currentRevision as number | undefined);
}

function isCommandError(input: unknown): input is CommandError {
  try {
    if (typeof input === "object" && input !== null && ISSUED_COMMAND_ERRORS.has(input) && Object.isFrozen(input)) {
      const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
      return isCommandCode(code);
    }
  } catch {
    // fall through
  }
  const withOperation = readExact(input, ["code", "retry", "recovery", "operation"]);
  const values = withOperation ?? readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isCommandCode(values[0])) return false;
  const expected = COMMAND_POLICY[values[0]];
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return false;
  if (withOperation && values[3] !== "execute" && values[3] !== "cancel") return false;
  return true;
}

export async function decodeCommandTransport(
  result: Promise<unknown>,
  operation: CommandOperation,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isCommandError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostCommandError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainCommandError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function copyExecuteInput(input: unknown): AuthorizedExecutionV1<CommandIntentV1> | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.some((key) => typeof key !== "string")) return undefined;
    const names = ownKeys as string[];
    for (const key of names) {
      if (
        !(REQUIRED_EXECUTE_KEYS as readonly string[]).includes(key)
        && !(OPTIONAL_EXECUTE_KEYS as readonly string[]).includes(key)
      ) {
        return undefined;
      }
    }
    for (const key of REQUIRED_EXECUTE_KEYS) {
      if (!names.includes(key)) return undefined;
    }
    const schemaVersion = Object.getOwnPropertyDescriptor(input, "schemaVersion")?.value;
    const sessionRef = copyRef(Object.getOwnPropertyDescriptor(input, "sessionRef")?.value, "session");
    const operationRef = copyRef(Object.getOwnPropertyDescriptor(input, "operationRef")?.value, "operation");
    const rootRef = copyRef(Object.getOwnPropertyDescriptor(input, "rootRef")?.value, "authorized-root");
    const effectRef = copyRef(Object.getOwnPropertyDescriptor(input, "effectRef")?.value, "effect");
    const policyReceiptRef = copyRef(Object.getOwnPropertyDescriptor(input, "policyReceiptRef")?.value, "policy-receipt");
    const sandboxLeaseRef = copyRef(Object.getOwnPropertyDescriptor(input, "sandboxLeaseRef")?.value, "sandbox-lease");
    const dispatchFenceRef = copyRef(Object.getOwnPropertyDescriptor(input, "dispatchFenceRef")?.value, "dispatch-fence");
    const canonicalInputHash = Object.getOwnPropertyDescriptor(input, "canonicalInputHash")?.value;
    const idempotencyKey = Object.getOwnPropertyDescriptor(input, "idempotencyKey")?.value;
    const compiled = compileExecuteProgramIntentV1(Object.getOwnPropertyDescriptor(input, "intent")?.value);
    if (
      schemaVersion !== 1
      || !sessionRef
      || !operationRef
      || !rootRef
      || !effectRef
      || !policyReceiptRef
      || !sandboxLeaseRef
      || !dispatchFenceRef
      || !isDigest(canonicalInputHash)
      || typeof idempotencyKey !== "string"
      || compiled.status !== "ok"
    ) {
      return undefined;
    }
    const payload: {
      schemaVersion: 1;
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      rootRef: ExactRef<"authorized-root">;
      intent: CommandIntentV1;
      effectRef: ExactRef<"effect">;
      authorizationGrantRef?: ExactRef<"authorization-grant">;
      policyReceiptRef: ExactRef<"policy-receipt">;
      sandboxLeaseRef: ExactRef<"sandbox-lease">;
      dispatchFenceRef: ExactRef<"dispatch-fence">;
      secretInjectionPlan?: unknown;
      canonicalInputHash: `sha256:${string}`;
      idempotencyKey: string;
    } = {
      schemaVersion: 1,
      sessionRef,
      operationRef,
      rootRef,
      intent: compiled.value,
      effectRef,
      policyReceiptRef,
      sandboxLeaseRef,
      dispatchFenceRef,
      canonicalInputHash,
      idempotencyKey,
    };
    if (names.includes("authorizationGrantRef")) {
      const grant = copyRef(
        Object.getOwnPropertyDescriptor(input, "authorizationGrantRef")?.value,
        "authorization-grant",
      );
      if (!grant) return undefined;
      payload.authorizationGrantRef = grant;
    }
    if (names.includes("secretInjectionPlan")) {
      payload.secretInjectionPlan = Object.getOwnPropertyDescriptor(input, "secretInjectionPlan")?.value;
    }
    return Object.freeze(payload) as AuthorizedExecutionV1<CommandIntentV1>;
  } catch {
    return undefined;
  }
}

function copyCancelInput(input: unknown): CommandCancelInputV1 | undefined {
  const values = readExact(input, CANCEL_KEYS);
  const executionRef = values ? copyRef(values[1], "host-execution") : undefined;
  const operationRef = values ? copyRef(values[3], "operation") : undefined;
  if (
    !values
    || values[0] !== 1
    || !executionRef
    || !isRevision(values[2])
    || !operationRef
    || typeof values[4] !== "string"
    || values[4].length === 0
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    executionRef,
    expectedRevision: values[2],
    operationRef,
    idempotencyKey: values[4],
  });
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createCommandError("COMMAND_INTENT_INVALID", "execute");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

export function createTauriCommandPort(input: unknown): CommandPort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: CommandOperation): never {
    if (isRuntimeHostError(error)) throw error;
    if (isCommandError(error)) {
      if (error.operation === operation) throw error;
      throw createCommandError(error.code, operation, error.currentRevision);
    }
    throw createCommandError("COMMAND_EXECUTION_UNAVAILABLE", operation);
  }

  async function invokeCancel(
    call: (bridge: CommandBridge) => Promise<unknown>,
  ): Promise<never> {
    try {
      const bridge = dependencies.getBridge();
      await call(bridge);
      throw createCommandError("COMMAND_PROTOCOL_INVALID", "cancel");
    } catch (error) {
      return project(error, "cancel");
    }
  }

  return Object.freeze({
    async execute(rawInput: unknown) {
      const compiled = copyExecuteInput(rawInput);
      if (!compiled) throw createCommandError("COMMAND_INTENT_INVALID", "execute");
      try {
        const bridge = dependencies.getBridge();
        return copyReceipt(await bridge.executeProgram(compiled));
      } catch (error) {
        return project(error, "execute");
      }
    },
    async cancel(rawInput: unknown) {
      const compiled = copyCancelInput(rawInput);
      if (!compiled) throw createCommandError("COMMAND_INTENT_INVALID", "cancel");
      return invokeCancel((bridge) => bridge.cancelProgram(compiled));
    },
  });
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0) && value >= 0;
}

function copyReceipt(input: unknown): HostExecuteReceiptV1 {
  const values = readExact(input, RECEIPT_KEYS);
  if (
    !values
    || values[0] !== 1
    || (values[1] !== "succeeded" && values[1] !== "failed" && values[1] !== "unknown")
    || (values[2] !== null && !isCount(values[2]))
    || (values[3] !== 0 && values[3] !== 1)
    || !isCount(values[4])
    || !isCount(values[5])
  ) {
    throw createCommandError("COMMAND_PROTOCOL_INVALID", "execute");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    classification: values[1],
    exitCode: values[2] as number | null,
    spawnCount: values[3],
    observedBytes: values[4],
    retainedBytes: values[5],
  });
}
