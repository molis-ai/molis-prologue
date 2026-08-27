import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { getCurrentHardDenyCorpus } from "./hard-deny.js";
import type { ApprovalPolicy, SandboxMode } from "./policy.js";

export type PermissionDigestV1 = `sha256:${string}`;

export type PermissionSourceBindingV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sourceVersion: string;
  readonly sourceRef: ExactRef<string> | null;
  readonly contentDigest: PermissionDigestV1;
}>;

export type PermissionSnapshotParentV1 = Readonly<{
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigestV1;
}>;

export type PermissionSnapshotValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly composition: PermissionSourceBindingV1;
  readonly parent: PermissionSnapshotParentV1 | null;
  readonly hostPhysicalCapability: PermissionSourceBindingV1;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
  readonly ruleSets: readonly PermissionSourceBindingV1[];
  readonly ruleLayers: Readonly<{
    readonly managed: PermissionDigestV1;
    readonly user: PermissionDigestV1;
    readonly project: PermissionDigestV1;
    readonly runtime: PermissionDigestV1;
  }>;
  readonly islands: Readonly<{
    readonly character: readonly PermissionSourceBindingV1[];
    readonly skill: readonly PermissionSourceBindingV1[];
    readonly subagent: readonly PermissionSourceBindingV1[];
  }>;
  readonly startInputOverride: PermissionSourceBindingV1 | null;
  readonly hardDeny: PermissionSourceBindingV1;
}>;

export type PermissionSnapshotContentHashValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly hash: PermissionDigestV1;
  readonly ref: ExactRef<"permission-snapshot">;
}>;

export type PermissionSnapshotContentHashResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionSnapshotContentHashValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "value"] as const);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "composition",
  "parent",
  "hostPhysicalCapability",
  "sandboxMode",
  "approvalPolicy",
  "ruleSets",
  "ruleLayers",
  "islands",
  "startInputOverride",
  "hardDeny",
] as const);
const BINDING_KEYS = Object.freeze([
  "schemaVersion",
  "sourceVersion",
  "sourceRef",
  "contentDigest",
] as const);
const PARENT_KEYS = Object.freeze(["ref", "hash"] as const);
const LAYER_KEYS = Object.freeze(["managed", "user", "project", "runtime"] as const);
const ISLAND_KEYS = Object.freeze(["character", "skill", "subagent"] as const);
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
] as const);
const SANDBOX_MODES = Object.freeze([
  "read_only",
  "workspace_write",
  "danger_full_access",
] as const);
const APPROVAL_POLICIES = Object.freeze(["untrusted", "on_request", "never"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SOURCE_VERSION_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*-v[1-9][0-9]*$/;
const TAG = "prologue-permission-snapshot-v1\0";
const TEXT_ENCODER = new TextEncoder();

function invalid(): PermissionSnapshotContentHashResultV1 {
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

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isDigest(value: unknown): value is PermissionDigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSourceVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    SOURCE_VERSION_PATTERN.test(value) &&
    utf8Len(value) >= 1 &&
    utf8Len(value) <= 64
  );
}

function decodeExactRef<K extends string>(value: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(value, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function decodeAnyRef(value: unknown): ExactRef<string> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(value, "kind")?.value;
  if (typeof kind !== "string") return undefined;
  return decodeExactRef(value, kind);
}

function decodeBinding(
  value: unknown,
  requireRef: boolean,
  requiredKind?: string,
): PermissionSourceBindingV1 | undefined {
  const values = readClosed(value, BINDING_KEYS, FORBIDDEN);
  if (!values || values.size !== BINDING_KEYS.length || values.get("schemaVersion") !== 1) {
    return undefined;
  }
  const sourceVersion = values.get("sourceVersion");
  const contentDigest = values.get("contentDigest");
  if (!isSourceVersion(sourceVersion) || !isDigest(contentDigest)) return undefined;
  const sourceRefRaw = values.get("sourceRef");
  if (sourceRefRaw === null) {
    if (requireRef) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion,
      sourceRef: null,
      contentDigest,
    });
  }
  const sourceRef = requiredKind
    ? decodeExactRef(sourceRefRaw, requiredKind)
    : decodeAnyRef(sourceRefRaw);
  if (!sourceRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion,
    sourceRef,
    contentDigest,
  });
}

