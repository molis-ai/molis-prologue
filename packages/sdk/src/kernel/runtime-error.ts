export type RuntimeHostErrorCode =
  | "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED"
  | "STORAGE_OPEN_FAILED" | "RUNTIME_FAILED" | "RUNTIME_CANCELLED"
  | "RUNTIME_STARTUP_TIMEOUT" | "RUNTIME_CAPABILITY_UNAVAILABLE"
  | "HOST_PROTOCOL_INCOMPATIBLE" | "HOST_MANIFEST_INVALID"
  | "HOST_CAPABILITY_MISSING" | "HOST_COMMAND_MISSING"
  | "HOST_TRANSPORT_UNAVAILABLE" | "HOST_RESPONSE_INVALID"
  | "NOT_FOUND" | "REVISION_CONFLICT" | "CURSOR_INVALID"
  | "STORAGE_CORRUPT" | "STORAGE_UNAVAILABLE" | "SEQUENCE_CONFLICT"
  | "LEASE_HELD" | "LEASE_LOST" | "CLOCK_UNSAFE"
  | "SECURE_CONTENT_UNAVAILABLE" | "AAD_MISMATCH" | "KEY_NOT_FOUND"
  | "PURGE_UNCERTAIN" | "IDEMPOTENCY_CONFLICT"
  | "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" | "RUNTIME_NOT_READY"
  | "SCHEMA_NEWER_THAN_RUNTIME" | "SCHEMA_PATH_UNAVAILABLE"
  | "MIGRATION_LEASE_LOST" | "MIGRATION_STEP_FAILED";

export type RuntimeHostErrorRetry =
  | "never" | "same_input" | "after_restart" | "after_capability_change";

export type RuntimeHostErrorRecovery =
  | "fix_input" | "retry_with_current_state" | "upgrade_host"
  | "upgrade_runtime" | "reopen_runtime" | "manual_storage_repair"
  | "reconcile_purge";

export interface RuntimeHostError extends Error {
  readonly code: RuntimeHostErrorCode;
  readonly retry: RuntimeHostErrorRetry;
  readonly recovery: RuntimeHostErrorRecovery;
  readonly safeRef?: string;
  readonly causeRef?: string;
  readonly currentRevision?: number;
}

type ErrorPolicy = Readonly<{
  retry: RuntimeHostErrorRetry;
  recovery: RuntimeHostErrorRecovery;
}>;

const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

const ERROR_POLICY: Readonly<Record<RuntimeHostErrorCode, ErrorPolicy>> = Object.freeze({
  RUNTIME_OPTIONS_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RUNTIME_IDENTITY_REJECTED: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  STORAGE_OPEN_FAILED: Object.freeze({ retry: "never", recovery: "manual_storage_repair" }),
  RUNTIME_FAILED: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  RUNTIME_CANCELLED: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  RUNTIME_STARTUP_TIMEOUT: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  RUNTIME_CAPABILITY_UNAVAILABLE: Object.freeze({ retry: "after_capability_change", recovery: "upgrade_host" }),
  HOST_PROTOCOL_INCOMPATIBLE: Object.freeze({ retry: "never", recovery: "upgrade_host" }),
  HOST_MANIFEST_INVALID: Object.freeze({ retry: "never", recovery: "upgrade_host" }),
  HOST_CAPABILITY_MISSING: Object.freeze({ retry: "after_capability_change", recovery: "upgrade_host" }),
  HOST_COMMAND_MISSING: Object.freeze({ retry: "after_capability_change", recovery: "upgrade_host" }),
  HOST_TRANSPORT_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  HOST_RESPONSE_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  NOT_FOUND: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  STORAGE_CORRUPT: Object.freeze({ retry: "never", recovery: "manual_storage_repair" }),
  STORAGE_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  SEQUENCE_CONFLICT: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  LEASE_HELD: Object.freeze({ retry: "same_input", recovery: "retry_with_current_state" }),
  LEASE_LOST: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  CLOCK_UNSAFE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  SECURE_CONTENT_UNAVAILABLE: Object.freeze({ retry: "after_capability_change", recovery: "upgrade_host" }),
  AAD_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  KEY_NOT_FOUND: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  PURGE_UNCERTAIN: Object.freeze({ retry: "never", recovery: "reconcile_purge" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SHUTDOWN_TIMEOUT: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  SHUTDOWN_INCOMPLETE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  RUNTIME_NOT_READY: Object.freeze({ retry: "same_input", recovery: "retry_with_current_state" }),
  SCHEMA_NEWER_THAN_RUNTIME: Object.freeze({ retry: "never", recovery: "upgrade_runtime" }),
  SCHEMA_PATH_UNAVAILABLE: Object.freeze({ retry: "never", recovery: "upgrade_runtime" }),
  MIGRATION_LEASE_LOST: Object.freeze({ retry: "never", recovery: "retry_with_current_state" }),
  MIGRATION_STEP_FAILED: Object.freeze({ retry: "never", recovery: "manual_storage_repair" }),
});

const INVALID_CONTEXT = Symbol("invalid-runtime-host-error-context");

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function matchesExactly(pattern: RegExp, value: string): boolean {
  const match = pattern.exec(value);
  return match !== null && match[0] === value;
}

function isSafeRef(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    matchesExactly(SAFE_REF_PATTERN, value);
}

function isCurrentRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= 2_147_483_647;
}

function isRuntimeHostErrorCode(value: unknown): value is RuntimeHostErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ERROR_POLICY, value);
}

