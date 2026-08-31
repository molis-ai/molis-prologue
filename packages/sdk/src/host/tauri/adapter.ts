import { assertClockContinuity, validateClockReading } from "../../kernel/clock.js";
import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError, RuntimeHostErrorCode } from "../errors.js";
import { validateHostHandshakeReceipt } from "../manifest.js";
import {
  createSecureContentBoundary,
  snapshotSecureDestroyInput,
} from "../secure-content.js";
import {
  RECOVERY_INSPECTION,
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../recovery-inspection.js";
import type {
  AtomicCommitRecoveryInput,
  AtomicCommitRecoveryInspection,
  AtomicTargetFact,
  MutationRecoveryInspectionPort,
  RecoveryCapableHost,
  SchemaApplyRecoveryInspection,
  SecureDestroyRecoveryInspection,
  SecureContentPublishRecoveryInputV1,
  SecureContentPublishRecoveryInspectionV1,
  SecureContentStageRecoveryInputV1,
  SecureContentStageRecoveryInspectionV1,
} from "../recovery-inspection.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  ExactRef,
  HostHandshakeReceipt,
  HostHandshakeRequest,
  JournalStorePort,
  LeaseSnapshot,
  LeaseStorePort,
  OwnerScope,
  PrologueHost,
  SchemaMigrationHostPort,
  SecureContentHostPort,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../contract.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCommitInput,
  type AtomicBatchCommitResult,
  type AtomicBatchInspectInput,
  type AtomicBatchInspection,
  type AtomicBatchItemReceipt,
  type AtomicBatchReceipt,
  type AtomicBatchStorePort,
} from "../../kernel/store.js";
import {
  createDefaultTauriBridge,
} from "./bridge.js";
import { computeAtomicCommitFingerprint } from "../../storage/atomic-store.js";
import {
  snapshotAtomicBatchCommitInput,
  snapshotAtomicBatchInspectInput,
} from "../../kernel/atomic-commit-fingerprint.js";
import type {
  AtomicBatchCommitSnapshot,
  AtomicBatchInspectSnapshot,
} from "../../kernel/atomic-commit-fingerprint.js";
import { snapshotSchemaApplyInput } from "../../storage/schema-migration.js";
import { createTauriAuthorizedRootPort } from "./authorized-root.js";
import { createTauriPolicyReceiptPort } from "./policy-receipt.js";
import {
  createTauriPermissionSnapshotRelation,
  type PermissionSnapshotRelationBridge,
} from "./permission-snapshot-relation.js";
import {
  createPermissionRuleSetAdminRegistration,
  type PermissionRuleSetAdminPort,
} from "../../policy/adapters/admin-registration.js";
import type {
  TauriBridge,
  TauriSecureProvisionKeyScopeInputV1,
} from "./bridge.js";
import {
  ITEM04_RESULT_RESOURCE_STORE_SOURCE,
  type Item04ResultResourceStoreSource,
} from "./item04-result-resource.js";

const COMMAND_BY_CAPABILITY = Object.freeze({
  "authorization-grant@1": "plugin:prologue-host|authorization_grant_issue_v1",
  "authorized-root@1": "plugin:prologue-host|root_request_v1",
  "clock.monotonic@1": "plugin:prologue-host|clock_sample_v1",
  "dispatch-fence@1": "plugin:prologue-host|dispatch_fence_issue_v1",
  "execute-program@1": "plugin:prologue-host|execute_program_v1",
  "file-read@1": "plugin:prologue-host|file_list_v1",
  "file-write@1": "plugin:prologue-host|file_prepare_patch_v1",
  "host-sandbox@1": "plugin:prologue-host|host_sandbox_apply_v1",
  "item04-result-resource@1": "plugin:prologue-host|item04_result_resource_capabilities_v1",
  "item04-session@1": "plugin:prologue-host|item04_session_get_v1",
  "model.network@1": "plugin:prologue-host|model_network_prepare_v1",
  "permission-snapshot-relation@1": "plugin:prologue-host|permission_snapshot_publish_v1",
  "policy-receipt@1": "plugin:prologue-host|policy_receipt_issue_v1",
  "storage.atomic@1": "plugin:prologue-host|atomic_commit_v1",
  "storage.journal@1": "plugin:prologue-host|journal_append_v1",
  "storage.lease@1": "plugin:prologue-host|lease_acquire_v1",
  "secure-content@1": "plugin:prologue-host|secure_provision_key_scope_v1",
  "secure-content-stage@1": "plugin:prologue-host|secure_begin_stage_v1",
  "storage.atomic-batch@1": "plugin:prologue-host|atomic_batch_v1",
  "storage.schema-migration@1": "plugin:prologue-host|schema_apply_v1",
} as const);

const COMMANDS = Object.freeze({
  atomicBatch: "plugin:prologue-host|atomic_batch_v1",
  atomicCommit: "plugin:prologue-host|atomic_commit_v1",
  atomicGet: "plugin:prologue-host|atomic_get_v1",
  atomicList: "plugin:prologue-host|atomic_list_v1",
  journalAppend: "plugin:prologue-host|journal_append_v1",
  journalRead: "plugin:prologue-host|journal_read_v1",
  leaseAcquire: "plugin:prologue-host|lease_acquire_v1",
  leaseRelease: "plugin:prologue-host|lease_release_v1",
  leaseRenew: "plugin:prologue-host|lease_renew_v1",
  secureAuthorizeUse: "plugin:prologue-host|secure_authorize_use_v1",
  secureDestroy: "plugin:prologue-host|secure_destroy_v1",
  secureProvisionKeyScope: "plugin:prologue-host|secure_provision_key_scope_v1",
  secureWrite: "plugin:prologue-host|secure_write_v1",
  secureBeginStage: "plugin:prologue-host|secure_begin_stage_v1",
  secureInspectStage: "plugin:prologue-host|secure_inspect_stage_v1",
  secureListUnpublished: "plugin:prologue-host|secure_list_unpublished_v1",
  securePublish: "plugin:prologue-host|secure_publish_v1",
  schemaApply: "plugin:prologue-host|schema_apply_v1",
  schemaInspect: "plugin:prologue-host|schema_inspect_v1",
  rootInspect: "plugin:prologue-host|root_inspect_v1",
  rootReauthorize: "plugin:prologue-host|root_reauthorize_v1",
  rootRequest: "plugin:prologue-host|root_request_v1",
  rootRevoke: "plugin:prologue-host|root_revoke_v1",
  policyReceiptInspect: "plugin:prologue-host|policy_receipt_inspect_v1",
  policyReceiptIssue: "plugin:prologue-host|policy_receipt_issue_v1",
  policyReceiptRevoke: "plugin:prologue-host|policy_receipt_revoke_v1",
  permissionRuleSetReferenceInspect: "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
  permissionRuleSetTombstone: "plugin:prologue-host|permission_rule_set_tombstone_v1",
  permissionSnapshotGet: "plugin:prologue-host|permission_snapshot_get_v1",
  permissionSnapshotPublish: "plugin:prologue-host|permission_snapshot_publish_v1",
  fileList: "plugin:prologue-host|file_list_v1",
  fileFind: "plugin:prologue-host|file_find_v1",
  fileGrep: "plugin:prologue-host|file_grep_v1",
  fileReadText: "plugin:prologue-host|file_read_text_v1",
  filePreparePatch: "plugin:prologue-host|file_prepare_patch_v1",
  fileCommitPatch: "plugin:prologue-host|file_commit_patch_v1",
  dispatchFenceInspect: "plugin:prologue-host|dispatch_fence_inspect_v1",
  dispatchFenceIssue: "plugin:prologue-host|dispatch_fence_issue_v1",
  dispatchFenceRevoke: "plugin:prologue-host|dispatch_fence_revoke_v1",
  authorizationGrantInspect: "plugin:prologue-host|authorization_grant_inspect_v1",
  authorizationGrantIssue: "plugin:prologue-host|authorization_grant_issue_v1",
  authorizationGrantRevoke: "plugin:prologue-host|authorization_grant_revoke_v1",
  hostSandboxApply: "plugin:prologue-host|host_sandbox_apply_v1",
  hostSandboxAssert: "plugin:prologue-host|host_sandbox_assert_v1",
  hostSandboxCapabilities: "plugin:prologue-host|host_sandbox_capabilities_v1",
  hostSandboxRevoke: "plugin:prologue-host|host_sandbox_revoke_v1",
  item04SessionGet: "plugin:prologue-host|item04_session_get_v1",
  item04SessionCommit: "plugin:prologue-host|item04_session_commit_v1",
  modelNetworkCancel: "plugin:prologue-host|model_network_cancel_v1",
  modelNetworkExecute: "plugin:prologue-host|model_network_execute_v1",
  modelNetworkInspect: "plugin:prologue-host|model_network_inspect_v1",
  modelNetworkPrepare: "plugin:prologue-host|model_network_prepare_v1",
  executeProgram: "plugin:prologue-host|execute_program_v1",
  cancelProgram: "plugin:prologue-host|cancel_program_v1",
});

type TauriHostFactoryDependencies = Readonly<{
  createBridge(): TauriBridge;
  createHandshakeNonce(): string;
  monotonicNow(): number;
  validateHostHandshakeReceipt: typeof validateHostHandshakeReceipt;
}>;

type ReadyState = Readonly<{
  readonly requestCanonical: string;
  readonly receipt: HostHandshakeReceipt;
  readonly owner: OwnerScope;
  readonly bridge: TauriBridge;
  readonly baseline: ClockReading;
  readonly clockOrigin?: number;
  readonly lastClock: ClockReading;
}>;

type AdapterState =
  | Readonly<{ tag: "created" }>
  | Readonly<{ tag: "handshaking"; requestCanonical: string }>
  | Readonly<{ tag: "sampling_clock"; requestCanonical: string }>
  | Readonly<{ tag: "ready"; value: ReadyState }>
  | Readonly<{ tag: "quarantined" }>;

