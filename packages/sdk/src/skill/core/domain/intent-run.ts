import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillIntentCoreV1,
  type SkillIntentCoreResultV1,
  type SkillIntentCoreV1,
} from "./intent-core.js";

export type SkillIntentRunV1 = Readonly<{
  readonly ref: SkillIntentCoreV1["ref"];
  readonly skillRef: SkillIntentCoreV1["skillRef"];
  readonly expiresAt: string;
  readonly runRef: ExactRef<"agent-run">;
}>;

export type SkillIntentRunResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillIntentRunV1 }>
  | Extract<SkillIntentCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["ref", "skillRef", "expiresAt", "runRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "turnRef",
  "ownerFingerprint",
  "argsHash",
  "contentHash",
  "effectivePermissionHash",
  "state",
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
const RUN_KIND = "agent-run";

function invalid(): SkillIntentRunResultV1 {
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

function readRunRef(input: unknown): ExactRef<"agent-run"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== RUN_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: RUN_KIND, id, revision });
}

export function validateSkillIntentRunV1(input: unknown): SkillIntentRunResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateSkillIntentCoreV1(
      Object.freeze({
        ref: root.get("ref"),
        skillRef: root.get("skillRef"),
        expiresAt: root.get("expiresAt"),
      }),
    );
    if (core.status === "error") return core;
    const runRef = readRunRef(root.get("runRef"));
    if (!runRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: core.value.ref,
        skillRef: core.value.skillRef,
        expiresAt: core.value.expiresAt,
        runRef,
      }),
    });
  } catch {
    return invalid();
  }
}
