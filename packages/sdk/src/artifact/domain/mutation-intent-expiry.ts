import {
  validateArtifactMutationIntentPolicyV1,
  type ArtifactMutationIntentPolicyResultV1,
  type ArtifactMutationIntentPolicyV1,
} from "./mutation-intent-policy.js";

export type ArtifactMutationIntentExpiryV1 = Readonly<{
  readonly ref: ArtifactMutationIntentPolicyV1["ref"];
  readonly artifactRef: ArtifactMutationIntentPolicyV1["artifactRef"];
  readonly expectedRevision: string;
  readonly policyRevision: string;
  readonly expiresAt: string;
}>;

export type ArtifactMutationIntentExpiryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactMutationIntentExpiryV1 }>
  | Extract<ArtifactMutationIntentPolicyResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "artifactRef",
  "expectedRevision",
  "policyRevision",
  "expiresAt",
] as const);
const FORBIDDEN = Object.freeze([
  "mutationHash",
  "previewRef",
  "fields",
  "contentRef",
  "owner",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ArtifactMutationIntentExpiryResultV1 {
  return Object.freeze({ status: "error" as const, code: "ARTIFACT_SCHEMA_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

export function validateArtifactMutationIntentExpiryV1(
  input: unknown,
): ArtifactMutationIntentExpiryResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const policy = validateArtifactMutationIntentPolicyV1(
      Object.freeze({
        ref: root.get("ref"),
        artifactRef: root.get("artifactRef"),
        expectedRevision: root.get("expectedRevision"),
        policyRevision: root.get("policyRevision"),
      }),
    );
    if (policy.status === "error") return policy;
    const expiresAt = root.get("expiresAt");
    if (!isIdentityString(expiresAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: policy.value.ref,
        artifactRef: policy.value.artifactRef,
        expectedRevision: policy.value.expectedRevision,
        policyRevision: policy.value.policyRevision,
        expiresAt,
      }),
    });
  } catch {
    return invalid();
  }
}
