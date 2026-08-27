import type { ExactRef } from "../../../kernel/identity.js";

export type AppDataDigest = `sha256:${string}`;
export type AppDataClass = "metadata" | "secure_content" | "mixed";
export type AppDataCollectionState =
  | "registered"
  | "migration_required"
  | "migrating"
  | "ready"
  | "ready_with_quarantine"
  | "failed"
  | "purging"
  | "reconciliation_required"
  | "purged";
export type AppDataRecordState = "live" | "tombstone" | "quarantined";
export type AppDataQuarantinePolicy = "allow_healthy_records" | "fail_collection";
export type AppDataClockMs = number;
export type AppDataSchemaVersion = number;
export type AppDataRevision = number;

export type AppDataPresence<T> =
  | Readonly<{ presence: "absent" }>
  | Readonly<{ presence: "present" } & T>;

export type CanonicalJson =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalJson[]
  | { readonly [key: string]: CanonicalJson };

export type AppDataDomainErrorCode =
  | "APP_DATA_COLLECTION_INVALID"
  | "APP_DATA_COLLECTION_INCOMPATIBLE"
  | "APP_DATA_RECORD_INVALID"
  | "APP_DATA_RECORD_QUARANTINED"
  | "APP_DATA_REVISION_CONFLICT"
  | "APP_DATA_MIGRATION_REQUIRED"
  | "IDEMPOTENCY_CONFLICT";

export interface AppDataDomainError extends Error {
  readonly code: AppDataDomainErrorCode;
  readonly retry: "never" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reconcile" | "migrate";
  readonly collectionRef?: ExactRef<"app-data-collection">;
  readonly recordRef?: ExactRef<"app-data-record">;
  readonly currentRevision?: AppDataRevision;
  readonly currentSchemaVersion?: AppDataSchemaVersion;
  readonly targetSchemaVersion?: AppDataSchemaVersion;
  readonly currentState?: AppDataCollectionState | AppDataRecordState;
  readonly issue?: Readonly<{ code: string; path: string }>;
}

export type AppDataDomainResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "error"; error: AppDataDomainError }>;

export type AppDataErrorContext = Readonly<{
  collectionRef?: ExactRef<"app-data-collection">;
  recordRef?: ExactRef<"app-data-record">;
  currentRevision?: AppDataRevision;
  currentSchemaVersion?: AppDataSchemaVersion;
  targetSchemaVersion?: AppDataSchemaVersion;
  currentState?: AppDataCollectionState | AppDataRecordState;
  issueCode?: string;
  issuePath?: string;
}>;

