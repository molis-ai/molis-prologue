import type { ExactRef } from "./identity.js";
import { CODES, type PrologueErrorCode } from "./error-codes.js";
import { redactPublicText } from "./redact.js";
export type { PrologueErrorCode } from "./error-codes.js";

/**
 * 对方拒绝的原因，**闭集**。Host 在本机读有界的一小截拒绝正文归类，交出去的只有这个标签——
 * 原文不进 `safeMessage`、事件或日志。归不进来的就是没有，不猜。
 */
export type ProviderReason =
  | "context-overflow"
  | "quota-exceeded"
  | "model-not-found"
  | "param-unsupported"
  | "auth-invalid";

const PROVIDER_REASONS: ReadonlySet<string> = new Set<ProviderReason>([
  "context-overflow",
  "quota-exceeded",
  "model-not-found",
  "param-unsupported",
  "auth-invalid",
]);

/** 是不是闭集里的一个标签。读回落盘的错误时用：认不出的就当没有。 */
export function isProviderReason(value: unknown): value is ProviderReason {
  return typeof value === "string" && PROVIDER_REASONS.has(value);
}

/** The HTTP error status shared by live errors, failure receipts and replay. */
export function isSafeHttpStatus(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599;
}

/** Closed-set label for why a budget error stopped the run. */
export type BudgetKind = "turns" | "duration" | "budget";

/** Closed-set label for who refused an effect authorization. */
export type DeniedBy = "person" | "policy";

export interface PrologueError extends Error {
  readonly name: "PrologueError";
  readonly code: PrologueErrorCode;
  /** Stable identity for reconciliation, when issued by the operation owner. Grants no access. */
  readonly subject?: ExactRef<string>;
  readonly safeMessage: string;
  /** Safe HTTP status only, never provider response content. */
  readonly status?: number;
  /** Closed-set label for why the provider refused; never the provider's own text. */
  readonly providerReason?: ProviderReason;
  /** Closed-set transport failure reason (e.g. `"idle-timeout"`). */
  readonly reason?: string;
  /** The JSON-RPC code an MCP server refused a request with. The number only, never the server's own words. */
  readonly rpcCode?: number;
  /** Closed-set label for which budget stopped the call or run. */
  readonly budgetKind?: BudgetKind;
  /** Closed-set label for whether a person or policy denied the effect. */
  readonly deniedBy?: DeniedBy;
  /** Host had a key but authentication of this body failed. Absent for a key service outage. */
  readonly bodyRejected?: true;
  /**
   * The same request may be sent again — for example the connection dropped before any answer byte arrived and
   * automatic retries are used up. An App can offer a manual "retry"; resending may bill the request twice.
   */
  readonly retryable?: true;
}


export function createPrologueError(
  code: PrologueErrorCode,
  safeMessage: string,
  detail?: {
    readonly status?: number;
    readonly providerReason?: ProviderReason;
    readonly reason?: string;
    readonly rpcCode?: number;
    readonly budgetKind?: BudgetKind;
    readonly deniedBy?: DeniedBy;
    readonly retryable?: boolean;
    readonly bodyRejected?: boolean;
  },
): PrologueError {
  const error = new Error(safeMessage) as PrologueError;
  Object.defineProperties(error, {
    name: { value: "PrologueError", enumerable: true },
    code: { value: code, enumerable: true },
    safeMessage: { value: safeMessage, enumerable: true },
  });
  if (isSafeHttpStatus(detail?.status)) Object.defineProperty(error, "status", { value: detail.status, enumerable: true });
  if (isProviderReason(detail?.providerReason)) Object.defineProperty(error, "providerReason", { value: detail.providerReason, enumerable: true });
  if (typeof detail?.reason === "string" && detail.reason.length > 0) Object.defineProperty(error, "reason", { value: detail.reason, enumerable: true });
  if (detail?.rpcCode !== undefined && Number.isSafeInteger(detail.rpcCode)) Object.defineProperty(error, "rpcCode", { value: detail.rpcCode, enumerable: true });
  if (detail?.budgetKind === "turns" || detail?.budgetKind === "duration" || detail?.budgetKind === "budget") {
    Object.defineProperty(error, "budgetKind", { value: detail.budgetKind, enumerable: true });
  }
  if (detail?.deniedBy === "person" || detail?.deniedBy === "policy") {
    Object.defineProperty(error, "deniedBy", { value: detail.deniedBy, enumerable: true });
  }
  if (code === "STORAGE_ENCRYPTION_UNAVAILABLE" && detail?.bodyRejected === true)
    Object.defineProperty(error, "bodyRejected", { value: true, enumerable: true });
  if (detail?.retryable === true) Object.defineProperty(error, "retryable", { value: true, enumerable: true });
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

function extractCoded(value: unknown): { readonly code: PrologueErrorCode; readonly message: string } | undefined {
  if (typeof value !== "object" || value === null || !("code" in value)) {
    return undefined;
  }
  const code = (value as { code?: unknown }).code;
  if (typeof code !== "string" || !CODES.has(code)) {
    return undefined;
  }
  const rawMessage = value instanceof Error ? value.message : (value as { message?: unknown }).message;
  const message = typeof rawMessage === "string" ? rawMessage : code;
  return { code: code as PrologueErrorCode, message };
}

export function errorFromUnknown(value: unknown): PrologueError {
  if (isPrologueError(value)) {
    return value;
  }
  const coded = extractCoded(value);
  if (coded !== undefined) {
    return createPrologueError(coded.code, publicMessage(redactPublicText(coded.message)));
  }
  return createPrologueError("HOST_RESPONSE_INVALID", describeUnknown(value));
}

function describeUnknown(value: unknown): string {
  if (typeof value === "string" && value.length > 0) {
    return publicMessage(redactPublicText(value));
  }
  if (value instanceof Error && value.message.length > 0) {
    return publicMessage(redactPublicText(value.message));
  }
  if (typeof value === "object" && value !== null) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) {
      return publicMessage(redactPublicText(message));
    }
  }
  return "Host returned an unusable response.";
}

function publicMessage(message: string): string {
  if (message.length > 240) {
    return `${message.slice(0, 240)}…`;
  }
  return message;
}
