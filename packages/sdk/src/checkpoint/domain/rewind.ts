export type RewindStateV1 =
  | "prepared"
  | "awaiting_approval"
  | "dispatching"
  | "completed"
  | "failed"
  | "reconciliation_required";

export type RewindBareKindV1 = "prepare-rewind" | "request-approval" | "begin-dispatch" | "mark-unknown";
export type RewindSettleOutcomeV1 = "completed" | "failed";
export type RewindErrorCodeV1 = "REWIND_INPUT_INVALID" | "REWIND_INVALID_TRANSITION";

export type RewindCommandV1 =
  | Readonly<{ readonly kind: "prepare-rewind" | "request-approval" | "begin-dispatch" | "mark-unknown" }>
  | Readonly<{ readonly kind: "settle-rewind"; readonly outcome: RewindSettleOutcomeV1 }>;

export type RewindRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly state: RewindStateV1;
  readonly revision: number;
}>;

export type RewindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<{ readonly record: RewindRecordV1 }> }>
  | Readonly<{ readonly status: "error"; readonly code: RewindErrorCodeV1 }>;

const STATES = Object.freeze([
  "prepared",
  "awaiting_approval",
  "dispatching",
  "completed",
  "failed",
  "reconciliation_required",
] as const);
const BARE_KINDS = Object.freeze([
  "prepare-rewind",
  "request-approval",
  "begin-dispatch",
  "mark-unknown",
] as const);
const TERMINAL = Object.freeze(["completed", "failed", "reconciliation_required"] as const);
const ROOT_KEYS = Object.freeze(["record", "command"] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "state", "revision"] as const);
const COMMAND_REQUIRED = Object.freeze(["kind"] as const);
const COMMAND_OPTIONAL = Object.freeze(["outcome"] as const);

function invalid(): RewindResultV1 {
  return Object.freeze({ status: "error" as const, code: "REWIND_INPUT_INVALID" as const });
}

function badEdge(): RewindResultV1 {
  return Object.freeze({ status: "error" as const, code: "REWIND_INVALID_TRANSITION" as const });
}

function ok(record: RewindRecordV1): RewindResultV1 {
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

function isState(value: unknown): value is RewindStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isBareKind(value: unknown): value is RewindBareKindV1 {
  return typeof value === "string" && (BARE_KINDS as readonly string[]).includes(value);
}

function isOutcome(value: unknown): value is RewindSettleOutcomeV1 {
  return value === "completed" || value === "failed";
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

function isTerminal(state: RewindStateV1): boolean {
  return (TERMINAL as readonly string[]).includes(state);
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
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

function decodeRecord(input: unknown): RewindRecordV1 | undefined {
  const values = readClosed(input, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isState(state) || !isRevision(revision)) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function decodeCommand(input: unknown): RewindCommandV1 | undefined {
  const values = readClosed(input, COMMAND_REQUIRED, COMMAND_OPTIONAL);
  if (!values) return undefined;
  const kind = values.get("kind");
  const hasOutcome = values.has("outcome");
  if (kind === "settle-rewind") {
    const outcome = values.get("outcome");
    if (!hasOutcome || !isOutcome(outcome)) return undefined;
    return Object.freeze({ kind: "settle-rewind" as const, outcome });
  }
  if (!isBareKind(kind) || hasOutcome) return undefined;
  return Object.freeze({ kind });
}

function nextRevision(revision: number): number | undefined {
  if (revision >= Number.MAX_SAFE_INTEGER) return undefined;
  return revision + 1;
}

function nextRecord(state: RewindStateV1, revision: number): RewindRecordV1 {
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function apply(record: RewindRecordV1, command: RewindCommandV1): RewindResultV1 {
  if (command.kind === "prepare-rewind") return badEdge();
  if (isTerminal(record.state)) return badEdge();
  const revision = nextRevision(record.revision);
  if (revision === undefined) return invalid();
  if (command.kind === "request-approval") {
    return record.state === "prepared" ? ok(nextRecord("awaiting_approval", revision)) : badEdge();
  }
  if (command.kind === "begin-dispatch") {
    return record.state === "awaiting_approval" ? ok(nextRecord("dispatching", revision)) : badEdge();
  }
  if (command.kind === "mark-unknown") {
    return record.state === "dispatching" ? ok(nextRecord("reconciliation_required", revision)) : badEdge();
  }
  if (command.kind !== "settle-rewind") return badEdge();
  return record.state === "dispatching" ? ok(nextRecord(command.outcome, revision)) : badEdge();
}

export function transitionRewindV1(input: unknown): RewindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const command = decodeCommand(root.get("command"));
    if (!command) return invalid();
    const rawRecord = root.get("record");
    if (rawRecord === null) {
      if (command.kind !== "prepare-rewind") return badEdge();
      return ok(nextRecord("prepared", 1));
    }
    const record = decodeRecord(rawRecord);
    if (!record) return invalid();
    return apply(record, command);
  } catch {
    return invalid();
  }
}
