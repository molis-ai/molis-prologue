import {
  validateMemorySnapshotStampV1,
  type MemorySnapshotStampResultV1,
  type MemorySnapshotStampV1,
} from "./snapshot-stamp.js";
import {
  validateMemoryTagsV1,
  type MemoryTagsResultV1,
} from "./tags.js";

export type MemorySnapshotTagsV1 = Readonly<{
  readonly schemaVersion: MemorySnapshotStampV1["schemaVersion"];
  readonly ref: MemorySnapshotStampV1["ref"];
  readonly state: MemorySnapshotStampV1["state"];
  readonly revision: MemorySnapshotStampV1["revision"];
  readonly scope: MemorySnapshotStampV1["scope"];
  readonly artifactRefs: MemorySnapshotStampV1["artifactRefs"];
  readonly createdAt: MemorySnapshotStampV1["createdAt"];
  readonly updatedAt: MemorySnapshotStampV1["updatedAt"];
  readonly tags: readonly string[];
}>;

export type MemorySnapshotTagsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemorySnapshotTagsV1 }>
  | Extract<MemorySnapshotStampResultV1, { readonly status: "error" }>
  | Extract<MemoryTagsResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "scope",
  "artifactRefs",
  "createdAt",
  "updatedAt",
  "tags",
] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "kind",
  "content",
  "retention",
  "inputFingerprint",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "queryFingerprint",
  "cursor",
] as const);

function invalid(): MemorySnapshotTagsResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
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

export function validateMemorySnapshotTagsV1(input: unknown): MemorySnapshotTagsResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const stamped = validateMemorySnapshotStampV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        scope: root.get("scope"),
        artifactRefs: root.get("artifactRefs"),
        createdAt: root.get("createdAt"),
        updatedAt: root.get("updatedAt"),
      }),
    );
    if (stamped.status === "error") return stamped;
    const tagged = validateMemoryTagsV1(Object.freeze({ tags: root.get("tags") }));
    if (tagged.status === "error") return tagged;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: stamped.value.schemaVersion,
        ref: stamped.value.ref,
        state: stamped.value.state,
        revision: stamped.value.revision,
        scope: stamped.value.scope,
        artifactRefs: stamped.value.artifactRefs,
        createdAt: stamped.value.createdAt,
        updatedAt: stamped.value.updatedAt,
        tags: tagged.value.tags,
      }),
    });
  } catch {
    return invalid();
  }
}
