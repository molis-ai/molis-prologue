import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { classifyModelCallTimeoutsV1 } from "../core/domain/timeouts.js";

export type NetworkRequestDigestValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly networkRequestDigest: `sha256:${string}`;
}>;

export type NetworkRequestDigestResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: NetworkRequestDigestValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeInstanceRef",
  "operationRef",
  "attemptRef",
  "resolutionUseReceiptDigest",
  "adapterRef",
  "routeProfileRef",
  "routeKey",
  "headerName",
  "headerValue",
  "requestBodyDigest",
  "connectTimeoutMs",
  "idleTimeoutMs",
  "totalTimeoutMs",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
] as const);
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);
const PROFILE_BY_ROUTE = Object.freeze({
  "openai.chat-completions.v1": Object.freeze({
    kind: "model-network-route-profile" as const,
    id: "mnrp:openai.chat-completions.v1" as const,
    revision: 1 as const,
  }),
  "anthropic.messages.v1": Object.freeze({
    kind: "model-network-route-profile" as const,
    id: "mnrp:anthropic.messages.v1" as const,
    revision: 1 as const,
  }),
} as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-request-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 1024,
});

function invalid(): NetworkRequestDigestResultV1 {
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

function frameUtf8(value: string): Uint8Array | undefined {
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

export function computeNetworkRequestDigestV1(input: unknown): NetworkRequestDigestResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 14 || root.get("schemaVersion") !== 1) return invalid();
  const runtimeInstanceRef = readExactRef(root.get("runtimeInstanceRef"), "runtime-instance");
  const operationRef = readExactRef(root.get("operationRef"), "operation");
  const attemptRef = readExactRef(root.get("attemptRef"), "attempt");
  const adapterRef = readExactRef(root.get("adapterRef"), "provider-adapter");
  const routeProfileRef = readExactRef(root.get("routeProfileRef"), "model-network-route-profile");
  const routeKey = root.get("routeKey");
  const headerName = root.get("headerName");
  const headerValue = root.get("headerValue");
  const resolutionUseReceiptDigest = readDigest(root.get("resolutionUseReceiptDigest"));
  const requestBodyDigest = readDigest(root.get("requestBodyDigest"));
  if (
    !runtimeInstanceRef ||
    !operationRef ||
    !attemptRef ||
    !adapterRef ||
    !routeProfileRef ||
    !resolutionUseReceiptDigest ||
    !requestBodyDigest ||
    typeof routeKey !== "string" ||
    !(ROUTE_KEYS as readonly string[]).includes(routeKey) ||
    headerName !== "content-type" ||
    headerValue !== "application/json"
  ) {
    return invalid();
  }
  const expectedProfile = PROFILE_BY_ROUTE[routeKey as keyof typeof PROFILE_BY_ROUTE];
  if (
    routeProfileRef.id !== expectedProfile.id ||
    routeProfileRef.revision !== expectedProfile.revision
  ) {
    return invalid();
  }
  const timeouts = classifyModelCallTimeoutsV1(Object.freeze({
    connectMs: root.get("connectTimeoutMs"),
    idleMs: root.get("idleTimeoutMs"),
    totalMs: root.get("totalTimeoutMs"),
  }));
  if (timeouts.status !== "ok") return invalid();
  const runtimeFrame = frameCanonical(runtimeInstanceRef);
  const operationFrame = frameCanonical(operationRef);
  const attemptFrame = frameCanonical(attemptRef);
  const adapterFrame = frameCanonical(adapterRef);
  const profileFrame = frameCanonical(routeProfileRef);
  const headersFrame = frameCanonical(Object.freeze([
    Object.freeze({
      headerName: "content-type",
      headerValue: "application/json",
    }),
  ]));
  const routeFrame = frameUtf8(routeKey);
  const methodFrame = frameUtf8("POST");
  const resolutionFrame = frameUtf8(resolutionUseReceiptDigest);
  const bodyFrame = frameUtf8(requestBodyDigest);
  const connectFrame = frameUtf8(String(timeouts.value.connectMs));
  const idleFrame = frameUtf8(String(timeouts.value.idleMs));
  const totalFrame = frameUtf8(String(timeouts.value.totalMs));
  if (
    !runtimeFrame ||
    !operationFrame ||
    !attemptFrame ||
    !adapterFrame ||
    !profileFrame ||
    !headersFrame ||
    !routeFrame ||
    !methodFrame ||
    !resolutionFrame ||
    !bodyFrame ||
    !connectFrame ||
    !idleFrame ||
    !totalFrame
  ) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      networkRequestDigest: sha256Digest(concat([
        TEXT_ENCODER.encode(TAG),
        runtimeFrame,
        operationFrame,
        attemptFrame,
        resolutionFrame,
        adapterFrame,
        profileFrame,
        routeFrame,
        methodFrame,
        headersFrame,
        bodyFrame,
        connectFrame,
        idleFrame,
        totalFrame,
      ])),
    }),
  });
}
