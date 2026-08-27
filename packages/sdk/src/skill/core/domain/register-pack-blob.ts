import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillRegisterPackV1,
  type SkillRegisterPackResultV1,
  type SkillRegisterPackV1,
} from "./register-pack.js";

export type SkillRegisterPackBlobV1 = Readonly<{
  readonly origin: SkillRegisterPackV1["origin"];
  readonly provenance: SkillRegisterPackV1["provenance"];
  readonly licenseId: SkillRegisterPackV1["licenseId"];
  readonly idempotencyKey: SkillRegisterPackV1["idempotencyKey"];
  readonly manifest: SkillRegisterPackV1["manifest"];
  readonly contentRef: ExactRef<"result-resource">;
}>;

export type SkillRegisterPackBlobResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillRegisterPackBlobV1 }>
  | Extract<SkillRegisterPackResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "origin",
  "provenance",
  "licenseId",
  "idempotencyKey",
  "manifest",
  "contentRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "content",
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

function invalid(): SkillRegisterPackBlobResultV1 {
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

export function validateSkillRegisterPackBlobV1(input: unknown): SkillRegisterPackBlobResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const packed = validateSkillRegisterPackV1(
      Object.freeze({
        origin: root.get("origin"),
        provenance: root.get("provenance"),
        licenseId: root.get("licenseId"),
        idempotencyKey: root.get("idempotencyKey"),
        manifest: root.get("manifest"),
      }),
    );
    if (packed.status === "error") return packed;
    const contentRef = readExactRef(root.get("contentRef"), RESOURCE_KIND);
    if (!contentRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        origin: packed.value.origin,
        provenance: packed.value.provenance,
        licenseId: packed.value.licenseId,
        idempotencyKey: packed.value.idempotencyKey,
        manifest: packed.value.manifest,
        contentRef,
      }),
    });
  } catch {
    return invalid();
  }
}
