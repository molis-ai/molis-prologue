import {
  validateBoundedSafePayload,
  type BoundedSafePayloadV1,
  type ObservabilityErrorCode,
  type PrivacyProfile,
} from "../domain/schemas.js";

type ObservabilityPortVerdict<T, C extends ObservabilityErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

export type RedactorErrorCode = "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED";

export type RedactionInputV1 = Readonly<{
  readonly privacy: PrivacyProfile;
  readonly payload: unknown;
}>;

export type RedactionReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly privacy: PrivacyProfile;
  readonly payload: BoundedSafePayloadV1;
}>;

export interface RedactorPort {
  redact(
    input: RedactionInputV1,
  ): Promise<ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode>>;
}

const INPUT_KEYS = Object.freeze(["privacy", "payload"]);
const RECEIPT_KEYS = Object.freeze(["schemaVersion", "privacy", "payload"]);

type ClosedSnapshot = ReadonlyMap<string, unknown>;

function invalid<T>(): ObservabilityPortVerdict<T, RedactorErrorCode> {
  return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
}

function ok<T>(value: T): ObservabilityPortVerdict<T, RedactorErrorCode> {
  return Object.freeze({ status: "ok", value });
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ClosedSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (
      keys.length < required.length
      || keys.length > allowed.size
      || keys.some((key) => typeof key !== "string" || !allowed.has(key))
    ) {
      return undefined;
    }
    const output = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor
        || !("value" in descriptor)
        || descriptor.enumerable !== true
        || descriptor.value === undefined
      ) {
        return undefined;
      }
      output.set(key, descriptor.value);
    }
    if (required.some((key) => !output.has(key))) {
      return undefined;
    }
    return output;
  } catch {
    return undefined;
  }
}

function isPrivacy(input: unknown): input is PrivacyProfile {
  return input === "standard" || input === "private";
}

function copySchemaPayload(
  privacy: PrivacyProfile,
  payload: unknown,
): ObservabilityPortVerdict<BoundedSafePayloadV1, RedactorErrorCode> {
  const checked = validateBoundedSafePayload(Object.freeze({ privacy, payload }));
  if (checked.status === "error") {
    return Object.freeze({ status: "error", code: checked.code });
  }
  return Object.freeze({ status: "ok", value: checked.value });
}

export function validateRedactionInputV1(
  input: unknown,
): ObservabilityPortVerdict<RedactionInputV1, RedactorErrorCode> {
  const snapshot = readClosed(input, INPUT_KEYS);
  if (!snapshot) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  if (!isPrivacy(privacy)) {
    return invalid();
  }
  return ok(Object.freeze({
    privacy,
    payload: snapshot.get("payload"),
  }));
}

export function applySchemaRedaction(
  input: unknown,
): ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode> {
  const parsed = validateRedactionInputV1(input);
  if (parsed.status === "error") {
    return parsed;
  }
  const payload = copySchemaPayload(parsed.value.privacy, parsed.value.payload);
  if (payload.status === "error") {
    return payload;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    privacy: parsed.value.privacy,
    payload: payload.value,
  }));
}

export function validateRedactionReceiptV1(
  input: unknown,
): ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode> {
  const snapshot = readClosed(input, RECEIPT_KEYS);
  if (!snapshot || snapshot.get("schemaVersion") !== 1) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  if (!isPrivacy(privacy)) {
    return invalid();
  }
  const payload = copySchemaPayload(privacy, snapshot.get("payload"));
  if (payload.status === "error") {
    return payload;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    privacy,
    payload: payload.value,
  }));
}
