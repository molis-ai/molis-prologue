import type { ExactRef } from "../../../kernel/identity.js";

import {
  validateArtifactSnapshotCoreV1,
  type ArtifactSnapshotCoreV1,
} from "./snapshot-core.js";

export type ArtifactSnapshotRefV1 = Readonly<{
  readonly typeRef: ExactRef<"artifact-type">;
  readonly title: string;
  readonly publication: ArtifactSnapshotCoreV1["publication"];
  readonly ref: ExactRef<"artifact">;
}>;

export type ArtifactSnapshotRefResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactSnapshotRefV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ARTIFACT_SCHEMA_INVALID" }>;

const ROOT_KEYS = Object.freeze(["typeRef", "title", "publication", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fields",
  "relations",
  "contentRef",
  "owner",
  "createdAt",
  "updatedAt",
  "sourceTrace",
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
const ARTIFACT_KIND = "artifact";

function invalid(): ArtifactSnapshotRefResultV1 {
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

export function validateArtifactSnapshotRefV1(input: unknown): ArtifactSnapshotRefResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateArtifactSnapshotCoreV1(
      Object.freeze({
        typeRef: root.get("typeRef"),
        title: root.get("title"),
        publication: root.get("publication"),
      }),
    );
    if (core.status === "error") return core;
    const artifactRef = readClosedOwn(root.get("ref"), REF_KEYS);
    if (!artifactRef || artifactRef.size !== 3) return invalid();
    const kind = artifactRef.get("kind");
    const id = artifactRef.get("id");
    const revision = artifactRef.get("revision");
    if (kind !== ARTIFACT_KIND || !isExactId(id) || !isExactRevision(revision)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        typeRef: core.value.typeRef,
        title: core.value.title,
        publication: core.value.publication,
        ref: Object.freeze({
          kind: ARTIFACT_KIND,
          id,
          revision,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
