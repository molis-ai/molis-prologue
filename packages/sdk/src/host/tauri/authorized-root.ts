import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type {
  AuthorizedRootError,
  AuthorizedRootErrorCode,
  AuthorizedRootOperation,
  AuthorizedRootPort,
  InspectRootInputV1,
  ReauthorizeRootInputV1,
  RequestRootGrantInputV1,
  RevokeRootInputV1,
  RootCapability,
  RootGrantV1,
  RootPurpose,
  RootRevocationReceiptV1,
  RootSelectionOutcomeV1,
  RootSnapshotV1,
} from "../../agent/ports/authorized-root-port.js";

const ROOT_ERROR_CODES = Object.freeze([
  "ROOT_INPUT_INVALID",
  "ROOT_NATIVE_PICKER_UNAVAILABLE",
  "ROOT_SELECTION_DENIED",
  "ROOT_GRANT_REQUIRED",
  "ROOT_GRANT_REVOKED",
  "ROOT_REVISION_CONFLICT",
  "ROOT_IDEMPOTENCY_CONFLICT",
  "ROOT_PROTOCOL_INVALID",
] as const);

const SAFE_ASCII_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

type RootAuthorityV1 = Readonly<{
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
}>;

export type AuthorizedRootBridge = Readonly<{
  rootInspect(input: unknown): Promise<unknown>;
  rootReauthorize(input: unknown): Promise<unknown>;
  rootRequest(input: unknown): Promise<unknown>;
  rootRevoke(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getAuthority(): RootAuthorityV1;
  getBridge(): AuthorizedRootBridge;
}>;

type ErrorPolicy = Readonly<{
  retry: AuthorizedRootError["retry"];
  recovery: AuthorizedRootError["recovery"];
}>;

const ERROR_POLICY: Readonly<Record<AuthorizedRootErrorCode, ErrorPolicy>> = Object.freeze({
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_NATIVE_PICKER_UNAVAILABLE: Object.freeze({ retry: "same_input", recovery: "retry_picker" }),
  ROOT_SELECTION_DENIED: Object.freeze({ retry: "same_input", recovery: "select_another_root" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_GRANT_REVOKED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  ROOT_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
});

const ISSUED_ROOT_ERRORS = new WeakSet<object>();

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isSafeAscii(input: unknown): input is string {
  return typeof input === "string" && hasUtf8Length(input, 1, 256) && SAFE_ASCII_PATTERN.test(input);
}

function isIdempotencyKey(input: unknown): input is string {
  return typeof input === "string" && hasUtf8Length(input, 1, 256) && IDEMPOTENCY_PATTERN.test(input);
}

function isRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 2_147_483_647;
}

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
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) return undefined;
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== input.length + 1) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    if (ownKeys.some((key) => key !== "length" && (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key)))) {
      return undefined;
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function copyRootRef(input: unknown): ExactRef<"authorized-root"> | undefined {
  try {
    return validateExactRef(input, "authorized-root");
  } catch {
    return undefined;
  }
}

function copyCapabilities(input: unknown, purpose: RootPurpose): readonly RootCapability[] | undefined {
  const values = readExactArray(input);
  if (!values || values.some((value) => value !== "read" && value !== "write" && value !== "execute")) {
    return undefined;
  }
  const joined = values.join("\0");
  const valid = purpose === "read-context"
    ? joined === "read"
    : joined === "read" || joined === "read\0write" || joined === "read\0write\0execute";
  return valid ? Object.freeze([...values] as RootCapability[]) : undefined;
}

function copyPurpose(input: unknown): RootPurpose | undefined {
  return input === "agent-workspace" || input === "read-context" ? input : undefined;
}

function createError(
  code: AuthorizedRootErrorCode,
  operation: AuthorizedRootOperation,
  currentRevision?: number,
): AuthorizedRootError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as AuthorizedRootError;
  const descriptors: PropertyDescriptorMap = {
    name: { configurable: false, enumerable: false, value: "AuthorizedRootError", writable: false },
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
  ISSUED_ROOT_ERRORS.add(error);
  return Object.freeze(error);
}

function immutableDataDescriptor(
  input: object,
  key: string,
  enumerable: boolean,
): PropertyDescriptor | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return descriptor && "value" in descriptor && descriptor.configurable === false &&
      descriptor.enumerable === enumerable && descriptor.writable === false
    ? descriptor
    : undefined;
}

