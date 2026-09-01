import {
  applySchemaRedaction,
  type RedactionReceiptV1,
  type RedactorErrorCode,
  type RedactorPort,
} from "../ports/redactor.js";
import type { BoundedSafePayloadV1, PrivacyProfile } from "../domain/schemas.js";

type ObservabilityPortVerdict<T, C extends RedactorErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

const PEM_MARKERS = Object.freeze([
  "-----BEGIN PRIVATE KEY-----",
  "-----BEGIN RSA PRIVATE KEY-----",
  "-----BEGIN OPENSSH PRIVATE KEY-----",
] as const);
const PATH_MARKERS = Object.freeze([
  "/Users/",
  "/home/",
  "/private/var/",
  "C:\\Users\\",
  "file://",
] as const);
const QUERY_MARKERS = Object.freeze([
  "access_token=",
  "id_token=",
  "refresh_token=",
] as const);
const AWS_ACCESS_KEY = /AKIA[A-Z0-9]{16}/;
const SK_TOKEN = /sk-[A-Za-z0-9]{20,}/;
const BEARER = /Bearer [A-Za-z0-9._~+/-]{8,}/;
const BASIC = /Basic [A-Za-z0-9+/=]{8,}/;

function redacted(): ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode> {
  return Object.freeze({ status: "error", code: "OBS_PAYLOAD_REDACTED" });
}

function hasCanary(value: string): boolean {
  for (const marker of PEM_MARKERS) {
    if (value.includes(marker)) {
      return true;
    }
  }
  if (AWS_ACCESS_KEY.test(value) || SK_TOKEN.test(value)) {
    return true;
  }
  if (value.includes("SYSTEM PROMPT:") || value.includes("<thinking>")) {
    return true;
  }
  for (const marker of PATH_MARKERS) {
    if (value.includes(marker)) {
      return true;
    }
  }
  if (BEARER.test(value) || BASIC.test(value)) {
    return true;
  }
  for (const marker of QUERY_MARKERS) {
    if (value.includes(marker)) {
      return true;
    }
  }
  return false;
}

function scanCanaries(value: BoundedSafePayloadV1): boolean {
  if (typeof value === "string") {
    return hasCanary(value);
  }
  if (value === null || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (scanCanaries(item)) {
        return true;
      }
    }
    return false;
  }
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined && scanCanaries(child)) {
      return true;
    }
  }
  return false;
}

export function redactSync(
  input: unknown,
): ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode> {
  const schema = applySchemaRedaction(input);
  if (schema.status === "error") {
    return schema;
  }
  if (scanCanaries(schema.value.payload)) {
    return redacted();
  }
  return schema;
}

export function createRedactionService(): RedactorPort {
  return Object.freeze({
    redact(input: Readonly<{ readonly privacy: PrivacyProfile; readonly payload: unknown }>) {
      return Promise.resolve(redactSync(input));
    },
  });
}