type ExactValues = readonly unknown[];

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

function readExact(input: unknown, expectedKeys: readonly string[]): ExactValues | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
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

function readAllowed(input: unknown, requiredKeys: readonly string[], allowedKeys: readonly string[]): Readonly<{ readonly values: readonly unknown[]; readonly has: (key: string) => boolean; readonly value: (key: string) => unknown }> | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length < requiredKeys.length || ownKeys.length > allowedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !allowedKeys.includes(key)) ||
      requiredKeys.some((key) => !ownKeys.includes(key))
    ) return undefined;
    const byKey = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      byKey.set(ownKey, descriptor.value);
    }
    const values = requiredKeys.map((key) => byKey.get(key));
    return Object.freeze({ values: Object.freeze(values), has: (key: string) => byKey.has(key), value: (key: string) => byKey.get(key) });
  } catch {
    return undefined;
  }
}

function readExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== input.length + 1 || ownKeys.some((key) => key !== "length" && (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key)))) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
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

function canonicalJson(input: unknown): string | undefined {
  try {
    if (input === null) return "null";
    if (typeof input === "string") return JSON.stringify(input);
    if (typeof input === "boolean") return input ? "true" : "false";
    if (typeof input === "number") {
      return Number.isFinite(input) && Number.isSafeInteger(input) && !Object.is(input, -0) ? String(input) : undefined;
    }
    const array = readExactArray(input);
    if (array) {
      const parts: string[] = [];
      for (const value of array) {
        const part = canonicalJson(value);
        if (part === undefined) return undefined;
        parts.push(part);
      }
      return `[${parts.join(",")}]`;
    }
    if (!isPlainObject(input)) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.some((key) => typeof key !== "string")) return undefined;
    const stringKeys = keys as string[];
    stringKeys.sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
    const parts: string[] = [];
    for (const key of stringKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      const value = canonicalJson(descriptor.value);
      if (value === undefined) return undefined;
      parts.push(`${JSON.stringify(key)}:${value}`);
    }
    return `{${parts.join(",")}}`;
  } catch {
    return undefined;
  }
}

function copyOwner(input: unknown): OwnerScope | undefined {
  const values = readExact(input, ["appId", "ownerSubjectId"]);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") {
    return undefined;
  }
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function copyRef(input: unknown, kind?: string): ExactRef<string> | undefined {
  const values = readExact(input, ["kind", "id", "revision"]);
  if (
    !values || typeof values[0] !== "string" || typeof values[1] !== "string" ||
    typeof values[2] !== "number" || !Number.isInteger(values[2]) || values[2] < 1 || values[2] > 2_147_483_647 ||
    (kind !== undefined && values[0] !== kind)
  ) {
    return undefined;
  }
  return Object.freeze({ kind: values[0], id: values[1], revision: values[2] });
}

function copySecureRef(input: unknown): ExactRef<"secure-content"> | undefined {
  const ref = copyRef(input, "secure-content");
  return ref ? Object.freeze({ kind: "secure-content" as const, id: ref.id, revision: ref.revision }) : undefined;
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && /^sha256:[0-9a-f]{64}$/.test(input);
}

function isRuntimeHostError(input: unknown): input is RuntimeHostError {
  try {
    if (typeof input !== "object" || input === null) return false;
    const code = Object.getOwnPropertyDescriptor(input, "code");
    return Boolean(code && "value" in code && typeof code.value === "string");
  } catch {
    return false;
  }
}

function asStableError(error: unknown, fallback: RuntimeHostErrorCode): RuntimeHostError {
  return isRuntimeHostError(error) ? error : createRuntimeHostError(fallback);
}

type RecoveryMode = "atomic" | "schema" | "secure";

const RECOVERY_ERROR_CODES = Object.freeze({
  atomic: Object.freeze([
    "RUNTIME_OPTIONS_INVALID",
    "RUNTIME_IDENTITY_REJECTED",
    "HOST_TRANSPORT_UNAVAILABLE",
    "HOST_RESPONSE_INVALID",
    "STORAGE_CORRUPT",
    "STORAGE_UNAVAILABLE",
  ] as const satisfies readonly RuntimeHostErrorCode[]),
  schema: Object.freeze([
    "RUNTIME_OPTIONS_INVALID",
    "RUNTIME_IDENTITY_REJECTED",
    "HOST_TRANSPORT_UNAVAILABLE",
    "HOST_RESPONSE_INVALID",
    "SCHEMA_PATH_UNAVAILABLE",
    "STORAGE_CORRUPT",
    "STORAGE_UNAVAILABLE",
  ] as const satisfies readonly RuntimeHostErrorCode[]),
  secure: Object.freeze([
    "RUNTIME_OPTIONS_INVALID",
    "RUNTIME_IDENTITY_REJECTED",
    "HOST_TRANSPORT_UNAVAILABLE",
    "HOST_RESPONSE_INVALID",
    "SECURE_CONTENT_UNAVAILABLE",
    "PURGE_UNCERTAIN",
  ] as const satisfies readonly RuntimeHostErrorCode[]),
}) satisfies Readonly<Record<RecoveryMode, readonly RuntimeHostErrorCode[]>>;

const CAPTURED_ERROR_IS_ERROR = (Error as ErrorConstructor & Readonly<{
  isError?: (input: unknown) => boolean;
}>).isError;

function readRecoveryRejection(error: unknown, mode: RecoveryMode): RuntimeHostError | undefined {
  try {
    if (
      typeof error !== "object" || error === null ||
      typeof CAPTURED_ERROR_IS_ERROR !== "function" ||
      !CAPTURED_ERROR_IS_ERROR(error) ||
      Object.getPrototypeOf(error) !== Error.prototype ||
      !Object.isFrozen(error)
    ) {
      return undefined;
    }
    const keys = Reflect.ownKeys(error);
    const mandatory = ["stack", "message", "name", "code", "retry", "recovery"] as const;
    const allowed = [...mandatory, "safeRef", "causeRef"];
    if (
      keys.length < mandatory.length || keys.length > allowed.length ||
      keys.some((key) => typeof key !== "string" || !allowed.includes(key as typeof allowed[number])) ||
      mandatory.some((key) => !keys.includes(key))
    ) {
      return undefined;
    }
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      const enumerable = key !== "stack" && key !== "message" && key !== "name";
      if (
        !descriptor || !("value" in descriptor) || descriptor.enumerable !== enumerable ||
        descriptor.configurable !== false || descriptor.writable !== false
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    const code = values.get("code");
    const allowedCodes: readonly RuntimeHostErrorCode[] = RECOVERY_ERROR_CODES[mode];
    if (
      typeof code !== "string" ||
      !allowedCodes.includes(code as RuntimeHostErrorCode) ||
      values.get("name") !== "RuntimeHostError" ||
      values.get("message") !== code ||
      values.get("stack") !== undefined
    ) {
      return undefined;
    }
    const typedCode = code as RuntimeHostErrorCode;
    const expected = createRuntimeHostError(typedCode);
    const expectedRetry = Object.getOwnPropertyDescriptor(expected, "retry");
    const expectedRecovery = Object.getOwnPropertyDescriptor(expected, "recovery");
    if (
      !expectedRetry || !("value" in expectedRetry) || values.get("retry") !== expectedRetry.value ||
      !expectedRecovery || !("value" in expectedRecovery) || values.get("recovery") !== expectedRecovery.value
    ) {
      return undefined;
    }
    const safeRef = values.get("safeRef");
    const causeRef = values.get("causeRef");
    const context: { safeRef?: string; causeRef?: string } = {};
    if (keys.includes("safeRef")) {
      if (typeof safeRef !== "string") return undefined;
      context.safeRef = safeRef;
    }
    if (keys.includes("causeRef")) {
      if (typeof causeRef !== "string") return undefined;
      context.causeRef = causeRef;
    }
    const rebuilt = createRuntimeHostError(typedCode, Object.freeze(context));
    if (
      rebuilt.code !== typedCode ||
      (keys.includes("safeRef") && Object.getOwnPropertyDescriptor(rebuilt, "safeRef")?.value !== safeRef) ||
      (keys.includes("causeRef") && Object.getOwnPropertyDescriptor(rebuilt, "causeRef")?.value !== causeRef)
    ) {
      return undefined;
    }
    return rebuilt;
  } catch {
    return undefined;
  }
}

function isMonotonicReading(input: unknown): input is number {
  return typeof input === "number" && Number.isFinite(input) && input >= 0 && input <= Number.MAX_SAFE_INTEGER;
}

function base64Url(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let output = "";
  for (let index = 0; index < bytes.byteLength; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += alphabet[first >>> 2] ?? "";
    output += alphabet[((first & 0x03) << 4) | ((second ?? 0) >>> 4)] ?? "";
    if (second !== undefined) output += alphabet[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)] ?? "";
    if (third !== undefined) output += alphabet[third & 0x3f] ?? "";
  }
  return output;
}

function base64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.byteLength; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += alphabet[first >>> 2] ?? "";
    output += alphabet[((first & 0x03) << 4) | ((second ?? 0) >>> 4)] ?? "";
    output += second === undefined ? "=" : alphabet[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)] ?? "";
    output += third === undefined ? "=" : alphabet[third & 0x3f] ?? "";
  }
  return output;
}

function decodeBase64(input: unknown, maximumBytes: number): Uint8Array | undefined {
  if (typeof input !== "string" || input.length > Math.ceil(maximumBytes / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input)) return undefined;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const output: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const first = alphabet.indexOf(input[index] ?? "");
    const second = alphabet.indexOf(input[index + 1] ?? "");
    const thirdCharacter = input[index + 2];
    const fourthCharacter = input[index + 3];
    const third = thirdCharacter === "=" ? 0 : alphabet.indexOf(thirdCharacter ?? "");
    const fourth = fourthCharacter === "=" ? 0 : alphabet.indexOf(fourthCharacter ?? "");
    if (first < 0 || second < 0 || third < 0 || fourth < 0) return undefined;
    output.push((first << 2) | (second >>> 4));
    if (thirdCharacter !== "=") output.push(((second & 0x0f) << 4) | (third >>> 2));
    if (fourthCharacter !== "=") output.push(((third & 0x03) << 6) | fourth);
  }
  const decoded = Uint8Array.from(output);
  return decoded.byteLength <= maximumBytes && base64(decoded) === input ? decoded : undefined;
}

