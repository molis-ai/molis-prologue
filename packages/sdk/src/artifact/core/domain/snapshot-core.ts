import type { ExactRef } from "../../../kernel/identity.js";

import {
  classifyArtifactPublicationV1,
  type ArtifactPublicationV1,
} from "./publication.js";

export type ArtifactSnapshotCoreV1 = Readonly<{
  readonly typeRef: ExactRef<"artifact-type">;
  readonly title: string;
  readonly publication: ArtifactPublicationV1;
}>;

export type ArtifactSnapshotCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactSnapshotCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ARTIFACT_SCHEMA_INVALID" }>;

const ROOT_KEYS = Object.freeze(["typeRef", "title", "publication"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fields",
  "relations",
  "contentRef",
  "createdAt",
  "owner",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const TYPE_KIND = "artifact-type";

function invalid(): ArtifactSnapshotCoreResultV1 {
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

export function validateArtifactSnapshotCoreV1(input: unknown): ArtifactSnapshotCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const publication = classifyArtifactPublicationV1(
      Object.freeze({ publication: root.get("publication") }),
    );
    if (publication.status === "error") return publication;
    const typeRef = readClosedOwn(root.get("typeRef"), REF_KEYS);
    if (!typeRef || typeRef.size !== 3) return invalid();
    const kind = typeRef.get("kind");
    const id = typeRef.get("id");
    const revision = typeRef.get("revision");
    if (kind !== TYPE_KIND || !isExactId(id) || !isExactRevision(revision)) return invalid();
    const title = root.get("title");
    if (!isIdentityString(title)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        typeRef: Object.freeze({
          kind: TYPE_KIND,
          id,
          revision,
        }),
        title,
        publication: publication.value.publication,
      }),
    });
  } catch {
    return invalid();
  }
}