function readSafeContext(
  input: unknown,
): Readonly<{ safeRef?: string; causeRef?: string; currentRevision?: number }> | typeof INVALID_CONTEXT | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (typeof input !== "object" || input === null) {
    return INVALID_CONTEXT;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return INVALID_CONTEXT;
    }

    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length > 3) {
      return INVALID_CONTEXT;
    }

    let safeRef: string | undefined;
    let causeRef: string | undefined;
    let currentRevision: number | undefined;
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (ownKey !== "safeRef" && ownKey !== "causeRef" && ownKey !== "currentRevision")
      ) {
        return INVALID_CONTEXT;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return INVALID_CONTEXT;
      }
      if (ownKey === "safeRef") {
        if (!isSafeRef(descriptor.value)) {
          return INVALID_CONTEXT;
        }
        safeRef = descriptor.value;
      } else if (ownKey === "causeRef") {
        if (!isSafeRef(descriptor.value)) {
          return INVALID_CONTEXT;
        }
        causeRef = descriptor.value;
      } else {
        if (!isCurrentRevision(descriptor.value)) {
          return INVALID_CONTEXT;
        }
        currentRevision = descriptor.value;
      }
    }

    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    if (safeRef !== undefined) {
      context.safeRef = safeRef;
    }
    if (causeRef !== undefined) {
      context.causeRef = causeRef;
    }
    if (currentRevision !== undefined) {
      context.currentRevision = currentRevision;
    }
    return Object.freeze(context);
  } catch {
    return INVALID_CONTEXT;
  }
}

function instantiateRuntimeHostError(
  code: RuntimeHostErrorCode,
  context: Readonly<{ safeRef?: string; causeRef?: string; currentRevision?: number }> | undefined,
): RuntimeHostError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as RuntimeHostError;
  const descriptors: PropertyDescriptorMap = {
    name: {
      configurable: false,
      enumerable: false,
      value: "RuntimeHostError",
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
  };

  if (context?.safeRef !== undefined) {
    descriptors.safeRef = {
      configurable: false,
      enumerable: true,
      value: context.safeRef,
      writable: false,
    };
  }
  if (context?.causeRef !== undefined) {
    descriptors.causeRef = {
      configurable: false,
      enumerable: true,
      value: context.causeRef,
      writable: false,
    };
  }
  if (context?.currentRevision !== undefined) {
    descriptors.currentRevision = {
      configurable: false,
      enumerable: true,
      value: context.currentRevision,
      writable: false,
    };
  }

  Object.defineProperties(error, descriptors);
  return Object.freeze(error);
}

export function createRuntimeHostError(
  code: RuntimeHostErrorCode,
  context?: Readonly<{
    safeRef?: string;
    causeRef?: string;
    currentRevision?: number;
  }>,
): RuntimeHostError {
  if (!isRuntimeHostErrorCode(code)) {
    return instantiateRuntimeHostError("HOST_RESPONSE_INVALID", undefined);
  }
  const safeContext = readSafeContext(context);
  if (safeContext === INVALID_CONTEXT) {
    return instantiateRuntimeHostError("HOST_RESPONSE_INVALID", undefined);
  }
  if (
    (code === "REVISION_CONFLICT" && safeContext?.currentRevision === undefined) ||
    (code !== "REVISION_CONFLICT" && safeContext?.currentRevision !== undefined)
  ) {
    return instantiateRuntimeHostError("HOST_RESPONSE_INVALID", undefined);
  }
  return instantiateRuntimeHostError(code, safeContext);
}
