import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ModelNetworkDispatchFingerprintValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly dispatchFingerprint: `sha256:${string}`;
}>;

export type ModelNetworkDispatchFingerprintResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelNetworkDispatchFingerprintValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "dispatchFenceRef",
  "networkRequestDigest",
  "guardDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "fetch",
  "Date",
  "prepareOrReplay",
  "origin",
  "path",
  "url",
  "authorization",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-dispatch-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 1024,
});

function invalid(): ModelNetworkDispatchFingerprintResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDigest(value: unknown): `sha256:${string}` | undefined {
  return typeof value === "string" && DIGEST_PATTERN.test(value)
    ? value as `sha256:${string}`
    : undefined;
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function frameUtf8(value: string): Uint8Array {
  return frame(TEXT_ENCODER.encode(value));
}

function frameCanonical(value: unknown): Uint8Array | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return frame(encoded.bytes);
}

export function computeModelNetworkDispatchFingerprintV1(
  input: unknown,
): ModelNetworkDispatchFingerprintResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 5 || root.get("schemaVersion") !== 1) return invalid();
  const attemptRef = decodeExactRefV1(root.get("attemptRef"), "attempt");
  const dispatchFenceRef = decodeExactRefV1(root.get("dispatchFenceRef"), "dispatch-fence");
  const networkRequestDigest = readDigest(root.get("networkRequestDigest"));
  const guardDigest = readDigest(root.get("guardDigest"));
  if (
    attemptRef.status !== "ok" ||
    dispatchFenceRef.status !== "ok" ||
    !networkRequestDigest ||
    !guardDigest
  ) {
    return invalid();
  }
  const attemptFrame = frameCanonical(attemptRef.value);
  const fenceFrame = frameCanonical(dispatchFenceRef.value);
  if (!attemptFrame || !fenceFrame) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      dispatchFingerprint: sha256Digest(concat([
        TEXT_ENCODER.encode(TAG),
        attemptFrame,
        fenceFrame,
        frameUtf8(networkRequestDigest),
        frameUtf8(guardDigest),
      ])),
    }),
  });
}