function readIssuedRootError(input: unknown): Readonly<{
  code: AuthorizedRootErrorCode;
  currentRevision?: number;
}> | undefined {
  try {
    if (typeof input !== "object" || input === null || !ISSUED_ROOT_ERRORS.has(input) ||
      Object.getPrototypeOf(input) !== Error.prototype || !Object.isFrozen(input)) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.some((key) => typeof key !== "string")) return undefined;
    const code = immutableDataDescriptor(input, "code", true)?.value;
    const operation = immutableDataDescriptor(input, "operation", true)?.value;
    if (!ROOT_ERROR_CODES.includes(code as AuthorizedRootErrorCode) ||
      (operation !== "request" && operation !== "inspect" && operation !== "reauthorize" && operation !== "revoke")) return undefined;
    const expectedKeys = code === "ROOT_REVISION_CONFLICT"
      ? ["stack", "message", "name", "code", "retry", "recovery", "operation", "currentRevision"]
      : ["stack", "message", "name", "code", "retry", "recovery", "operation"];
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(key as string))) return undefined;
    const policy = ERROR_POLICY[code as AuthorizedRootErrorCode];
    if (immutableDataDescriptor(input, "stack", false)?.value !== undefined ||
      immutableDataDescriptor(input, "message", false)?.value !== code ||
      immutableDataDescriptor(input, "name", false)?.value !== "AuthorizedRootError" ||
      immutableDataDescriptor(input, "retry", true)?.value !== policy.retry ||
      immutableDataDescriptor(input, "recovery", true)?.value !== policy.recovery) return undefined;
    const currentRevision = immutableDataDescriptor(input, "currentRevision", true)?.value;
    if (code === "ROOT_REVISION_CONFLICT" && !isRevision(currentRevision)) return undefined;
    return code === "ROOT_REVISION_CONFLICT"
      ? Object.freeze({ code, currentRevision })
      : Object.freeze({ code });
  } catch {
    return undefined;
  }
}

function projectCaughtError(
  input: unknown,
  fallback: AuthorizedRootErrorCode,
  operation: AuthorizedRootOperation,
): AuthorizedRootError {
  const issued = readIssuedRootError(input);
  return issued
    ? createError(issued.code, operation, issued.currentRevision)
    : createError(fallback, operation);
}

function inputError(operation: AuthorizedRootOperation): never {
  throw createError("ROOT_INPUT_INVALID", operation);
}

function protocolError(operation: AuthorizedRootOperation): never {
  throw createError("ROOT_PROTOCOL_INVALID", operation);
}

function copyRequestInput(input: unknown, operation: "request"): RequestRootGrantInputV1;
function copyRequestInput(input: unknown, operation: "reauthorize"): ReauthorizeRootInputV1;
function copyRequestInput(
  input: unknown,
  operation: "request" | "reauthorize",
): RequestRootGrantInputV1 | ReauthorizeRootInputV1 {
  const keys = operation === "request"
    ? ["schemaVersion", "purpose", "capabilities", "idempotencyKey"]
    : ["schemaVersion", "purpose", "capabilities", "idempotencyKey", "rootRef", "expectedRevision"];
  const values = readExact(input, keys);
  const purpose = values ? copyPurpose(values[1]) : undefined;
  const capabilities = purpose && values ? copyCapabilities(values[2], purpose) : undefined;
  if (!values || values[0] !== 1 || !purpose || !capabilities || !isIdempotencyKey(values[3])) {
    return inputError(operation);
  }
  const base = {
    schemaVersion: 1 as const,
    purpose,
    capabilities,
    idempotencyKey: values[3],
  };
  if (operation === "request") return Object.freeze(base);
  const rootRef = copyRootRef(values[4]);
  if (!rootRef || !isRevision(values[5]) || values[5] !== rootRef.revision) return inputError(operation);
  return Object.freeze({ ...base, rootRef, expectedRevision: values[5] });
}

