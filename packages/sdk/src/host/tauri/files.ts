import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  parseFindFilesInput,
  parseGrepFilesInput,
  parseListFilesInput,
  parseReadTextInput,
} from "../../agent/adapters/file-port-input.js";
import type {
  BoundedText,
  FilePageCursor,
  FileReadError,
  FileReadErrorCode,
  FileReadOperation,
  FileReadPort,
  FindFilesInput,
  GrepFilesInput,
  GrepMatch,
  GrepResultPage,
  ListFilesInput,
  OpaquePathKind,
  OpaquePathPage,
  OpaquePathRef,
  OpaquePathSizeClass,
  ReadTextInput,
} from "../../agent/core/ports/file-port.js";

const FILE_ERROR_CODES = Object.freeze([
  "FILE_INPUT_INVALID",
  "FILE_CURSOR_INVALID",
  "FILE_POLICY_DENIED",
  "FILE_TOO_LARGE",
  "PATH_OUTSIDE_ROOT",
  "PATH_STALE",
  "PATH_UNSUPPORTED_TYPE",
  "ROOT_INPUT_INVALID",
  "ROOT_GRANT_REQUIRED",
  "ROOT_GRANT_REVOKED",
  "ROOT_REVISION_CONFLICT",
  "ROOT_NATIVE_PICKER_UNAVAILABLE",
  "ROOT_PROTOCOL_INVALID",
] as const);

type ErrorPolicy = Readonly<{
  retry: FileReadError["retry"];
  recovery: FileReadError["recovery"];
}>;

const ERROR_POLICY: Readonly<Record<FileReadErrorCode, ErrorPolicy>> = Object.freeze({
  FILE_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FILE_CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FILE_POLICY_DENIED: Object.freeze({ retry: "never", recovery: "none" }),
  FILE_TOO_LARGE: Object.freeze({ retry: "never", recovery: "none" }),
  PATH_OUTSIDE_ROOT: Object.freeze({ retry: "never", recovery: "none" }),
  PATH_STALE: Object.freeze({ retry: "same_input", recovery: "resume" }),
  PATH_UNSUPPORTED_TYPE: Object.freeze({ retry: "never", recovery: "none" }),
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_GRANT_REVOKED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  ROOT_NATIVE_PICKER_UNAVAILABLE: Object.freeze({ retry: "same_input", recovery: "retry_picker" }),
  ROOT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
});

const ISSUED_FILE_ERRORS = new WeakSet<object>();
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const CURSOR_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,511}$/;
const NUMERIC_INDEX = /^(?:0|[1-9][0-9]*)$/;

export type FileReadBridge = Readonly<{
  fileList(input: unknown): Promise<unknown>;
  fileFind(input: unknown): Promise<unknown>;
  fileGrep(input: unknown): Promise<unknown>;
  fileReadText(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): FileReadBridge;
}>;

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

function readExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      !Number.isInteger(lengthDescriptor.value) ||
      (lengthDescriptor.value as number) < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") return undefined;
      if (ownKey === "length") continue;
      if (!NUMERIC_INDEX.test(ownKey)) return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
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

function isRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 2_147_483_647;
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isCount(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= 0;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function createError(
  code: FileReadErrorCode,
  operation: FileReadOperation,
  currentRevision?: number,
): FileReadError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as FileReadError;
  const descriptors: PropertyDescriptorMap = {
    name: { configurable: false, enumerable: false, value: "FileReadError", writable: false },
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
  ISSUED_FILE_ERRORS.add(error);
  return Object.freeze(error);
}

function projectCaughtError(input: unknown, fallback: FileReadErrorCode, operation: FileReadOperation): FileReadError {
  try {
    if (
      typeof input === "object" &&
      input !== null &&
      ISSUED_FILE_ERRORS.has(input) &&
      Object.isFrozen(input)
    ) {
      const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
      if (typeof code === "string" && FILE_ERROR_CODES.includes(code as FileReadErrorCode)) {
        const currentRevision = Object.getOwnPropertyDescriptor(input, "currentRevision")?.value;
        return createError(code as FileReadErrorCode, operation, currentRevision as number | undefined);
      }
    }
  } catch {
    // fall through
  }
  return createError(fallback, operation);
}

function inputError(operation: FileReadOperation): never {
  throw createError("FILE_INPUT_INVALID", operation);
}

function protocolError(operation: FileReadOperation): never {
  throw createError("ROOT_PROTOCOL_INVALID", operation);
}

function copyCursor(input: unknown): FilePageCursor | null | undefined {
  if (input === null) return null;
  const values = readExact(input, ["schemaVersion", "token"]);
  const token = values?.[1];
  if (
    !values ||
    values[0] !== 1 ||
    typeof token !== "string" ||
    token.length < 1 ||
    !CURSOR_TOKEN_PATTERN.test(token)
  ) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1 as const, token });
}

