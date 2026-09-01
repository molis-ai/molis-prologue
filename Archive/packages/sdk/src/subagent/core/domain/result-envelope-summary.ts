import {
  validateSubagentResultEnvelopeResourcesV1,
  type SubagentResultEnvelopeResourcesResultV1,
  type SubagentResultEnvelopeResourcesV1,
} from "./result-envelope-resources.js";

export type SubagentResultEnvelopeSummaryV1 = Readonly<{
  readonly schemaVersion: SubagentResultEnvelopeResourcesV1["schemaVersion"];
  readonly childRef: SubagentResultEnvelopeResourcesV1["childRef"];
  readonly assignmentRef: SubagentResultEnvelopeResourcesV1["assignmentRef"];
  readonly outcome: SubagentResultEnvelopeResourcesV1["outcome"];
  readonly evidenceRefs: SubagentResultEnvelopeResourcesV1["evidenceRefs"];
  readonly resourceRefs: SubagentResultEnvelopeResourcesV1["resourceRefs"];
  readonly summary: string;
}>;

export type SubagentResultEnvelopeSummaryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentResultEnvelopeSummaryV1 }>
  | Extract<SubagentResultEnvelopeResourcesResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "childRef",
  "assignmentRef",
  "outcome",
  "evidenceRefs",
  "resourceRefs",
  "summary",
] as const);
const FORBIDDEN = Object.freeze([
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
const SUMMARY_LIMIT = 8192;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SubagentResultEnvelopeSummaryResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSummaryIdentity(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 0 &&
    utf8Length(value) <= SUMMARY_LIMIT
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

export function validateSubagentResultEnvelopeSummaryV1(
  input: unknown,
): SubagentResultEnvelopeSummaryResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const resourced = validateSubagentResultEnvelopeResourcesV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        childRef: root.get("childRef"),
        assignmentRef: root.get("assignmentRef"),
        outcome: root.get("outcome"),
        evidenceRefs: root.get("evidenceRefs"),
        resourceRefs: root.get("resourceRefs"),
      }),
    );
    if (resourced.status === "error") return resourced;
    const summary = root.get("summary");
    if (!isSummaryIdentity(summary)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: resourced.value.schemaVersion,
        childRef: resourced.value.childRef,
        assignmentRef: resourced.value.assignmentRef,
        outcome: resourced.value.outcome,
        evidenceRefs: resourced.value.evidenceRefs,
        resourceRefs: resourced.value.resourceRefs,
        summary,
      }),
    });
  } catch {
    return invalid();
  }
}
