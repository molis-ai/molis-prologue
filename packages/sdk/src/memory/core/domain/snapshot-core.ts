import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifyMemoryEntryStateV1,
  type MemoryEntryStateResultV1,
  type MemoryEntryStateV1,
} from "./entry-state.js";
import { validateMemoryScopeV1, type MemoryScopeResultV1, type MemoryScopeV1 } from "./scope.js";

export type MemorySnapshotCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"memory">;
  readonly state: MemoryEntryStateV1;
  readonly revision: number;
  readonly scope: MemoryScopeV1;
}>;

export type MemorySnapshotCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemorySnapshotCoreV1 }>
  | Extract<MemoryEntryStateResultV1, { readonly status: "error" }>
  | Extract<MemoryScopeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "scope",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "kind",
  "content",
  "tags",
  "artifactRefs",
  "retention",
  "createdAt",
  "updatedAt",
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const MEMORY_KIND = "memory";

function invalid(): MemorySnapshotCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateMemorySnapshotCoreV1(input: unknown): MemorySnapshotCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (root.get("schemaVersion") !== 1) return invalid();
    const classified = classifyMemoryEntryStateV1(Object.freeze({ state: root.get("state") }));
    if (classified.status === "error") return classified;
    const ref = readExactRef(root.get("ref"), MEMORY_KIND);
    const revision = root.get("revision");
    if (!ref || !isExactRevision(revision)) return invalid();
    const scope = validateMemoryScopeV1(root.get("scope"));
    if (scope.status === "error") return scope;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref,
        state: classified.value.state,
        revision,
        scope: scope.value,
      }),
    });
  } catch {
    return invalid();
  }
}
