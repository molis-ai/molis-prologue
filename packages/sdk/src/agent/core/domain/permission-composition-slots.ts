import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../kernel/sha256.js";
import { validatePermissionCompositionLocatorV1 } from "./permission-composition-locator.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "./resolution-receipt.js";

export type PermissionCompositionSlotsV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
  readonly runtime: ExactRef<"runtime-permission-source">;
  readonly character: ExactRef<"character"> | null;
  readonly start: ExactRef<"agent-start-permission-source"> | null;
  readonly parent: null;
  readonly skill: readonly ExactRef<"skill">[] | null;
}>;

export type PermissionCompositionSlotsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionCompositionSlotsV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }>;

export type PermissionCompositionSlotsDigestResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: `sha256:${string}` }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "compositionRef",
  "runtime",
  "character",
  "start",
  "parent",
  "skill",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "executionPermissionSnapshotRef",
  "current",
  "currentRef",
  "contextRef",
  "runRef",
  "issue",
  "owner",
  "execute",
  "path",
  "ref",
  "sessionRef",
  "value",
  "candidateRef",
  "contentHash",
  "relationRevision",
  "subagent",
  "islands",
  "absent",
  "latest",
  "fingerprint",
  "profile",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const SKILL_MAX = 64;
const TEXT_ENCODER = new TextEncoder();
const RUNTIME_KIND = "runtime-permission-source" as const;
const CHARACTER_KIND = "character" as const;
const START_KIND = "agent-start-permission-source" as const;
const SKILL_KIND = "skill" as const;
const RUNTIME_MINT_PREFIX = "prologue-runtime-permission-source-v1\0";
const SLOTS_DIGEST_PREFIX = "prologue-permission-composition-slots-v1\0";

function invalid(): PermissionCompositionSlotsResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOLUTION_RECEIPT_INVALID" as const,
  });
}

function invalidDigest(): PermissionCompositionSlotsDigestResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOLUTION_RECEIPT_INVALID" as const,
  });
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

function readClosedArray(value: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
    const lengthDescriptor = Reflect.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !isDataDescriptor(lengthDescriptor) ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== length + 1) return undefined;
    const expected = new Set<string>(["length"]);
    for (let index = 0; index < length; index += 1) {
      expected.add(String(index));
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expected.has(key)) return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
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

function freezeRef<K extends string>(kind: K, id: string, revision: number): ExactRef<K> {
  return Object.freeze({ kind, id, revision });
}

function decodeRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const values = readClosed(input, REF_KEYS, FORBIDDEN);
  if (!values || values.size !== REF_KEYS.length) return undefined;
  const actualKind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (actualKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return freezeRef(kind, id, revision);
}

function decodeNullableRef<K extends string>(input: unknown, kind: K): ExactRef<K> | null | undefined {
  if (Object.is(input, null)) return null;
  return decodeRef(input, kind);
}

function compareRef(left: ExactRef<string>, right: ExactRef<string>): number {
  if (left.kind < right.kind) return -1;
  if (left.kind > right.kind) return 1;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  if (left.revision < right.revision) return -1;
  if (left.revision > right.revision) return 1;
  return 0;
}

function decodeSkill(input: unknown): readonly ExactRef<"skill">[] | null | undefined {
  if (Object.is(input, null)) return null;
  const items = readClosedArray(input);
  if (items === undefined || items.length < 1 || items.length > SKILL_MAX) return undefined;
  const refs: ExactRef<"skill">[] = [];
  const seenIds = new Set<string>();
  const seenTriples = new Set<string>();
  for (const item of items) {
    const ref = decodeRef(item, SKILL_KIND);
    if (!ref) return undefined;
    const triple = `${ref.kind}\0${ref.id}\0${ref.revision}`;
    if (seenTriples.has(triple) || seenIds.has(ref.id)) return undefined;
    seenTriples.add(triple);
    seenIds.add(ref.id);
    refs.push(ref);
  }
  for (let index = 1; index < refs.length; index += 1) {
    const previous = refs[index - 1];
    const current = refs[index];
    if (previous === undefined || current === undefined) return undefined;
    if (compareRef(previous, current) >= 0) return undefined;
  }
  return Object.freeze(refs);
}

function prefixedBytes(prefix: string, bytes: Uint8Array): Uint8Array {
  const prefixBytes = TEXT_ENCODER.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return combined;
}

function mintRuntimeSource(): ExactRef<"runtime-permission-source"> | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: { schemaVersion: 1, selected: "runtime-default" },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  return freezeRef(RUNTIME_KIND, sha256Hex(prefixedBytes(RUNTIME_MINT_PREFIX, encoded.bytes)), 1);
}

export function validatePermissionCompositionSlotsV1(
  input: unknown,
): PermissionCompositionSlotsResultV1 {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || !Object.is(root.get("schemaVersion"), 1)) {
    return invalid();
  }
  const locator = validatePermissionCompositionLocatorV1(Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: root.get("compositionRef"),
  }));
  if (locator.status !== "ok") return invalid();
  const runtime = decodeRef(root.get("runtime"), RUNTIME_KIND);
  if (!runtime) return invalid();
  const character = decodeNullableRef(root.get("character"), CHARACTER_KIND);
  if (character === undefined) return invalid();
  const start = decodeNullableRef(root.get("start"), START_KIND);
  if (start === undefined) return invalid();
  if (!Object.is(root.get("parent"), null)) return invalid();
  const skill = decodeSkill(root.get("skill"));
  if (skill === undefined) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      compositionRef: locator.value.compositionRef,
      runtime,
      character,
      start,
      parent: null,
      skill,
    }),
  });
}

export function projectPermissionCompositionSlotsV1(
  input: unknown,
): PermissionCompositionSlotsResultV1 {
  const locator = validatePermissionCompositionLocatorV1(input);
  if (locator.status !== "ok") return invalid();
  const runtime = mintRuntimeSource();
  if (!runtime) return invalid();
  return validatePermissionCompositionSlotsV1(Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: locator.value.compositionRef,
    runtime,
    character: null,
    start: null,
    parent: null,
    skill: null,
  }));
}

export function digestPermissionCompositionSlotsV1(
  input: unknown,
): PermissionCompositionSlotsDigestResultV1 {
  const validated = validatePermissionCompositionSlotsV1(input);
  if (validated.status !== "ok") return invalidDigest();
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: validated.value,
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return invalidDigest();
  return Object.freeze({
    status: "ok" as const,
    value: sha256Digest(prefixedBytes(SLOTS_DIGEST_PREFIX, encoded.bytes)),
  });
}
