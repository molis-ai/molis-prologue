import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type ModelNetworkPreparationReceiptDigestValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ModelNetworkPreparationReceiptDigestResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelNetworkPreparationReceiptDigestValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeInstanceRef",
  "operationRef",
  "attemptRef",
  "adapterRef",
  "routeProfileRef",
  "credentialUseTokenRef",
  "credentialAuthorizationReceiptDigest",
  "enforcementLeaseRef",
  "policyReceiptRef",
  "effectRef",
  "targetFingerprint",
  "hostCapabilityDigest",
  "requestBodyDigest",
  "networkRequestDigest",
  "expiresAtMs",
  "guardDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const PROFILE_IDS = Object.freeze([
  "mnrp:openai.chat-completions.v1",
  "mnrp:anthropic.messages.v1",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "origin",
  "path",
  "url",
  "authorization",
  "receiptDigest",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-preparation-receipt-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 64,
  maxObjectProperties: 32,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 4096,
});

function invalid(): ModelNetworkPreparationReceiptDigestResultV1 {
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

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSafeRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2147483647
  );
}

function isSafeExpiry(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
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

function readExactRef<K extends string>(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const id = values.get("id");
  const revision = values.get("revision");
  if (
    values.get("kind") !== kind ||
    typeof id !== "string" ||
    utf8Len(id) < 1 ||
    utf8Len(id) > 256 ||
    !ID_PATTERN.test(id) ||
    !isSafeRevision(revision)
  ) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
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

export function computeModelNetworkPreparationReceiptDigestV1(
  input: unknown,
): ModelNetworkPreparationReceiptDigestResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 17 || root.get("schemaVersion") !== 1) return invalid();
  const runtimeInstanceRef = readExactRef(root.get("runtimeInstanceRef"), "runtime-instance");
  const operationRef = readExactRef(root.get("operationRef"), "operation");
  const attemptRef = readExactRef(root.get("attemptRef"), "attempt");
  const adapterRef = readExactRef(root.get("adapterRef"), "provider-adapter");
  const routeProfileRef = readExactRef(root.get("routeProfileRef"), "model-network-route-profile");
  const enforcementLeaseRef = readExactRef(root.get("enforcementLeaseRef"), "sandbox-lease");
  const policyReceiptRef = readExactRef(root.get("policyReceiptRef"), "policy-receipt");
  const effectRef = readExactRef(root.get("effectRef"), "effect");
  const credentialUseTokenRef = root.get("credentialUseTokenRef");
  const credentialAuthorizationReceiptDigest = readDigest(root.get("credentialAuthorizationReceiptDigest"));
  const targetFingerprint = readDigest(root.get("targetFingerprint"));
  const hostCapabilityDigest = readDigest(root.get("hostCapabilityDigest"));
  const requestBodyDigest = readDigest(root.get("requestBodyDigest"));
  const networkRequestDigest = readDigest(root.get("networkRequestDigest"));
  const guardDigest = readDigest(root.get("guardDigest"));
  const expiresAtMs = root.get("expiresAtMs");
  if (
    !runtimeInstanceRef ||
    !operationRef ||
    !attemptRef ||
    !adapterRef ||
    !routeProfileRef ||
    !enforcementLeaseRef ||
    !policyReceiptRef ||
    !effectRef ||
    typeof credentialUseTokenRef !== "string" ||
    utf8Len(credentialUseTokenRef) < 1 ||
    utf8Len(credentialUseTokenRef) > 256 ||
    !ID_PATTERN.test(credentialUseTokenRef) ||
    !credentialAuthorizationReceiptDigest ||
    !targetFingerprint ||
    !hostCapabilityDigest ||
    !requestBodyDigest ||
    !networkRequestDigest ||
    !guardDigest ||
    !isSafeExpiry(expiresAtMs) ||
    !(PROFILE_IDS as readonly string[]).includes(routeProfileRef.id) ||
    routeProfileRef.revision !== 1
  ) {
    return invalid();
  }
  const canonical = Object.freeze({
    schemaVersion: 1 as const,
    runtimeInstanceRef,
    operationRef,
    attemptRef,
    adapterRef,
    routeProfileRef,
    credentialUseTokenRef,
    credentialAuthorizationReceiptDigest,
    enforcementLeaseRef,
    policyReceiptRef,
    effectRef,
    targetFingerprint,
    hostCapabilityDigest,
    requestBodyDigest,
    networkRequestDigest,
    expiresAtMs,
    guardDigest,
  });
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: canonical,
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      receiptDigest: sha256Digest(concat([
        TEXT_ENCODER.encode(TAG),
        frame(encoded.bytes),
      ])),
    }),
  });
}
