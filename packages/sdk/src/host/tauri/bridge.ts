import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError, RuntimeHostErrorCode } from "../errors.js";
import type { OwnerScope, ExactRef } from "../contract.js";
import { decodeAuthorizedRootTransport } from "./authorized-root.js";
import { decodeFileReadTransport } from "./files.js";
import { decodeFileWriteTransport } from "./file-write.js";
import { decodeAuthorizationGrantTransport } from "./authorization-grant.js";
import { decodeDispatchFenceTransport } from "./dispatch-fence.js";
import { decodeHostSandboxTransport } from "./host-sandbox.js";

import { decodePolicyReceiptTransport } from "./policy-receipt.js";
import { decodeCommandTransport } from "./command.js";

const WIRE_SCHEMA_VERSION = 1 as const;
const HANDSHAKE_COMMAND = "plugin:prologue-host|handshake_v1";
const CLOCK_SAMPLE_COMMAND = "plugin:prologue-host|clock_sample_v1";
const ATOMIC_BATCH_COMMAND = "plugin:prologue-host|atomic_batch_v1";
const ATOMIC_COMMIT_COMMAND = "plugin:prologue-host|atomic_commit_v1";
const ATOMIC_GET_COMMAND = "plugin:prologue-host|atomic_get_v1";
const ATOMIC_LIST_COMMAND = "plugin:prologue-host|atomic_list_v1";
const JOURNAL_APPEND_COMMAND = "plugin:prologue-host|journal_append_v1";
const JOURNAL_READ_COMMAND = "plugin:prologue-host|journal_read_v1";
const LEASE_ACQUIRE_COMMAND = "plugin:prologue-host|lease_acquire_v1";
const LEASE_RELEASE_COMMAND = "plugin:prologue-host|lease_release_v1";
const LEASE_RENEW_COMMAND = "plugin:prologue-host|lease_renew_v1";
const SECURE_AUTHORIZE_USE_COMMAND = "plugin:prologue-host|secure_authorize_use_v1";
const SECURE_DESTROY_COMMAND = "plugin:prologue-host|secure_destroy_v1";
const SECURE_PROVISION_KEY_SCOPE_COMMAND = "plugin:prologue-host|secure_provision_key_scope_v1";
const SECURE_WRITE_COMMAND = "plugin:prologue-host|secure_write_v1";
const SECURE_BEGIN_STAGE_COMMAND = "plugin:prologue-host|secure_begin_stage_v1";
const SECURE_INSPECT_STAGE_COMMAND = "plugin:prologue-host|secure_inspect_stage_v1";
const SECURE_LIST_UNPUBLISHED_COMMAND = "plugin:prologue-host|secure_list_unpublished_v1";
const SECURE_PUBLISH_COMMAND = "plugin:prologue-host|secure_publish_v1";
const SCHEMA_APPLY_COMMAND = "plugin:prologue-host|schema_apply_v1";
const SCHEMA_INSPECT_COMMAND = "plugin:prologue-host|schema_inspect_v1";
const ROOT_INSPECT_COMMAND = "plugin:prologue-host|root_inspect_v1";
const ROOT_REAUTHORIZE_COMMAND = "plugin:prologue-host|root_reauthorize_v1";
const ROOT_REQUEST_COMMAND = "plugin:prologue-host|root_request_v1";
const ROOT_REVOKE_COMMAND = "plugin:prologue-host|root_revoke_v1";
const POLICY_RECEIPT_INSPECT_COMMAND = "plugin:prologue-host|policy_receipt_inspect_v1";
const POLICY_RECEIPT_ISSUE_COMMAND = "plugin:prologue-host|policy_receipt_issue_v1";
const POLICY_RECEIPT_REVOKE_COMMAND = "plugin:prologue-host|policy_receipt_revoke_v1";
const PERMISSION_RULE_SET_REFERENCE_INSPECT_COMMAND = "plugin:prologue-host|permission_rule_set_reference_inspect_v1";
const PERMISSION_RULE_SET_TOMBSTONE_COMMAND = "plugin:prologue-host|permission_rule_set_tombstone_v1";
const PERMISSION_SNAPSHOT_GET_COMMAND = "plugin:prologue-host|permission_snapshot_get_v1";
const PERMISSION_SNAPSHOT_PUBLISH_COMMAND = "plugin:prologue-host|permission_snapshot_publish_v1";
const FILE_LIST_COMMAND = "plugin:prologue-host|file_list_v1";
const FILE_FIND_COMMAND = "plugin:prologue-host|file_find_v1";
const FILE_GREP_COMMAND = "plugin:prologue-host|file_grep_v1";
const FILE_READ_TEXT_COMMAND = "plugin:prologue-host|file_read_text_v1";
const FILE_PREPARE_PATCH_COMMAND = "plugin:prologue-host|file_prepare_patch_v1";
const FILE_COMMIT_PATCH_COMMAND = "plugin:prologue-host|file_commit_patch_v1";
const DISPATCH_FENCE_INSPECT_COMMAND = "plugin:prologue-host|dispatch_fence_inspect_v1";
const DISPATCH_FENCE_ISSUE_COMMAND = "plugin:prologue-host|dispatch_fence_issue_v1";
const DISPATCH_FENCE_REVOKE_COMMAND = "plugin:prologue-host|dispatch_fence_revoke_v1";
const AUTHORIZATION_GRANT_INSPECT_COMMAND = "plugin:prologue-host|authorization_grant_inspect_v1";
const AUTHORIZATION_GRANT_ISSUE_COMMAND = "plugin:prologue-host|authorization_grant_issue_v1";
const AUTHORIZATION_GRANT_REVOKE_COMMAND = "plugin:prologue-host|authorization_grant_revoke_v1";
const HOST_SANDBOX_APPLY_COMMAND = "plugin:prologue-host|host_sandbox_apply_v1";
const HOST_SANDBOX_ASSERT_COMMAND = "plugin:prologue-host|host_sandbox_assert_v1";
const HOST_SANDBOX_CAPABILITIES_COMMAND = "plugin:prologue-host|host_sandbox_capabilities_v1";
const HOST_SANDBOX_REVOKE_COMMAND = "plugin:prologue-host|host_sandbox_revoke_v1";
const MODEL_NETWORK_CANCEL_COMMAND = "plugin:prologue-host|model_network_cancel_v1";
const MODEL_NETWORK_EXECUTE_COMMAND = "plugin:prologue-host|model_network_execute_v1";
const MODEL_NETWORK_INSPECT_COMMAND = "plugin:prologue-host|model_network_inspect_v1";
const MODEL_NETWORK_PREPARE_COMMAND = "plugin:prologue-host|model_network_prepare_v1";
const EXECUTE_PROGRAM_COMMAND = "plugin:prologue-host|execute_program_v1";
const CANCEL_PROGRAM_COMMAND = "plugin:prologue-host|cancel_program_v1";
const ITEM04_SESSION_GET_COMMAND = "plugin:prologue-host|item04_session_get_v1";
const ITEM04_SESSION_COMMIT_COMMAND = "plugin:prologue-host|item04_session_commit_v1";
const ITEM04_RESULT_RESOURCE_CAPABILITIES_COMMAND = "plugin:prologue-host|item04_result_resource_capabilities_v1";
const ITEM04_RESULT_RESOURCE_INSPECT_WRITE_COMMAND = "plugin:prologue-host|item04_result_resource_inspect_write_v1";
const ITEM04_RESULT_RESOURCE_BEGIN_STAGE_COMMAND = "plugin:prologue-host|item04_result_resource_begin_stage_v1";
const ITEM04_RESULT_RESOURCE_APPEND_CHUNK_COMMAND = "plugin:prologue-host|item04_result_resource_append_chunk_v1";
const ITEM04_RESULT_RESOURCE_FINALIZE_INDEX_COMMAND = "plugin:prologue-host|item04_result_resource_finalize_index_v1";
const ITEM04_RESULT_RESOURCE_PUBLISH_COMMAND = "plugin:prologue-host|item04_result_resource_publish_v1";
const ITEM04_RESULT_RESOURCE_GET_PUBLISHED_COMMAND = "plugin:prologue-host|item04_result_resource_get_published_v1";
const ITEM04_RESULT_RESOURCE_GET_CONTROL_COMMAND = "plugin:prologue-host|item04_result_resource_get_control_v1";
const ITEM04_RESULT_RESOURCE_LIST_PUBLISHED_COMMAND = "plugin:prologue-host|item04_result_resource_list_published_v1";
const ITEM04_RESULT_RESOURCE_READ_CHUNK_COMMAND = "plugin:prologue-host|item04_result_resource_read_chunk_v1";