function isUnsignedDecimal(input: unknown): input is string {
  return typeof input === "string" && /^(?:0|[1-9][0-9]*)$/.test(input);
}

function isSafeInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input >= 0;
}

function validNonce(input: unknown): input is string {
  return typeof input === "string" && /^[A-Za-z0-9_-]{43}$/.test(input);
}

function defaultHandshakeNonce(): string {
  if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== "function") {
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

function defaultMonotonicNow(): number {
  try {
    return globalThis.performance.now();
  } catch {
    return Number.NaN;
  }
}

function hasCommand(ready: ReadyState, capability: keyof typeof COMMAND_BY_CAPABILITY, command: string): void {
  const capabilityRow = ready.receipt.manifest.capabilities.find((row) => row.id === capability);
  if (!capabilityRow) {
    throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
  }
  if (!capabilityRow.commandIds.includes(command)) {
    throw createRuntimeHostError("HOST_COMMAND_MISSING");
  }
}

function ownerMatches(ready: ReadyState, input: unknown): void {
  const owner = copyOwner(input);
  if (!owner || owner.appId !== ready.owner.appId || owner.ownerSubjectId !== ready.owner.ownerSubjectId) {
    throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
  }
}

function freezeReceipt(
  rawReceipt: unknown,
  validated: Readonly<{
    verifiedHostIdentity: Readonly<{
      ownerSubjectId: string;
      runtimeInstanceId: string;
      hostInstanceId: string;
      proofRef: string;
    }>;
    manifest: HostHandshakeReceipt["manifest"];
    clockBaseline: ClockReading;
    negotiatedDigest: `sha256:${string}`;
  }>,
): HostHandshakeReceipt {
  const rawValues = readExact(rawReceipt, ["identityProof", "manifest", "negotiatedDigest"]);
  const proofValues = rawValues ? readExact(rawValues[0], ["clientHandshakeNonce", "ownerSubjectId", "runtimeInstanceId", "proofRef"]) : undefined;
  if (!rawValues || !proofValues || proofValues.some((value) => typeof value !== "string")) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return Object.freeze({
    identityProof: Object.freeze({
      clientHandshakeNonce: proofValues[0] as string,
      ownerSubjectId: proofValues[1] as string,
      runtimeInstanceId: proofValues[2] as string,
      proofRef: proofValues[3] as string,
    }),
    manifest: validated.manifest,
    clockBaseline: validated.clockBaseline,
    negotiatedDigest: validated.negotiatedDigest,
  });
}

function projectStoredEnvelope<T extends CanonicalStoreData>(input: unknown, codec: StoreGet<T>["codec"]): StoredEnvelope<T> | undefined {
  const values = readExact(input, ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"]);
  const ref = values ? copyRef(values[0]) : undefined;
  const encoded = values ? decodeBase64(values[3], 8 * 1_024 * 1_024) : undefined;
  if (!values || !ref || !isDigest(values[1]) || values[2] !== codec.codecVersion || !encoded || !isDigest(values[4])) return undefined;
  try {
    const value = codec.decode(encoded);
    return Object.freeze({ ref, ownerDigest: values[1], codecVersion: values[2], value, valueDigest: values[4] });
  } catch {
    return undefined;
  }
}

function projectJournalEntry(input: unknown): Readonly<{ physicalOffset: bigint; bytes: Uint8Array; digest: string }> | undefined {
  const values = readExact(input, ["physicalOffset", "bytes", "digest"]);
  const decoded = values ? decodeBase64(values[1], 1_048_576) : undefined;
  if (!values || !isUnsignedDecimal(values[0]) || !decoded || !isDigest(values[2])) return undefined;
  try {
    return Object.freeze({ physicalOffset: BigInt(values[0]), bytes: decoded, digest: values[2] });
  } catch {
    return undefined;
  }
}

function projectSchemaStep(input: unknown): Readonly<{ stepId: string; state: "verified"; digest: string }> | undefined {
  const values = readExact(input, ["stepId", "state", "digest"]);
  if (!values || typeof values[0] !== "string" || values[1] !== "verified" || !isDigest(values[2])) return undefined;
  return Object.freeze({ stepId: values[0], state: "verified", digest: values[2] });
}

function projectProvision(value: unknown): Readonly<{ ref: ExactRef<"secure-content">; digest: `sha256:${string}` }> | undefined {
  const values = readExact(value, ["ref", "digest"]);
  const ref = values ? copySecureRef(values[0]) : undefined;
  if (!values || !ref || !isDigest(values[1])) return undefined;
  return Object.freeze({ ref, digest: values[1] });
}

function projectAuthorize(value: unknown): Readonly<{ useTokenRef: string; expiresAtMs: number }> | undefined {
  const values = readExact(value, ["useTokenRef", "expiresAtMs"]);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "number" || !Number.isInteger(values[1]) || values[1] < 0) return undefined;
  return Object.freeze({ useTokenRef: values[0], expiresAtMs: values[1] });
}

function projectDestroy(value: unknown): Readonly<{ ref: ExactRef<"secure-content">; keyDestroyed: true; cleanup: "pending" | "complete"; idempotencyKey: string }> | undefined {
  const values = readExact(value, ["ref", "keyDestroyed", "cleanup", "idempotencyKey"]);
  const ref = values ? copySecureRef(values[0]) : undefined;
  if (!values || !ref || values[1] !== true || (values[2] !== "pending" && values[2] !== "complete") || typeof values[3] !== "string") return undefined;
  return Object.freeze({ ref, keyDestroyed: true, cleanup: values[2], idempotencyKey: values[3] });
}

function isRevision(input: unknown, allowZero = false): input is number {
  return typeof input === "number" &&
    Number.isInteger(input) &&
    !Object.is(input, -0) &&
    input >= (allowZero ? 0 : 1) &&
    input <= 2_147_483_647;
}

function isRecoveryIdentifier(input: unknown): input is string {
  if (typeof input !== "string") return false;
  const bytes = new TextEncoder().encode(input);
  return bytes.byteLength >= 1 && bytes.byteLength <= 256
    && /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/.test(input);
}

function isAtomicKind(input: unknown): input is string {
  return typeof input === "string" &&
    input.length >= 1 &&
    input.length <= 128 &&
    /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(input);
}

function snapshotAtomicRecoveryInput(input: unknown): AtomicCommitRecoveryInput | undefined {
  const values = readAllowed(
    input,
    [
      "owner",
      "kind",
      "id",
      "expectedRevision",
      "codecId",
      "codecVersion",
      "valueDigest",
      "idempotencyKey",
      "inputFingerprint",
    ],
    [
      "owner",
      "kind",
      "id",
      "expectedRevision",
      "codecId",
      "codecVersion",
      "valueDigest",
      "leaseKey",
      "leaseFence",
      "idempotencyKey",
      "inputFingerprint",
    ],
  );
  const owner = values ? copyOwner(values.values[0]) : undefined;
  if (!values || !owner) return undefined;
  const candidate = Object.freeze({
    owner,
    kind: values.values[1],
    id: values.values[2],
    expectedRevision: values.values[3],
    codecId: values.values[4],
    codecVersion: values.values[5],
    valueDigest: values.values[6],
    ...(values.has("leaseKey") ? { leaseKey: values.value("leaseKey") } : {}),
    ...(values.has("leaseFence") ? { leaseFence: values.value("leaseFence") } : {}),
    idempotencyKey: values.values[7],
    inputFingerprint: values.values[8],
  }) as AtomicCommitRecoveryInput;
  try {
    const expectedFingerprint = computeAtomicCommitFingerprint(candidate);
    return candidate.inputFingerprint === expectedFingerprint ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function projectAtomicTargetFact(input: unknown): AtomicTargetFact | undefined {
  const header = readAllowed(
    input,
    ["kind"],
    ["kind", "revision", "codecId", "codecVersion", "valueDigest"],
  );
  if (!header) return undefined;
  if (header.values[0] === "absent") {
    return readExact(input, ["kind"])
      ? Object.freeze({ kind: "absent" as const })
      : undefined;
  }
  if (header.values[0] === "tombstone") {
    const values = readExact(input, ["kind", "revision", "codecId", "codecVersion"]);
    if (
      !values ||
      values[0] !== "tombstone" ||
      !isRevision(values[1]) ||
      !isAtomicKind(values[2]) ||
      !isRevision(values[3])
    ) return undefined;
    return Object.freeze({
      kind: "tombstone" as const,
      revision: values[1],
      codecId: values[2],
      codecVersion: values[3],
    });
  }
  if (header.values[0] !== "live") return undefined;
  const values = readExact(input, ["kind", "revision", "codecId", "codecVersion", "valueDigest"]);
  if (
    !values ||
    values[0] !== "live" ||
    !isRevision(values[1]) ||
    !isAtomicKind(values[2]) ||
    !isRevision(values[3]) ||
    !isDigest(values[4])
  ) return undefined;
  return Object.freeze({
    kind: "live" as const,
    revision: values[1],
    codecId: values[2],
    codecVersion: values[3],
    valueDigest: values[4],
  });
}

function projectAtomicRecoveryInspection(
  input: unknown,
  command: AtomicCommitRecoveryInput,
): AtomicCommitRecoveryInspection | undefined {
  const header = readAllowed(input, ["kind"], ["kind", "current", "receipt"]);
  if (!header) return undefined;
  if (header.values[0] === "conflict") {
    return readExact(input, ["kind"])
      ? Object.freeze({ kind: "conflict" as const })
      : undefined;
  }
  if (header.values[0] === "absent") {
    const values = readExact(input, ["kind", "current"]);
    const current = values ? projectAtomicTargetFact(values[1]) : undefined;
    return values && current
      ? Object.freeze({ kind: "absent" as const, current })
      : undefined;
  }
  if (header.values[0] !== "committed") return undefined;
  const outer = readExact(input, ["kind", "receipt"]);
  const values = outer
    ? readExact(outer[1], ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"])
    : undefined;
  const ref = values ? copyRef(values[0]) : undefined;
  if (
    !outer ||
    !values ||
    !ref ||
    ref.kind !== command.kind ||
    ref.id !== command.id ||
    ref.revision !== command.expectedRevision + 1 ||
    values[1] !== command.expectedRevision ||
    values[2] !== command.expectedRevision + 1 ||
    values[2] !== ref.revision ||
    values[3] !== command.inputFingerprint ||
    values[4] !== command.valueDigest
  ) return undefined;
  return Object.freeze({
    kind: "committed" as const,
    receipt: Object.freeze({
      ref,
      previousRevision: values[1] as number,
      revision: values[2] as number,
      inputFingerprint: values[3] as `sha256:${string}`,
      valueDigest: values[4] as `sha256:${string}` | null,
    }),
  });
}

function projectAtomicBatchReceipt(
  input: unknown,
  command: AtomicBatchCommitSnapshot | AtomicBatchInspectSnapshot,
): AtomicBatchReceipt | undefined {
  const values = readExact(input, ["schemaVersion", "inputFingerprint", "items"]);
  const items = values ? readExactArray(values[2]) : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    values[1] !== command.inputFingerprint ||
    !items ||
    items.length !== command.items.length
  ) return undefined;
  const projected: AtomicBatchItemReceipt[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const expected = command.items[index];
    const item = readExact(
      items[index],
      ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"],
    );
    const ref = item ? copyRef(item[0]) : undefined;
    if (!expected || !item || !ref) return undefined;
    const valueDigest = "value" in expected ? expected.value.valueDigest : expected.valueDigest;
    if (
      ref.kind !== command.kind ||
      ref.id !== expected.id ||
      ref.revision !== expected.expectedRevision + 1 ||
      item[1] !== expected.expectedRevision ||
      item[2] !== expected.expectedRevision + 1 ||
      item[2] !== ref.revision ||
      item[3] !== expected.inputFingerprint ||
      item[4] !== valueDigest
    ) return undefined;
    projected.push(Object.freeze({
      ref,
      previousRevision: item[1] as number,
      revision: item[2] as number,
      inputFingerprint: item[3] as `sha256:${string}`,
      valueDigest: item[4] as `sha256:${string}`,
    }));
  }
  return Object.freeze({
    schemaVersion: 1,
    inputFingerprint: command.inputFingerprint,
    items: Object.freeze(projected),
  });
}

function projectAtomicBatchCommitResult(
  input: unknown,
  command: AtomicBatchCommitSnapshot,
): AtomicBatchCommitResult | undefined {
  const header = readAllowed(input, ["kind"], ["kind", "receipt", "id", "currentRevision"]);
  if (!header) return undefined;
  if (header.values[0] === "committed") {
    const values = readExact(input, ["kind", "receipt"]);
    const receipt = values ? projectAtomicBatchReceipt(values[1], command) : undefined;
    return values && receipt
      ? Object.freeze({ kind: "committed" as const, receipt })
      : undefined;
  }
  if (header.values[0] !== "revision_conflict") return undefined;
  const values = readExact(input, ["kind", "id", "currentRevision"]);
  if (
    !values ||
    typeof values[1] !== "string" ||
    !command.items.some((item) => item.id === values[1]) ||
    !isRevision(values[2], true)
  ) return undefined;
  return Object.freeze({
    kind: "revision_conflict" as const,
    id: values[1],
    currentRevision: values[2],
  });
}

function projectAtomicBatchInspection(
  input: unknown,
  command: AtomicBatchInspectSnapshot,
): AtomicBatchInspection | undefined {
  const header = readAllowed(input, ["kind"], ["kind", "receipt", "current"]);
  if (!header) return undefined;
  if (header.values[0] === "conflict") {
    return readExact(input, ["kind"])
      ? Object.freeze({ kind: "conflict" as const })
      : undefined;
  }
  if (header.values[0] === "committed") {
    const values = readExact(input, ["kind", "receipt"]);
    const receipt = values ? projectAtomicBatchReceipt(values[1], command) : undefined;
    return values && receipt
      ? Object.freeze({ kind: "committed" as const, receipt })
      : undefined;
  }
  if (header.values[0] !== "absent") return undefined;
  const values = readExact(input, ["kind", "current"]);
  const current = values ? readExactArray(values[1]) : undefined;
  if (!values || !current || current.length !== command.items.length) return undefined;
  const projected: Array<Readonly<{ id: string; fact: AtomicTargetFact }>> = [];
  for (let index = 0; index < current.length; index += 1) {
    const expected = command.items[index];
    const item = readExact(current[index], ["id", "fact"]);
    const fact = item ? projectAtomicTargetFact(item[1]) : undefined;
    if (!expected || !item || item[0] !== expected.id || !fact) return undefined;
    projected.push(Object.freeze({ id: expected.id, fact }));
  }
  return Object.freeze({ kind: "absent" as const, current: Object.freeze(projected) });
}

function projectSchemaRecoveryInspection(
  input: unknown,
  command: Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
  }>,
): SchemaApplyRecoveryInspection | undefined {
  const header = readAllowed(input, ["kind"], ["kind", "state", "receipt"]);
  if (!header) return undefined;
  if (header.values[0] === "conflict") {
    return readExact(input, ["kind"])
      ? Object.freeze({ kind: "conflict" as const })
      : undefined;
  }
  if (header.values[0] === "absent") {
    const outer = readExact(input, ["kind", "state"]);
    const values = outer ? readExact(outer[1], ["currentVersion", "integrityDigest"]) : undefined;
    if (!values || !isRevision(values[0], true) || !isDigest(values[1])) return undefined;
    return Object.freeze({
      kind: "absent" as const,
      state: Object.freeze({ currentVersion: values[0], integrityDigest: values[1] }),
    });
  }
  if (header.values[0] !== "committed") return undefined;
  const outer = readExact(input, ["kind", "receipt"]);
  const values = outer
    ? readExact(outer[1], ["currentVersion", "targetVersion", "stepReceipts"])
    : undefined;
  const steps = values ? readExactArray(values[2]) : undefined;
  if (
    !values ||
    values[0] !== command.targetVersion ||
    values[1] !== command.targetVersion ||
    !steps ||
    steps.length !== command.stepIds.length
  ) return undefined;
  const projected: Array<Readonly<{ stepId: string; state: "verified"; digest: `sha256:${string}` }>> = [];
  for (let index = 0; index < steps.length; index += 1) {
    const step = readExact(steps[index], ["stepId", "state", "digest"]);
    if (
      !step ||
      step[0] !== command.stepIds[index] ||
      step[1] !== "verified" ||
      !isDigest(step[2])
    ) return undefined;
    projected.push(Object.freeze({
      stepId: step[0] as string,
      state: "verified" as const,
      digest: step[2],
    }));
  }
  return Object.freeze({
    kind: "committed" as const,
    receipt: Object.freeze({
      currentVersion: values[0] as number,
      targetVersion: values[1] as number,
      stepReceipts: Object.freeze(projected),
    }),
  });
}

function projectSecureRecoveryInspection(
  input: unknown,
  command: Readonly<{
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>,
): SecureDestroyRecoveryInspection | undefined {
  const header = readAllowed(input, ["kind"], ["kind", "activeRevision", "receipt"]);
  if (!header) return undefined;
  if (header.values[0] === "conflict" || header.values[0] === "unknown") {
    return readExact(input, ["kind"])
      ? Object.freeze({ kind: header.values[0] }) as SecureDestroyRecoveryInspection
      : undefined;
  }
  if (header.values[0] === "not_committed") {
    const values = readExact(input, ["kind", "activeRevision"]);
    if (!values || values[1] !== command.expectedRevision || !isRevision(values[1])) return undefined;
    return Object.freeze({ kind: "not_committed" as const, activeRevision: values[1] });
  }
  if (header.values[0] !== "committed") return undefined;
  const values = readExact(input, ["kind", "receipt"]);
  const receipt = values ? projectDestroy(values[1]) : undefined;
  if (
    !receipt ||
    receipt.ref.id !== command.ref.id ||
    receipt.ref.revision !== command.expectedRevision + 1 ||
    receipt.idempotencyKey !== command.idempotencyKey
  ) return undefined;
  return Object.freeze({ kind: "committed" as const, receipt });
}

function projectSecureStageRecoveryInspection(
  input: unknown,
): SecureContentStageRecoveryInspectionV1 | undefined {
  const kind = readExact(input, ["kind"]);
  if (kind && (kind[0] === "absent" || kind[0] === "conflict" || kind[0] === "unknown")) {
    return Object.freeze({ kind: kind[0] }) as SecureContentStageRecoveryInspectionV1;
  }
  const values = readExact(input, ["kind", "receipt", "state"]);
  if (!values || values[0] !== "committed"
    || (values[2] !== "unpublished" && values[2] !== "active" && values[2] !== "destroyed")) return undefined;
  const receipt = projectProvision(values[1]);
  return receipt ? Object.freeze({ kind: "committed" as const, receipt, state: values[2] }) : undefined;
}

function projectSecurePublishRecoveryInspection(
  input: unknown,
  expected: SecureContentPublishRecoveryInputV1,
): SecureContentPublishRecoveryInspectionV1 | undefined {
  const kind = readExact(input, ["kind"]);
  if (kind && (kind[0] === "absent" || kind[0] === "conflict" || kind[0] === "unknown")) {
    return Object.freeze({ kind: kind[0] }) as SecureContentPublishRecoveryInspectionV1;
  }
  const values = readExact(input, ["kind", "receipt"]);
  const receipt = values?.[0] === "committed" ? projectProvision(values[1]) : undefined;
  if (!receipt || receipt.ref.id !== expected.ref.id || receipt.ref.revision !== expected.expectedRevision) return undefined;
  return Object.freeze({ kind: "committed" as const, receipt });
}

function projectBackendError(error: unknown): Readonly<{ status: "error"; code: "SECURE_CONTENT_UNAVAILABLE" | "AAD_MISMATCH" | "KEY_NOT_FOUND" | "PURGE_UNCERTAIN" | "IDEMPOTENCY_CONFLICT" | "HOST_TRANSPORT_UNAVAILABLE" | "HOST_RESPONSE_INVALID" | "CLOCK_UNSAFE" }> {
  const code = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE").code;
  const secureCode = code === "SECURE_CONTENT_UNAVAILABLE" || code === "AAD_MISMATCH" || code === "KEY_NOT_FOUND" ||
    code === "PURGE_UNCERTAIN" || code === "IDEMPOTENCY_CONFLICT" || code === "HOST_RESPONSE_INVALID" || code === "CLOCK_UNSAFE"
    ? code
    : "HOST_TRANSPORT_UNAVAILABLE";
  return Object.freeze({ status: "error" as const, code: secureCode });
}

export function createTauriHostFactory(
  dependencies: TauriHostFactoryDependencies,
): () => PrologueHost & RecoveryCapableHost {
  const dependencyValues = readExact(dependencies, ["createBridge", "createHandshakeNonce", "monotonicNow", "validateHostHandshakeReceipt"]);
  if (!dependencyValues || dependencyValues.some((value) => typeof value !== "function")) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const createBridge = dependencyValues[0] as TauriHostFactoryDependencies["createBridge"];
  const createHandshakeNonce = dependencyValues[1] as TauriHostFactoryDependencies["createHandshakeNonce"];
  const monotonicNow = dependencyValues[2] as TauriHostFactoryDependencies["monotonicNow"];
  const validateReceipt = dependencyValues[3] as TauriHostFactoryDependencies["validateHostHandshakeReceipt"];

  return () => {
    let state: AdapterState = Object.freeze({ tag: "created" });
    let handshakeFlight: Promise<HostHandshakeReceipt> | undefined;
    let nonce: string | undefined;
    let bridge: TauriBridge | undefined;

    const quarantine = (error: RuntimeHostError): never => {
      state = Object.freeze({ tag: "quarantined" });
      throw error;
    };

    const quarantineBackend = (error: RuntimeHostError) => {
      state = Object.freeze({ tag: "quarantined" });
      return projectBackendError(error);
    };

    const ready = (): ReadyState => {
      if (state.tag === "ready") return state.value;
      if (state.tag === "quarantined") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      throw createRuntimeHostError("RUNTIME_NOT_READY");
    };

    const guardedReadyOperation = async <T>(operation: () => T | Promise<T>): Promise<T> => {
      try {
        return await operation();
      } catch (error) {
        const stable = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE");
        if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID" || stable.code === "CLOCK_UNSAFE") {
          return quarantine(stable);
        }
        throw stable;
      }
    };

    const guardedRecoveryOperation = async <T>(
      mode: RecoveryMode,
      operation: () => T | Promise<T>,
    ): Promise<T> => {
      try {
        return await operation();
      } catch (error) {
        const stable = readRecoveryRejection(error, mode);
        if (!stable) return quarantine(createRuntimeHostError("HOST_RESPONSE_INVALID"));
        if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID") {
          return quarantine(stable);
        }
        throw stable;
      }
    };

    const hostClock: ClockPort = Object.freeze({
      now(): ClockReading {
        const active = ready();
        let local: number;
        try {
          local = monotonicNow();
        } catch {
          return quarantine(createRuntimeHostError("CLOCK_UNSAFE"));
        }
        if (!isMonotonicReading(local)) return quarantine(createRuntimeHostError("CLOCK_UNSAFE"));
        const origin = active.clockOrigin ?? local;
        const elapsed = Math.floor(local - origin);
        if (!Number.isSafeInteger(elapsed) || elapsed < 0 || active.baseline.wallTimeMs > Number.MAX_SAFE_INTEGER - elapsed || active.baseline.monotonicMs > Number.MAX_SAFE_INTEGER - elapsed) {
          return quarantine(createRuntimeHostError("CLOCK_UNSAFE"));
        }
        let current: ClockReading;
        try {
          current = assertClockContinuity({
            previous: active.lastClock,
            current: Object.freeze({
              wallTimeMs: active.baseline.wallTimeMs + elapsed,
              monotonicMs: active.baseline.monotonicMs + elapsed,
              clockFingerprint: active.baseline.clockFingerprint,
            }),
          });
        } catch {
          return quarantine(createRuntimeHostError("CLOCK_UNSAFE"));
        }
        state = Object.freeze({ tag: "ready", value: Object.freeze({ ...active, clockOrigin: origin, lastClock: current }) });
        return current;
      },
    });

    const secureBackend = {
      async provisionKeyScope(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; aad: string; purpose: "session"; idempotencyKey: string }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content@1", COMMANDS.secureProvisionKeyScope);
          const result = await active.bridge.secureProvisionKeyScope(Object.freeze({ owner: input.owner, aad: input.aad, purpose: input.purpose, idempotencyKey: input.idempotencyKey }) as TauriSecureProvisionKeyScopeInputV1);
          const receipt = projectProvision(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          const stable = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE");
          if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID" || stable.code === "CLOCK_UNSAFE") return quarantineBackend(stable);
          return projectBackendError(stable);
        }
      },
      async write(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; aad: string; transportPlaintext: Uint8Array; idempotencyKey: string }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content@1", COMMANDS.secureWrite);
          const result = await active.bridge.secureWrite(Object.freeze({ owner: input.owner, aad: input.aad, plaintext: base64(input.transportPlaintext), idempotencyKey: input.idempotencyKey }));
          const receipt = projectProvision(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          const stable = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE");
          if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID" || stable.code === "CLOCK_UNSAFE") return quarantineBackend(stable);
          return projectBackendError(stable);
        }
      },
      async authorizeUse(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; ref: ExactRef<"secure-content">; purpose: "provider_auth" | "resource_decrypt"; requestDigest: `sha256:${string}`; issuedAt: ClockReading; ttlMs: 60000; expiresAtMs: number; expiresAtMonotonicMs: number; singleUse: true }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content@1", COMMANDS.secureAuthorizeUse);
          const result = await active.bridge.secureAuthorizeUse(Object.freeze({
            owner: input.owner,
            ref: input.ref,
            purpose: input.purpose,
            requestDigest: input.requestDigest,
            issuedAt: input.issuedAt,
            ttlMs: input.ttlMs,
            expiresAtMs: input.expiresAtMs,
            expiresAtMonotonicMs: input.expiresAtMonotonicMs,
            singleUse: input.singleUse,
          }));
          const receipt = projectAuthorize(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          const stable = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE");
          if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID" || stable.code === "CLOCK_UNSAFE") return quarantineBackend(stable);
          return projectBackendError(stable);
        }
      },
      async destroy(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; ref: ExactRef<"secure-content">; expectedRevision: number; idempotencyKey: string }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content@1", COMMANDS.secureDestroy);
          const result = await active.bridge.secureDestroy(Object.freeze({ owner: input.owner, ref: input.ref, expectedRevision: input.expectedRevision, idempotencyKey: input.idempotencyKey }));
          const receipt = projectDestroy(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          const stable = asStableError(error, "HOST_TRANSPORT_UNAVAILABLE");
          if (stable.code === "HOST_TRANSPORT_UNAVAILABLE" || stable.code === "HOST_RESPONSE_INVALID" || stable.code === "CLOCK_UNSAFE") return quarantineBackend(stable);
          return projectBackendError(stable);
        }
      },
      async beginStage(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; aad: string; transportPlaintext: Uint8Array; idempotencyKey: string }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content-stage@1", COMMANDS.secureBeginStage);
          const result = await active.bridge.secureBeginStage(Object.freeze({ owner: input.owner, aad: input.aad, plaintext: base64(input.transportPlaintext), idempotencyKey: input.idempotencyKey }));
          const receipt = projectProvision(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          return projectBackendError(error);
        }
      },
      async inspectStage(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; ref: ExactRef<"secure-content"> }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content-stage@1", COMMANDS.secureInspectStage);
          const result = await active.bridge.secureInspectStage(Object.freeze({ owner: input.owner, ref: input.ref }));
          return Object.freeze({ status: "ok" as const, value: result as Awaited<ReturnType<SecureContentHostPort["inspectStage"]>> });
        } catch (error) {
          return projectBackendError(error);
        }
      },
      async publish(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; ref: ExactRef<"secure-content">; expectedRevision: number; idempotencyKey: string }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content-stage@1", COMMANDS.securePublish);
          const result = await active.bridge.securePublish(Object.freeze({ owner: input.owner, ref: input.ref, expectedRevision: input.expectedRevision, idempotencyKey: input.idempotencyKey }));
          const receipt = projectProvision(result);
          return receipt ? Object.freeze({ status: "ok" as const, value: receipt }) : Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
        } catch (error) {
          return projectBackendError(error);
        }
      },
      async listUnpublished(input: Readonly<{ owner: OwnerScope; ownerDigest: `sha256:${string}`; limit: number }>) {
        try {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "secure-content-stage@1", COMMANDS.secureListUnpublished);
          const result = await active.bridge.secureListUnpublished(Object.freeze({ owner: input.owner, limit: input.limit }));
          return Object.freeze({ status: "ok" as const, value: result as Awaited<ReturnType<SecureContentHostPort["listUnpublished"]>> });
        } catch (error) {
          return projectBackendError(error);
        }
      },
    };
    const secureBoundary = createSecureContentBoundary(Object.freeze({ backend: secureBackend, clock: hostClock }));
    const secureContent: SecureContentHostPort = Object.freeze({
      async provisionKeyScope(input: Parameters<SecureContentHostPort["provisionKeyScope"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          return secureBoundary.provisionKeyScope(input);
        });
      },
      async write(input: Parameters<SecureContentHostPort["write"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          return secureBoundary.write(input);
        });
      },
      async authorizeUse(input: Parameters<SecureContentHostPort["authorizeUse"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          return secureBoundary.authorizeUse(input);
        });
      },
      async destroy(input: Parameters<SecureContentHostPort["destroy"]>[0]) {
        let snapshot: ReturnType<typeof snapshotSecureDestroyInput>;
        try {
          snapshot = snapshotSecureDestroyInput(input);
        } catch (error) {
          throw asStableError(error, "RUNTIME_OPTIONS_INVALID");
        }
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, snapshot.owner);
          return secureBoundary.destroy(Object.freeze({
            owner: snapshot.owner,
            ref: snapshot.ref,
            expectedRevision: snapshot.expectedRevision,
            idempotencyKey: snapshot.idempotencyKey,
          }));
        });
      },
      async beginStage(input: Parameters<SecureContentHostPort["beginStage"]>[0]) {
        return guardedReadyOperation(() => secureBoundary.beginStage(input));
      },
      async inspectStage(input: Parameters<SecureContentHostPort["inspectStage"]>[0]) {
        return guardedReadyOperation(() => secureBoundary.inspectStage(input));
      },
      async publish(input: Parameters<SecureContentHostPort["publish"]>[0]) {
        return guardedReadyOperation(() => secureBoundary.publish(input));
      },
      async listUnpublished(input: Parameters<SecureContentHostPort["listUnpublished"]>[0]) {
        return guardedReadyOperation(() => secureBoundary.listUnpublished(input));
      },
    });

    const atomicStoreObject: AtomicStorePort = {
      async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "storage.atomic@1", COMMANDS.atomicGet);
          const result = await active.bridge.atomicGet(Object.freeze({ owner: input.owner, kind: input.kind, id: input.id, codecId: input.codec.codecId, codecVersion: input.codec.codecVersion }));
          if (result === null) return null;
          const envelope = projectStoredEnvelope(result, input.codec);
          if (!envelope) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return envelope;
        });
      },
      async list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "storage.atomic@1", COMMANDS.atomicList);
          const result = await active.bridge.atomicList(Object.freeze({ owner: input.owner, kind: input.kind, queryFingerprint: input.queryFingerprint, limit: input.limit, ...(input.cursor === undefined ? {} : { cursor: input.cursor }), codecId: input.codec.codecId, codecVersion: input.codec.codecVersion }));
          const page = readAllowed(result, ["items", "snapshotDigest"], ["items", "snapshotDigest", "nextCursor"]);
          const items = page ? readExactArray(page.values[0]) : undefined;
          if (!page || !items || !isDigest(page.values[1])) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          const projected: StoredEnvelope<T>[] = [];
          for (const item of items) {
            const envelope = projectStoredEnvelope(item, input.codec);
            if (!envelope) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
            projected.push(envelope);
          }
          const nextCursor = page.has("nextCursor") ? page.value("nextCursor") : undefined;
          if (nextCursor !== undefined && typeof nextCursor !== "string") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({
            items: Object.freeze(projected),
            snapshotDigest: page.values[1],
            ...(nextCursor === undefined ? {} : { nextCursor }),
          });
        });
      },
      async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
        return guardedReadyOperation(async () => {
          const active = ready();
          ownerMatches(active, input.owner);
          hasCommand(active, "storage.atomic@1", COMMANDS.atomicCommit);
          const encoded = input.value === null ? null : input.codec.encode(input.value);
          const result = await active.bridge.atomicCommit(Object.freeze({
            owner: input.owner, kind: input.kind, id: input.id, expectedRevision: input.expectedRevision,
            value: encoded === null ? null : base64(encoded), codecId: input.codec.codecId, codecVersion: input.codec.codecVersion,
            idempotencyKey: input.idempotencyKey, inputFingerprint: input.inputFingerprint,
            ...(input.leaseKey === undefined ? {} : { leaseKey: input.leaseKey, leaseFence: input.leaseFence?.toString() }),
            clock: hostClock.now(),
          }));
          const projected = readAllowed(
            result,
            ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"],
            ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest", "leaseFence"],
          );
          const ref = projected ? copyRef(projected.values[0]) : undefined;
          const wantLease = input.leaseKey !== undefined;
          const hasReceiptLease = projected?.has("leaseFence") === true;
          if (
            !projected || !ref ||
            !isSafeInteger(projected.values[1]) || !isSafeInteger(projected.values[2]) ||
            projected.values[3] !== input.inputFingerprint ||
            (projected.values[4] !== null && !isDigest(projected.values[4])) ||
            wantLease !== hasReceiptLease ||
            (hasReceiptLease && (
              !isUnsignedDecimal(projected.value("leaseFence")) ||
              BigInt(projected.value("leaseFence") as string) !== input.leaseFence
            ))
          ) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({
            ref,
            previousRevision: projected.values[1],
            revision: projected.values[2],
            inputFingerprint: projected.values[3],
            valueDigest: projected.values[4] as `sha256:${string}` | null,
            ...(hasReceiptLease ? { leaseFence: BigInt(projected.value("leaseFence") as string) } : {}),
          });
        });
      },
    };

    const commitBatch: AtomicBatchStorePort["commitBatch"] = async <T extends CanonicalStoreData>(
      input: AtomicBatchCommitInput<T>,
    ): Promise<AtomicBatchCommitResult> => {
      let snapshot: AtomicBatchCommitSnapshot;
      try {
        snapshot = snapshotAtomicBatchCommitInput(input);
      } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      return guardedReadyOperation(async () => {
        const active = ready();
        ownerMatches(active, snapshot.owner);
        hasCommand(active, "storage.atomic-batch@1", COMMANDS.atomicBatch);
        const result = await active.bridge.atomicBatch(Object.freeze({
          mode: "commit" as const,
          owner: snapshot.owner,
          kind: snapshot.kind,
          codecId: snapshot.codec.codecId,
          codecVersion: snapshot.codec.codecVersion,
          items: Object.freeze(snapshot.items.map((item) => Object.freeze({
            id: item.id,
            expectedRevision: item.expectedRevision,
            value: base64(item.value.bytes),
            inputFingerprint: item.inputFingerprint,
          }))),
          idempotencyKey: snapshot.idempotencyKey,
          inputFingerprint: snapshot.inputFingerprint,
          clock: hostClock.now(),
        }));
        const projected = projectAtomicBatchCommitResult(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };

    const inspectBatch: AtomicBatchStorePort["inspectBatch"] = async (
      input: AtomicBatchInspectInput,
    ): Promise<AtomicBatchInspection> => {
      let snapshot: AtomicBatchInspectSnapshot;
      try {
        snapshot = snapshotAtomicBatchInspectInput(input);
      } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      return guardedReadyOperation(async () => {
        const active = ready();
        ownerMatches(active, snapshot.owner);
        hasCommand(active, "storage.atomic-batch@1", COMMANDS.atomicBatch);
        const result = await active.bridge.atomicBatch(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          kind: snapshot.kind,
          codecId: snapshot.codecId,
          codecVersion: snapshot.codecVersion,
          items: Object.freeze(snapshot.items.map((item) => Object.freeze({ ...item }))),
          idempotencyKey: snapshot.idempotencyKey,
          inputFingerprint: snapshot.inputFingerprint,
        }));
        const projected = projectAtomicBatchInspection(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    Object.freeze(commitBatch);
    Object.freeze(inspectBatch);
    const batchCompanion: AtomicBatchStorePort = Object.freeze({ commitBatch, inspectBatch });
    Object.defineProperty(atomicStoreObject, ATOMIC_BATCH_STORE, {
      configurable: false,
      enumerable: false,
      value: batchCompanion,
      writable: false,
    });
    const atomicStore: AtomicStorePort = Object.freeze(atomicStoreObject);

    const journalStore: JournalStorePort = Object.freeze({
      async append(input: Parameters<JournalStorePort["append"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.journal@1", COMMANDS.journalAppend);
          const result = await active.bridge.journalAppend(Object.freeze({ mode: "append", owner: input.owner, streamKey: input.streamKey, expectedPhysicalOffset: input.expectedPhysicalOffset.toString(), bytes: base64(input.bytes), ...(input.leaseFence === undefined ? {} : { leaseFence: input.leaseFence.toString() }), ...(input.identity === undefined ? {} : { identity: Object.freeze({ ...input.identity }) }), clock: hostClock.now() }));
          const projected = readAllowed(result, ["streamKey", "physicalOffset", "digest"], ["streamKey", "physicalOffset", "digest", "leaseFence"]);
          if (!projected || projected.values[0] !== input.streamKey || !isUnsignedDecimal(projected.values[1]) || !isDigest(projected.values[2]) || (projected.has("leaseFence") && !isUnsignedDecimal(projected.value("leaseFence")))) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({ streamKey: projected.values[0], physicalOffset: BigInt(projected.values[1]), digest: projected.values[2], ...(projected.has("leaseFence") ? { leaseFence: BigInt(projected.value("leaseFence") as string) } : {}) });
        });
      },
      async inspectAppend(input: Parameters<JournalStorePort["inspectAppend"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.journal@1", COMMANDS.journalAppend);
          const result = await active.bridge.journalAppend(Object.freeze({ mode: "inspect", owner: input.owner, streamKey: input.streamKey, identity: Object.freeze({ ...input.identity }) }));
          const values = readAllowed(result, ["kind"], ["kind", "receipt"]);
          if (!values || (values.values[0] !== "absent" && values.values[0] !== "conflict" && values.values[0] !== "committed")) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          if (values.values[0] !== "committed") {
            if (values.has("receipt")) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
            return Object.freeze({ kind: values.values[0] });
          }
          const receipt = readAllowed(values.value("receipt"), ["streamKey", "physicalOffset", "digest"], ["streamKey", "physicalOffset", "digest", "leaseFence"]);
          if (!receipt || receipt.values[0] !== input.streamKey || !isUnsignedDecimal(receipt.values[1]) || !isDigest(receipt.values[2]) || (receipt.has("leaseFence") && !isUnsignedDecimal(receipt.value("leaseFence")))) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({ kind: "committed", receipt: Object.freeze({ streamKey: receipt.values[0], physicalOffset: BigInt(receipt.values[1]), digest: receipt.values[2], ...(receipt.has("leaseFence") ? { leaseFence: BigInt(receipt.value("leaseFence") as string) } : {}) }) });
        });
      },
      async read(input: Parameters<JournalStorePort["read"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.journal@1", COMMANDS.journalRead);
          const result = await active.bridge.journalRead(Object.freeze({ owner: input.owner, streamKey: input.streamKey, ...(input.afterPhysicalOffset === undefined ? {} : { afterPhysicalOffset: input.afterPhysicalOffset.toString() }), limit: input.limit }));
          const values = readExact(result, ["entries", "end"]);
          const entries = values ? readExactArray(values[0]) : undefined;
          if (!values || !entries || typeof values[1] !== "boolean") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          const projected: Array<Readonly<{ physicalOffset: bigint; bytes: Uint8Array; digest: string }>> = [];
          for (const entry of entries) {
            const projectedEntry = projectJournalEntry(entry);
            if (!projectedEntry) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
            projected.push(projectedEntry);
          }
          return Object.freeze({ entries: Object.freeze(projected), end: values[1] });
        });
      },
    });

    const leaseStore: LeaseStorePort = Object.freeze({
      async acquire(input: Parameters<LeaseStorePort["acquire"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.lease@1", COMMANDS.leaseAcquire);
          return projectLease(await active.bridge.leaseAcquire(Object.freeze({ ...input, clock: hostClock.now() })));
        });
      },
      async renew(input: Parameters<LeaseStorePort["renew"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.lease@1", COMMANDS.leaseRenew);
          return projectLease(await active.bridge.leaseRenew(Object.freeze({ ...input, fence: input.fence.toString(), clock: hostClock.now() })));
        });
      },
      async release(input: Parameters<LeaseStorePort["release"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.lease@1", COMMANDS.leaseRelease);
          const result = await active.bridge.leaseRelease(Object.freeze({ ...input, fence: input.fence.toString() }));
          const values = readExact(result, ["key", "holder", "fence", "released"]);
          if (!values || values[0] !== input.key || values[1] !== input.holder || values[2] !== input.fence.toString() || values[3] !== true) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({ key: values[0], holder: values[1], fence: BigInt(values[2]), released: true });
        });
      },
    });

    const schema: SchemaMigrationHostPort = Object.freeze({
      async inspect(input: Parameters<SchemaMigrationHostPort["inspect"]>[0]) {
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, input.owner); hasCommand(active, "storage.schema-migration@1", COMMANDS.schemaInspect);
          const result = await active.bridge.schemaInspect(Object.freeze({ owner: input.owner, namespace: input.namespace }));
          const values = readExact(result, ["currentVersion", "integrityDigest"]);
          if (!values || !isSafeInteger(values[0]) || !isDigest(values[1])) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          return Object.freeze({ currentVersion: values[0], integrityDigest: values[1] });
        });
      },
      async apply(input: Parameters<SchemaMigrationHostPort["apply"]>[0]) {
        let snapshot: ReturnType<typeof snapshotSchemaApplyInput>;
        try {
          snapshot = snapshotSchemaApplyInput(input, "mutation");
        } catch (error) {
          throw asStableError(error, "RUNTIME_OPTIONS_INVALID");
        }
        if (snapshot.form !== "mutation") throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        return guardedReadyOperation(async () => {
          const active = ready(); ownerMatches(active, snapshot.owner); hasCommand(active, "storage.schema-migration@1", COMMANDS.schemaApply);
          const result = await active.bridge.schemaApply(Object.freeze({
            owner: snapshot.owner,
            namespace: snapshot.namespace,
            currentVersion: snapshot.currentVersion,
            targetVersion: snapshot.targetVersion,
            stepIds: snapshot.stepIds,
            leaseFence: snapshot.leaseFence.toString(),
            idempotencyKey: snapshot.idempotencyKey,
            clock: hostClock.now(),
          }));
          const values = readExact(result, ["currentVersion", "targetVersion", "stepReceipts"]);
          const steps = values ? readExactArray(values[2]) : undefined;
          if (!values || values[0] !== snapshot.targetVersion || values[1] !== snapshot.targetVersion || !steps || steps.length !== snapshot.stepIds.length) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          const projected: Array<Readonly<{ stepId: string; state: "prepared" | "applied" | "verified"; digest: string }>> = [];
          for (const [index, step] of steps.entries()) {
            const receipt = projectSchemaStep(step);
            if (!receipt || receipt.stepId !== snapshot.stepIds[index]) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
            projected.push(receipt);
          }
          return Object.freeze({ currentVersion: values[0], targetVersion: values[1], stepReceipts: Object.freeze(projected) });
        });
      },
    });

    const inspectAtomicCommit: MutationRecoveryInspectionPort["inspectAtomicCommit"] = async (input) => {
      let snapshot: AtomicCommitRecoveryInput;
      try {
        const captured = snapshotAtomicRecoveryInput(input);
        if (!captured) {
          throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        }
        snapshot = captured;
      } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      const active = ready();
      ownerMatches(active, snapshot.owner);
      hasCommand(active, "storage.atomic@1", COMMANDS.atomicGet);
      return guardedRecoveryOperation("atomic", async () => {
        const result = await active.bridge.atomicGet(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          kind: snapshot.kind,
          id: snapshot.id,
          expectedRevision: snapshot.expectedRevision,
          codecId: snapshot.codecId,
          codecVersion: snapshot.codecVersion,
          valueDigest: snapshot.valueDigest,
          ...(snapshot.leaseKey === undefined
            ? {}
            : { leaseKey: snapshot.leaseKey, leaseFence: snapshot.leaseFence!.toString() }),
          idempotencyKey: snapshot.idempotencyKey,
          inputFingerprint: snapshot.inputFingerprint,
        }));
        const projected = projectAtomicRecoveryInspection(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    const inspectJournalAppend: MutationRecoveryInspectionPort["inspectJournalAppend"] = (input) =>
      journalStore.inspectAppend(input);
    const inspectSchemaApply: MutationRecoveryInspectionPort["inspectSchemaApply"] = async (input) => {
      let snapshot: ReturnType<typeof snapshotSchemaApplyInput>;
      try {
        snapshot = snapshotSchemaApplyInput(input, "inspection");
      } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      if (snapshot.form !== "inspection") throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      const active = ready();
      ownerMatches(active, snapshot.owner);
      hasCommand(active, "storage.schema-migration@1", COMMANDS.schemaInspect);
      return guardedRecoveryOperation("schema", async () => {
        const result = await active.bridge.schemaInspect(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          namespace: snapshot.namespace,
          currentVersion: snapshot.currentVersion,
          targetVersion: snapshot.targetVersion,
          stepIds: snapshot.stepIds,
          idempotencyKey: snapshot.idempotencyKey,
        }));
        const projected = projectSchemaRecoveryInspection(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    const inspectSecureDestroy: MutationRecoveryInspectionPort["inspectSecureDestroy"] = async (input) => {
      let snapshot: ReturnType<typeof snapshotSecureDestroyInput>;
      try {
        snapshot = snapshotSecureDestroyInput(input);
      } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      const active = ready();
      ownerMatches(active, snapshot.owner);
      hasCommand(active, "secure-content@1", COMMANDS.secureDestroy);
      return guardedRecoveryOperation("secure", async () => {
        const result = await active.bridge.secureDestroy(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          ref: snapshot.ref,
          expectedRevision: snapshot.expectedRevision,
          idempotencyKey: snapshot.idempotencyKey,
        }));
        const projected = projectSecureRecoveryInspection(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    const inspectSecureStage: MutationRecoveryInspectionPort["inspectSecureStage"] = async (input) => {
      const values = readExact(input, ["schemaVersion", "owner", "aadDigest", "contentDigest", "idempotencyKey", "inputFingerprint"]);
      const owner = values ? copyOwner(values[1]) : undefined;
      if (!values || values[0] !== 1 || !isDigest(values[2]) || !isDigest(values[3])
        || !owner || !isRecoveryIdentifier(values[4]) || !isDigest(values[5])) {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      const snapshot = Object.freeze({
        schemaVersion: 1 as const,
        owner,
        aadDigest: values[2],
        contentDigest: values[3],
        idempotencyKey: values[4],
        inputFingerprint: values[5],
      }) satisfies SecureContentStageRecoveryInputV1;
      let expected: `sha256:${string}`;
      try { expected = computeSecureContentStageRecoveryInputFingerprintV1(snapshot); } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      if (expected !== snapshot.inputFingerprint) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      const active = ready();
      ownerMatches(active, snapshot.owner);
      hasCommand(active, "secure-content-stage@1", COMMANDS.secureBeginStage);
      return guardedRecoveryOperation("secure", async () => {
        const result = await active.bridge.secureBeginStage(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          aadDigest: snapshot.aadDigest,
          contentDigest: snapshot.contentDigest,
          idempotencyKey: snapshot.idempotencyKey,
          inputFingerprint: snapshot.inputFingerprint,
        }));
        const projected = projectSecureStageRecoveryInspection(result);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    const inspectSecurePublish: MutationRecoveryInspectionPort["inspectSecurePublish"] = async (input) => {
      const values = readExact(input, ["schemaVersion", "owner", "ref", "expectedRevision", "idempotencyKey", "inputFingerprint"]);
      const owner = values ? copyOwner(values[1]) : undefined;
      const ref = values ? copySecureRef(values[2]) : undefined;
      if (!values || values[0] !== 1 || !owner || !ref || !isRevision(values[3])
        || ref.revision !== values[3] || !isRecoveryIdentifier(values[4]) || !isDigest(values[5])) {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      const snapshot = Object.freeze({
        schemaVersion: 1 as const,
        owner,
        ref,
        expectedRevision: values[3],
        idempotencyKey: values[4],
        inputFingerprint: values[5],
      }) satisfies SecureContentPublishRecoveryInputV1;
      let expected: `sha256:${string}`;
      try { expected = computeSecureContentPublishRecoveryInputFingerprintV1(snapshot); } catch {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      if (expected !== snapshot.inputFingerprint) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      const active = ready();
      ownerMatches(active, snapshot.owner);
      hasCommand(active, "secure-content-stage@1", COMMANDS.securePublish);
      return guardedRecoveryOperation("secure", async () => {
        const result = await active.bridge.securePublish(Object.freeze({
          mode: "inspect" as const,
          owner: snapshot.owner,
          ref: snapshot.ref,
          expectedRevision: snapshot.expectedRevision,
          idempotencyKey: snapshot.idempotencyKey,
          inputFingerprint: snapshot.inputFingerprint,
        }));
        const projected = projectSecurePublishRecoveryInspection(result, snapshot);
        if (!projected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        return projected;
      });
    };
    Object.freeze(inspectAtomicCommit);
    Object.freeze(inspectJournalAppend);
    Object.freeze(inspectSchemaApply);
    Object.freeze(inspectSecureDestroy);
    Object.freeze(inspectSecureStage);
    Object.freeze(inspectSecurePublish);
    const recoveryInspection: MutationRecoveryInspectionPort = Object.freeze({
      inspectAtomicCommit,
      inspectJournalAppend,
      inspectSchemaApply,
      inspectSecureDestroy,
      inspectSecureStage,
      inspectSecurePublish,
    });

    const policyReceipt = createTauriPolicyReceiptPort(Object.freeze({
      requireReady() {
        ready();
      },
      requireCommand(command: "inspect" | "issue" | "revoke") {
        const active = ready();
        const commandId = command === "inspect"
          ? COMMANDS.policyReceiptInspect
          : command === "issue"
            ? COMMANDS.policyReceiptIssue
            : COMMANDS.policyReceiptRevoke;
        hasCommand(active, "policy-receipt@1", commandId);
      },
      getBridge() {
        const active = ready();
        return Object.freeze({
          policyReceiptInspect(input: unknown) {
            return active.bridge.policyReceiptInspect(input);
          },
          policyReceiptIssue(input: unknown) {
            return active.bridge.policyReceiptIssue(input);
          },
          policyReceiptRevoke(input: unknown) {
            return active.bridge.policyReceiptRevoke(input);
          },
        });
      },
      quarantine(error: RuntimeHostError) {
        return quarantine(error);
      },
      quarantineProtocol() {
        state = Object.freeze({ tag: "quarantined" });
      },
    }));

    const authorizedRoot = createTauriAuthorizedRootPort(Object.freeze({
      getAuthority() {
        const active = ready();
        return Object.freeze({
          owner: active.owner,
          runtimeInstanceId: active.receipt.identityProof.runtimeInstanceId,
        });
      },
      getBridge() {
        const active = ready();
        return Object.freeze({
          rootInspect(input: unknown) {
            hasCommand(active, "authorized-root@1", COMMANDS.rootInspect);
            return active.bridge.rootInspect(input);
          },
          rootReauthorize(input: unknown) {
            hasCommand(active, "authorized-root@1", COMMANDS.rootReauthorize);
            return active.bridge.rootReauthorize(input);
          },
          rootRequest(input: unknown) {
            hasCommand(active, "authorized-root@1", COMMANDS.rootRequest);
            return active.bridge.rootRequest(input);
          },
          rootRevoke(input: unknown) {
            hasCommand(active, "authorized-root@1", COMMANDS.rootRevoke);
            return active.bridge.rootRevoke(input);
          },
        });
      },
    }));

    const host = {
      handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt> {
        const canonical = canonicalJson(input);
        if (canonical === undefined) return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
        if (state.tag === "quarantined") return Promise.reject(createRuntimeHostError("HOST_RESPONSE_INVALID"));
        if (state.tag === "ready") {
          return state.value.requestCanonical === canonical ? Promise.resolve(state.value.receipt) : Promise.reject(createRuntimeHostError("IDEMPOTENCY_CONFLICT"));
        }
        if (state.tag === "handshaking" || state.tag === "sampling_clock") {
          return state.requestCanonical === canonical && handshakeFlight ? handshakeFlight : Promise.reject(createRuntimeHostError("IDEMPOTENCY_CONFLICT"));
        }
        try {
          nonce = nonce ?? createHandshakeNonce();
          if (!validNonce(nonce)) throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
          bridge = bridge ?? createBridge();
        } catch (error) {
          return Promise.reject(asStableError(error, "HOST_TRANSPORT_UNAVAILABLE"));
        }
        state = Object.freeze({ tag: "handshaking", requestCanonical: canonical });
        handshakeFlight = (async () => {
          try {
            const activeBridge = bridge as TauriBridge;
            const rawReceipt = await activeBridge.handshake(Object.freeze({ clientHandshakeNonce: nonce as string, request: input }));
            state = Object.freeze({ tag: "sampling_clock", requestCanonical: canonical });
            const rawClock = await activeBridge.clockSample(Object.freeze({}));
            const rawReceiptValues = readExact(rawReceipt, ["identityProof", "manifest", "negotiatedDigest"]);
            if (!rawReceiptValues) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
            const candidate = Object.freeze({
              identityProof: rawReceiptValues[0],
              manifest: rawReceiptValues[1],
              clockBaseline: rawClock,
              negotiatedDigest: rawReceiptValues[2],
            }) as HostHandshakeReceipt;
            const verified = validateReceipt(Object.freeze({ request: input, receipt: candidate }));
            const receipt = freezeReceipt(rawReceipt, verified);
            const owner = Object.freeze({ appId: input.app.appId, ownerSubjectId: verified.verifiedHostIdentity.ownerSubjectId });
            const active: ReadyState = Object.freeze({ requestCanonical: canonical, receipt, owner, bridge: activeBridge, baseline: verified.clockBaseline, lastClock: verified.clockBaseline });
            state = Object.freeze({ tag: "ready", value: active });
            return receipt;
          } catch (error) {
            return quarantine(asStableError(error, "HOST_TRANSPORT_UNAVAILABLE"));
          }
        })();
        return handshakeFlight;
      },
      authorizedRoot,
      policyReceipt,
      clock: hostClock,
      atomicStore,
      journalStore,
      leaseStore,
      secureContent,
      schema,
    };
    Object.defineProperty(host, RECOVERY_INSPECTION, {
      configurable: false,
      enumerable: false,
      value: recoveryInspection,
      writable: false,
    });
    const resultResourceSource: Item04ResultResourceStoreSource = Object.freeze({
      getOwner(): OwnerScope { return ready().owner; },
      getBridge(): TauriBridge { return ready().bridge; },
      requireCommand(command: string): void {
        hasCommand(ready(), "item04-result-resource@1", command);
      },
      quarantine,
    });
    Object.defineProperty(host, ITEM04_RESULT_RESOURCE_STORE_SOURCE, {
      configurable: false,
      enumerable: false,
      value: resultResourceSource,
      writable: false,
    });
    return Object.freeze(host) as unknown as PrologueHost & RecoveryCapableHost;
  };
}

function projectLease(value: unknown): LeaseSnapshot {
  const values = readExact(value, ["key", "holder", "fence", "expiresAtMs", "expiresAtMonotonicMs", "clockFingerprint"]);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string" || typeof values[2] !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(values[2]) || typeof values[3] !== "number" || typeof values[4] !== "number" || typeof values[5] !== "string") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  return Object.freeze({ key: values[0], holder: values[1], fence: BigInt(values[2]), expiresAtMs: values[3], expiresAtMonotonicMs: values[4], clockFingerprint: values[5] });
}

export const createTauriHost: () => PrologueHost = createTauriHostFactory(Object.freeze({
  createBridge: createDefaultTauriBridge,
  createHandshakeNonce: defaultHandshakeNonce,
  monotonicNow: defaultMonotonicNow,
  validateHostHandshakeReceipt,
}));

export function createTauriPermissionRuleSetAdminRegistration(input: Readonly<{
  clock: ClockPort;
  requireReady(): void;
  requireCommand(command: keyof PermissionSnapshotRelationBridge): void;
  getOwner(): OwnerScope;
  getBridge(): PermissionSnapshotRelationBridge;
  quarantine(error: RuntimeHostError): never;
  store: AtomicStorePort;
}>): PermissionRuleSetAdminPort {
  const values = readExact(input, [
    "clock", "requireReady", "requireCommand", "getOwner", "getBridge", "quarantine", "store",
  ]);
  if (!values) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const referenceTruth = createTauriPermissionSnapshotRelation(Object.freeze({
    clock: values[0] as ClockPort,
    requireReady: values[1] as () => void,
    requireCommand: values[2] as (command: keyof PermissionSnapshotRelationBridge) => void,
    getOwner: values[3] as () => OwnerScope,
    getBridge: values[4] as () => PermissionSnapshotRelationBridge,
    quarantine: values[5] as (error: RuntimeHostError) => never,
  }));
  return createPermissionRuleSetAdminRegistration(Object.freeze({
    owner: (values[3] as () => OwnerScope)(),
    store: values[6] as AtomicStorePort,
    clock: values[0] as ClockPort,
    referenceTruth,
  }));
}
