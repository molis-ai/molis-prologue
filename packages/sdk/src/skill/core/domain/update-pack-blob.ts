import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillUpdatePackV1,
  type SkillUpdatePackResultV1,
  type SkillUpdatePackV1,
} from "./update-pack.js";

export type SkillUpdatePackBlobV1 = Readonly<{
  readonly skillRef: SkillUpdatePackV1["skillRef"];
  readonly expectedRevision: SkillUpdatePackV1["expectedRevision"];
  readonly provenance: SkillUpdatePackV1["provenance"];
  readonly licenseId: SkillUpdatePackV1["licenseId"];
  readonly idempotencyKey: SkillUpdatePackV1["idempotencyKey"];
  readonly manifest: SkillUpdatePackV1["manifest"];
  readonly contentRef: ExactRef<"result-resource">;
}>;

export type SkillUpdatePackBlobResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillUpdatePackBlobV1 }>
  | Extract<SkillUpdatePackResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "skillRef",
  "expectedRevision",
  "provenance",
  "licenseId",
  "idempotencyKey",
  "manifest",
  "contentRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "content",
  "origin",
  "timeoutMs",
  "requiredSecrets",
  "resources",
  "hashes",
  "contentHash",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): SkillUpdatePackBlobResultV1 {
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

export function validateSkillUpdatePackBlobV1(input: unknown): SkillUpdatePackBlobResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const rewritten = validateSkillUpdatePackV1(
      Object.freeze({
        skillRef: root.get("skillRef"),
        expectedRevision: root.get("expectedRevision"),
        provenance: root.get("provenance"),
        licenseId: root.get("licenseId"),
        idempotencyKey: root.get("idempotencyKey"),
        manifest: root.get("manifest"),
      }),
    );
    if (rewritten.status === "error") return rewritten;
    const contentRef = readExactRef(root.get("contentRef"), RESOURCE_KIND);
    if (!contentRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        skillRef: rewritten.value.skillRef,
        expectedRevision: rewritten.value.expectedRevision,
        provenance: rewritten.value.provenance,
        licenseId: rewritten.value.licenseId,
        idempotencyKey: rewritten.value.idempotencyKey,
        manifest: rewritten.value.manifest,
        contentRef,
      }),
    });
  } catch {
    return invalid();
  }
}