const ERROR_CODES: readonly RuntimeHostErrorCode[] = [
  "RUNTIME_OPTIONS_INVALID", "RUNTIME_IDENTITY_REJECTED", "STORAGE_OPEN_FAILED",
  "RUNTIME_FAILED", "RUNTIME_CANCELLED", "RUNTIME_STARTUP_TIMEOUT",
  "RUNTIME_CAPABILITY_UNAVAILABLE", "HOST_PROTOCOL_INCOMPATIBLE",
  "HOST_MANIFEST_INVALID", "HOST_CAPABILITY_MISSING", "HOST_COMMAND_MISSING",
  "HOST_TRANSPORT_UNAVAILABLE", "HOST_RESPONSE_INVALID", "NOT_FOUND",
  "REVISION_CONFLICT", "CURSOR_INVALID", "STORAGE_CORRUPT", "STORAGE_UNAVAILABLE",
  "SEQUENCE_CONFLICT", "LEASE_HELD", "LEASE_LOST", "CLOCK_UNSAFE",
  "SECURE_CONTENT_UNAVAILABLE", "AAD_MISMATCH", "KEY_NOT_FOUND", "PURGE_UNCERTAIN",
  "IDEMPOTENCY_CONFLICT", "SHUTDOWN_TIMEOUT", "SHUTDOWN_INCOMPLETE", "RUNTIME_NOT_READY",
  "SCHEMA_NEWER_THAN_RUNTIME", "SCHEMA_PATH_UNAVAILABLE", "MIGRATION_LEASE_LOST",
  "MIGRATION_STEP_FAILED",
];

const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

export type TauriSecureProvisionKeyScopeInputV1 = Readonly<{
  owner: OwnerScope;
  aad: string;
  purpose: "session";
  idempotencyKey: string;
}>;

export type TauriSecureProvisionKeyScopeReceiptV1 = Readonly<{
  ref: ExactRef<"secure-content">;
  digest: `sha256:${string}`;
}>;

export type TauriBridge = Readonly<{
  handshake(input: unknown): Promise<unknown>;
  clockSample(input: unknown): Promise<unknown>;
  atomicCommit(input: unknown): Promise<unknown>;
  atomicGet(input: unknown): Promise<unknown>;
  atomicList(input: unknown): Promise<unknown>;
  journalAppend(input: unknown): Promise<unknown>;
  journalRead(input: unknown): Promise<unknown>;
  leaseAcquire(input: unknown): Promise<unknown>;
  leaseRelease(input: unknown): Promise<unknown>;
  leaseRenew(input: unknown): Promise<unknown>;
  secureAuthorizeUse(input: unknown): Promise<unknown>;
  secureDestroy(input: unknown): Promise<unknown>;
  secureProvisionKeyScope(input: TauriSecureProvisionKeyScopeInputV1): Promise<unknown>;
  secureWrite(input: unknown): Promise<unknown>;
  secureBeginStage(input: unknown): Promise<unknown>;
  secureInspectStage(input: unknown): Promise<unknown>;
  secureListUnpublished(input: unknown): Promise<unknown>;
  securePublish(input: unknown): Promise<unknown>;
  schemaApply(input: unknown): Promise<unknown>;
  schemaInspect(input: unknown): Promise<unknown>;
  rootInspect(input: unknown): Promise<unknown>;
  rootReauthorize(input: unknown): Promise<unknown>;
  rootRequest(input: unknown): Promise<unknown>;
  rootRevoke(input: unknown): Promise<unknown>;
  policyReceiptInspect(input: unknown): Promise<unknown>;
  policyReceiptIssue(input: unknown): Promise<unknown>;
  policyReceiptRevoke(input: unknown): Promise<unknown>;
  permissionRuleSetReferenceInspect(input: unknown): Promise<unknown>;
  permissionRuleSetTombstone(input: unknown): Promise<unknown>;
  permissionSnapshotGet(input: unknown): Promise<unknown>;
  permissionSnapshotPublish(input: unknown): Promise<unknown>;
  fileList(input: unknown): Promise<unknown>;
  fileFind(input: unknown): Promise<unknown>;
  fileGrep(input: unknown): Promise<unknown>;
  fileReadText(input: unknown): Promise<unknown>;
  filePreparePatch(input: unknown): Promise<unknown>;
  fileCommitPatch(input: unknown): Promise<unknown>;
  dispatchFenceInspect(input: unknown): Promise<unknown>;
  dispatchFenceIssue(input: unknown): Promise<unknown>;
  dispatchFenceRevoke(input: unknown): Promise<unknown>;
  authorizationGrantInspect(input: unknown): Promise<unknown>;
  authorizationGrantIssue(input: unknown): Promise<unknown>;
  authorizationGrantRevoke(input: unknown): Promise<unknown>;
  hostSandboxApply(input: unknown): Promise<unknown>;
  hostSandboxAssert(input: unknown): Promise<unknown>;
  hostSandboxCapabilities(input: unknown): Promise<unknown>;
  hostSandboxRevoke(input: unknown): Promise<unknown>;
  modelNetworkCancel(input: unknown): Promise<unknown>;
  modelNetworkExecute(input: unknown, frames?: unknown): Promise<unknown>;
  modelNetworkInspect(input: unknown): Promise<unknown>;
  modelNetworkPrepare(input: unknown): Promise<unknown>;
  executeProgram(input: unknown): Promise<unknown>;
  cancelProgram(input: unknown): Promise<unknown>;
  item04SessionGet(input: unknown): Promise<unknown>;
  item04SessionCommit(input: unknown): Promise<unknown>;
  item04ResultResourceCapabilities(input: unknown): Promise<unknown>;
  item04ResultResourceInspectWrite(input: unknown): Promise<unknown>;
  item04ResultResourceBeginStage(input: unknown): Promise<unknown>;
  item04ResultResourceAppendChunk(input: unknown): Promise<unknown>;
  item04ResultResourceFinalizeIndex(input: unknown): Promise<unknown>;
  item04ResultResourcePublish(input: unknown): Promise<unknown>;
  item04ResultResourceGetPublished(input: unknown): Promise<unknown>;
  item04ResultResourceGetControl(input: unknown): Promise<unknown>;
  item04ResultResourceListPublished(input: unknown): Promise<unknown>;
  item04ResultResourceReadChunk(input: unknown): Promise<unknown>;
  atomicBatch(input: unknown): Promise<unknown>;
}>;

