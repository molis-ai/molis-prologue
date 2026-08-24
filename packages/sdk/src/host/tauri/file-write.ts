import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import { compileCommitPatchIntentV1 } from "../../agent/domain/commit-patch-intent.js";
import { compilePreparePatchIntentV1 } from "../../agent/domain/prepare-patch-intent.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  FileCommitReceiptV1,
  FileWriteError,
  FileWriteErrorCode,
  FileWriteOperation,
  FileWritePort,
  PatchProposal,
} from "../../agent/ports/file-port.js";

export type FileWriteBridge = Readonly<{
  filePreparePatch(input: unknown): Promise<unknown>;
  fileCommitPatch(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): FileWriteBridge;
}>;

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "rootRef",
  "operationRef",
  "baseFingerprint",
  "textHash",
  "textLength",
  "status",
] as const);

const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "classification",
  "proposalRef",
  "snapshotRef",
  "writeCount",
] as const);

const FILE_WRITE_POLICY = Object.freeze({
  PATCH_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  PATCH_CONFLICT: Object.freeze({ retry: "same_input", recovery: "resume" }),
  PATCH_PROPOSAL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  PATCH_PROPOSAL_REVOKED: Object.freeze({ retry: "never", recovery: "none" }),
  PATCH_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  PATCH_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  PATCH_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  PATCH_PROTOCOL_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  PATCH_ASSERT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FILE_POLICY_DENIED: Object.freeze({ retry: "never", recovery: "none" }),
  PATH_OUTSIDE_ROOT: Object.freeze({ retry: "never", recovery: "none" }),
  PATH_STALE: Object.freeze({ retry: "same_input", recovery: "resume" }),
  PATH_UNSUPPORTED_TYPE: Object.freeze({ retry: "never", recovery: "none" }),
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_GRANT_REVOKED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  SANDBOX_LEASE_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_EXPIRED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_ASSERT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CHECKPOINT_REQUIRED: Object.freeze({ retry: "never", recovery: "none" }),
  SECRET_SCAN_REQUIRED: Object.freeze({ retry: "never", recovery: "none" }),
} as const);

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ISSUED_FILE_WRITE_ERRORS = new WeakSet<object>();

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

function isWriteCode(code: unknown): code is FileWriteErrorCode {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(FILE_WRITE_POLICY, code);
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

function createWriteError(
  code: FileWriteErrorCode,
  operation: FileWriteOperation,
  currentRevision?: number,
): FileWriteError {
  const policy = FILE_WRITE_POLICY[code];
  const error = new Error(code) as FileWriteError;
  const descriptors: PropertyDescriptorMap = {
    name: { configurable: false, enumerable: false, value: "FileWriteError", writable: false },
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
  ISSUED_FILE_WRITE_ERRORS.add(error);
  return Object.freeze(error);
}

function isRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 2_147_483_647;
}

function isCount(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= 0;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function parseHostWriteError(input: unknown): RuntimeHostError | undefined {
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

function parseDomainWriteError(
  input: unknown,
  operation: FileWriteOperation,
): FileWriteError | undefined {
  const base = readExact(input, ["code", "retry", "recovery"]);
  const withRevision = readExact(input, ["code", "retry", "recovery", "currentRevision"]);
  const values = withRevision ?? base;
  if (!values || !isWriteCode(values[0])) return undefined;
  const expected = createWriteError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  const currentRevision = withRevision?.[3];
  if ((values[0] === "ROOT_REVISION_CONFLICT") !== Boolean(withRevision) || (withRevision && !isRevision(currentRevision))) {
    return undefined;
  }
  return createWriteError(values[0], operation, currentRevision as number | undefined);
}

function isFileWriteError(input: unknown): input is FileWriteError {
  try {
    if (typeof input === "object" && input !== null && ISSUED_FILE_WRITE_ERRORS.has(input) && Object.isFrozen(input)) {
      const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
      return isWriteCode(code);
    }
  } catch {
    // fall through
  }
  const withOperation = readExact(input, ["code", "retry", "recovery", "operation"]);
  const values = withOperation ?? readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isWriteCode(values[0])) return false;
  const expected = FILE_WRITE_POLICY[values[0]];
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return false;
  if (withOperation && values[3] !== "preparePatch" && values[3] !== "commitPatch") return false;
  return true;
}

export async function decodeFileWriteTransport(
  result: Promise<unknown>,
  operation: FileWriteOperation,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isFileWriteError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostWriteError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWriteError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function copySnapshot(input: unknown, operation: FileWriteOperation): PatchProposal {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyRef(values[2], "patch-proposal") : undefined;
  const rootRef = values ? copyRef(values[3], "authorized-root") : undefined;
  const operationRef = values ? copyRef(values[4], "operation") : undefined;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "patch-proposal-v1"
    || !ref
    || !rootRef
    || !operationRef
    || !isDigest(values[5])
    || !isDigest(values[6])
    || !isCount(values[7])
    || (values[8] !== "held" && values[8] !== "revoked")
    || Object.prototype.hasOwnProperty.call(input, "text")
  ) {
    throw createWriteError("PATCH_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "patch-proposal-v1" as const,
    ref,
    rootRef,
    operationRef,
    baseFingerprint: values[5],
    textHash: values[6],
    textLength: values[7],
    status: values[8],
  });
}

function copyReceipt(input: unknown, operation: FileWriteOperation): FileCommitReceiptV1 {
  const values = readExact(input, RECEIPT_KEYS);
  const proposalRef = values ? copyRef(values[2], "patch-proposal") : undefined;
  const snapshotRef = values && values[3] === null ? null : values ? copyRef(values[3], "checkpoint-snapshot") : undefined;
  if (
    !values
    || values[0] !== 1
    || (values[1] !== "succeeded" && values[1] !== "failed" && values[1] !== "unknown")
    || !proposalRef
    || snapshotRef === undefined
    || (values[4] !== 0 && values[4] !== 1)
    || (values[1] === "succeeded") !== (values[4] === 1)
  ) {
    throw createWriteError("PATCH_PROTOCOL_INVALID", operation);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    classification: values[1],
    proposalRef,
    snapshotRef,
    writeCount: values[4],
  });
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createWriteError("PATCH_INVALID", "preparePatch");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

export function createTauriFileWritePort(input: unknown): FileWritePort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: FileWriteOperation): never {
    if (isRuntimeHostError(error)) throw error;
    if (isFileWriteError(error)) {
      if (error.operation === operation) throw error;
      throw createWriteError(error.code, operation, error.currentRevision);
    }
    throw createWriteError("PATCH_UNAVAILABLE", operation);
  }

  async function invoke<T>(
    operation: FileWriteOperation,
    call: (bridge: FileWriteBridge) => Promise<unknown>,
    copy: (value: unknown, operation: FileWriteOperation) => T,
  ): Promise<T> {
    try {
      const bridge = dependencies.getBridge();
      return copy(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async preparePatch(rawInput) {
      const compiled = compilePreparePatchIntentV1(rawInput);
      if (compiled.status !== "ok") throw createWriteError("PATCH_INVALID", "preparePatch");
      return invoke("preparePatch", (bridge) => bridge.filePreparePatch(compiled.value), copySnapshot);
    },
    async commitPatch(rawInput) {
      const compiled = compileCommitPatchIntentV1(rawInput);
      if (compiled.status !== "ok") throw createWriteError("PATCH_INVALID", "commitPatch");
      return invoke("commitPatch", (bridge) => bridge.fileCommitPatch(compiled.value), copyReceipt);
    },
  });
}