function compareRefs(left: ExactRef<string>, right: ExactRef<string>): number {
  if (left.kind < right.kind) return -1;
  if (left.kind > right.kind) return 1;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  if (left.revision < right.revision) return -1;
  if (left.revision > right.revision) return 1;
  return 0;
}

function sameBinding(left: PermissionSourceBindingV1, right: PermissionSourceBindingV1): boolean {
  if (left.sourceVersion !== right.sourceVersion || left.contentDigest !== right.contentDigest) {
    return false;
  }
  if (left.sourceRef === null || right.sourceRef === null) {
    return left.sourceRef === right.sourceRef;
  }
  return compareRefs(left.sourceRef, right.sourceRef) === 0;
}

function normalizeBindings(
  items: readonly PermissionSourceBindingV1[],
): readonly PermissionSourceBindingV1[] | undefined {
  const sorted = [...items].sort((left, right) => {
    if (!left.sourceRef || !right.sourceRef) return 0;
    return compareRefs(left.sourceRef, right.sourceRef);
  });
  const out: PermissionSourceBindingV1[] = [];
  for (const item of sorted) {
    if (!item.sourceRef) return undefined;
    const previous = out[out.length - 1];
    if (previous && previous.sourceRef && compareRefs(previous.sourceRef, item.sourceRef) === 0) {
      if (!sameBinding(previous, item)) return undefined;
      continue;
    }
    out.push(item);
  }
  return Object.freeze(out);
}

function decodeBindingList(
  value: unknown,
  requiredKind?: string,
): readonly PermissionSourceBindingV1[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items: PermissionSourceBindingV1[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = decodeBinding(value[index], true, requiredKind);
    if (!item || !item.sourceRef) return undefined;
    items.push(item);
  }
  return normalizeBindings(items);
}

function decodeParent(value: unknown): PermissionSnapshotParentV1 | null | undefined {
  if (value === null) return null;
  const values = readClosed(value, PARENT_KEYS, FORBIDDEN);
  if (!values || values.size !== PARENT_KEYS.length) return undefined;
  const ref = decodeExactRef(values.get("ref"), "permission-snapshot");
  const hash = values.get("hash");
  if (!ref || !isDigest(hash)) return undefined;
  return Object.freeze({ ref, hash });
}

function decodeLayers(
  value: unknown,
): PermissionSnapshotValueV1["ruleLayers"] | undefined {
  const values = readClosed(value, LAYER_KEYS, FORBIDDEN);
  if (!values || values.size !== LAYER_KEYS.length) return undefined;
  const managed = values.get("managed");
  const user = values.get("user");
  const project = values.get("project");
  const runtime = values.get("runtime");
  if (!isDigest(managed) || !isDigest(user) || !isDigest(project) || !isDigest(runtime)) {
    return undefined;
  }
  return Object.freeze({ managed, user, project, runtime });
}

function decodeIslands(
  value: unknown,
): PermissionSnapshotValueV1["islands"] | undefined {
  const values = readClosed(value, ISLAND_KEYS, FORBIDDEN);
  if (!values || values.size !== ISLAND_KEYS.length) return undefined;
  const character = decodeBindingList(values.get("character"));
  const skill = decodeBindingList(values.get("skill"));
  const subagent = decodeBindingList(values.get("subagent"));
  if (!character || !skill || !subagent) return undefined;
  return Object.freeze({ character, skill, subagent });
}