type TauriBridgeTransport = Readonly<{
  handshake(payload: unknown): Promise<unknown>;
  clockSample(payload: unknown): Promise<unknown>;
  atomicCommit(payload: unknown): Promise<unknown>;
  atomicGet(payload: unknown): Promise<unknown>;
  atomicList(payload: unknown): Promise<unknown>;
  journalAppend(payload: unknown): Promise<unknown>;
  journalRead(payload: unknown): Promise<unknown>;
  leaseAcquire(payload: unknown): Promise<unknown>;
  leaseRelease(payload: unknown): Promise<unknown>;
  leaseRenew(payload: unknown): Promise<unknown>;
  secureAuthorizeUse(payload: unknown): Promise<unknown>;
  secureDestroy(payload: unknown): Promise<unknown>;
  secureProvisionKeyScope(payload: unknown): Promise<unknown>;
  secureWrite(payload: unknown): Promise<unknown>;
  secureBeginStage(payload: unknown): Promise<unknown>;
  secureInspectStage(payload: unknown): Promise<unknown>;
  secureListUnpublished(payload: unknown): Promise<unknown>;
  securePublish(payload: unknown): Promise<unknown>;
  schemaApply(payload: unknown): Promise<unknown>;
  schemaInspect(payload: unknown): Promise<unknown>;
  rootInspect(payload: unknown): Promise<unknown>;
  rootReauthorize(payload: unknown): Promise<unknown>;
  rootRequest(payload: unknown): Promise<unknown>;
  rootRevoke(payload: unknown): Promise<unknown>;
  policyReceiptInspect(payload: unknown): Promise<unknown>;
  policyReceiptIssue(payload: unknown): Promise<unknown>;
  policyReceiptRevoke(payload: unknown): Promise<unknown>;
  permissionRuleSetReferenceInspect(payload: unknown): Promise<unknown>;
  permissionRuleSetTombstone(payload: unknown): Promise<unknown>;
  permissionSnapshotGet(payload: unknown): Promise<unknown>;
  permissionSnapshotPublish(payload: unknown): Promise<unknown>;
  fileList(payload: unknown): Promise<unknown>;
  fileFind(payload: unknown): Promise<unknown>;
  fileGrep(payload: unknown): Promise<unknown>;
  fileReadText(payload: unknown): Promise<unknown>;
  filePreparePatch(payload: unknown): Promise<unknown>;
  fileCommitPatch(payload: unknown): Promise<unknown>;
  dispatchFenceInspect(payload: unknown): Promise<unknown>;
  dispatchFenceIssue(payload: unknown): Promise<unknown>;
  dispatchFenceRevoke(payload: unknown): Promise<unknown>;
  authorizationGrantInspect(payload: unknown): Promise<unknown>;
  authorizationGrantIssue(payload: unknown): Promise<unknown>;
  authorizationGrantRevoke(payload: unknown): Promise<unknown>;
  hostSandboxApply(payload: unknown): Promise<unknown>;
  hostSandboxAssert(payload: unknown): Promise<unknown>;
  hostSandboxCapabilities(payload: unknown): Promise<unknown>;
  hostSandboxRevoke(payload: unknown): Promise<unknown>;
  modelNetworkCancel(payload: unknown): Promise<unknown>;
  modelNetworkExecute(payload: unknown): Promise<unknown>;
  modelNetworkInspect(payload: unknown): Promise<unknown>;
  modelNetworkPrepare(payload: unknown): Promise<unknown>;
  executeProgram(payload: unknown): Promise<unknown>;
  cancelProgram(payload: unknown): Promise<unknown>;
  item04SessionGet(payload: unknown): Promise<unknown>;
  item04SessionCommit(payload: unknown): Promise<unknown>;
  item04ResultResourceCapabilities(payload: unknown): Promise<unknown>;
  item04ResultResourceInspectWrite(payload: unknown): Promise<unknown>;
  item04ResultResourceBeginStage(payload: unknown): Promise<unknown>;
  item04ResultResourceAppendChunk(payload: unknown): Promise<unknown>;
  item04ResultResourceFinalizeIndex(payload: unknown): Promise<unknown>;
  item04ResultResourcePublish(payload: unknown): Promise<unknown>;
  item04ResultResourceGetPublished(payload: unknown): Promise<unknown>;
  item04ResultResourceGetControl(payload: unknown): Promise<unknown>;
  item04ResultResourceListPublished(payload: unknown): Promise<unknown>;
  item04ResultResourceReadChunk(payload: unknown): Promise<unknown>;
  atomicBatch(payload: unknown): Promise<unknown>;
}>;

const BRIDGE_METHOD_NAMES = [
  "handshake", "clockSample", "atomicCommit", "atomicGet", "atomicList",
  "journalAppend", "journalRead", "leaseAcquire", "leaseRelease", "leaseRenew",
  "secureAuthorizeUse", "secureDestroy", "secureProvisionKeyScope", "secureWrite",
  "schemaApply", "schemaInspect", "rootInspect", "rootReauthorize", "rootRequest", "rootRevoke",
  "policyReceiptInspect", "policyReceiptIssue", "policyReceiptRevoke",
  "permissionRuleSetReferenceInspect", "permissionRuleSetTombstone",
  "permissionSnapshotGet", "permissionSnapshotPublish",
  "fileList", "fileFind", "fileGrep", "fileReadText",
  "filePreparePatch", "fileCommitPatch",
  "dispatchFenceInspect", "dispatchFenceIssue", "dispatchFenceRevoke",
  "authorizationGrantInspect", "authorizationGrantIssue", "authorizationGrantRevoke",
  "hostSandboxApply", "hostSandboxAssert", "hostSandboxCapabilities", "hostSandboxRevoke",
  "modelNetworkCancel", "modelNetworkExecute", "modelNetworkInspect", "modelNetworkPrepare",
  "executeProgram", "cancelProgram",
  "item04SessionGet", "item04SessionCommit",
  "item04ResultResourceCapabilities", "item04ResultResourceInspectWrite",
  "item04ResultResourceBeginStage", "item04ResultResourceAppendChunk",
  "item04ResultResourceFinalizeIndex", "item04ResultResourcePublish",
  "item04ResultResourceGetPublished", "item04ResultResourceGetControl",
  "item04ResultResourceListPublished", "item04ResultResourceReadChunk",
  "secureBeginStage", "secureInspectStage", "secureListUnpublished", "securePublish",
  "atomicBatch",
] as const;

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) {
    return false;
  }
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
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
    return values;
  } catch {
    return undefined;
  }
}

