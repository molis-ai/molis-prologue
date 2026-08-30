import {
  validateArtifactMutationIntentJoinV1,
  type ArtifactMutationIntentJoinResultV1,
  type ArtifactMutationIntentJoinV1,
} from "./mutation-intent-join.js";

export type ArtifactMutationIntentHashV1 = Readonly<{
  readonly ref: ArtifactMutationIntentJoinV1["ref"];
  readonly artifactRef: ArtifactMutationIntentJoinV1["artifactRef"];
  readonly expectedRevision: string;
  readonly policyRevision: string;
  readonly previewRef: ArtifactMutationIntentJoinV1["previewRef"];
  readonly mutationHash: string;
}>;

export type ArtifactMutationIntentHashResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactMutationIntentHashV1 }>
  | Extract<ArtifactMutationIntentJoinResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "artifactRef",
  "expectedRevision",
  "policyRevision",
  "previewRef",
  "mutationHash",
] as const);
const FORBIDDEN = Object.freeze([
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

function invalid(): ArtifactMutationIntentHashResultV1 {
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

export function validateArtifactMutationIntentHashV1(
  input: unknown,
): ArtifactMutationIntentHashResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const joined = validateArtifactMutationIntentJoinV1(
      Object.freeze({
        ref: root.get("ref"),
        artifactRef: root.get("artifactRef"),
        expectedRevision: root.get("expectedRevision"),
        policyRevision: root.get("policyRevision"),
        previewRef: root.get("previewRef"),
      }),
    );
    if (joined.status === "error") return joined;
    const mutationHash = root.get("mutationHash");
    if (!isIdentityString(mutationHash)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: joined.value.ref,
        artifactRef: joined.value.artifactRef,
        expectedRevision: joined.value.expectedRevision,
        policyRevision: joined.value.policyRevision,
        previewRef: joined.value.previewRef,
        mutationHash,
      }),
    });
  } catch {
    return invalid();
  }
}
