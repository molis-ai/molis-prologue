import {
  validateArtifactMutationIntentCoreV1,
  type ArtifactMutationIntentCoreV1,
} from "./mutation-intent-core.js";

export type ArtifactMutationIntentPolicyV1 = Readonly<{
  readonly ref: ArtifactMutationIntentCoreV1["ref"];
  readonly artifactRef: ArtifactMutationIntentCoreV1["artifactRef"];
  readonly expectedRevision: string;
  readonly policyRevision: string;
}>;

export type ArtifactMutationIntentPolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactMutationIntentPolicyV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ARTIFACT_SCHEMA_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "artifactRef",
  "expectedRevision",
  "policyRevision",
] as const);
const FORBIDDEN = Object.freeze([
  "mutationHash",
  "previewRef",
  "expiresAt",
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

function invalid(): ArtifactMutationIntentPolicyResultV1 {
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

export function validateArtifactMutationIntentPolicyV1(
  input: unknown,
): ArtifactMutationIntentPolicyResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const intent = validateArtifactMutationIntentCoreV1(
      Object.freeze({
        ref: root.get("ref"),
        artifactRef: root.get("artifactRef"),
        expectedRevision: root.get("expectedRevision"),
      }),
    );
    if (intent.status === "error") return intent;
    const policyRevision = root.get("policyRevision");
    if (!isIdentityString(policyRevision)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: intent.value.ref,
        artifactRef: intent.value.artifactRef,
        expectedRevision: intent.value.expectedRevision,
        policyRevision,
      }),
    });
  } catch {
    return invalid();
  }
}
