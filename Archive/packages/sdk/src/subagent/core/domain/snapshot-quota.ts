import {
  validateSubagentBudgetV1,
  type SubagentBudgetResultV1,
  type SubagentBudgetValueV1,
} from "./budget.js";
import {
  validateSubagentSnapshotTieV1,
  type SubagentSnapshotTieResultV1,
  type SubagentSnapshotTieV1,
} from "./snapshot-tie.js";

export type SubagentSnapshotQuotaV1 = Readonly<{
  readonly schemaVersion: SubagentSnapshotTieV1["schemaVersion"];
  readonly ref: SubagentSnapshotTieV1["ref"];
  readonly revision: SubagentSnapshotTieV1["revision"];
  readonly state: SubagentSnapshotTieV1["state"];
  readonly childSessionRef: SubagentSnapshotTieV1["childSessionRef"];
  readonly childOperationRef: SubagentSnapshotTieV1["childOperationRef"];
  readonly parentLink: SubagentSnapshotTieV1["parentLink"];
  readonly budget: SubagentBudgetValueV1;
}>;

export type SubagentSnapshotQuotaResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSnapshotQuotaV1 }>
  | Extract<SubagentSnapshotTieResultV1, { readonly status: "error" }>
  | Extract<SubagentBudgetResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "revision",
  "state",
  "childSessionRef",
  "childOperationRef",
  "parentLink",
  "budget",
] as const);
const FORBIDDEN = Object.freeze([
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

function invalid(): SubagentSnapshotQuotaResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

export function validateSubagentSnapshotQuotaV1(input: unknown): SubagentSnapshotQuotaResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const tied = validateSubagentSnapshotTieV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        revision: root.get("revision"),
        state: root.get("state"),
        childSessionRef: root.get("childSessionRef"),
        childOperationRef: root.get("childOperationRef"),
        parentLink: root.get("parentLink"),
      }),
    );
    if (tied.status === "error") return tied;
    const budget = validateSubagentBudgetV1(root.get("budget"));
    if (budget.status === "error") return budget;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: tied.value.schemaVersion,
        ref: tied.value.ref,
        revision: tied.value.revision,
        state: tied.value.state,
        childSessionRef: tied.value.childSessionRef,
        childOperationRef: tied.value.childOperationRef,
        parentLink: tied.value.parentLink,
        budget: budget.value,
      }),
    });
  } catch {
    return invalid();
  }
}
