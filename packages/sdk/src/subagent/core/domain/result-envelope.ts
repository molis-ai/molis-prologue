import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifySubagentResultOutcomeV1,
  type SubagentResultOutcomeResultV1,
  type SubagentResultOutcomeV1,
} from "./result-outcome.js";

export type SubagentResultEnvelopeCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly childRef: ExactRef<"subagent-run">;
  readonly assignmentRef: ExactRef<"task-assignment">;
  readonly outcome: SubagentResultOutcomeV1;
}>;

export type SubagentResultEnvelopeCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentResultEnvelopeCoreV1 }>
  | Extract<SubagentResultOutcomeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "childRef",
  "assignmentRef",
  "outcome",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "summary",
  "structuredResultRef",
  "evidenceRefs",
  "resourceRefs",
  "usage",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "store",
  "journal",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CHILD_KIND = "subagent-run";
const ASSIGNMENT_KIND = "task-assignment";

function invalid(): SubagentResultEnvelopeCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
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

export function validateSubagentResultEnvelopeCoreV1(
  input: unknown,
): SubagentResultEnvelopeCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const classified = classifySubagentResultOutcomeV1(
      Object.freeze({ outcome: root.get("outcome") }),
    );
    if (classified.status === "error") return classified;
    const childRef = readExactRef(root.get("childRef"), CHILD_KIND);
    const assignmentRef = readExactRef(root.get("assignmentRef"), ASSIGNMENT_KIND);
    if (!childRef || !assignmentRef || root.get("schemaVersion") !== 1) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        childRef,
        assignmentRef,
        outcome: classified.value.outcome,
      }),
    });
  } catch {
    return invalid();
  }
}
