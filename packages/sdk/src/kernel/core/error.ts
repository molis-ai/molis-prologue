export type PrologueErrorCode =
  | "RUNTIME_OPTIONS_INVALID"
  | "RUNTIME_NOT_READY"
  | "RUNTIME_IDEMPOTENCY_CONFLICT"
  | "RUNTIME_MODULE_UNAVAILABLE"
  | "RUNTIME_HARD_BOUNDARY_LOCKED"
  | "HOST_TRANSPORT_UNAVAILABLE"
  | "HOST_RESPONSE_INVALID"
  | "HOST_PROTOCOL_MISMATCH"
  | "HOST_CAPABILITY_MISSING"
  | "CREDENTIAL_WRITE_FAILED"
  | "CREDENTIAL_USE_TOKEN_SPENT"
  | "CREDENTIAL_USE_TOKEN_EXPIRED"
  | "MODEL_PROTOCOL_UNSUPPORTED"
  | "MODEL_PARAM_UNSUPPORTED"
  | "MODEL_REQUEST_TOO_LARGE"
  | "MODEL_REQUEST_INVALID"
  | "MODEL_PURPOSE_AMBIGUOUS"
  | "MODEL_NOT_FOUND"
  | "MODEL_HTTP_ERROR"
  | "MODEL_NETWORK_FAILED"
  | "NETWORK_TARGET_DENIED"
  | "NETWORK_CHANNEL_DENIED"
  | "NETWORK_CREDENTIAL_ORIGIN_MISMATCH"
  | "STORAGE_KEY_INVALID"
  | "STORAGE_CONFLICT"
  | "STORAGE_ENCRYPTION_UNAVAILABLE"
  | "STORAGE_QUOTA_EXCEEDED"
  | "STORAGE_RECONCILE_REQUIRED"
  | "STORAGE_NOT_FOUND"
  | "RUN_NOT_RUNNING"
  | "AGENT_CONTROL_INVALID"
  | "AGENT_TOOL_NOT_ALLOWED"
  | "AGENT_START_WIDENS_ACCESS"
  | "AGENT_START_INVALID"
  | "AGENT_LEAVE_PLAN_STALE"
  | "AGENT_MODE_UNAVAILABLE"
  | "AGENT_MODE_UNKNOWN"
  | "SESSION_NOT_ACTIVE"
  | "SESSION_PURGE_PREVIEW_STALE"
  | "RUN_NOT_REPLAYABLE"
  | "RESOURCE_DECLARATION_INVALID"
  | "EFFECT_RECONCILE_REQUIRED"
  | "EFFECT_ALREADY_DISPATCHED"
  | "EFFECT_NOT_AUTHORIZED"
  | "PENDING_EXPIRED"
  | "PENDING_ALREADY_SETTLED"
  | "PENDING_KIND_MISMATCH"
  | "POLICY_DENIED"
  | "POLICY_RULE_INVALID"
  | "POSTURE_COMBINATION_INVALID"
  | "RESOURCE_LIMIT_EXCEEDED"
  | "RESOURCE_NOT_PUBLISHED"
  | "RESOURCE_INTAKE_DENIED"
  | "RESOURCE_BATCH_FAILED"
  | "RESOURCE_HOST_BACKED"
  | "RESOURCE_LINEAGE_MISMATCH"
  | "RESOURCE_LINEAGE_BROKEN"
  | "RESOURCE_EXPIRED"
  | "FUNCTION_CONTRACT_NOT_FOUND"
  | "FUNCTION_CONTRACT_NOT_ATTACHED"
  | "FUNCTION_CONTRACT_CONFLICT"
  | "FUNCTION_INPUT_INVALID"
  | "FUNCTION_OUTPUT_INVALID"
  | "FUNCTION_IDEMPOTENCY_CONFLICT"
  | "FUNCTION_RUN_FAILED"
  | "FUNCTION_RUN_NOT_REPLAYABLE"
  | "APPDATA_COLLECTION_NOT_FOUND"
  | "APPDATA_COLLECTION_CONFLICT"
  | "APPDATA_HEADER_UNSAFE"
  | "APPDATA_ROW_UNREADABLE"
  | "APPDATA_SHAPE_UNKNOWN"
  | "APPDATA_PAGE_STALE"
  | "APPDATA_MIGRATION_INVALID"
  | "SESSION_FORK_INVALID"
  | "SESSION_EXPORT_INVALID"
  | "CONTEXT_COMPACTION_INVALID"
  | "MODEL_PROMPT_CACHE_UNAVAILABLE"
  | "MODEL_BUDGET_EXCEEDED"
  | "FIXTURE_NOT_USABLE"
  | "CANCELLED"
  | "ROOT_PATH_DENIED"
  | "ROOT_PATH_PROTECTED"
  | "ROOT_NOT_FOUND"
  | "WORKSPACE_READ_FAILED"
  | "CHECKPOINT_NOT_FOUND"
  | "COMMAND_FAILED"
  | "COMMAND_DENIED"
  | "PATCH_APPLY_FAILED"
  | "PATCH_BASE_CHANGED"
  | "TOOL_UNKNOWN"
  | "CONTEXT_PROJECT_UNTRUSTED"
  | "CONTEXT_RULE_CONFLICT"
  | "CONTEXT_BUDGET_EXCEEDED"
  | "CONTEXT_SOURCE_MISSING"
  | "TOOL_OBSERVATION_LATE"
  | "TOOL_PARALLEL_LIMIT"
  | "TOOL_ARGUMENTS_INVALID"
  | "TOOL_UNAVAILABLE"
  | "TOOL_REGISTRATION_INVALID"
  | "TOOL_FAILED";

