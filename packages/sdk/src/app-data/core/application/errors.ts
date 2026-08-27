import type { ExactRef } from "../../../kernel/identity.js";
import type {
  AppDataCollectionState,
  AppDataDomainError,
  AppDataDomainErrorCode,
  AppDataDomainResult,
  AppDataRecordState,
  AppDataRevision,
  AppDataSchemaVersion,
} from "../domain/errors.js";

export type AppDataApplicationErrorCode =
  | AppDataDomainErrorCode
  | "APP_DATA_COLLECTION_NOT_FOUND"
  | "APP_DATA_ATTACHMENT_MISSING"
  | "APP_DATA_RECORD_NOT_FOUND"
  | "APP_DATA_CURSOR_INVALID"
  | "APP_DATA_SECURE_CONTENT_UNAVAILABLE"
  | "APP_DATA_RECONCILIATION_REQUIRED"
  | "APP_DATA_BATCH_UNSUPPORTED"
  | "APP_DATA_IMPORT_INCOMPATIBLE"
  | "APP_DATA_PURGE_UNCERTAIN";

export interface AppDataApplicationError extends Error {
  readonly code: AppDataApplicationErrorCode;
  readonly retry: "never" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reconcile" | "migrate";
  readonly issue?: Readonly<{ code: string; path: string }>;
  readonly collectionRef?: ExactRef<"app-data-collection">;
  readonly recordRef?: ExactRef<"app-data-record">;
  readonly currentRevision?: AppDataRevision;
  readonly currentSchemaVersion?: AppDataSchemaVersion;
  readonly targetSchemaVersion?: AppDataSchemaVersion;
  readonly currentState?: AppDataCollectionState | AppDataRecordState;
}

export type AppDataApplicationResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "error"; error: AppDataApplicationError }>;

export type AppDataApplicationErrorContext = Readonly<{
  issueCode?: string;
  issuePath?: string;
  collectionRef?: ExactRef<"app-data-collection">;
  recordRef?: ExactRef<"app-data-record">;
  currentRevision?: AppDataRevision;
  currentSchemaVersion?: AppDataSchemaVersion;
  targetSchemaVersion?: AppDataSchemaVersion;
  currentState?: AppDataCollectionState | AppDataRecordState;
}>;

const ERROR_POLICY = Object.freeze({
  APP_DATA_COLLECTION_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_COLLECTION_INCOMPATIBLE: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_RECORD_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_RECORD_QUARANTINED: Object.freeze({ retry: "never" as const, recovery: "reconcile" as const }),
  APP_DATA_REVISION_CONFLICT: Object.freeze({ retry: "after_refresh" as const, recovery: "refresh_ref" as const }),
  APP_DATA_MIGRATION_REQUIRED: Object.freeze({ retry: "after_refresh" as const, recovery: "migrate" as const }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_COLLECTION_NOT_FOUND: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_ATTACHMENT_MISSING: Object.freeze({ retry: "after_refresh" as const, recovery: "refresh_ref" as const }),
  APP_DATA_RECORD_NOT_FOUND: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_CURSOR_INVALID: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_SECURE_CONTENT_UNAVAILABLE: Object.freeze({ retry: "after_refresh" as const, recovery: "refresh_ref" as const }),
  APP_DATA_RECONCILIATION_REQUIRED: Object.freeze({ retry: "never" as const, recovery: "reconcile" as const }),
  APP_DATA_BATCH_UNSUPPORTED: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_IMPORT_INCOMPATIBLE: Object.freeze({ retry: "never" as const, recovery: "fix_input" as const }),
  APP_DATA_PURGE_UNCERTAIN: Object.freeze({ retry: "never" as const, recovery: "reconcile" as const }),
});

class AppDataApplicationErrorImpl extends Error implements AppDataApplicationError {
  readonly code: AppDataApplicationErrorCode;
  readonly retry: AppDataApplicationError["retry"];
  readonly recovery: AppDataApplicationError["recovery"];
  readonly issue?: Readonly<{ code: string; path: string }>;
  readonly collectionRef?: ExactRef<"app-data-collection">;
  readonly recordRef?: ExactRef<"app-data-record">;
  readonly currentRevision?: AppDataRevision;
  readonly currentSchemaVersion?: AppDataSchemaVersion;
  readonly targetSchemaVersion?: AppDataSchemaVersion;
  readonly currentState?: AppDataCollectionState | AppDataRecordState;

  constructor(code: AppDataApplicationErrorCode, context: AppDataApplicationErrorContext | undefined) {
    super(code);
    this.name = "AppDataApplicationError";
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

export function createAppDataApplicationError(
  code: AppDataApplicationErrorCode,
  context?: AppDataApplicationErrorContext,
): AppDataApplicationError {
  return new AppDataApplicationErrorImpl(code, context);
}

export function okApplication<T>(value: T): AppDataApplicationResult<T> {
  return Object.freeze({ status: "ok", value });
}

export function errorApplication<T>(error: AppDataApplicationError): AppDataApplicationResult<T> {
  return Object.freeze({ status: "error", error });
}

export function applicationErrorFromDomain(error: AppDataDomainError): AppDataApplicationError {
  const context: AppDataApplicationErrorContext = {};
  if (error.collectionRef !== undefined) {
    Object.assign(context, { collectionRef: error.collectionRef });
  }
  if (error.recordRef !== undefined) {
    Object.assign(context, { recordRef: error.recordRef });
  }
  if (error.currentRevision !== undefined) {
    Object.assign(context, { currentRevision: error.currentRevision });
  }
  if (error.currentSchemaVersion !== undefined) {
    Object.assign(context, { currentSchemaVersion: error.currentSchemaVersion });
  }
  if (error.targetSchemaVersion !== undefined) {
    Object.assign(context, { targetSchemaVersion: error.targetSchemaVersion });
  }
  if (error.currentState !== undefined) {
    Object.assign(context, { currentState: error.currentState });
  }
  if (error.issue !== undefined) {
    Object.assign(context, { issueCode: error.issue.code, issuePath: error.issue.path });
  }
  return createAppDataApplicationError(error.code, context);
}

export function applicationResultFromDomain<T>(
  result: AppDataDomainResult<T>,
): AppDataApplicationResult<T> {
  if (result.status === "ok") return okApplication(result.value);
  return errorApplication(applicationErrorFromDomain(result.error));
}