function copyOpaquePath(input: unknown): OpaquePathRef | undefined {
  const values = readExact(input, [
    "schemaVersion",
    "ref",
    "rootRef",
    "grantRevision",
    "kind",
    "sizeClass",
    "mtimeMs",
    "identityFingerprint",
    "safeRelativeDisplay",
  ]);
  const ref = values ? copyRef(values[1], "opaque-path") : undefined;
  const rootRef = values ? copyRef(values[2], "authorized-root") : undefined;
  const kind = values?.[4];
  const sizeClass = values?.[5];
  if (
    !values ||
    values[0] !== 1 ||
    !ref ||
    !rootRef ||
    !isRevision(values[3]) ||
    (kind !== "file" && kind !== "directory" && kind !== "absent-leaf") ||
    (sizeClass !== "empty" && sizeClass !== "bounded" && sizeClass !== "large") ||
    (values[6] !== null && !isCount(values[6])) ||
    !isDigest(values[7]) ||
    typeof values[8] !== "string"
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef,
    grantRevision: values[3],
    kind: kind as OpaquePathKind,
    sizeClass: sizeClass as OpaquePathSizeClass,
    mtimeMs: values[6] as number | null,
    identityFingerprint: values[7],
    safeRelativeDisplay: values[8],
  });
}

function copyPage(input: unknown, operation: FileReadOperation): OpaquePathPage {
  const values = readExact(input, [
    "schemaVersion",
    "items",
    "nextCursor",
    "exhausted",
    "scannedFileCount",
    "scannedByteCount",
  ]);
  const rows = values ? readExactArray(values[1]) : undefined;
  const nextCursor = values ? copyCursor(values[2]) : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    !rows ||
    nextCursor === undefined ||
    typeof values[3] !== "boolean" ||
    !isCount(values[4]) ||
    !isCount(values[5]) ||
    (values[3] === true) !== (nextCursor === null)
  ) {
    return protocolError(operation);
  }
  const items: OpaquePathRef[] = [];
  for (const row of rows) {
    const path = copyOpaquePath(row);
    if (!path) return protocolError(operation);
    items.push(path);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    items: Object.freeze(items),
    nextCursor,
    exhausted: values[3],
    scannedFileCount: values[4],
    scannedByteCount: values[5],
  });
}

function copyGrepMatch(input: unknown): GrepMatch | undefined {
  const values = readExact(input, ["schemaVersion", "path", "line", "column", "excerpt"]);
  const path = values ? copyOpaquePath(values[1]) : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    !path ||
    !isRevision(values[2]) ||
    !isRevision(values[3]) ||
    typeof values[4] !== "string" ||
    values[4].length < 1
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    path,
    line: values[2],
    column: values[3],
    excerpt: values[4],
  });
}

