import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  PermissionDigestV1,
  PermissionSourceBindingV1,
  PermissionSnapshotValueV1,
} from "./permission-snapshot-hash.js";

export type PermissionSnapshotProjectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionSnapshotValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

export type PermissionRuleLayerDigestResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionDigestV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

const PROJECT_KEYS = Object.freeze([
  "schemaVersion",
  "compositionBinding",
  "character",
  "skill",
  "start",
  "parent",
  "hostPhysicalCapability",
  "hardDeny",
] as const);
const BINDING_KEYS = Object.freeze([
  "schemaVersion",
  "sourceVersion",
  "sourceRef",
  "contentDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const LAYER_KEYS = Object.freeze(["source", "rules"] as const);
const LAYER_SOURCES = Object.freeze(["managed", "user", "project", "runtime"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "issue",
  "revalidate",
  "current",
  "latest",
  "owner",
] as const);
const COMPOSITION_SOURCE_VERSION = "permission-composition-slots-v1";
const COMPOSITION_KIND = "agent-resolution-receipt";
const HOST_SOURCE_VERSION = "host-physical-capability-v1";
const HOST_KIND = "authorized-root";
const HARD_DENY_SOURCE_VERSION = "hard-deny-corpus-v1";
const LAYER_TAG = "prologue-permission-rule-layer-v1\0";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalidProject(): PermissionSnapshotProjectResultV1 {
  return Object.freeze({ status: "error" as const, code: "SNAPSHOT_INVALID" as const });
}

function invalidLayer(): PermissionRuleLayerDigestResultV1 {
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
    if (values.size !== allow.length) return undefined;
    return values;
  } catch {
    return undefined;
  }
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isDigest(value: unknown): value is PermissionDigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && utf8Len(value) >= 1 && utf8Len(value) <= 256 && ID_PATTERN.test(value);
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

function decodeRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const values = readClosed(input, REF_KEYS, FORBIDDEN);
  if (!values) return undefined;
  const actualKind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (actualKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

function decodeBinding(
  input: unknown,
  sourceVersion: string,
  refKind: string | null,
): PermissionSourceBindingV1 | undefined {
  const values = readClosed(input, BINDING_KEYS, FORBIDDEN);
  if (!values || !Object.is(values.get("schemaVersion"), 1)) return undefined;
  if (values.get("sourceVersion") !== sourceVersion) return undefined;
  const contentDigest = values.get("contentDigest");
  if (!isDigest(contentDigest)) return undefined;
  const sourceRefRaw = values.get("sourceRef");
  if (refKind === null) {
    if (!Object.is(sourceRefRaw, null)) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion,
      sourceRef: null,
      contentDigest,
    });
  }
  const sourceRef = decodeRef(sourceRefRaw, refKind);
  if (!sourceRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion,
    sourceRef,
    contentDigest,
  });
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

function frame(bytes: Uint8Array): Uint8Array {
  return concat([u32(bytes.byteLength), bytes]);
}

function text(value: string): Uint8Array {
  return frame(TEXT_ENCODER.encode(value));
}

function isEmptyRules(value: unknown): boolean {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
    return Object.is(value.length, 0);
  } catch {
    return false;
  }
}

export function digestPermissionRuleLayerV1(input: unknown): PermissionRuleLayerDigestResultV1 {
  const values = readClosed(input, LAYER_KEYS, FORBIDDEN);
  if (!values) return invalidLayer();
  const source = values.get("source");
  if (typeof source !== "string" || !(LAYER_SOURCES as readonly string[]).includes(source)) {
    return invalidLayer();
  }
  if (!isEmptyRules(values.get("rules"))) return invalidLayer();
  const digest = sha256Digest(concat([
    TEXT_ENCODER.encode(LAYER_TAG),
    text(source),
    u32(0),
  ]));
  return Object.freeze({ status: "ok" as const, value: digest });
}

function emptyLayer(source: "managed" | "user" | "project" | "runtime"): PermissionDigestV1 | undefined {
  const digested = digestPermissionRuleLayerV1(Object.freeze({
    source,
    rules: Object.freeze([]),
  }));
  if (digested.status !== "ok") return undefined;
  return digested.value;
}

export function projectRootPermissionSnapshotValueV1(
  input: unknown,
): PermissionSnapshotProjectResultV1 {
  const values = readClosed(input, PROJECT_KEYS, FORBIDDEN);
  if (!values || !Object.is(values.get("schemaVersion"), 1)) return invalidProject();
  if (
    !Object.is(values.get("character"), null) ||
    !Object.is(values.get("skill"), null) ||
    !Object.is(values.get("start"), null) ||
    !Object.is(values.get("parent"), null)
  ) {
    return invalidProject();
  }
  const composition = decodeBinding(
    values.get("compositionBinding"),
    COMPOSITION_SOURCE_VERSION,
    COMPOSITION_KIND,
  );
  const hostPhysicalCapability = decodeBinding(
    values.get("hostPhysicalCapability"),
    HOST_SOURCE_VERSION,
    HOST_KIND,
  );
  const hardDeny = decodeBinding(
    values.get("hardDeny"),
    HARD_DENY_SOURCE_VERSION,
    null,
  );
  if (!composition || !hostPhysicalCapability || !hardDeny) return invalidProject();
  const managed = emptyLayer("managed");
  const user = emptyLayer("user");
  const project = emptyLayer("project");
  const runtime = emptyLayer("runtime");
  if (!managed || !user || !project || !runtime) return invalidProject();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      snapshotVersion: "permission-snapshot-v1" as const,
      composition,
      parent: null,
      hostPhysicalCapability,
      sandboxMode: "read_only" as const,
      approvalPolicy: "untrusted" as const,
      ruleSets: Object.freeze([]),
      ruleLayers: Object.freeze({
        managed,
        user,
        project,
        runtime,
      }),
      islands: Object.freeze({
        character: Object.freeze([]),
        skill: Object.freeze([]),
        subagent: Object.freeze([]),
      }),
      startInputOverride: null,
      hardDeny,
    }),
  });
}
