import {
  validateMemoryContentV1,
  type MemoryContentResultV1,
  type MemoryContentV1,
} from "./content.js";
import {
  validateMemorySnapshotTagsV1,
  type MemorySnapshotTagsResultV1,
  type MemorySnapshotTagsV1,
} from "./snapshot-tags.js";

export type MemorySnapshotContentV1 = Readonly<{
  readonly schemaVersion: MemorySnapshotTagsV1["schemaVersion"];
  readonly ref: MemorySnapshotTagsV1["ref"];
  readonly state: MemorySnapshotTagsV1["state"];
  readonly revision: MemorySnapshotTagsV1["revision"];
  readonly scope: MemorySnapshotTagsV1["scope"];
  readonly artifactRefs: MemorySnapshotTagsV1["artifactRefs"];
  readonly createdAt: MemorySnapshotTagsV1["createdAt"];
  readonly updatedAt: MemorySnapshotTagsV1["updatedAt"];
  readonly tags: MemorySnapshotTagsV1["tags"];
  readonly content: MemoryContentV1;
}>;

export type MemorySnapshotContentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemorySnapshotContentV1 }>
  | Extract<MemorySnapshotTagsResultV1, { readonly status: "error" }>
  | Extract<MemoryContentResultV1, { readonly status: "error" }>;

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
  "content",
] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "kind",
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

function invalid(): MemorySnapshotContentResultV1 {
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

export function validateMemorySnapshotContentV1(input: unknown): MemorySnapshotContentResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 10) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const tagged = validateMemorySnapshotTagsV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        scope: root.get("scope"),
        artifactRefs: root.get("artifactRefs"),
        createdAt: root.get("createdAt"),
        updatedAt: root.get("updatedAt"),
        tags: root.get("tags"),
      }),
    );
    if (tagged.status === "error") return tagged;
    const content = validateMemoryContentV1(root.get("content"));
    if (content.status === "error") return content;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: tagged.value.schemaVersion,
        ref: tagged.value.ref,
        state: tagged.value.state,
        revision: tagged.value.revision,
        scope: tagged.value.scope,
        artifactRefs: tagged.value.artifactRefs,
        createdAt: tagged.value.createdAt,
        updatedAt: tagged.value.updatedAt,
        tags: tagged.value.tags,
        content: content.value,
      }),
    });
  } catch {
    return invalid();
  }
}