const ERROR_POLICY = Object.freeze({
  APP_DATA_COLLECTION_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_COLLECTION_INCOMPATIBLE: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_RECORD_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_RECORD_QUARANTINED: Object.freeze({ retry: "never" as const, recovery: "reconcile" as const }),
  APP_DATA_REVISION_CONFLICT: Object.freeze({ retry: "after_refresh" as const, recovery: "refresh_ref" as const }),
  APP_DATA_MIGRATION_REQUIRED: Object.freeze({ retry: "after_refresh" as const, recovery: "migrate" as const }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
});

const CLOSED_SEGMENTS = new Set<string>([
  "<redacted>",
  "acceptedNewerDefinition",
  "appId",
  "canonicalBytes",
  "clockMs",
  "code",
  "collectionId",
  "collectionRef",
  "collectionRevision",
  "collectionState",
  "command",
  "commandSchemaVersion",
  "createdAtMs",
  "current",
  "dataClass",
  "definition",
  "definitionFingerprint",
  "definitionSchemaVersion",
  "envelope",
  "envelopeSchemaVersion",
  "expectedRevision",
  "fingerprint",
  "fromSchemaVersion",
  "id",
  "idempotencyKey",
  "intent",
  "issues",
  "kind",
  "lastLiveFingerprint",
  "lastLiveRef",
  "lastValidLive",
  "limits",
  "maxBatchMutations",
  "maxDepth",
  "maxMetadataBytes",
  "maxPageSize",
  "maxRefHops",
  "maxSecureBodyBytes",
  "metadata",
  "metadataSchema",
  "metrics",
  "migrationBaseSchemaVersion",
  "migrationChain",
  "migrator",
  "nodeCount",
  "owner",
  "ownerSubjectId",
  "path",
  "presence",
  "previousState",
  "propertyDeclarationCount",
  "purgeOutcome",
  "quarantinePolicy",
  "recordFingerprint",
  "recordId",
  "recordRef",
  "recordSchemaVersion",
  "ref",
  "retention",
  "revision",
  "schema",
  "schemaCanonicalJson",
  "schemaDialect",
  "schemaFingerprint",
  "secureAction",
  "secureBody",
  "secureBodyRef",
  "secureBodySchema",
  "snapshot",
  "sourceValueDigest",
  "state",
  "stateSchemaVersion",
  "terminal",
  "toSchemaVersion",
  "transition",
  "transitionSchemaVersion",
  "updatedAtMs",
  "validator",
  "version",
]);

const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();

export class DomainFailure {
  readonly error: AppDataDomainError;

  constructor(error: AppDataDomainError) {
    this.error = error;
  }
}

class AppDataDomainErrorImpl extends Error implements AppDataDomainError {
  readonly code: AppDataDomainErrorCode;
  readonly retry: AppDataDomainError["retry"];
  readonly recovery: AppDataDomainError["recovery"];
  readonly collectionRef?: ExactRef<"app-data-collection">;
  readonly recordRef?: ExactRef<"app-data-record">;
  readonly currentRevision?: AppDataRevision;
  readonly currentSchemaVersion?: AppDataSchemaVersion;
  readonly targetSchemaVersion?: AppDataSchemaVersion;
  readonly currentState?: AppDataCollectionState | AppDataRecordState;
  readonly issue?: Readonly<{ code: string; path: string }>;

  constructor(code: AppDataDomainErrorCode, context: AppDataErrorContext | undefined) {
    super(code);
    this.name = "AppDataDomainError";
    this.code = code;
    this.retry = ERROR_POLICY[code].retry;
    this.recovery = ERROR_POLICY[code].recovery;
    if (context?.collectionRef !== undefined) this.collectionRef = context.collectionRef;
    if (context?.recordRef !== undefined) this.recordRef = context.recordRef;
    if (context?.currentRevision !== undefined) this.currentRevision = context.currentRevision;
    if (context?.currentSchemaVersion !== undefined) this.currentSchemaVersion = context.currentSchemaVersion;
    if (context?.targetSchemaVersion !== undefined) this.targetSchemaVersion = context.targetSchemaVersion;
    if (context?.currentState !== undefined) this.currentState = context.currentState;
    if (context?.issueCode !== undefined && context.issuePath !== undefined) {
      this.issue = Object.freeze({ code: context.issueCode, path: context.issuePath });
    }
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

export function createAppDataDomainError(
  code: AppDataDomainErrorCode,
  context?: AppDataErrorContext,
): AppDataDomainError {
  return new AppDataDomainErrorImpl(code, context);
}

export function okResult<T>(value: T): AppDataDomainResult<T> {
  return Object.freeze({ status: "ok", value });
}

export function errorResult<T>(error: AppDataDomainError): AppDataDomainResult<T> {
  return Object.freeze({ status: "error", error });
}

export function fail(code: AppDataDomainErrorCode, context?: AppDataErrorContext): never {
  throw new DomainFailure(createAppDataDomainError(code, context));
}

export function failIssue(
  code: AppDataDomainErrorCode,
  path: string,
  issueCode = "FIELD_INVALID",
  extra?: AppDataErrorContext,
): never {
  fail(code, { ...extra, issueCode, issuePath: boundIssuePath(path) });
}

export function wrapDomain<T>(fallbackCode: AppDataDomainErrorCode, fn: () => T): AppDataDomainResult<T> {
  try {
    return okResult(fn());
  } catch (error) {
    if (error instanceof DomainFailure) return errorResult(error.error);
    return errorResult(createAppDataDomainError(fallbackCode, {
      issueCode: "SHAPE_INVALID",
      issuePath: "",
    }));
  }
}

export function utf8ByteLength(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

export function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function pointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function boundIssuePath(path: string): string {
  if (!hasUnpairedSurrogate(path) && utf8ByteLength(path) <= 256) return path;
  const cut = path.lastIndexOf("/");
  if (cut <= 0) return "";
  return boundIssuePath(path.slice(0, cut));
}

export function childIssuePath(parent: string, segment: string): string {
  if (hasUnpairedSurrogate(segment)) return parent;
  const next = `${parent}/${pointerSegment(segment)}`;
  return utf8ByteLength(next) > 256 ? parent : next;
}

export function extraIssuePath(parent: string): string {
  return boundIssuePath(childIssuePath(parent, "<redacted>"));
}

function isArrayIndexSegment(segment: string): boolean {
  if (segment === "0") return true;
  if (segment.length === 0 || segment[0] === "0") return false;
  for (let index = 0; index < segment.length; index += 1) {
    const character = segment[index];
    if (character === undefined || character < "0" || character > "9") return false;
  }
  return true;
}

export function remapIssuePath(parentPath: string, rawPath: string): string {
  if (rawPath === "") return parentPath;
  const parts = rawPath.split("/");
  if (parts[0] !== "") return extraIssuePath(parentPath);
  let current = parentPath;
  for (let index = 1; index < parts.length; index += 1) {
    const raw = parts[index];
    if (raw === undefined) continue;
    const segment = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (CLOSED_SEGMENTS.has(segment) || isArrayIndexSegment(segment)) {
      current = childIssuePath(current, segment);
      continue;
    }
    return extraIssuePath(current);
  }
  return boundIssuePath(current);
}

export function remapEncoderPath(parentPath: string, encoderPath: string): string {
  if (encoderPath === "/value") return parentPath;
  if (encoderPath.startsWith("/value/")) {
    return remapIssuePath(parentPath, `/${encoderPath.slice("/value/".length)}`);
  }
  return parentPath;
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return descriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(descriptor, "value")
    && typeof descriptor.get !== "function"
    && typeof descriptor.set !== "function";
}

export function inspectPlainObject(
  input: unknown,
  code: AppDataDomainErrorCode,
  parentPath: string,
): object {
  if (input === null || typeof input !== "object") {
    failIssue(code, parentPath, "SHAPE_INVALID");
  }
  try {
    if (Array.isArray(input)) failIssue(code, parentPath, "SHAPE_INVALID");
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      failIssue(code, "", "SHAPE_INVALID");
    }
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string") failIssue(code, "", "SHAPE_INVALID");
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor === undefined || !isDataDescriptor(descriptor)) {
        failIssue(code, "", "SHAPE_INVALID");
      }
    }
    return input;
  } catch (error) {
    if (error instanceof DomainFailure) throw error;
    failIssue(code, "", "SHAPE_INVALID");
  }
}

export function ownStringKeys(input: object, code: AppDataDomainErrorCode): string[] {
  try {
    const keys = Reflect.ownKeys(input);
    const stringKeys: string[] = [];
    for (const key of keys) {
      if (typeof key !== "string") failIssue(code, "", "SHAPE_INVALID");
      stringKeys.push(key);
    }
    return stringKeys;
  } catch (error) {
    if (error instanceof DomainFailure) throw error;
    failIssue(code, "", "SHAPE_INVALID");
  }
}

export function rejectClosedKeys(
  keys: readonly string[],
  allowed: readonly string[],
  code: AppDataDomainErrorCode,
  parentPath: string,
): void {
  const extras = keys.filter((key) => !allowed.includes(key)).sort();
  const extra = extras[0];
  if (extra !== undefined) failIssue(code, extraIssuePath(parentPath), "EXTRA_KEY");
  for (const required of allowed) {
    if (!keys.includes(required)) failIssue(code, childIssuePath(parentPath, required), "FIELD_INVALID");
  }
}

export function readDataValue(
  input: object,
  key: string,
  code: AppDataDomainErrorCode,
  path: string,
): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor === undefined || !isDataDescriptor(descriptor)) {
      failIssue(code, "", "SHAPE_INVALID");
    }
    if (descriptor.value === undefined) failIssue(code, path, "FIELD_INVALID");
    return descriptor.value;
  } catch (error) {
    if (error instanceof DomainFailure) throw error;
    failIssue(code, "", "SHAPE_INVALID");
  }
}