function isSafeRef(input: unknown): input is string {
  return typeof input === "string" && new TextEncoder().encode(input).byteLength <= 256 && SAFE_REF_PATTERN.test(input);
}

function isCurrentRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= 0 && input <= 2_147_483_647;
}

function isRuntimeCode(input: unknown): input is RuntimeHostErrorCode {
  return typeof input === "string" && ERROR_CODES.includes(input as RuntimeHostErrorCode);
}

function makeWireEnvelope(payload: unknown): Readonly<{ schemaVersion: 1; payload: unknown }> {
  return Object.freeze({ schemaVersion: WIRE_SCHEMA_VERSION, payload });
}

function makeExecuteEnvelope(payload: unknown, frames?: unknown): Readonly<{
  schemaVersion: 1;
  payload: unknown;
  frames: unknown;
}> {
  return Object.freeze({
    schemaVersion: WIRE_SCHEMA_VERSION,
    payload,
    frames: frames ?? Object.freeze({ kind: "frames" as const }),
  });
}

function parseWireError(input: unknown): RuntimeHostError {
  const optional = readWireErrorOptional(input);
  if (!optional || !isRuntimeCode(optional.code) || !matchesErrorPolicy(optional.code, optional.retry, optional.recovery)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
  if (optional.safeRef !== undefined) {
    if (!isSafeRef(optional.safeRef)) {
      throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    context.safeRef = optional.safeRef;
  }
  if (optional.causeRef !== undefined) {
    if (!isSafeRef(optional.causeRef)) {
      throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    context.causeRef = optional.causeRef;
  }
  if (optional.currentRevision !== undefined) {
    if (!isCurrentRevision(optional.currentRevision)) {
      throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    context.currentRevision = optional.currentRevision;
  }
  if ((optional.code === "REVISION_CONFLICT") !== (optional.currentRevision !== undefined)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return createRuntimeHostError(optional.code, context);
}

function matchesErrorPolicy(code: RuntimeHostErrorCode, retry: unknown, recovery: unknown): boolean {
  const expected = (() => {
    switch (code) {
      case "RUNTIME_OPTIONS_INVALID": return ["never", "fix_input"] as const;
      case "RUNTIME_IDENTITY_REJECTED": return ["never", "reopen_runtime"] as const;
      case "STORAGE_OPEN_FAILED": return ["never", "manual_storage_repair"] as const;
      case "RUNTIME_FAILED": case "RUNTIME_CANCELLED": case "RUNTIME_STARTUP_TIMEOUT": return ["never", "reopen_runtime"] as const;
      case "RUNTIME_CAPABILITY_UNAVAILABLE": return ["after_capability_change", "upgrade_host"] as const;
      case "HOST_PROTOCOL_INCOMPATIBLE": case "HOST_MANIFEST_INVALID": return ["never", "upgrade_host"] as const;
      case "HOST_CAPABILITY_MISSING": case "HOST_COMMAND_MISSING": case "SECURE_CONTENT_UNAVAILABLE": return ["after_capability_change", "upgrade_host"] as const;
      case "HOST_TRANSPORT_UNAVAILABLE": case "HOST_RESPONSE_INVALID": case "STORAGE_UNAVAILABLE": case "CLOCK_UNSAFE": return ["after_restart", "reopen_runtime"] as const;
      case "NOT_FOUND": case "REVISION_CONFLICT": case "SEQUENCE_CONFLICT": case "LEASE_LOST": case "KEY_NOT_FOUND": return ["never", "retry_with_current_state"] as const;
      case "CURSOR_INVALID": case "AAD_MISMATCH": case "IDEMPOTENCY_CONFLICT": return ["never", "fix_input"] as const;
      case "STORAGE_CORRUPT": case "MIGRATION_STEP_FAILED": return ["never", "manual_storage_repair"] as const;
      case "LEASE_HELD": case "RUNTIME_NOT_READY": return ["same_input", "retry_with_current_state"] as const;
      case "PURGE_UNCERTAIN": return ["never", "reconcile_purge"] as const;
      case "SHUTDOWN_TIMEOUT": return ["never", "reopen_runtime"] as const;
      case "SHUTDOWN_INCOMPLETE": return ["after_restart", "reopen_runtime"] as const;
      case "SCHEMA_NEWER_THAN_RUNTIME": case "SCHEMA_PATH_UNAVAILABLE": return ["never", "upgrade_runtime"] as const;
      case "MIGRATION_LEASE_LOST": return ["never", "retry_with_current_state"] as const;
    }
  })();
  return retry === expected[0] && recovery === expected[1];
}

function readWireErrorOptional(input: unknown): Readonly<{
  code: unknown;
  retry: unknown;
  recovery: unknown;
  safeRef?: unknown;
  causeRef?: unknown;
  currentRevision?: unknown;
}> | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const allowed = ["code", "retry", "recovery", "safeRef", "causeRef", "currentRevision"];
    if (
      ownKeys.length < 3 || ownKeys.length > allowed.length ||
      ownKeys.some((key) => typeof key !== "string" || !allowed.includes(key))
    ) {
      return undefined;
    }
    let code: unknown;
    let retry: unknown;
    let recovery: unknown;
    let safeRef: unknown;
    let causeRef: unknown;
    let currentRevision: unknown;
    let hasCode = false;
    let hasRetry = false;
    let hasRecovery = false;
    let hasSafeRef = false;
    let hasCauseRef = false;
    let hasCurrentRevision = false;
    for (const key of ownKeys) {
      if (typeof key !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      if (key === "code") {
        code = descriptor.value;
        hasCode = true;
      } else if (key === "retry") {
        retry = descriptor.value;
        hasRetry = true;
      } else if (key === "recovery") {
        recovery = descriptor.value;
        hasRecovery = true;
      } else if (key === "safeRef") {
        safeRef = descriptor.value;
        hasSafeRef = true;
      } else if (key === "causeRef") {
        causeRef = descriptor.value;
        hasCauseRef = true;
      } else {
        currentRevision = descriptor.value;
        hasCurrentRevision = true;
      }
    }
    if (!hasCode || !hasRetry || !hasRecovery) {
      return undefined;
    }
    const result: { code: unknown; retry: unknown; recovery: unknown; safeRef?: unknown; causeRef?: unknown; currentRevision?: unknown } = {
      code,
      retry,
      recovery,
    };
    if (hasSafeRef) result.safeRef = safeRef;
    if (hasCauseRef) result.causeRef = causeRef;
    if (hasCurrentRevision) result.currentRevision = currentRevision;
    return Object.freeze(result);
  } catch {
    return undefined;
  }
}

function decodeWireEnvelope(input: unknown): unknown {
  const success = readExact(input, ["schemaVersion", "status", "value"]);
  if (success && success[0] === WIRE_SCHEMA_VERSION && success[1] === "ok") {
    return success[2];
  }
  const failure = readExact(input, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === WIRE_SCHEMA_VERSION && failure[1] === "error") {
    throw parseWireError(failure[2]);
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function decodeAtomicGetResult(input: unknown): unknown {
  if (input === null || input === undefined) return null;
  const omitted = readExact(input, ["schemaVersion", "status"]);
  if (omitted && omitted[0] === WIRE_SCHEMA_VERSION && omitted[1] === "ok") return null;
  const success = readExact(input, ["schemaVersion", "status", "value"]);
  if (success && success[0] === WIRE_SCHEMA_VERSION && success[1] === "ok" && success[2] == null) {
    return null;
  }
  return decodeWireEnvelope(input);
}

async function decodeTransport(result: Promise<unknown>): Promise<unknown> {
  try {
    return decodeWireEnvelope(await result);
  } catch (error) {
    if (isRuntimeHostError(error)) {
      throw error;
    }
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
}

async function passModelNetworkEnvelope(result: Promise<unknown>): Promise<unknown> {
  try {
    return await result;
  } catch (error) {
    if (isRuntimeHostError(error)) {
      throw error;
    }
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
}

function isRuntimeHostError(input: unknown): input is RuntimeHostError {
  try {
    if (typeof input !== "object" || input === null) return false;
    const code = Object.getOwnPropertyDescriptor(input, "code");
    return Boolean(code && "value" in code && isRuntimeCode(code.value));
  } catch {
    return false;
  }
}

export function createTauriBridge(input: TauriBridgeTransport): TauriBridge {
  const values = readExact(input, BRIDGE_METHOD_NAMES);
  if (!values || values.some((value) => typeof value !== "function")) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const transport = Object.freeze({
    handshake: values[0] as TauriBridgeTransport["handshake"],
    clockSample: values[1] as TauriBridgeTransport["clockSample"],
    atomicCommit: values[2] as TauriBridgeTransport["atomicCommit"],
    atomicGet: values[3] as TauriBridgeTransport["atomicGet"],
    atomicList: values[4] as TauriBridgeTransport["atomicList"],
    journalAppend: values[5] as TauriBridgeTransport["journalAppend"],
    journalRead: values[6] as TauriBridgeTransport["journalRead"],
    leaseAcquire: values[7] as TauriBridgeTransport["leaseAcquire"],
    leaseRelease: values[8] as TauriBridgeTransport["leaseRelease"],
    leaseRenew: values[9] as TauriBridgeTransport["leaseRenew"],
    secureAuthorizeUse: values[10] as TauriBridgeTransport["secureAuthorizeUse"],
    secureDestroy: values[11] as TauriBridgeTransport["secureDestroy"],
    secureProvisionKeyScope: values[12] as TauriBridgeTransport["secureProvisionKeyScope"],
    secureWrite: values[13] as TauriBridgeTransport["secureWrite"],
    schemaApply: values[14] as TauriBridgeTransport["schemaApply"],
    schemaInspect: values[15] as TauriBridgeTransport["schemaInspect"],
    rootInspect: values[16] as TauriBridgeTransport["rootInspect"],
    rootReauthorize: values[17] as TauriBridgeTransport["rootReauthorize"],
    rootRequest: values[18] as TauriBridgeTransport["rootRequest"],
    rootRevoke: values[19] as TauriBridgeTransport["rootRevoke"],
    policyReceiptInspect: values[20] as TauriBridgeTransport["policyReceiptInspect"],
    policyReceiptIssue: values[21] as TauriBridgeTransport["policyReceiptIssue"],
    policyReceiptRevoke: values[22] as TauriBridgeTransport["policyReceiptRevoke"],
    permissionRuleSetReferenceInspect: values[23] as TauriBridgeTransport["permissionRuleSetReferenceInspect"],
    permissionRuleSetTombstone: values[24] as TauriBridgeTransport["permissionRuleSetTombstone"],
    permissionSnapshotGet: values[25] as TauriBridgeTransport["permissionSnapshotGet"],
    permissionSnapshotPublish: values[26] as TauriBridgeTransport["permissionSnapshotPublish"],
    fileList: values[27] as TauriBridgeTransport["fileList"],
    fileFind: values[28] as TauriBridgeTransport["fileFind"],
    fileGrep: values[29] as TauriBridgeTransport["fileGrep"],
    fileReadText: values[30] as TauriBridgeTransport["fileReadText"],
    filePreparePatch: values[31] as TauriBridgeTransport["filePreparePatch"],
    fileCommitPatch: values[32] as TauriBridgeTransport["fileCommitPatch"],
    dispatchFenceInspect: values[33] as TauriBridgeTransport["dispatchFenceInspect"],
    dispatchFenceIssue: values[34] as TauriBridgeTransport["dispatchFenceIssue"],
    dispatchFenceRevoke: values[35] as TauriBridgeTransport["dispatchFenceRevoke"],
    authorizationGrantInspect: values[36] as TauriBridgeTransport["authorizationGrantInspect"],
    authorizationGrantIssue: values[37] as TauriBridgeTransport["authorizationGrantIssue"],
    authorizationGrantRevoke: values[38] as TauriBridgeTransport["authorizationGrantRevoke"],
    hostSandboxApply: values[39] as TauriBridgeTransport["hostSandboxApply"],
    hostSandboxAssert: values[40] as TauriBridgeTransport["hostSandboxAssert"],
    hostSandboxCapabilities: values[41] as TauriBridgeTransport["hostSandboxCapabilities"],
    hostSandboxRevoke: values[42] as TauriBridgeTransport["hostSandboxRevoke"],
    modelNetworkCancel: values[43] as TauriBridgeTransport["modelNetworkCancel"],
    modelNetworkExecute: values[44] as TauriBridgeTransport["modelNetworkExecute"],
    modelNetworkInspect: values[45] as TauriBridgeTransport["modelNetworkInspect"],
    modelNetworkPrepare: values[46] as TauriBridgeTransport["modelNetworkPrepare"],
    executeProgram: values[47] as TauriBridgeTransport["executeProgram"],
    cancelProgram: values[48] as TauriBridgeTransport["cancelProgram"],
    item04SessionGet: values[49] as TauriBridgeTransport["item04SessionGet"],
    item04SessionCommit: values[50] as TauriBridgeTransport["item04SessionCommit"],
    item04ResultResourceCapabilities: values[51] as TauriBridgeTransport["item04ResultResourceCapabilities"],
    item04ResultResourceInspectWrite: values[52] as TauriBridgeTransport["item04ResultResourceInspectWrite"],
    item04ResultResourceBeginStage: values[53] as TauriBridgeTransport["item04ResultResourceBeginStage"],
    item04ResultResourceAppendChunk: values[54] as TauriBridgeTransport["item04ResultResourceAppendChunk"],
    item04ResultResourceFinalizeIndex: values[55] as TauriBridgeTransport["item04ResultResourceFinalizeIndex"],
    item04ResultResourcePublish: values[56] as TauriBridgeTransport["item04ResultResourcePublish"],
    item04ResultResourceGetPublished: values[57] as TauriBridgeTransport["item04ResultResourceGetPublished"],
    item04ResultResourceGetControl: values[58] as TauriBridgeTransport["item04ResultResourceGetControl"],
    item04ResultResourceListPublished: values[59] as TauriBridgeTransport["item04ResultResourceListPublished"],
    item04ResultResourceReadChunk: values[60] as TauriBridgeTransport["item04ResultResourceReadChunk"],
    secureBeginStage: values[61] as TauriBridgeTransport["secureBeginStage"],
    secureInspectStage: values[62] as TauriBridgeTransport["secureInspectStage"],
    secureListUnpublished: values[63] as TauriBridgeTransport["secureListUnpublished"],
    securePublish: values[64] as TauriBridgeTransport["securePublish"],
    atomicBatch: values[65] as TauriBridgeTransport["atomicBatch"],
  });
  return Object.freeze({
    handshake: async (payload) => decodeTransport(transport.handshake(makeWireEnvelope(payload))),
    clockSample: async (payload) => decodeTransport(transport.clockSample(makeWireEnvelope(payload))),
    atomicCommit: async (payload) => decodeTransport(transport.atomicCommit(makeWireEnvelope(payload))),
    atomicGet: async (payload) => {
      try {
        return decodeAtomicGetResult(await transport.atomicGet(makeWireEnvelope(payload)));
      } catch (error) {
        if (isRuntimeHostError(error)) throw error;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
    },
    atomicList: async (payload) => decodeTransport(transport.atomicList(makeWireEnvelope(payload))),
    journalAppend: async (payload) => decodeTransport(transport.journalAppend(makeWireEnvelope(payload))),
    journalRead: async (payload) => decodeTransport(transport.journalRead(makeWireEnvelope(payload))),
    leaseAcquire: async (payload) => decodeTransport(transport.leaseAcquire(makeWireEnvelope(payload))),
    leaseRelease: async (payload) => decodeTransport(transport.leaseRelease(makeWireEnvelope(payload))),
    leaseRenew: async (payload) => decodeTransport(transport.leaseRenew(makeWireEnvelope(payload))),
    secureAuthorizeUse: async (payload) => decodeTransport(transport.secureAuthorizeUse(makeWireEnvelope(payload))),
    secureDestroy: async (payload) => decodeTransport(transport.secureDestroy(makeWireEnvelope(payload))),
    secureProvisionKeyScope: async (payload) => decodeTransport(transport.secureProvisionKeyScope(makeWireEnvelope(payload))),
    secureWrite: async (payload) => decodeTransport(transport.secureWrite(makeWireEnvelope(payload))),
    secureBeginStage: async (payload) => decodeTransport(transport.secureBeginStage(makeWireEnvelope(payload))),
    secureInspectStage: async (payload) => decodeTransport(transport.secureInspectStage(makeWireEnvelope(payload))),
    secureListUnpublished: async (payload) => decodeTransport(transport.secureListUnpublished(makeWireEnvelope(payload))),
    securePublish: async (payload) => decodeTransport(transport.securePublish(makeWireEnvelope(payload))),
    schemaApply: async (payload) => decodeTransport(transport.schemaApply(makeWireEnvelope(payload))),
    schemaInspect: async (payload) => decodeTransport(transport.schemaInspect(makeWireEnvelope(payload))),
    rootInspect: async (payload) => decodeAuthorizedRootTransport(transport.rootInspect(makeWireEnvelope(payload)), "inspect"),
    rootReauthorize: async (payload) => decodeAuthorizedRootTransport(transport.rootReauthorize(makeWireEnvelope(payload)), "reauthorize"),
    rootRequest: async (payload) => decodeAuthorizedRootTransport(transport.rootRequest(makeWireEnvelope(payload)), "request"),
    rootRevoke: async (payload) => decodeAuthorizedRootTransport(transport.rootRevoke(makeWireEnvelope(payload)), "revoke"),
    policyReceiptInspect: async (payload) => decodePolicyReceiptTransport(transport.policyReceiptInspect(makeWireEnvelope(payload))),
    policyReceiptIssue: async (payload) => decodePolicyReceiptTransport(transport.policyReceiptIssue(makeWireEnvelope(payload))),
    policyReceiptRevoke: async (payload) => decodePolicyReceiptTransport(transport.policyReceiptRevoke(makeWireEnvelope(payload))),
    permissionRuleSetReferenceInspect: async (payload) => decodeTransport(transport.permissionRuleSetReferenceInspect(makeWireEnvelope(payload))),
    permissionRuleSetTombstone: async (payload) => decodeTransport(transport.permissionRuleSetTombstone(makeWireEnvelope(payload))),
    permissionSnapshotGet: async (payload) => decodeTransport(transport.permissionSnapshotGet(makeWireEnvelope(payload))),
    permissionSnapshotPublish: async (payload) => decodeTransport(transport.permissionSnapshotPublish(makeWireEnvelope(payload))),
    fileList: async (payload) => decodeFileReadTransport(transport.fileList(makeWireEnvelope(payload)), "list"),
    fileFind: async (payload) => decodeFileReadTransport(transport.fileFind(makeWireEnvelope(payload)), "find"),
    fileGrep: async (payload) => decodeFileReadTransport(transport.fileGrep(makeWireEnvelope(payload)), "grep"),
    fileReadText: async (payload) => decodeFileReadTransport(transport.fileReadText(makeWireEnvelope(payload)), "readText"),
    filePreparePatch: async (payload) => decodeFileWriteTransport(transport.filePreparePatch(makeWireEnvelope(payload)), "preparePatch"),
    fileCommitPatch: async (payload) => decodeFileWriteTransport(transport.fileCommitPatch(makeWireEnvelope(payload)), "commitPatch"),
    dispatchFenceInspect: async (payload) => decodeDispatchFenceTransport(transport.dispatchFenceInspect(makeWireEnvelope(payload)), "inspect"),
    dispatchFenceIssue: async (payload) => decodeDispatchFenceTransport(transport.dispatchFenceIssue(makeWireEnvelope(payload)), "issue"),
    dispatchFenceRevoke: async (payload) => decodeDispatchFenceTransport(transport.dispatchFenceRevoke(makeWireEnvelope(payload)), "revoke"),
    authorizationGrantInspect: async (payload) => decodeAuthorizationGrantTransport(transport.authorizationGrantInspect(makeWireEnvelope(payload)), "inspect"),
    authorizationGrantIssue: async (payload) => decodeAuthorizationGrantTransport(transport.authorizationGrantIssue(makeWireEnvelope(payload)), "issue"),
    authorizationGrantRevoke: async (payload) => decodeAuthorizationGrantTransport(transport.authorizationGrantRevoke(makeWireEnvelope(payload)), "revoke"),
    hostSandboxApply: async (payload) => decodeHostSandboxTransport(transport.hostSandboxApply(makeWireEnvelope(payload)), "apply"),
    hostSandboxAssert: async (payload) => decodeHostSandboxTransport(transport.hostSandboxAssert(makeWireEnvelope(payload)), "assert"),
    hostSandboxCapabilities: async (payload) => decodeHostSandboxTransport(transport.hostSandboxCapabilities(makeWireEnvelope(payload)), "capabilities"),
    hostSandboxRevoke: async (payload) => decodeHostSandboxTransport(transport.hostSandboxRevoke(makeWireEnvelope(payload)), "revoke"),
    modelNetworkCancel: async (payload) => passModelNetworkEnvelope(transport.modelNetworkCancel(makeWireEnvelope(payload))),
    modelNetworkExecute: async (payload, frames?) => passModelNetworkEnvelope(transport.modelNetworkExecute(makeExecuteEnvelope(payload, frames))),
    modelNetworkInspect: async (payload) => passModelNetworkEnvelope(transport.modelNetworkInspect(makeWireEnvelope(payload))),
    modelNetworkPrepare: async (payload) => passModelNetworkEnvelope(transport.modelNetworkPrepare(makeWireEnvelope(payload))),
    executeProgram: async (payload) => decodeCommandTransport(transport.executeProgram(makeWireEnvelope(payload)), "execute"),
    cancelProgram: async (payload) => decodeCommandTransport(transport.cancelProgram(makeWireEnvelope(payload)), "cancel"),
    item04SessionGet: async (payload) => decodeTransport(transport.item04SessionGet(makeWireEnvelope(payload))),
    item04SessionCommit: async (payload) => decodeTransport(transport.item04SessionCommit(makeWireEnvelope(payload))),
    item04ResultResourceCapabilities: async (payload) => decodeTransport(transport.item04ResultResourceCapabilities(makeWireEnvelope(payload))),
    item04ResultResourceInspectWrite: async (payload) => decodeTransport(transport.item04ResultResourceInspectWrite(makeWireEnvelope(payload))),
    item04ResultResourceBeginStage: async (payload) => decodeTransport(transport.item04ResultResourceBeginStage(makeWireEnvelope(payload))),
    item04ResultResourceAppendChunk: async (payload) => decodeTransport(transport.item04ResultResourceAppendChunk(makeWireEnvelope(payload))),
    item04ResultResourceFinalizeIndex: async (payload) => decodeTransport(transport.item04ResultResourceFinalizeIndex(makeWireEnvelope(payload))),
    item04ResultResourcePublish: async (payload) => decodeTransport(transport.item04ResultResourcePublish(makeWireEnvelope(payload))),
    item04ResultResourceGetPublished: async (payload) => decodeTransport(transport.item04ResultResourceGetPublished(makeWireEnvelope(payload))),
    item04ResultResourceGetControl: async (payload) => decodeTransport(transport.item04ResultResourceGetControl(makeWireEnvelope(payload))),
    item04ResultResourceListPublished: async (payload) => decodeTransport(transport.item04ResultResourceListPublished(makeWireEnvelope(payload))),
    item04ResultResourceReadChunk: async (payload) => decodeTransport(transport.item04ResultResourceReadChunk(makeWireEnvelope(payload))),
    atomicBatch: async (payload) => decodeTransport(transport.atomicBatch(makeWireEnvelope(payload))),
  });
}

async function tauriInvoke(): Promise<(command: string, payload: unknown) => Promise<unknown>> {
  const core: unknown = await import("@tauri-apps/api/core");
  if (typeof core !== "object" || core === null || !("invoke" in core)) throw new Error("unavailable");
  const candidate = (core as { invoke?: unknown }).invoke;
  if (typeof candidate !== "function") throw new Error("unavailable");
  return candidate as (command: string, payload: unknown) => Promise<unknown>;
}

async function invokeHandshake(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(HANDSHAKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeClockSample(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(CLOCK_SAMPLE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAtomicCommit(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ATOMIC_COMMIT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAtomicBatch(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ATOMIC_BATCH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAtomicGet(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ATOMIC_GET_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAtomicList(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ATOMIC_LIST_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeJournalAppend(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(JOURNAL_APPEND_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeJournalRead(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(JOURNAL_READ_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeLeaseAcquire(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(LEASE_ACQUIRE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeLeaseRelease(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(LEASE_RELEASE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeLeaseRenew(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(LEASE_RENEW_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureAuthorizeUse(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_AUTHORIZE_USE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureDestroy(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_DESTROY_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureProvisionKeyScope(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_PROVISION_KEY_SCOPE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureWrite(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_WRITE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureBeginStage(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_BEGIN_STAGE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureInspectStage(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_INSPECT_STAGE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecureListUnpublished(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_LIST_UNPUBLISHED_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSecurePublish(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SECURE_PUBLISH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSchemaApply(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SCHEMA_APPLY_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeSchemaInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(SCHEMA_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeRootInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ROOT_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeRootReauthorize(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ROOT_REAUTHORIZE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeRootRequest(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ROOT_REQUEST_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeRootRevoke(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ROOT_REVOKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePolicyReceiptInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(POLICY_RECEIPT_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePolicyReceiptIssue(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(POLICY_RECEIPT_ISSUE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePolicyReceiptRevoke(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(POLICY_RECEIPT_REVOKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePermissionRuleSetReferenceInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(PERMISSION_RULE_SET_REFERENCE_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePermissionRuleSetTombstone(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(PERMISSION_RULE_SET_TOMBSTONE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePermissionSnapshotGet(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(PERMISSION_SNAPSHOT_GET_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokePermissionSnapshotPublish(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(PERMISSION_SNAPSHOT_PUBLISH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFileList(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_LIST_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFileFind(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_FIND_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFileGrep(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_GREP_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFileReadText(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_READ_TEXT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFilePreparePatch(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_PREPARE_PATCH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeFileCommitPatch(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(FILE_COMMIT_PATCH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeDispatchFenceInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(DISPATCH_FENCE_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeDispatchFenceIssue(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(DISPATCH_FENCE_ISSUE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeDispatchFenceRevoke(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(DISPATCH_FENCE_REVOKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAuthorizationGrantInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(AUTHORIZATION_GRANT_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAuthorizationGrantIssue(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(AUTHORIZATION_GRANT_ISSUE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeAuthorizationGrantRevoke(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(AUTHORIZATION_GRANT_REVOKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeHostSandboxApply(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(HOST_SANDBOX_APPLY_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeHostSandboxAssert(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(HOST_SANDBOX_ASSERT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeHostSandboxCapabilities(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(HOST_SANDBOX_CAPABILITIES_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeHostSandboxRevoke(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(HOST_SANDBOX_REVOKE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeModelNetworkCancel(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(MODEL_NETWORK_CANCEL_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
function isChannelLike(input: unknown): input is { onmessage(message: unknown): void } {
  if (typeof input !== "object" || input === null) return false;
  try {
    return typeof Reflect.get(input, "onmessage") === "function";
  } catch {
    return false;
  }
}

async function invokeModelNetworkExecute(payload: unknown): Promise<unknown> {
  try {
    const core: unknown = await import("@tauri-apps/api/core");
    const channelCtor = typeof core === "object" && core !== null && "Channel" in core
      ? (core as { Channel?: unknown }).Channel
      : undefined;
    const envelope = typeof payload === "object" && payload !== null ? payload : {};
    const schemaVersion = Object.getOwnPropertyDescriptor(envelope, "schemaVersion")?.value;
    const inner = Object.getOwnPropertyDescriptor(envelope, "payload")?.value;
    const provided = Object.getOwnPropertyDescriptor(envelope, "frames")?.value;
    const ipc = typeof channelCtor === "function"
      ? new (channelCtor as new () => { onmessage: ((message: unknown) => void) | null })()
      : isChannelLike(provided)
        ? provided
        : Object.freeze({ kind: "frames" as const });
    if (typeof channelCtor === "function" && isChannelLike(provided) && ipc !== provided) {
      (ipc as { onmessage: ((message: unknown) => void) | null }).onmessage = (message: unknown) => {
        provided.onmessage(message);
      };
    }
    return await (await tauriInvoke())(MODEL_NETWORK_EXECUTE_COMMAND, Object.freeze({
      schemaVersion: schemaVersion === 1 ? 1 : WIRE_SCHEMA_VERSION,
      payload: inner ?? payload,
      frames: ipc,
    }));
  } catch {
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
}
async function invokeModelNetworkInspect(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(MODEL_NETWORK_INSPECT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeModelNetworkPrepare(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(MODEL_NETWORK_PREPARE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeExecuteProgram(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(EXECUTE_PROGRAM_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeCancelProgram(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(CANCEL_PROGRAM_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04SessionGet(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_SESSION_GET_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04SessionCommit(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_SESSION_COMMIT_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceCapabilities(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_CAPABILITIES_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceInspectWrite(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_INSPECT_WRITE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceBeginStage(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_BEGIN_STAGE_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceAppendChunk(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_APPEND_CHUNK_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceFinalizeIndex(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_FINALIZE_INDEX_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourcePublish(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_PUBLISH_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceGetPublished(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_GET_PUBLISHED_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceGetControl(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_GET_CONTROL_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceListPublished(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_LIST_PUBLISHED_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}
async function invokeItem04ResultResourceReadChunk(payload: unknown): Promise<unknown> {
  try { return await (await tauriInvoke())(ITEM04_RESULT_RESOURCE_READ_CHUNK_COMMAND, payload); } catch { throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE"); }
}

export function createDefaultTauriBridge(): TauriBridge {
  return createTauriBridge(Object.freeze({
    handshake: invokeHandshake,
    clockSample: invokeClockSample,
    atomicCommit: invokeAtomicCommit,
    atomicGet: invokeAtomicGet,
    atomicList: invokeAtomicList,
    journalAppend: invokeJournalAppend,
    journalRead: invokeJournalRead,
    leaseAcquire: invokeLeaseAcquire,
    leaseRelease: invokeLeaseRelease,
    leaseRenew: invokeLeaseRenew,
    secureAuthorizeUse: invokeSecureAuthorizeUse,
    secureDestroy: invokeSecureDestroy,
    secureProvisionKeyScope: invokeSecureProvisionKeyScope,
    secureWrite: invokeSecureWrite,
    schemaApply: invokeSchemaApply,
    schemaInspect: invokeSchemaInspect,
    rootInspect: invokeRootInspect,
    rootReauthorize: invokeRootReauthorize,
    rootRequest: invokeRootRequest,
    rootRevoke: invokeRootRevoke,
    policyReceiptInspect: invokePolicyReceiptInspect,
    policyReceiptIssue: invokePolicyReceiptIssue,
    policyReceiptRevoke: invokePolicyReceiptRevoke,
    permissionRuleSetReferenceInspect: invokePermissionRuleSetReferenceInspect,
    permissionRuleSetTombstone: invokePermissionRuleSetTombstone,
    permissionSnapshotGet: invokePermissionSnapshotGet,
    permissionSnapshotPublish: invokePermissionSnapshotPublish,
    fileList: invokeFileList,
    fileFind: invokeFileFind,
    fileGrep: invokeFileGrep,
    fileReadText: invokeFileReadText,
    filePreparePatch: invokeFilePreparePatch,
    fileCommitPatch: invokeFileCommitPatch,
    dispatchFenceInspect: invokeDispatchFenceInspect,
    dispatchFenceIssue: invokeDispatchFenceIssue,
    dispatchFenceRevoke: invokeDispatchFenceRevoke,
    authorizationGrantInspect: invokeAuthorizationGrantInspect,
    authorizationGrantIssue: invokeAuthorizationGrantIssue,
    authorizationGrantRevoke: invokeAuthorizationGrantRevoke,
    hostSandboxApply: invokeHostSandboxApply,
    hostSandboxAssert: invokeHostSandboxAssert,
    hostSandboxCapabilities: invokeHostSandboxCapabilities,
    hostSandboxRevoke: invokeHostSandboxRevoke,
    modelNetworkCancel: invokeModelNetworkCancel,
    modelNetworkExecute: invokeModelNetworkExecute,
    modelNetworkInspect: invokeModelNetworkInspect,
    modelNetworkPrepare: invokeModelNetworkPrepare,
    executeProgram: invokeExecuteProgram,
    cancelProgram: invokeCancelProgram,
    item04SessionGet: invokeItem04SessionGet,
    item04SessionCommit: invokeItem04SessionCommit,
    item04ResultResourceCapabilities: invokeItem04ResultResourceCapabilities,
    item04ResultResourceInspectWrite: invokeItem04ResultResourceInspectWrite,
    item04ResultResourceBeginStage: invokeItem04ResultResourceBeginStage,
    item04ResultResourceAppendChunk: invokeItem04ResultResourceAppendChunk,
    item04ResultResourceFinalizeIndex: invokeItem04ResultResourceFinalizeIndex,
    item04ResultResourcePublish: invokeItem04ResultResourcePublish,
    item04ResultResourceGetPublished: invokeItem04ResultResourceGetPublished,
    item04ResultResourceGetControl: invokeItem04ResultResourceGetControl,
    item04ResultResourceListPublished: invokeItem04ResultResourceListPublished,
    item04ResultResourceReadChunk: invokeItem04ResultResourceReadChunk,
    secureBeginStage: invokeSecureBeginStage,
    secureInspectStage: invokeSecureInspectStage,
    secureListUnpublished: invokeSecureListUnpublished,
    securePublish: invokeSecurePublish,
    atomicBatch: invokeAtomicBatch,
  }));
}
