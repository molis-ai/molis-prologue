import type { ExactRef } from "../../../kernel/identity.js";
import type { RootPermissionCurrentViewV1 } from "../domain/permission-current.js";

export type { RootPermissionCurrentViewV1 };

export const PERMISSION_CURRENT_ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "PERMISSION_CURRENT_UNPUBLISHED",
  "PERMISSION_CURRENT_MISMATCH",
  "PERMISSION_CURRENT_NOT_FOUND",
  "PERMISSION_CURRENT_CONFLICT",
  "PERMISSION_CURRENT_INVALID",
  "IDEMPOTENCY_CONFLICT",
] as const);

export type PermissionCurrentErrorCode = (typeof PERMISSION_CURRENT_ERROR_CODES)[number];
export type PermissionCurrentErrorCategory = "validation" | "policy" | "conflict";
export type PermissionCurrentReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "unpublished"
  | "mismatch"
  | "not_found"
  | "conflict"
  | "invalid"
  | "idempotency_conflict"
  | "cancelled";

export type PermissionCurrentSafeContext = Readonly<{
  field: string;
  reasonCode: PermissionCurrentReasonCode;
}>;

export type PermissionCurrentError = Readonly<{
  name: "PermissionCurrentError";
  code: PermissionCurrentErrorCode;
  category: PermissionCurrentErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: PermissionCurrentSafeContext;
}>;

export interface RootPermissionCurrentBindingReadPort {
  inspect(input: Readonly<{
    schemaVersion: 1;
    contextRef: ExactRef<"agent-run">;
  }>): Promise<RootPermissionCurrentViewV1>;
}

const UTF8 = new TextEncoder();
const FIELD_PATTERN = /^\/input(?:\/[A-Za-z0-9._:-]+)*$/;
const REASON_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

const CATEGORY_BY_CODE: Readonly<Record<PermissionCurrentErrorCode, PermissionCurrentErrorCategory>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  PERMISSION_CURRENT_UNPUBLISHED: "policy",
  PERMISSION_CURRENT_MISMATCH: "conflict",
  PERMISSION_CURRENT_NOT_FOUND: "validation",
  PERMISSION_CURRENT_CONFLICT: "conflict",
  PERMISSION_CURRENT_INVALID: "validation",
  IDEMPOTENCY_CONFLICT: "conflict",
});

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isCode(value: unknown): value is PermissionCurrentErrorCode {
  return typeof value === "string" && (PERMISSION_CURRENT_ERROR_CODES as readonly string[]).includes(value);
}

function isReason(value: unknown): value is PermissionCurrentReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createPermissionCurrentError(input: unknown): PermissionCurrentError {
  let code: PermissionCurrentErrorCode = "AGENT_INPUT_INVALID";
  let reasonCode: PermissionCurrentReasonCode = "invalid_shape";
  let field = "/input";
  try {
    if (typeof input === "object" && input !== null && Object.getPrototypeOf(input) === Object.prototype) {
      const ownKeys = Reflect.ownKeys(input);
      const values = new Map<string, unknown>();
      let closed = true;
      for (const ownKey of ownKeys) {
        if (ownKey !== "code" && ownKey !== "reasonCode" && ownKey !== "field") {
          closed = false;
          break;
        }
        const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
        if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
          closed = false;
          break;
        }
        values.set(ownKey, descriptor.value);
      }
      if (closed && values.has("code")) {
        const nextCode = values.get("code");
        const nextReason = values.get("reasonCode");
        const nextField = values.get("field");
        if (isCode(nextCode)) code = nextCode;
        if (isReason(nextReason)) reasonCode = nextReason;
        if (isField(nextField)) field = nextField;
      }
    }
  } catch {
    code = "AGENT_INPUT_INVALID";
    reasonCode = "invalid_shape";
    field = "/input";
  }
  return Object.freeze({
    name: "PermissionCurrentError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze({ field, reasonCode }),
  });
}