export function readClosedObject(
  input: unknown,
  keys: readonly string[],
  code: AppDataDomainErrorCode,
  parentPath: string,
): object {
  const objectValue = inspectPlainObject(input, code, parentPath);
  rejectClosedKeys(ownStringKeys(objectValue, code), keys, code, parentPath);
  return objectValue;
}

export function inspectClosedArray(
  input: unknown,
  code: AppDataDomainErrorCode,
  parentPath: string,
): readonly unknown[] {
  if (input === null || typeof input !== "object") {
    failIssue(code, parentPath, "SHAPE_INVALID");
  }
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      failIssue(code, parentPath, "SHAPE_INVALID");
    }
    const length = input.length;
    if (!Number.isSafeInteger(length) || length < 0) {
      failIssue(code, parentPath, "SHAPE_INVALID");
    }
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string") failIssue(code, "", "SHAPE_INVALID");
      if (key === "length") continue;
      if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length) {
        failIssue(code, extraIssuePath(parentPath), "EXTRA_KEY");
      }
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.value === undefined) {
        failIssue(code, childIssuePath(parentPath, String(index)), "FIELD_INVALID");
      }
      values.push(descriptor.value);
    }
    return values;
  } catch (error) {
    if (error instanceof DomainFailure) throw error;
    failIssue(code, "", "SHAPE_INVALID");
  }
}