export interface PrologueError extends Error {
  readonly name: "PrologueError";
  readonly code: PrologueErrorCode;
  readonly safeMessage: string;
}

const CODES: ReadonlySet<string> = new Set([
  "RUNTIME_OPTIONS_INVALID",
  "RUNTIME_NOT_READY",
  "RUNTIME_IDEMPOTENCY_CONFLICT",
  "RUNTIME_MODULE_UNAVAILABLE",
  "RUNTIME_HARD_BOUNDARY_LOCKED",
  "HOST_TRANSPORT_UNAVAILABLE",
  "HOST_RESPONSE_INVALID",
  "HOST_PROTOCOL_MISMATCH",
  "HOST_CAPABILITY_MISSING",
  "CREDENTIAL_WRITE_FAILED",
  "CREDENTIAL_USE_TOKEN_SPENT",
  "CREDENTIAL_USE_TOKEN_EXPIRED",
  "MODEL_PROTOCOL_UNSUPPORTED",
  "MODEL_PARAM_UNSUPPORTED",
  "MODEL_REQUEST_TOO_LARGE",
  "MODEL_REQUEST_INVALID",
  "MODEL_PURPOSE_AMBIGUOUS",
  "MODEL_NOT_FOUND",
  "MODEL_HTTP_ERROR",
  "MODEL_NETWORK_FAILED",
  "NETWORK_TARGET_DENIED",
  "NETWORK_CHANNEL_DENIED",
  "NETWORK_CREDENTIAL_ORIGIN_MISMATCH",
  "STORAGE_KEY_INVALID",
  "STORAGE_CONFLICT",
  "STORAGE_ENCRYPTION_UNAVAILABLE",
  "STORAGE_QUOTA_EXCEEDED",
  "STORAGE_RECONCILE_REQUIRED",
  "STORAGE_NOT_FOUND",
  "RUN_NOT_RUNNING",
  "AGENT_CONTROL_INVALID",
  "AGENT_TOOL_NOT_ALLOWED",
  "AGENT_START_WIDENS_ACCESS",
  "AGENT_START_INVALID",
  "AGENT_LEAVE_PLAN_STALE",
  "AGENT_MODE_UNAVAILABLE",
  "AGENT_MODE_UNKNOWN",
  "SESSION_NOT_ACTIVE",
  "SESSION_PURGE_PREVIEW_STALE",
  "RUN_NOT_REPLAYABLE",
  "RESOURCE_DECLARATION_INVALID",
  "EFFECT_RECONCILE_REQUIRED",
  "EFFECT_ALREADY_DISPATCHED",
  "EFFECT_NOT_AUTHORIZED",
  "PENDING_EXPIRED",
  "PENDING_ALREADY_SETTLED",
  "PENDING_KIND_MISMATCH",
  "POLICY_DENIED",
  "POLICY_RULE_INVALID",
  "POSTURE_COMBINATION_INVALID",
  "RESOURCE_LIMIT_EXCEEDED",
  "RESOURCE_NOT_PUBLISHED",
  "RESOURCE_INTAKE_DENIED",
  "RESOURCE_BATCH_FAILED",
  "RESOURCE_HOST_BACKED",
  "RESOURCE_LINEAGE_MISMATCH",
  "RESOURCE_LINEAGE_BROKEN",
  "RESOURCE_EXPIRED",
  "FUNCTION_CONTRACT_NOT_FOUND",
  "FUNCTION_CONTRACT_NOT_ATTACHED",
  "FUNCTION_CONTRACT_CONFLICT",
  "FUNCTION_INPUT_INVALID",
  "FUNCTION_OUTPUT_INVALID",
  "FUNCTION_IDEMPOTENCY_CONFLICT",
  "FUNCTION_RUN_FAILED",
  "FUNCTION_RUN_NOT_REPLAYABLE",
  "APPDATA_COLLECTION_NOT_FOUND",
  "APPDATA_COLLECTION_CONFLICT",
  "APPDATA_HEADER_UNSAFE",
  "APPDATA_ROW_UNREADABLE",
  "APPDATA_SHAPE_UNKNOWN",
  "APPDATA_PAGE_STALE",
  "APPDATA_MIGRATION_INVALID",
  "SESSION_FORK_INVALID",
  "SESSION_EXPORT_INVALID",
  "CONTEXT_COMPACTION_INVALID",
  "MODEL_PROMPT_CACHE_UNAVAILABLE",
  "MODEL_BUDGET_EXCEEDED",
  "FIXTURE_NOT_USABLE",
  "CANCELLED",
  "ROOT_PATH_DENIED",
  "ROOT_PATH_PROTECTED",
  "ROOT_NOT_FOUND",
  "WORKSPACE_READ_FAILED",
  "CHECKPOINT_NOT_FOUND",
  "COMMAND_FAILED",
  "COMMAND_DENIED",
  "PATCH_APPLY_FAILED",
  "PATCH_BASE_CHANGED",
  "TOOL_UNKNOWN",
  "CONTEXT_PROJECT_UNTRUSTED",
  "CONTEXT_RULE_CONFLICT",
  "CONTEXT_BUDGET_EXCEEDED",
  "CONTEXT_SOURCE_MISSING",
  "TOOL_OBSERVATION_LATE",
  "TOOL_PARALLEL_LIMIT",
  "TOOL_ARGUMENTS_INVALID",
  "TOOL_UNAVAILABLE",
  "TOOL_REGISTRATION_INVALID",
  "TOOL_FAILED",
]);

