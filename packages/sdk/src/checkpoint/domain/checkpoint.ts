export type CheckpointStateV1 = "capturing" | "ready" | "failed";
export type CheckpointCommandKindV1 = "begin-capture" | "finish-capture" | "fail-capture";
export type CheckpointErrorCodeV1 = "CHECKPOINT_INPUT_INVALID" | "CHECKPOINT_INVALID_TRANSITION";

export type CheckpointRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly state: CheckpointStateV1;
  readonly revision: number;
}>;

export type CheckpointResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<{ readonly record: CheckpointRecordV1 }> }>
  | Readonly<{ readonly status: "error"; readonly code: CheckpointErrorCodeV1 }>;

const STATES = Object.freeze(["capturing", "ready", "failed"] as const);
const COMMANDS = Object.freeze(["begin-capture", "finish-capture", "fail-capture"] as const);
const ROOT_KEYS = Object.freeze(["record", "command"] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "state", "revision"] as const);
const COMMAND_KEYS = Object.freeze(["kind"] as const);

function invalid(): CheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function badEdge(): CheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INVALID_TRANSITION" as const });
}

function ok(record: CheckpointRecordV1): CheckpointResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record }),
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is CheckpointStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isCommandKind(value: unknown): value is CheckpointCommandKindV1 {
  return typeof value === "string" && (COMMANDS as readonly string[]).includes(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || key === "path") return undefined;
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeRecord(input: unknown): CheckpointRecordV1 | undefined {
  const values = readClosed(input, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isState(state) || !isRevision(revision)) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function decodeCommand(input: unknown): CheckpointCommandKindV1 | undefined {
  const values = readClosed(input, COMMAND_KEYS);
  if (!values) return undefined;
  const kind = values.get("kind");
  return isCommandKind(kind) ? kind : undefined;
}

function nextRevision(revision: number): number | undefined {
  if (revision >= Number.MAX_SAFE_INTEGER) return undefined;
  return revision + 1;
}

function nextRecord(state: CheckpointStateV1, revision: number): CheckpointRecordV1 {
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

export function transitionCheckpointV1(input: unknown): CheckpointResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const kind = decodeCommand(root.get("command"));
    if (!kind) return invalid();
    const rawRecord = root.get("record");
    if (rawRecord === null) {
      if (kind !== "begin-capture") return badEdge();
      return ok(nextRecord("capturing", 1));
    }
    const record = decodeRecord(rawRecord);
    if (!record) return invalid();
    if (kind === "begin-capture") return badEdge();
    if (record.state !== "capturing") return badEdge();
    const revision = nextRevision(record.revision);
    if (revision === undefined) return invalid();
    if (kind === "finish-capture") return ok(nextRecord("ready", revision));
    return ok(nextRecord("failed", revision));
  } catch {
    return invalid();
  }
}
