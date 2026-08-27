import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillIntentRunV1,
  type SkillIntentRunResultV1,
  type SkillIntentRunV1,
} from "./intent-run.js";

export type SkillIntentTurnV1 = Readonly<{
  readonly ref: SkillIntentRunV1["ref"];
  readonly skillRef: SkillIntentRunV1["skillRef"];
  readonly expiresAt: string;
  readonly runRef: SkillIntentRunV1["runRef"];
  readonly turnRef: ExactRef<"turn">;
}>;

export type SkillIntentTurnResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillIntentTurnV1 }>
  | Extract<SkillIntentRunResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "skillRef",
  "expiresAt",
  "runRef",
  "turnRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const TURN_KIND = "turn";

function invalid(): SkillIntentTurnResultV1 {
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

function readTurnRef(input: unknown): ExactRef<"turn"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== TURN_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: TURN_KIND, id, revision });
}

export function validateSkillIntentTurnV1(input: unknown): SkillIntentTurnResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const run = validateSkillIntentRunV1(
      Object.freeze({
        ref: root.get("ref"),
        skillRef: root.get("skillRef"),
        expiresAt: root.get("expiresAt"),
        runRef: root.get("runRef"),
      }),
    );
    if (run.status === "error") return run;
    const turnRef = readTurnRef(root.get("turnRef"));
    if (!turnRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: run.value.ref,
        skillRef: run.value.skillRef,
        expiresAt: run.value.expiresAt,
        runRef: run.value.runRef,
        turnRef,
      }),
    });
  } catch {
    return invalid();
  }
}
