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

export interface PrologueError extends Error {
  readonly name: "PrologueError";
  readonly code: PrologueErrorCode;
  readonly safeMessage: string;
  /** Safe HTTP status only, never provider response content. */
  readonly status?: number;
  /** Closed-set label for why the provider refused; never the provider's own text. */
  readonly providerReason?: ProviderReason;
  /**
   * The same request may be sent again — for example the connection dropped before any answer byte arrived and
   * automatic retries are used up. An App can offer a manual "retry"; resending may bill the request twice.
   */
  readonly retryable?: true;
}


export function createPrologueError(
  code: PrologueErrorCode,
  safeMessage: string,
  detail?: { readonly status?: number; readonly providerReason?: ProviderReason; readonly retryable?: boolean },
): PrologueError {
  const error = new Error(safeMessage) as PrologueError;
  Object.defineProperties(error, {
    name: { value: "PrologueError", enumerable: true },
    code: { value: code, enumerable: true },
    safeMessage: { value: safeMessage, enumerable: true },
  });
  if (detail?.status !== undefined && Number.isInteger(detail.status) && detail.status >= 400 && detail.status <= 599) Object.defineProperty(error, "status", { value: detail.status, enumerable: true });
  if (isProviderReason(detail?.providerReason)) Object.defineProperty(error, "providerReason", { value: detail.providerReason, enumerable: true });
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

type ErrorDetail = NonNullable<Parameters<typeof createPrologueError>[2]>;

/**
 * Host 错误信封上除了码和消息**只认**这三样（按白名单读，别的键一概不看）：有界的状态码、闭集标签、
 * 「可以再发」。对方原文从来不在这里——`createPrologueError` 还会再按范围和闭集核一遍。
 */
function extractDetail(value: object): ErrorDetail {
  const held = value as { status?: unknown; providerReason?: unknown; retryable?: unknown };
  return {
    ...(typeof held.status === "number" ? { status: held.status } : {}),
    ...(isProviderReason(held.providerReason) ? { providerReason: held.providerReason } : {}),
    ...(held.retryable === true ? { retryable: true } : {}),
  };
}

function extractCoded(
  value: unknown,
): { readonly code: PrologueErrorCode; readonly message: string; readonly detail: ErrorDetail } | undefined {
  if (typeof value !== "object" || value === null || !("code" in value)) {
    return undefined;
  }
  const code = (value as { code?: unknown }).code;
  if (typeof code !== "string" || !CODES.has(code)) {
    return undefined;
  }
  const rawMessage = value instanceof Error ? value.message : (value as { message?: unknown }).message;
  const message = typeof rawMessage === "string" ? rawMessage : code;
  return { code: code as PrologueErrorCode, message, detail: extractDetail(value) };
}

export function errorFromUnknown(value: unknown): PrologueError {
  if (isPrologueError(value)) {
    return value;
  }
  const coded = extractCoded(value);
  if (coded !== undefined) {
    return createPrologueError(coded.code, publicMessage(redactPublicText(coded.message)), coded.detail);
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