function decodeValue(value: unknown): PermissionSnapshotValueV1 | undefined {
  const values = readClosed(value, VALUE_KEYS, FORBIDDEN);
  if (!values || values.size !== VALUE_KEYS.length || values.get("schemaVersion") !== 1) {
    return undefined;
  }
  if (values.get("snapshotVersion") !== "permission-snapshot-v1") return undefined;
  const composition = decodeBinding(values.get("composition"), true);
  const parent = decodeParent(values.get("parent"));
  const hostPhysicalCapability = decodeBinding(values.get("hostPhysicalCapability"), false);
  const sandboxMode = values.get("sandboxMode");
  const approvalPolicy = values.get("approvalPolicy");
  const ruleSets = decodeBindingList(values.get("ruleSets"), "permission-rule-set");
  const ruleLayers = decodeLayers(values.get("ruleLayers"));
  const islands = decodeIslands(values.get("islands"));
  const startRaw = values.get("startInputOverride");
  const startInputOverride = startRaw === null ? null : decodeBinding(startRaw, true);
  const hardDeny = decodeBinding(values.get("hardDeny"), false);
  if (
    !composition ||
    parent === undefined ||
    !hostPhysicalCapability ||
    !ruleSets ||
    !ruleLayers ||
    !islands ||
    startInputOverride === undefined ||
    !hardDeny
  ) {
    return undefined;
  }
  if (!(SANDBOX_MODES as readonly string[]).includes(sandboxMode as string)) return undefined;
  if (!(APPROVAL_POLICIES as readonly string[]).includes(approvalPolicy as string)) return undefined;
  const current = getCurrentHardDenyCorpus();
  if (
    hardDeny.sourceVersion !== current.sourceVersion ||
    hardDeny.sourceRef !== null ||
    hardDeny.contentDigest !== current.contentDigest
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    composition,
    parent,
    hostPhysicalCapability,
    sandboxMode: sandboxMode as SandboxMode,
    approvalPolicy: approvalPolicy as ApprovalPolicy,
    ruleSets,
    ruleLayers,
    islands,
    startInputOverride,
    hardDeny,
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

function digestBytes(value: PermissionDigestV1): Uint8Array {
  return text(value);
}

function optional(value: Uint8Array | null): Uint8Array {
  if (value === null) return new Uint8Array([0]);
  return concat([new Uint8Array([1]), value]);
}

const ENCODE_INVALID = Object.freeze({ status: "invalid" as const });

function refBytes(ref: ExactRef<string>): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(ref, ref.kind);
  if (encoded.status !== "ok") throw ENCODE_INVALID;
  return frame(encoded.bytes);
}

function bindingBytes(binding: PermissionSourceBindingV1): Uint8Array {
  const sourceRefBytes = binding.sourceRef === null ? null : refBytes(binding.sourceRef);
  return concat([
    u32(1),
    text(binding.sourceVersion),
    optional(sourceRefBytes),
    digestBytes(binding.contentDigest),
  ]);
}

function listBytes(items: readonly Uint8Array[]): Uint8Array {
  const framed = items.map((item) => frame(item));
  return concat([u32(items.length), ...framed]);
}

function parentBytes(parent: PermissionSnapshotParentV1 | null): Uint8Array {
  if (parent === null) return optional(null);
  return optional(concat([refBytes(parent.ref), digestBytes(parent.hash)]));
}

function encodePreimage(value: PermissionSnapshotValueV1): Uint8Array {
  const startBytes = value.startInputOverride === null
    ? optional(null)
    : optional(bindingBytes(value.startInputOverride));
  return concat([
    TEXT_ENCODER.encode(TAG),
    u32(1),
    text(value.snapshotVersion),
    bindingBytes(value.composition),
    parentBytes(value.parent),
    bindingBytes(value.hostPhysicalCapability),
    text(value.sandboxMode),
    text(value.approvalPolicy),
    listBytes(value.ruleSets.map((item) => bindingBytes(item))),
    digestBytes(value.ruleLayers.managed),
    digestBytes(value.ruleLayers.user),
    digestBytes(value.ruleLayers.project),
    digestBytes(value.ruleLayers.runtime),
    listBytes(value.islands.character.map((item) => bindingBytes(item))),
    listBytes(value.islands.skill.map((item) => bindingBytes(item))),
    listBytes(value.islands.subagent.map((item) => bindingBytes(item))),
    startBytes,
    bindingBytes(value.hardDeny),
  ]);
}

export function computePermissionSnapshotContentHashV1(
  input: unknown,
): PermissionSnapshotContentHashResultV1 {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const value = decodeValue(root.get("value"));
  if (!value) return invalid();
  let preimage: Uint8Array;
  try {
    preimage = encodePreimage(value);
  } catch (error) {
    if (error === ENCODE_INVALID) return invalid();
    throw error;
  }
  const hash = sha256Digest(preimage);
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      hash,
      ref: Object.freeze({
        kind: "permission-snapshot" as const,
        id: hash,
        revision: 1,
      }),
    }),
  });
}
