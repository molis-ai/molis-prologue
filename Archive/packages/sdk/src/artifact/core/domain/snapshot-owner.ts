import type { OwnerScope } from "../../../kernel/identity.js";

import {
  validateArtifactSnapshotRefV1,
  type ArtifactSnapshotRefV1,
} from "./snapshot-ref.js";

export type ArtifactSnapshotOwnerV1 = Readonly<{
  readonly typeRef: ArtifactSnapshotRefV1["typeRef"];
  readonly title: string;
  readonly publication: ArtifactSnapshotRefV1["publication"];
  readonly ref: ArtifactSnapshotRefV1["ref"];
  readonly owner: OwnerScope;
}>;

export type ArtifactSnapshotOwnerResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactSnapshotOwnerV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ARTIFACT_SCHEMA_INVALID" }>;

const ROOT_KEYS = Object.freeze(["typeRef", "title", "publication", "ref", "owner"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const FORBIDDEN = Object.freeze([
  "fields",
  "relations",
  "contentRef",
  "createdAt",
  "updatedAt",
  "sourceTrace",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ArtifactSnapshotOwnerResultV1 {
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

export function validateArtifactSnapshotOwnerV1(input: unknown): ArtifactSnapshotOwnerResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const snapshotRef = validateArtifactSnapshotRefV1(
      Object.freeze({
        typeRef: root.get("typeRef"),
        title: root.get("title"),
        publication: root.get("publication"),
        ref: root.get("ref"),
      }),
    );
    if (snapshotRef.status === "error") return snapshotRef;
    const owner = readClosedOwn(root.get("owner"), OWNER_KEYS);
    if (!owner || owner.size !== 2) return invalid();
    const appId = owner.get("appId");
    const ownerSubjectId = owner.get("ownerSubjectId");
    if (!isIdentityString(appId) || !isIdentityString(ownerSubjectId)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        typeRef: snapshotRef.value.typeRef,
        title: snapshotRef.value.title,
        publication: snapshotRef.value.publication,
        ref: snapshotRef.value.ref,
        owner: Object.freeze({
          appId,
          ownerSubjectId,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