export function isSafeIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= minimum
    && value <= maximum;
}

export function isAppDataDigest(value: unknown): value is AppDataDigest {
  return typeof value === "string" && DIGEST_RE.test(value);
}

export function readDigest(
  value: unknown,
  code: AppDataDomainErrorCode,
  path: string,
): AppDataDigest {
  if (!isAppDataDigest(value)) failIssue(code, path);
  return value;
}

export function readClock(
  value: unknown,
  code: AppDataDomainErrorCode,
  path: string,
): AppDataClockMs {
  if (!isSafeIntegerInRange(value, 0, Number.MAX_SAFE_INTEGER)) failIssue(code, path);
  return value;
}

export function readSchemaVersion(
  value: unknown,
  code: AppDataDomainErrorCode,
  path: string,
): AppDataSchemaVersion {
  if (!isSafeIntegerInRange(value, 1, 2_147_483_647)) failIssue(code, path);
  return value;
}

export function readRevision(
  value: unknown,
  code: AppDataDomainErrorCode,
  path: string,
): AppDataRevision {
  if (!isSafeIntegerInRange(value, 1, 2_147_483_647)) failIssue(code, path);
  return value;
}

export function readUtf8Pattern(
  value: unknown,
  minimum: number,
  maximum: number,
  pattern: RegExp,
  code: AppDataDomainErrorCode,
  path: string,
): string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value)) failIssue(code, path);
  const length = utf8ByteLength(value);
  if (length < minimum || length > maximum || !pattern.test(value)) failIssue(code, path);
  return value;
}

export function isRfc6901Path(value: string): boolean {
  if (hasUnpairedSurrogate(value) || utf8ByteLength(value) > 256) return false;
  if (value === "") return true;
  if (!value.startsWith("/")) return false;
  const parts = value.split("/");
  for (let index = 1; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) return false;
    if (part.includes("~") && !/^(?:[^~]|~0|~1)*$/.test(part)) return false;
  }
  return true;
}

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
    return Object.freeze(value);
  }
  for (const key of Object.keys(value)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return Object.freeze(value);
}
