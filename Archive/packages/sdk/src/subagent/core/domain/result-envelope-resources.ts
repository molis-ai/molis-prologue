import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSubagentResultEnvelopeEvidenceV1,
  type SubagentResultEnvelopeEvidenceResultV1,
  type SubagentResultEnvelopeEvidenceV1,
} from "./result-envelope-evidence.js";

export type SubagentResultEnvelopeResourcesV1 = Readonly<{
  readonly schemaVersion: SubagentResultEnvelopeEvidenceV1["schemaVersion"];
  readonly childRef: SubagentResultEnvelopeEvidenceV1["childRef"];
  readonly assignmentRef: SubagentResultEnvelopeEvidenceV1["assignmentRef"];
  readonly outcome: SubagentResultEnvelopeEvidenceV1["outcome"];
  readonly evidenceRefs: SubagentResultEnvelopeEvidenceV1["evidenceRefs"];
  readonly resourceRefs: readonly ExactRef<"result-resource">[];
}>;

export type SubagentResultEnvelopeResourcesResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentResultEnvelopeResourcesV1 }>
  | Extract<SubagentResultEnvelopeEvidenceResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "childRef",
  "assignmentRef",
  "outcome",
  "evidenceRefs",
  "resourceRefs",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "summary",
  "structuredResultRef",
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
const ARRAY_LIMIT = 64;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): SubagentResultEnvelopeResourcesResultV1 {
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

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function readExactRefArray<K extends string>(
  value: unknown,
  kind: K,
): readonly ExactRef<K>[] | undefined {
  const raw = readDenseArray(value, ARRAY_LIMIT);
  if (raw === undefined) return undefined;
  const items: ExactRef<K>[] = [];
  for (const item of raw) {
    const ref = readExactRef(item, kind);
    if (!ref) return undefined;
    items.push(ref);
  }
  return Object.freeze(items);
}

export function validateSubagentResultEnvelopeResourcesV1(
  input: unknown,
): SubagentResultEnvelopeResourcesResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const evidenced = validateSubagentResultEnvelopeEvidenceV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        childRef: root.get("childRef"),
        assignmentRef: root.get("assignmentRef"),
        outcome: root.get("outcome"),
        evidenceRefs: root.get("evidenceRefs"),
      }),
    );
    if (evidenced.status === "error") return evidenced;
    const resourceRefs = readExactRefArray(root.get("resourceRefs"), RESOURCE_KIND);
    if (!resourceRefs) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: evidenced.value.schemaVersion,
        childRef: evidenced.value.childRef,
        assignmentRef: evidenced.value.assignmentRef,
        outcome: evidenced.value.outcome,
        evidenceRefs: evidenced.value.evidenceRefs,
        resourceRefs,
      }),
    });
  } catch {
    return invalid();
  }
}
