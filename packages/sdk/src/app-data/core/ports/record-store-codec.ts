import type { ExactRef } from "../../../kernel/identity.js";
import type { CanonicalStoreCodec } from "../../../kernel/store.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
  concatBytes,
} from "../domain/collection.js";
import {
  validateAppDataRecordEnvelopeV1,
  type AppDataRecordEnvelopeV1,
} from "../domain/record.js";
import type { AppDataDigest } from "../domain/errors.js";

export const APP_DATA_RECORD_KIND = "app-data-record" as const;
export const APP_DATA_RECORD_ENVELOPE_CODEC_ID = "app-data-record-envelope-v1";
export const APP_DATA_RECORD_CODEC_VERSION = 1;
export const APP_DATA_RECORD_QUERY_PREFIX_V1 = "prologue-app-data-record-query-v1\0";

export interface AppDataRecordFilterV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return {
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  };
}

function storedEnvelopeJson(envelope: AppDataRecordEnvelopeV1): unknown {
  const base = {
    envelopeSchemaVersion: envelope.envelopeSchemaVersion,
    ref: copyRef(envelope.ref),
    collectionRef: copyRef(envelope.collectionRef),
    owner: {
      appId: envelope.owner.appId,
      ownerSubjectId: envelope.owner.ownerSubjectId,
    },
    definitionFingerprint: envelope.definitionFingerprint,
    recordSchemaVersion: envelope.recordSchemaVersion,
    createdAtMs: envelope.createdAtMs,
    updatedAtMs: envelope.updatedAtMs,
    recordFingerprint: envelope.recordFingerprint,
    state: envelope.state,
  };
  if (envelope.state === "live") {
    return {
      ...base,
      metadata: envelope.metadata,
      secureBody: envelope.secureBody.presence === "absent"
        ? { presence: "absent" }
        : { presence: "present", ref: copyRef(envelope.secureBody.ref) },
    };
  }
  if (envelope.state === "tombstone") {
    return {
      ...base,
      lastLiveRef: copyRef(envelope.lastLiveRef),
      lastLiveFingerprint: envelope.lastLiveFingerprint,
    };
  }
  return {
    ...base,
    sourceValueDigest: envelope.sourceValueDigest,
    issues: envelope.issues.map((issue) => ({ code: issue.code, path: issue.path })),
    lastValidLive: envelope.lastValidLive.presence === "absent"
      ? { presence: "absent" }
      : {
        presence: "present",
        ref: copyRef(envelope.lastValidLive.ref),
        fingerprint: envelope.lastValidLive.fingerprint,
      },
  };
}

function encodeEnvelopeBytes(value: Readonly<AppDataRecordEnvelopeV1>): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: storedEnvelopeJson(value),
    limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
  });
  if (encoded.status !== "valid") {
    throw new Error("RUNTIME_OPTIONS_INVALID");
  }
  return new Uint8Array(encoded.bytes);
}

export function createAppDataRecordEnvelopeCodecV1(): CanonicalStoreCodec<AppDataRecordEnvelopeV1> {
  return Object.freeze({
    codecId: APP_DATA_RECORD_ENVELOPE_CODEC_ID,
    codecVersion: APP_DATA_RECORD_CODEC_VERSION,
    encode(value: Readonly<AppDataRecordEnvelopeV1>): Uint8Array {
      return encodeEnvelopeBytes(value);
    },
    decode(bytes: Uint8Array): Readonly<AppDataRecordEnvelopeV1> {
      const parsed: unknown = JSON.parse(TEXT_DECODER.decode(bytes));
      const envelope = validateAppDataRecordEnvelopeV1(parsed);
      if (envelope.status !== "ok") {
        throw new Error("STORAGE_CORRUPT");
      }
      return envelope.value;
    },
  });
}

export function computeAppDataRecordQueryFingerprintV1(
  filter: AppDataRecordFilterV1,
): AppDataDigest {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      collectionId: filter.collectionRef.id,
    },
    limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
  });
  if (encoded.status !== "valid") {
    throw new Error("RUNTIME_OPTIONS_INVALID");
  }
  return sha256Digest(concatBytes(
    TEXT_ENCODER.encode(APP_DATA_RECORD_QUERY_PREFIX_V1),
    encoded.bytes,
  ));
}
