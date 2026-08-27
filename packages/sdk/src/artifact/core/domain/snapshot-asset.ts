import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateArtifactSnapshotStampV1,
  type ArtifactSnapshotStampResultV1,
  type ArtifactSnapshotStampV1,
} from "./snapshot-stamp.js";

export type ArtifactSnapshotAssetV1 = Readonly<{
  readonly typeRef: ArtifactSnapshotStampV1["typeRef"];
  readonly title: string;
  readonly publication: ArtifactSnapshotStampV1["publication"];
  readonly ref: ArtifactSnapshotStampV1["ref"];
  readonly owner: ArtifactSnapshotStampV1["owner"];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly contentRef: ExactRef<"result-resource">;
}>;

export type ArtifactSnapshotAssetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactSnapshotAssetV1 }>
  | Extract<ArtifactSnapshotStampResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "typeRef",
  "title",
  "publication",
  "ref",
  "owner",
  "createdAt",
  "updatedAt",
  "contentRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fields",
  "relations",
  "sourceTrace",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "mutationHash",
  "previewRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): ArtifactSnapshotAssetResultV1 {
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

function readContentRef(input: unknown): ExactRef<"result-resource"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== RESOURCE_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: RESOURCE_KIND, id, revision });
}

export function validateArtifactSnapshotAssetV1(input: unknown): ArtifactSnapshotAssetResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const stamp = validateArtifactSnapshotStampV1(
      Object.freeze({
        typeRef: root.get("typeRef"),
        title: root.get("title"),
        publication: root.get("publication"),
        ref: root.get("ref"),
        owner: root.get("owner"),
        createdAt: root.get("createdAt"),
        updatedAt: root.get("updatedAt"),
      }),
    );
    if (stamp.status === "error") return stamp;
    const contentRef = readContentRef(root.get("contentRef"));
    if (!contentRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        typeRef: stamp.value.typeRef,
        title: stamp.value.title,
        publication: stamp.value.publication,
        ref: stamp.value.ref,
        owner: stamp.value.owner,
        createdAt: stamp.value.createdAt,
        updatedAt: stamp.value.updatedAt,
        contentRef,
      }),
    });
  } catch {
    return invalid();
  }
}
