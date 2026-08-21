import {
  validateParentLinkV1,
  type ParentLinkResultV1,
  type ParentLinkValueV1,
} from "./parent-link.js";
import {
  validateSubagentSnapshotCoreV1,
  type SubagentSnapshotCoreResultV1,
  type SubagentSnapshotCoreV1,
} from "./snapshot-core.js";

export type SubagentSnapshotTieV1 = Readonly<{
  readonly schemaVersion: SubagentSnapshotCoreV1["schemaVersion"];
  readonly ref: SubagentSnapshotCoreV1["ref"];
  readonly revision: SubagentSnapshotCoreV1["revision"];
  readonly state: SubagentSnapshotCoreV1["state"];
  readonly childSessionRef: SubagentSnapshotCoreV1["childSessionRef"];
  readonly childOperationRef: SubagentSnapshotCoreV1["childOperationRef"];
  readonly parentLink: ParentLinkValueV1;
}>;

export type SubagentSnapshotTieResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSnapshotTieV1 }>
  | Extract<SubagentSnapshotCoreResultV1, { readonly status: "error" }>
  | Extract<ParentLinkResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "revision",
  "state",
  "childSessionRef",
  "childOperationRef",
  "parentLink",
] as const);
const FORBIDDEN = Object.freeze([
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

function invalid(): SubagentSnapshotTieResultV1 {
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

export function validateSubagentSnapshotTieV1(input: unknown): SubagentSnapshotTieResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const snap = validateSubagentSnapshotCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        revision: root.get("revision"),
        state: root.get("state"),
        childSessionRef: root.get("childSessionRef"),
        childOperationRef: root.get("childOperationRef"),
      }),
    );
    if (snap.status === "error") return snap;
    const linked = validateParentLinkV1(root.get("parentLink"));
    if (linked.status === "error") return linked;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: snap.value.schemaVersion,
        ref: snap.value.ref,
        revision: snap.value.revision,
        state: snap.value.state,
        childSessionRef: snap.value.childSessionRef,
        childOperationRef: snap.value.childOperationRef,
        parentLink: linked.value,
      }),
    });
  } catch {
    return invalid();
  }
}
