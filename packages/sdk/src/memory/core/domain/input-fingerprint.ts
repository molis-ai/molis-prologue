import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { validateMemoryContentV1, type MemoryContentV1 } from "./content.js";
import { validateMemoryScopeV1, type MemoryScopeV1 } from "./scope.js";
import { validateMemoryTagsV1 } from "./tags.js";

export type MemoryInputFingerprintV1 = Readonly<{
  readonly inputFingerprint: `sha256:${string}`;
}>;

export type MemoryInputFingerprintResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryInputFingerprintV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MEMORY_INVALID_INPUT" | "MEMORY_CONTENT_TOO_LARGE";
    }>;

type RetentionV1 =
  | Readonly<{ readonly kind: "keep" }>
  | Readonly<{ readonly kind: "expires-at"; readonly expiresAt: string }>
  | Readonly<{ readonly kind: "max-age-days"; readonly days: number }>;

const CREATE_KEYS = Object.freeze([
  "command",
  "scope",
  "kind",
  "content",
  "tags",
  "artifactRefs",
  "retention",
] as const);
const UPDATE_KEYS = Object.freeze([
  "command",
  "memoryRef",
  "kind",
  "content",
  "tags",
  "artifactRefs",
  "retention",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const KEEP_KEYS = Object.freeze(["kind"] as const);
const EXPIRES_KEYS = Object.freeze(["kind", "expiresAt"] as const);
const DAYS_KEYS = Object.freeze(["kind", "days"] as const);
const FORBIDDEN = Object.freeze([
  "ownerFingerprint",
  "idempotencyKey",
  "expectedRevision",
  "cursor",
  "permissionSnapshot",
  "execute",
  "path",
  "owner",
  "queryFingerprint",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const REVISION_MAX = 2147483647;
const ARTIFACT_REF_MAX = 128;
const TEXT_ENCODER = new TextEncoder();
const INPUT_TAG = "prologue.memory.input.v1\0";
const MEMORY_INPUT_ENCODING_LIMITS_V1 = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): MemoryInputFingerprintResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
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

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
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

function isKindString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value)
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

function readExactRef<K extends "memory" | "artifact">(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

function isDenseArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
  }
  return true;
}

function readArtifactRefs(input: unknown): readonly ExactRef<"artifact">[] | undefined {
  if (!isDenseArray(input) || input.length > ARTIFACT_REF_MAX) return undefined;
  const refs: ExactRef<"artifact">[] = [];
  for (const item of input) {
    const ref = readExactRef(item, "artifact");
    if (!ref) return undefined;
    refs.push(ref);
  }
  return Object.freeze(refs);
}

function readRetention(input: unknown): RetentionV1 | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
  if (
    kindDescriptor === undefined ||
    !isDataDescriptor(kindDescriptor) ||
    kindDescriptor.enumerable !== true
  ) {
    return undefined;
  }
  if (kindDescriptor.value === "keep") {
    const root = readClosedOwn(input, KEEP_KEYS);
    if (!root || root.size !== 1) return undefined;
    return Object.freeze({ kind: "keep" as const });
  }
  if (kindDescriptor.value === "expires-at") {
    const root = readClosedOwn(input, EXPIRES_KEYS);
    if (!root || root.size !== 2) return undefined;
    const expiresAt = root.get("expiresAt");
    if (
      typeof expiresAt !== "string" ||
      expiresAt.includes("\0") ||
      hasUnpairedSurrogate(expiresAt) ||
      !RFC3339_UTC.test(expiresAt)
    ) {
      return undefined;
    }
    return Object.freeze({ kind: "expires-at" as const, expiresAt });
  }
  if (kindDescriptor.value === "max-age-days") {
    const root = readClosedOwn(input, DAYS_KEYS);
    if (!root || root.size !== 2) return undefined;
    const days = root.get("days");
    if (
      typeof days !== "number" ||
      !Number.isInteger(days) ||
      !Number.isSafeInteger(days) ||
      Object.is(days, -0) ||
      days < 1
    ) {
      return undefined;
    }
    return Object.freeze({ kind: "max-age-days" as const, days });
  }
  return undefined;
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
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

function fingerprintValue(value: unknown): MemoryInputFingerprintResultV1 {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: MEMORY_INPUT_ENCODING_LIMITS_V1,
  }));
  if (encoded.status !== "valid") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      inputFingerprint: sha256Digest(concat([
        TEXT_ENCODER.encode(INPUT_TAG),
        frame(encoded.bytes),
      ])),
    }),
  });
}

