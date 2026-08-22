import { compileIssueAuthorizationGrantIntentV1 } from "../domain/authorization-grant-intent.js";
import type { AuthorizationGrantSnapshotV1 } from "../domain/authorization-grant-intent.js";
import { computeGrantResponseChannelProofV1 } from "../domain/grant-response-channel.js";
import type { AuthorizationGrantPort } from "../ports/authorization-grant-port.js";
import { persistHitlPairV1 } from "./persist-hitl-pair.js";
import { persistPreparedEffectV1 } from "./persist-effect.js";

export type MintAuthorizationGrantErrorCodeV1 =
  | "GRANT_INPUT_INVALID"
  | "GRANT_MISMATCH";

export type MintAuthorizationGrantResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AuthorizationGrantSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: MintAuthorizationGrantErrorCodeV1 }>;

const MINT_KEYS = Object.freeze([
  "grantPort",
  "ownerNamespaceDigest",
  "issue",
] as const);
const FORBIDDEN = Object.freeze([
  "digest",
  "callback",
  "receipt",
  "event",
  "nonce",
  "execute",
  "path",
  "origin",
  "fetch",
  "Date",
] as const);

function fail(code: MintAuthorizationGrantErrorCodeV1): MintAuthorizationGrantResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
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

function isGrantPort(value: unknown): value is AuthorizationGrantPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    const issue = Reflect.get(value, "issue");
    const inspect = Reflect.get(value, "inspect");
    const revoke = Reflect.get(value, "revoke");
    return typeof issue === "function" && typeof inspect === "function" && typeof revoke === "function";
  } catch {
    return false;
  }
}

export function prepareEffectV1(input: unknown) {
  return persistPreparedEffectV1(input);
}

export function persistEffectPairV1(input: unknown) {
  return persistHitlPairV1(input);
}

export async function mintAuthorizationGrantV1(
  input: unknown,
): Promise<MintAuthorizationGrantResultV1> {
  const root = readClosed(input, MINT_KEYS);
  if (!root || root.size !== 3) return fail("GRANT_INPUT_INVALID");
  const grantPort = root.get("grantPort");
  const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
  const issue = root.get("issue");
  if (!isGrantPort(grantPort) || typeof ownerNamespaceDigest !== "string") {
    return fail("GRANT_INPUT_INVALID");
  }
  const compiled = compileIssueAuthorizationGrantIntentV1(issue);
  if (compiled.status !== "ok") return fail("GRANT_INPUT_INVALID");
  const proof = computeGrantResponseChannelProofV1(Object.freeze({
    schemaVersion: 1,
    ownerNamespaceDigest,
    sessionRef: compiled.value.sessionRef,
    operationRef: compiled.value.operationRef,
    pendingIssuanceRef: compiled.value.pendingIssuanceRef,
    respondedPendingRevision: compiled.value.respondedPendingRevision,
  }));
  if (proof.status !== "ok") return fail("GRANT_INPUT_INVALID");
  try {
    const snapshot = await grantPort.issue(compiled.value);
    if (snapshot.channelProofDigest !== proof.value.digest) {
      return fail("GRANT_MISMATCH");
    }
    return Object.freeze({ status: "ok" as const, value: snapshot });
  } catch {
    return fail("GRANT_INPUT_INVALID");
  }
}
