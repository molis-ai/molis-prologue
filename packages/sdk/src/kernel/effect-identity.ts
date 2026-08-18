import { encodeCanonicalJsonValueV1 } from "./canonical-json.js";
import { sha256Digest } from "./sha256.js";

export type EffectCanonicalInputHashValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly inputHash: `sha256:${string}`;
}>;

export type EffectCanonicalInputHashResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: EffectCanonicalInputHashValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "canonicalInput"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "owner",
  "identityFingerprint",
  "requestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
] as const);
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-effect-canonical-input-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 100000,
  maxArrayItems: 100000,
  maxStringUtf8Bytes: 1048576,
  maxCanonicalBytes: 1048576,
});

function invalid(): EffectCanonicalInputHashResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_INVALID" as const,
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

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

export function computeEffectCanonicalInputHashV1(
  input: unknown,
): EffectCanonicalInputHashResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 2 || root.get("schemaVersion") !== 1) return invalid();
  if (!root.has("canonicalInput")) return invalid();
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: root.get("canonicalInput"),
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return invalid();
  const tagBytes = TEXT_ENCODER.encode(TAG);
  const framed = frame(encoded.bytes);
  const preimage = new Uint8Array(tagBytes.byteLength + framed.byteLength);
  preimage.set(tagBytes, 0);
  preimage.set(framed, tagBytes.byteLength);
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      inputHash: sha256Digest(preimage),
    }),
  });
}
