import type { ExactRef } from "../../../kernel/identity.js";

export type SubagentSnapshotStateV1 =
  | "queued"
  | "claimed"
  | "running"
  | "waiting_input"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type SubagentSnapshotCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"subagent-run">;
  readonly revision: number;
  readonly state: SubagentSnapshotStateV1;
  readonly childSessionRef: ExactRef<"session">;
  readonly childOperationRef: ExactRef<"operation">;
}>;

export type SubagentSnapshotCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSnapshotCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "revision",
  "state",
  "childSessionRef",
  "childOperationRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "parentLink",
  "budget",
  "assignmentRef",
  "replayed",
  "frozenResolutionFingerprint",
  "effectiveCapabilityFingerprint",
  "reservedUsage",
  "eventCursor",
  "pendingRef",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STATES = Object.freeze([
  "queued",
  "claimed",
  "running",
  "waiting_input",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CHILD_KIND = "subagent-run";
const SESSION_KIND = "session";
const OPERATION_KIND = "operation";

function invalid(): SubagentSnapshotCoreResultV1 {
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

function isSnapshotState(value: unknown): value is SubagentSnapshotStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function validateSubagentSnapshotCoreV1(input: unknown): SubagentSnapshotCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (root.get("schemaVersion") !== 1) return invalid();
    const ref = readExactRef(root.get("ref"), CHILD_KIND);
    const childSessionRef = readExactRef(root.get("childSessionRef"), SESSION_KIND);
    const childOperationRef = readExactRef(root.get("childOperationRef"), OPERATION_KIND);
    const revision = root.get("revision");
    const state = root.get("state");
    if (
      !ref ||
      !childSessionRef ||
      !childOperationRef ||
      !isExactRevision(revision) ||
      !isSnapshotState(state)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref,
        revision,
        state,
        childSessionRef,
        childOperationRef,
      }),
    });
  } catch {
    return invalid();
  }
}