export function createPrologueError(
  code: PrologueErrorCode,
  safeMessage: string,
): PrologueError {
  const error = new Error(safeMessage) as PrologueError;
  Object.defineProperties(error, {
    name: { value: "PrologueError", enumerable: true },
    code: { value: code, enumerable: true },
    safeMessage: { value: safeMessage, enumerable: true },
  });
  return error;
}

export function isPrologueError(value: unknown): value is PrologueError {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { name?: unknown }).name === "PrologueError" &&
    typeof (value as { code?: unknown }).code === "string" &&
    CODES.has((value as { code: string }).code)
  );
}

export function errorFromUnknown(value: unknown): PrologueError {
  if (isPrologueError(value)) {
    return value;
  }
  if (value instanceof Error && typeof (value as unknown as { code?: unknown }).code === "string") {
    const code = (value as unknown as { code: string }).code;
    if (CODES.has(code)) {
      return createPrologueError(code as PrologueErrorCode, publicMessage(value.message));
    }
  }
  if (typeof value === "object" && value !== null && "code" in value) {
    const code = (value as { code: unknown }).code;
    const message = (value as { message?: unknown }).message;
    if (typeof code === "string" && CODES.has(code)) {
      return createPrologueError(
        code as PrologueErrorCode,
        publicMessage(typeof message === "string" ? message : code),
      );
    }
  }
  return createPrologueError("HOST_RESPONSE_INVALID", describeUnknown(value));
}

function describeUnknown(value: unknown): string {
  if (typeof value === "string" && value.length > 0) {
    return publicMessage(redact(value));
  }
  if (value instanceof Error && value.message.length > 0) {
    return publicMessage(redact(value.message));
  }
  if (typeof value === "object" && value !== null) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) {
      return publicMessage(redact(message));
    }
  }
  return "Host returned an unusable response.";
}

function redact(message: string): string {
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/sk-[A-Za-z0-9._-]+/g, "[redacted]");
}

function publicMessage(message: string): string {
  if (message.length > 240) {
    return `${message.slice(0, 240)}…`;
  }
  return message;
}
