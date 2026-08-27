import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateArtifactMutationIntentExpiryV1,
  type ArtifactMutationIntentExpiryResultV1,
  type ArtifactMutationIntentExpiryV1,
} from "./mutation-intent-expiry.js";

export type ArtifactMutationIntentPreviewV1 = Readonly<{
  readonly ref: ArtifactMutationIntentExpiryV1["ref"];
  readonly artifactRef: ArtifactMutationIntentExpiryV1["artifactRef"];
  readonly expectedRevision: string;
  readonly policyRevision: string;
  readonly expiresAt: string;
  readonly previewRef: ExactRef<"result-resource">;
}>;

export type ArtifactMutationIntentPreviewResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactMutationIntentPreviewV1 }>
  | Extract<ArtifactMutationIntentExpiryResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "artifactRef",
  "expectedRevision",
  "policyRevision",
  "expiresAt",
  "previewRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "mutationHash",
  "fields",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): ArtifactMutationIntentPreviewResultV1 {
  return Object.freeze({ status: "error" as const, code: "ARTIFACT_SCHEMA_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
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

function readPreviewRef(input: unknown): ExactRef<"result-resource"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== RESOURCE_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: RESOURCE_KIND, id, revision });
}

export function validateArtifactMutationIntentPreviewV1(
  input: unknown,
): ArtifactMutationIntentPreviewResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const expire = validateArtifactMutationIntentExpiryV1(
      Object.freeze({
        ref: root.get("ref"),
        artifactRef: root.get("artifactRef"),
        expectedRevision: root.get("expectedRevision"),
        policyRevision: root.get("policyRevision"),
        expiresAt: root.get("expiresAt"),
      }),
    );
    if (expire.status === "error") return expire;
    const previewRef = readPreviewRef(root.get("previewRef"));
    if (!previewRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: expire.value.ref,
        artifactRef: expire.value.artifactRef,
        expectedRevision: expire.value.expectedRevision,
        policyRevision: expire.value.policyRevision,
        expiresAt: expire.value.expiresAt,
        previewRef,
      }),
    });
  } catch {
    return invalid();
  }
}
