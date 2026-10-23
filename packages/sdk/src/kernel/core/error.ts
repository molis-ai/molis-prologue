import { CODES, type PrologueErrorCode } from "./error-codes.js";
export type { PrologueErrorCode } from "./error-codes.js";

export interface PrologueError extends Error {
  readonly name: "PrologueError";
  readonly code: PrologueErrorCode;
  readonly safeMessage: string;
  /** Safe HTTP status only, never provider response content. */
  readonly status?: number;
}


export function createPrologueError(
  code: PrologueErrorCode,
  safeMessage: string,
  detail?: { readonly status?: number },
): PrologueError {
  const error = new Error(safeMessage) as PrologueError;
  Object.defineProperties(error, {
    name: { value: "PrologueError", enumerable: true },
    code: { value: code, enumerable: true },
    safeMessage: { value: safeMessage, enumerable: true },
  });
  if (detail?.status !== undefined && Number.isInteger(detail.status) && detail.status >= 400 && detail.status <= 599) Object.defineProperty(error, "status", { value: detail.status, enumerable: true });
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
