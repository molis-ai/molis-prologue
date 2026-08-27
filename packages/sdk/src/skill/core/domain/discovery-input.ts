import type { ExactRef } from "../../../kernel/identity.js";

import {
  validateSkillDiscoveryBudgetV1,
  type SkillDiscoveryBudgetErrorCodeV1,
  type SkillDiscoveryBudgetV1,
} from "./discovery-budget.js";

export type SkillDiscoveryInputV1 = Readonly<{
  readonly sourceRef: ExactRef<"skill-source">;
  readonly ignoreSnapshotRef: ExactRef<"ignore-snapshot">;
  readonly maxEntries: SkillDiscoveryBudgetV1["maxEntries"];
  readonly maxBytes: SkillDiscoveryBudgetV1["maxBytes"];
}>;

export type SkillDiscoveryInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillDiscoveryInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillDiscoveryBudgetErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "sourceRef",
  "ignoreSnapshotRef",
  "maxEntries",
  "maxBytes",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deadlineAt",
  "abortSignal",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "manifest",
  "origin",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const SOURCE_KIND = "skill-source";
const IGNORE_KIND = "ignore-snapshot";

function invalid(): SkillDiscoveryInputResultV1 {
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

function readExactRef<K extends string>(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateSkillDiscoveryInputV1(input: unknown): SkillDiscoveryInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const budget = validateSkillDiscoveryBudgetV1(
      Object.freeze({
        maxEntries: root.get("maxEntries"),
        maxBytes: root.get("maxBytes"),
      }),
    );
    if (budget.status === "error") return budget;
    const sourceRef = readExactRef(root.get("sourceRef"), SOURCE_KIND);
    if (!sourceRef) return invalid();
    const ignoreSnapshotRef = readExactRef(root.get("ignoreSnapshotRef"), IGNORE_KIND);
    if (!ignoreSnapshotRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        sourceRef,
        ignoreSnapshotRef,
        maxEntries: budget.value.maxEntries,
        maxBytes: budget.value.maxBytes,
      }),
    });
  } catch {
    return invalid();
  }
}
