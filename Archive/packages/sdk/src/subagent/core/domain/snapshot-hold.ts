import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSubagentSnapshotQuotaV1,
  type SubagentSnapshotQuotaResultV1,
  type SubagentSnapshotQuotaV1,
} from "./snapshot-quota.js";

export type SubagentSnapshotHoldV1 = Readonly<{
  readonly schemaVersion: SubagentSnapshotQuotaV1["schemaVersion"];
  readonly ref: SubagentSnapshotQuotaV1["ref"];
  readonly revision: SubagentSnapshotQuotaV1["revision"];
  readonly state: SubagentSnapshotQuotaV1["state"];
  readonly childSessionRef: SubagentSnapshotQuotaV1["childSessionRef"];
  readonly childOperationRef: SubagentSnapshotQuotaV1["childOperationRef"];
  readonly parentLink: SubagentSnapshotQuotaV1["parentLink"];
  readonly budget: SubagentSnapshotQuotaV1["budget"];
  readonly pendingRef: ExactRef<"pending">;
}>;

export type SubagentSnapshotHoldResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSnapshotHoldV1 }>
  | Extract<SubagentSnapshotQuotaResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "revision",
  "state",
  "childSessionRef",
  "childOperationRef",
  "parentLink",
  "budget",
  "pendingRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "assignmentRef",
  "replayed",
  "frozenResolutionFingerprint",
  "effectiveCapabilityFingerprint",
  "reservedUsage",
  "eventCursor",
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
const PENDING_KIND = "pending";

function invalid(): SubagentSnapshotHoldResultV1 {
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

function readPendingRef(input: unknown): ExactRef<"pending"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== PENDING_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: PENDING_KIND, id, revision });
}

export function validateSubagentSnapshotHoldV1(input: unknown): SubagentSnapshotHoldResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const quota = validateSubagentSnapshotQuotaV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        revision: root.get("revision"),
        state: root.get("state"),
        childSessionRef: root.get("childSessionRef"),
        childOperationRef: root.get("childOperationRef"),
        parentLink: root.get("parentLink"),
        budget: root.get("budget"),
      }),
    );
    if (quota.status === "error") return quota;
    const pendingRef = readPendingRef(root.get("pendingRef"));
    if (!pendingRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: quota.value.schemaVersion,
        ref: quota.value.ref,
        revision: quota.value.revision,
        state: quota.value.state,
        childSessionRef: quota.value.childSessionRef,
        childOperationRef: quota.value.childOperationRef,
        parentLink: quota.value.parentLink,
        budget: quota.value.budget,
        pendingRef,
      }),
    });
  } catch {
    return invalid();
  }
}
