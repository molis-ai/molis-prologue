import type { ExactRef } from "../../../kernel/identity.js";

import {
  classifySkillSourceEntryKindV1,
  type SkillSourceEntryKindV1,
} from "./source-entry-kind.js";

export type SkillSourceEntryV1 = Readonly<{
  readonly entryRef: ExactRef<"skill-source-entry">;
  readonly kind: SkillSourceEntryKindV1;
  readonly ignored: boolean;
}>;

export type SkillSourceEntryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillSourceEntryV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["entryRef", "kind", "ignored"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "byteLength",
  "contentHash",
  "rejectionCode",
  "sourceRef",
  "fingerprint",
  "persist",
  "maxBytes",
  "relativePath",
  "mediaType",
  "modelVisible",
  "timeoutMs",
  "requiredSecrets",
  "allowedToolRefs",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const ENTRY_KIND = "skill-source-entry";

function invalid(): SkillSourceEntryResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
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

export function validateSkillSourceEntryV1(input: unknown): SkillSourceEntryResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const kindResult = classifySkillSourceEntryKindV1(Object.freeze({ kind: root.get("kind") }));
    if (kindResult.status === "error") return kindResult;
    const ignored = root.get("ignored");
    if (typeof ignored !== "boolean") return invalid();
    const entryRef = readClosedOwn(root.get("entryRef"), REF_KEYS);
    if (!entryRef || entryRef.size !== 3) return invalid();
    const refKind = entryRef.get("kind");
    const id = entryRef.get("id");
    const revision = entryRef.get("revision");
    if (refKind !== ENTRY_KIND || !isExactId(id) || !isExactRevision(revision)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        entryRef: Object.freeze({
          kind: ENTRY_KIND,
          id,
          revision,
        }),
        kind: kindResult.value.kind,
        ignored,
      }),
    });
  } catch {
    return invalid();
  }
}
