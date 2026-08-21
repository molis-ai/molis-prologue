import {
  validateSubagentSnapshotHoldV1,
  type SubagentSnapshotHoldResultV1,
  type SubagentSnapshotHoldV1,
} from "./snapshot-hold.js";

export type SubagentSnapshotCursorV1 = Readonly<{
  readonly schemaVersion: SubagentSnapshotHoldV1["schemaVersion"];
  readonly ref: SubagentSnapshotHoldV1["ref"];
  readonly revision: SubagentSnapshotHoldV1["revision"];
  readonly state: SubagentSnapshotHoldV1["state"];
  readonly childSessionRef: SubagentSnapshotHoldV1["childSessionRef"];
  readonly childOperationRef: SubagentSnapshotHoldV1["childOperationRef"];
  readonly parentLink: SubagentSnapshotHoldV1["parentLink"];
  readonly budget: SubagentSnapshotHoldV1["budget"];
  readonly pendingRef: SubagentSnapshotHoldV1["pendingRef"];
  readonly eventCursor: string;
}>;

export type SubagentSnapshotCursorResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSnapshotCursorV1 }>
  | Extract<SubagentSnapshotHoldResultV1, { readonly status: "error" }>;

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
  "eventCursor",
] as const);
const FORBIDDEN = Object.freeze([
  "assignmentRef",
  "replayed",
  "frozenResolutionFingerprint",
  "effectiveCapabilityFingerprint",
  "reservedUsage",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SubagentSnapshotCursorResultV1 {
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

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

export function validateSubagentSnapshotCursorV1(
  input: unknown,
): SubagentSnapshotCursorResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 10) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const held = validateSubagentSnapshotHoldV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        revision: root.get("revision"),
        state: root.get("state"),
        childSessionRef: root.get("childSessionRef"),
        childOperationRef: root.get("childOperationRef"),
        parentLink: root.get("parentLink"),
        budget: root.get("budget"),
        pendingRef: root.get("pendingRef"),
      }),
    );
    if (held.status === "error") return held;
    const eventCursor = root.get("eventCursor");
    if (!isIdentityString(eventCursor)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: held.value.schemaVersion,
        ref: held.value.ref,
        revision: held.value.revision,
        state: held.value.state,
        childSessionRef: held.value.childSessionRef,
        childOperationRef: held.value.childOperationRef,
        parentLink: held.value.parentLink,
        budget: held.value.budget,
        pendingRef: held.value.pendingRef,
        eventCursor,
      }),
    });
  } catch {
    return invalid();
  }
}
