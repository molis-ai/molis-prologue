import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import {
  computePermissionSnapshotContentHashV1,
  type PermissionDigestV1,
  type PermissionSnapshotValueV1,
} from "./permission-snapshot-hash.js";

export type PermissionSnapshotRuleSetBindingV1 = Readonly<{
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly contentDigest: PermissionDigestV1;
}>;

export type PermissionSnapshotCommitV1 = Readonly<{
  readonly kind: "permission-snapshot";
  readonly id: PermissionDigestV1;
  readonly expectedRevision: 0;
  readonly value: PermissionSnapshotValueV1;
  readonly codecId: "permission-snapshot-value-v1";
  readonly codecVersion: 1;
  readonly idempotencyKey: PermissionDigestV1;
  readonly inputFingerprint: PermissionDigestV1;
}>;

export type PublishedPermissionSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly publicationVersion: "permission-snapshot-publication-v1";
  readonly candidateRef: ExactRef<"permission-snapshot">;
  readonly contentHash: PermissionDigestV1;
}>;

export type PermissionSnapshotPersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotCommit: PermissionSnapshotCommitV1;
  readonly ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  readonly publication: PublishedPermissionSnapshotV1;
}>;

export type PermissionSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigestV1;
  readonly value: PermissionSnapshotValueV1;
}>;

export type PermissionSnapshotContentResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

const PERSIST_KEYS = Object.freeze(["schemaVersion", "value"] as const);
const GET_KEYS = Object.freeze(["schemaVersion", "ref", "snapshot"] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "codecId",
  "codecVersion",
  "value",
  "valueDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "current",
  "verified",
  "contextRef",
  "issue",
  "revalidate",
  "attach",
  "latest",
  "owner",
  "execute",
  "path",
  "origin",
  "grant",
  "fence",
  "lease",
] as const);
const CODEC_ID = "permission-snapshot-value-v1";
const BINDING_MAX = 1024;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid<T>(): PermissionSnapshotContentResultV1<T> {
  return Object.freeze({ status: "error" as const, code: "SNAPSHOT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[],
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

function isDigest(value: unknown): value is PermissionDigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function decodeExactRef<K extends string>(value: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(value, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function freezeClone(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) return undefined;
      items.push(freezeClone(value[index]));
    }
    return Object.freeze(items);
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const out: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      out[key] = freezeClone(descriptor.value);
    }
    return Object.freeze(out);
  } catch {
    return undefined;
  }
}

function ownData(input: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function projectRuleSetBindings(
  ruleSets: unknown,
): readonly PermissionSnapshotRuleSetBindingV1[] | undefined {
  if (!Array.isArray(ruleSets) || ruleSets.length > BINDING_MAX) return undefined;
  const out: PermissionSnapshotRuleSetBindingV1[] = [];
  for (let index = 0; index < ruleSets.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(ruleSets, index)) return undefined;
    const item = ruleSets[index];
    if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
    const ruleSetRef = decodeExactRef(ownData(item, "sourceRef"), "permission-rule-set");
    const contentDigest = ownData(item, "contentDigest");
    if (!ruleSetRef || !isDigest(contentDigest)) return undefined;
    out.push(Object.freeze({ ruleSetRef, contentDigest }));
  }
  return Object.freeze(out);
}

function sameRef(
  left: ExactRef<"permission-snapshot">,
  right: ExactRef<"permission-snapshot">,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function compilePermissionSnapshotPersistIntentV1(
  input: unknown,
): PermissionSnapshotContentResultV1<PermissionSnapshotPersistIntentV1> {
  const hashed = computePermissionSnapshotContentHashV1(input);
  if (hashed.status !== "ok") return hashed;
  const root = readClosed(input, PERSIST_KEYS, FORBIDDEN);
  if (!root || root.size !== PERSIST_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const valueRaw = root.get("value");
  if (typeof valueRaw !== "object" || valueRaw === null || Array.isArray(valueRaw)) {
    return invalid();
  }
  const ruleSets = Object.getOwnPropertyDescriptor(valueRaw, "ruleSets")?.value;
  const ruleSetBindings = projectRuleSetBindings(ruleSets);
  const value = freezeClone(valueRaw);
  if (!ruleSetBindings || value === undefined || typeof value !== "object" || value === null) {
    return invalid();
  }
  const hash = hashed.value.hash;
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      snapshotCommit: Object.freeze({
        kind: "permission-snapshot" as const,
        id: hash,
        expectedRevision: 0 as const,
        value: value as PermissionSnapshotValueV1,
        codecId: CODEC_ID,
        codecVersion: 1 as const,
        idempotencyKey: hash,
        inputFingerprint: hash,
      }),
      ruleSetBindings,
      publication: Object.freeze({
        schemaVersion: 1 as const,
        publicationVersion: "permission-snapshot-publication-v1" as const,
        candidateRef: hashed.value.ref,
        contentHash: hash,
      }),
    }),
  });
}

export function readPermissionSnapshotExactRefV1(
  input: unknown,
): PermissionSnapshotContentResultV1<PermissionSnapshotV1> {
  const root = readClosed(input, GET_KEYS, FORBIDDEN);
  if (!root || root.size !== GET_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const requestRef = decodeExactRef(root.get("ref"), "permission-snapshot");
  if (!requestRef || requestRef.revision !== 1) return invalid();
  const snapshot = readClosed(root.get("snapshot"), SNAPSHOT_KEYS, FORBIDDEN);
  if (!snapshot || snapshot.size !== SNAPSHOT_KEYS.length) return invalid();
  const snapshotRef = decodeExactRef(snapshot.get("ref"), "permission-snapshot");
  if (!snapshotRef || snapshotRef.revision !== 1 || !sameRef(requestRef, snapshotRef)) {
    return invalid();
  }
  if (snapshot.get("codecId") !== CODEC_ID || snapshot.get("codecVersion") !== 1) {
    return invalid();
  }
  const valueDigest = snapshot.get("valueDigest");
  const hashed = computePermissionSnapshotContentHashV1(Object.freeze({
    schemaVersion: 1,
    value: snapshot.get("value"),
  }));
  if (hashed.status !== "ok") return hashed;
  if (hashed.value.hash !== requestRef.id || hashed.value.hash !== valueDigest) {
    return invalid();
  }
  const value = freezeClone(snapshot.get("value"));
  if (value === undefined || typeof value !== "object" || value === null) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      snapshotVersion: "permission-snapshot-v1" as const,
      ref: hashed.value.ref,
      hash: hashed.value.hash,
      value: value as PermissionSnapshotValueV1,
    }),
  });
}