function copyInspectInput(input: unknown): InspectRootInputV1 {
  const values = readExact(input, ["schemaVersion", "rootRef"]);
  const rootRef = values ? copyRootRef(values[1]) : undefined;
  if (!values || values[0] !== 1 || !rootRef) return inputError("inspect");
  return Object.freeze({ schemaVersion: 1, rootRef });
}

function copyRevokeInput(input: unknown): RevokeRootInputV1 {
  const values = readExact(input, ["schemaVersion", "rootRef", "expectedRevision", "idempotencyKey"]);
  const rootRef = values ? copyRootRef(values[1]) : undefined;
  if (
    !values || values[0] !== 1 || !rootRef || !isRevision(values[2]) ||
    values[2] !== rootRef.revision || !isIdempotencyKey(values[3])
  ) return inputError("revoke");
  return Object.freeze({ schemaVersion: 1, rootRef, expectedRevision: values[2], idempotencyKey: values[3] });
}

function copyOwner(input: unknown): OwnerScope | undefined {
  const values = readExact(input, ["appId", "ownerSubjectId"]);
  if (!values || !isSafeAscii(values[0]) || !isSafeAscii(values[1])) return undefined;
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function copyAuthority(input: unknown, operation: AuthorizedRootOperation): RootAuthorityV1 {
  const values = readExact(input, ["owner", "runtimeInstanceId"]);
  const owner = values ? copyOwner(values[0]) : undefined;
  if (!values || !owner || !isSafeAscii(values[1])) throw createError("ROOT_GRANT_REQUIRED", operation);
  return Object.freeze({ owner, runtimeInstanceId: values[1] });
}

function copyGrant(input: unknown, operation: AuthorizedRootOperation): RootGrantV1 {
  const values = readExact(input, ["schemaVersion", "rootRef", "purpose", "capabilities", "safeDisplayName"]);
  const rootRef = values ? copyRootRef(values[1]) : undefined;
  const purpose = values ? copyPurpose(values[2]) : undefined;
  const capabilities = purpose && values ? copyCapabilities(values[3], purpose) : undefined;
  if (
    !values || values[0] !== 1 || !rootRef || !purpose || !capabilities ||
    typeof values[4] !== "string" || !hasUtf8Length(values[4], 1, 255) ||
    /[\0-\x1f\x7f/\\]/.test(values[4])
  ) return protocolError(operation);
  return Object.freeze({
    schemaVersion: 1,
    rootRef,
    purpose,
    capabilities,
    safeDisplayName: values[4],
  });
}

function copySelection(input: unknown, operation: "request" | "reauthorize"): RootSelectionOutcomeV1 {
  const cancelled = readExact(input, ["kind"]);
  if (cancelled && cancelled[0] === "cancelled") return Object.freeze({ kind: "cancelled" });
  const selected = readExact(input, ["kind", "grant"]);
  if (selected && selected[0] === "selected") {
    return Object.freeze({ kind: "selected", grant: copyGrant(selected[1], operation) });
  }
  return protocolError(operation);
}

function copySnapshot(input: unknown): RootSnapshotV1 {
  const active = readExact(input, ["kind", "grant"]);
  if (active && active[0] === "active") {
    return Object.freeze({ kind: "active", grant: copyGrant(active[1], "inspect") });
  }
  const required = readExact(input, ["kind", "rootRef", "reason"]);
  const rootRef = required ? copyRootRef(required[1]) : undefined;
  if (
    required && required[0] === "reauthorization-required" && rootRef &&
    (required[2] === "revoked" || required[2] === "host-restarted-or-unknown")
  ) {
    return Object.freeze({ kind: "reauthorization-required", rootRef, reason: required[2] });
  }
  return protocolError("inspect");
}

function copyRevocation(input: unknown): RootRevocationReceiptV1 {
  const values = readExact(input, ["schemaVersion", "rootRef", "revokedRevision", "state"]);
  const rootRef = values ? copyRootRef(values[1]) : undefined;
  if (
    !values || values[0] !== 1 || !rootRef || !isRevision(values[2]) ||
    values[2] !== rootRef.revision || values[3] !== "revoked"
  ) return protocolError("revoke");
  return Object.freeze({ schemaVersion: 1, rootRef, revokedRevision: values[2], state: "revoked" });
}

function parseWireError(input: unknown, operation: AuthorizedRootOperation): AuthorizedRootError {
  const base = readExact(input, ["code", "retry", "recovery"]);
  const withRevision = readExact(input, ["code", "retry", "recovery", "currentRevision"]);
  const values = withRevision ?? base;
  if (!values || !ROOT_ERROR_CODES.includes(values[0] as AuthorizedRootErrorCode)) return protocolError(operation);
  const code = values[0] as AuthorizedRootErrorCode;
  const policy = ERROR_POLICY[code];
  if (values[1] !== policy.retry || values[2] !== policy.recovery) return protocolError(operation);
  const currentRevision = withRevision?.[3];
  if ((code === "ROOT_REVISION_CONFLICT") !== Boolean(withRevision) || (withRevision && !isRevision(currentRevision))) {
    return protocolError(operation);
  }
  return createError(code, operation, currentRevision as number | undefined);
}

export async function decodeAuthorizedRootTransport(
  result: Promise<unknown>,
  operation: AuthorizedRootOperation,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    throw projectCaughtError(error, "ROOT_NATIVE_PICKER_UNAVAILABLE", operation);
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") throw parseWireError(failure[2], operation);
  return protocolError(operation);
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getAuthority", "getBridge"]);
  if (!values || typeof values[0] !== "function" || typeof values[1] !== "function") {
    throw createError("ROOT_INPUT_INVALID", "request");
  }
  return Object.freeze({ getAuthority: values[0] as Dependencies["getAuthority"], getBridge: values[1] as Dependencies["getBridge"] });
}

export function createTauriAuthorizedRootPort(input: Dependencies): AuthorizedRootPort {
  const dependencies = safeDependencies(input);

  function authority(operation: AuthorizedRootOperation): RootAuthorityV1 {
    try {
      return copyAuthority(dependencies.getAuthority(), operation);
    } catch (error) {
      throw projectCaughtError(error, "ROOT_GRANT_REQUIRED", operation);
    }
  }

  function bridge(operation: AuthorizedRootOperation): AuthorizedRootBridge {
    try {
      return dependencies.getBridge();
    } catch (error) {
      throw projectCaughtError(error, "ROOT_NATIVE_PICKER_UNAVAILABLE", operation);
    }
  }

  async function invoke(operation: AuthorizedRootOperation, call: (value: AuthorizedRootBridge) => Promise<unknown>): Promise<unknown> {
    try {
      return await call(bridge(operation));
    } catch (error) {
      throw projectCaughtError(error, "ROOT_NATIVE_PICKER_UNAVAILABLE", operation);
    }
  }

  return Object.freeze({
    async requestGrant(rawInput: RequestRootGrantInputV1) {
      const normalized = copyRequestInput(rawInput, "request");
      const result = await invoke("request", (value) => value.rootRequest(Object.freeze({ authority: authority("request"), input: normalized })));
      return copySelection(result, "request");
    },
    async reauthorize(rawInput: ReauthorizeRootInputV1) {
      const normalized = copyRequestInput(rawInput, "reauthorize");
      const result = await invoke("reauthorize", (value) => value.rootReauthorize(Object.freeze({ authority: authority("reauthorize"), input: normalized })));
      return copySelection(result, "reauthorize");
    },
    async inspect(rawInput: InspectRootInputV1) {
      const normalized = copyInspectInput(rawInput);
      const result = await invoke("inspect", (value) => value.rootInspect(Object.freeze({ authority: authority("inspect"), input: normalized })));
      return copySnapshot(result);
    },
    async revoke(rawInput: RevokeRootInputV1) {
      const normalized = copyRevokeInput(rawInput);
      const result = await invoke("revoke", (value) => value.rootRevoke(Object.freeze({ authority: authority("revoke"), input: normalized })));
      return copyRevocation(result);
    },
  });
}
