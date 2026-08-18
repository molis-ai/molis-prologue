import { computeNetworkRequestDigestV1 } from "./network-request-digest.js";
import { computeModelNetworkGuardDigestV1 } from "./network-guard-digest.js";
import { computeModelNetworkPreparationReceiptDigestV1 } from "./network-preparation-receipt-digest.js";

export type ModelNetworkPreparationDigestsValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly networkRequestDigest: `sha256:${string}`;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ModelNetworkPreparationDigestsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelNetworkPreparationDigestsValueV1 }>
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
  "credentialUseTokenRef",
  "credentialAuthorizationReceiptDigest",
  "enforcementLeaseRef",
  "policyReceiptRef",
  "effectRef",
  "targetFingerprint",
  "hostCapabilityDigest",
  "expiresAtMs",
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
  "networkRequestDigest",
  "guardDigest",
] as const);

function invalid(): ModelNetworkPreparationDigestsResultV1 {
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

function pick(
  values: ReadonlyMap<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const key of keys) body[key] = values.get(key);
  return body;
}

export function computeModelNetworkPreparationDigestsV1(
  input: unknown,
): ModelNetworkPreparationDigestsResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 22 || root.get("schemaVersion") !== 1) return invalid();
  const request = computeNetworkRequestDigestV1(Object.freeze(pick(root, [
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
  ])));
  if (request.status !== "ok") return invalid();
  const guard = computeModelNetworkGuardDigestV1(Object.freeze({
    schemaVersion: 1,
    networkRequestDigest: request.value.networkRequestDigest,
    credentialUseTokenRef: root.get("credentialUseTokenRef"),
    credentialAuthorizationReceiptDigest: root.get("credentialAuthorizationReceiptDigest"),
    enforcementLeaseRef: root.get("enforcementLeaseRef"),
    policyReceiptRef: root.get("policyReceiptRef"),
    effectRef: root.get("effectRef"),
    targetFingerprint: root.get("targetFingerprint"),
    hostCapabilityDigest: root.get("hostCapabilityDigest"),
    expiresAtMs: root.get("expiresAtMs"),
  }));
  if (guard.status !== "ok") return invalid();
  const receipt = computeModelNetworkPreparationReceiptDigestV1(Object.freeze({
    schemaVersion: 1,
    runtimeInstanceRef: root.get("runtimeInstanceRef"),
    operationRef: root.get("operationRef"),
    attemptRef: root.get("attemptRef"),
    adapterRef: root.get("adapterRef"),
    routeProfileRef: root.get("routeProfileRef"),
    credentialUseTokenRef: root.get("credentialUseTokenRef"),
    credentialAuthorizationReceiptDigest: root.get("credentialAuthorizationReceiptDigest"),
    enforcementLeaseRef: root.get("enforcementLeaseRef"),
    policyReceiptRef: root.get("policyReceiptRef"),
    effectRef: root.get("effectRef"),
    targetFingerprint: root.get("targetFingerprint"),
    hostCapabilityDigest: root.get("hostCapabilityDigest"),
    requestBodyDigest: root.get("requestBodyDigest"),
    networkRequestDigest: request.value.networkRequestDigest,
    expiresAtMs: root.get("expiresAtMs"),
    guardDigest: guard.value.guardDigest,
  }));
  if (receipt.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      networkRequestDigest: request.value.networkRequestDigest,
      guardDigest: guard.value.guardDigest,
      receiptDigest: receipt.value.receiptDigest,
    }),
  });
}