function mapContent(
  input: unknown,
): { status: "ok"; value: MemoryContentV1 } | MemoryInputFingerprintResultV1 {
  const content = validateMemoryContentV1(input);
  if (content.status !== "ok") return content;
  return content;
}

function mapScope(
  input: unknown,
): { status: "ok"; value: MemoryScopeV1 } | MemoryInputFingerprintResultV1 {
  const scope = validateMemoryScopeV1(input);
  if (scope.status !== "ok") return invalid();
  return scope;
}

function mapTags(input: unknown): readonly string[] | undefined {
  const tags = validateMemoryTagsV1(Object.freeze({ tags: input }));
  if (tags.status !== "ok") return undefined;
  return tags.value.tags;
}

export function computeMemoryInputFingerprintV1(
  input: unknown,
): MemoryInputFingerprintResultV1 {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const commandDescriptor = Object.getOwnPropertyDescriptor(input, "command");
    if (
      commandDescriptor === undefined ||
      !isDataDescriptor(commandDescriptor) ||
      commandDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    if (commandDescriptor.value === "create") {
      const root = readClosedOwn(input, CREATE_KEYS);
      if (!root || !root.has("scope") || !root.has("kind") || !root.has("content") || !root.has("retention")) {
        return invalid();
      }
      const scope = mapScope(root.get("scope"));
      if (scope.status !== "ok") return scope;
      if (!isKindString(root.get("kind"))) return invalid();
      const content = mapContent(root.get("content"));
      if (content.status !== "ok") return content;
      const tags = root.has("tags") ? mapTags(root.get("tags")) : Object.freeze([] as const);
      if (tags === undefined) return invalid();
      const artifactRefs = root.has("artifactRefs")
        ? readArtifactRefs(root.get("artifactRefs"))
        : Object.freeze([] as const);
      if (artifactRefs === undefined) return invalid();
      const retention = readRetention(root.get("retention"));
      if (!retention) return invalid();
      return fingerprintValue(Object.freeze({
        command: "create",
        scope: scope.value,
        kind: root.get("kind"),
        content: content.value,
        tags,
        artifactRefs,
        retention,
      }));
    }
    if (commandDescriptor.value === "update") {
      const root = readClosedOwn(input, UPDATE_KEYS);
      if (!root || !root.has("memoryRef")) return invalid();
      const memoryRef = readExactRef(root.get("memoryRef"), "memory");
      if (!memoryRef) return invalid();
      const value: Record<string, unknown> = {
        command: "update",
        memoryRef,
      };
      if (root.has("kind")) {
        if (!isKindString(root.get("kind"))) return invalid();
        value.kind = root.get("kind");
      }
      if (root.has("content")) {
        const content = mapContent(root.get("content"));
        if (content.status !== "ok") return content;
        value.content = content.value;
      }
      if (root.has("tags")) {
        const tags = mapTags(root.get("tags"));
        if (tags === undefined) return invalid();
        value.tags = tags;
      }
      if (root.has("artifactRefs")) {
        const artifactRefs = readArtifactRefs(root.get("artifactRefs"));
        if (artifactRefs === undefined) return invalid();
        value.artifactRefs = artifactRefs;
      }
      if (root.has("retention")) {
        const retention = readRetention(root.get("retention"));
        if (!retention) return invalid();
        value.retention = retention;
      }
      return fingerprintValue(Object.freeze(value));
    }
    return invalid();
  } catch {
    return invalid();
  }
}