function copyGrepPage(input: unknown): GrepResultPage {
  const values = readExact(input, [
    "schemaVersion",
    "items",
    "nextCursor",
    "exhausted",
    "scannedFileCount",
    "scannedByteCount",
  ]);
  const rows = values ? readExactArray(values[1]) : undefined;
  const nextCursor = values ? copyCursor(values[2]) : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    !rows ||
    nextCursor === undefined ||
    typeof values[3] !== "boolean" ||
    !isCount(values[4]) ||
    !isCount(values[5]) ||
    (values[3] === true) !== (nextCursor === null)
  ) {
    return protocolError("grep");
  }
  const items: GrepMatch[] = [];
  for (const row of rows) {
    const match = copyGrepMatch(row);
    if (!match) return protocolError("grep");
    items.push(match);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    items: Object.freeze(items),
    nextCursor,
    exhausted: values[3],
    scannedFileCount: values[4],
    scannedByteCount: values[5],
  });
}

function copyText(input: unknown): BoundedText {
  const values = readExact(input, ["kind", "schemaVersion", "path", "text", "byteLength", "truncated"]);
  const path = values ? copyOpaquePath(values[2]) : undefined;
  if (
    !values ||
    values[0] !== "text" ||
    values[1] !== 1 ||
    !path ||
    typeof values[3] !== "string" ||
    !isCount(values[4]) ||
    values[5] !== false
  ) {
    return protocolError("readText");
  }
  return Object.freeze({
    kind: "text" as const,
    schemaVersion: 1 as const,
    path,
    text: values[3],
    byteLength: values[4],
    truncated: false as const,
  });
}

function parseWireError(input: unknown, operation: FileReadOperation): FileReadError {
  const base = readExact(input, ["code", "retry", "recovery"]);
  const withRevision = readExact(input, ["code", "retry", "recovery", "currentRevision"]);
  const values = withRevision ?? base;
  if (!values || !FILE_ERROR_CODES.includes(values[0] as FileReadErrorCode)) {
    return protocolError(operation);
  }
  const code = values[0] as FileReadErrorCode;
  const policy = ERROR_POLICY[code];
  if (values[1] !== policy.retry || values[2] !== policy.recovery) return protocolError(operation);
  const currentRevision = withRevision?.[3];
  if ((code === "ROOT_REVISION_CONFLICT") !== Boolean(withRevision) || (withRevision && !isRevision(currentRevision))) {
    return protocolError(operation);
  }
  return createError(code, operation, currentRevision as number | undefined);
}

export async function decodeFileReadTransport(
  result: Promise<unknown>,
  operation: FileReadOperation,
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
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createError("FILE_INPUT_INVALID", "list");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

export function createTauriFileReadPort(input: unknown): FileReadPort {
  const dependencies = safeDependencies(input);

  function bridge(operation: FileReadOperation): FileReadBridge {
    try {
      return dependencies.getBridge();
    } catch (error) {
      throw projectCaughtError(error, "ROOT_NATIVE_PICKER_UNAVAILABLE", operation);
    }
  }

  async function invoke(
    operation: FileReadOperation,
    call: (value: FileReadBridge) => Promise<unknown>,
  ): Promise<unknown> {
    try {
      return await call(bridge(operation));
    } catch (error) {
      throw projectCaughtError(error, "ROOT_NATIVE_PICKER_UNAVAILABLE", operation);
    }
  }

  return Object.freeze({
    async list(rawInput: ListFilesInput) {
      const normalized = parseListFilesInput(rawInput) ?? inputError("list");
      const result = await invoke("list", (value) => value.fileList(normalized));
      return copyPage(result, "list");
    },
    async find(rawInput: FindFilesInput) {
      const normalized = parseFindFilesInput(rawInput) ?? inputError("find");
      const result = await invoke("find", (value) => value.fileFind(normalized));
      return copyPage(result, "find");
    },
    async grep(rawInput: GrepFilesInput) {
      const normalized = parseGrepFilesInput(rawInput) ?? inputError("grep");
      const result = await invoke("grep", (value) => value.fileGrep(normalized));
      return copyGrepPage(result);
    },
    async readText(rawInput: ReadTextInput) {
      const normalized = parseReadTextInput(rawInput) ?? inputError("readText");
      const result = await invoke("readText", (value) => value.fileReadText(normalized));
      return copyText(result);
    },
  });
}
