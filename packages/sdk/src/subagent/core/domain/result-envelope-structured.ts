import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSubagentResultEnvelopeSummaryV1,
  type SubagentResultEnvelopeSummaryResultV1,
  type SubagentResultEnvelopeSummaryV1,
} from "./result-envelope-summary.js";

export type SubagentResultEnvelopeStructuredV1 = Readonly<{
  readonly schemaVersion: SubagentResultEnvelopeSummaryV1["schemaVersion"];
  readonly childRef: SubagentResultEnvelopeSummaryV1["childRef"];
  readonly assignmentRef: SubagentResultEnvelopeSummaryV1["assignmentRef"];
  readonly outcome: SubagentResultEnvelopeSummaryV1["outcome"];
  readonly evidenceRefs: SubagentResultEnvelopeSummaryV1["evidenceRefs"];
  readonly resourceRefs: SubagentResultEnvelopeSummaryV1["resourceRefs"];
  readonly summary: SubagentResultEnvelopeSummaryV1["summary"];
  readonly structuredResultRef: ExactRef<"result-resource">;
}>;

export type SubagentResultEnvelopeStructuredResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentResultEnvelopeStructuredV1 }>
  | Extract<SubagentResultEnvelopeSummaryResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "childRef",
  "assignmentRef",
  "outcome",
  "evidenceRefs",
  "resourceRefs",
  "summary",
  "structuredResultRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const RESOURCE_KIND = "result-resource";

function invalid(): SubagentResultEnvelopeStructuredResultV1 {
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

export function validateSubagentResultEnvelopeStructuredV1(
  input: unknown,
): SubagentResultEnvelopeStructuredResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const summarized = validateSubagentResultEnvelopeSummaryV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        childRef: root.get("childRef"),
        assignmentRef: root.get("assignmentRef"),
        outcome: root.get("outcome"),
        evidenceRefs: root.get("evidenceRefs"),
        resourceRefs: root.get("resourceRefs"),
        summary: root.get("summary"),
      }),
    );
    if (summarized.status === "error") return summarized;
    const structuredResultRef = readExactRef(root.get("structuredResultRef"), RESOURCE_KIND);
    if (!structuredResultRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: summarized.value.schemaVersion,
        childRef: summarized.value.childRef,
        assignmentRef: summarized.value.assignmentRef,
        outcome: summarized.value.outcome,
        evidenceRefs: summarized.value.evidenceRefs,
        resourceRefs: summarized.value.resourceRefs,
        summary: summarized.value.summary,
        structuredResultRef,
      }),
    });
  } catch {
    return invalid();
  }
}
