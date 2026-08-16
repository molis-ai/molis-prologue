export type ToolCallExecuteStateV1 =
  | "authorized"
  | "dispatching"
  | "observing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type ToolCallExternalOutcomeV1 = "none" | "not-dispatched" | "known-in-flight" | "unknown";
export type ToolCallSettleOutcomeV1 = "succeeded" | "failed" | "cancelled";
export type ToolCallExecuteErrorCodeV1 = "TOOL_CALL_INPUT_INVALID" | "TOOL_CALL_INVALID_TRANSITION";

export type ToolCallExecuteCommandV1 =
  | Readonly<{ readonly kind: "begin-dispatch" }>
  | Readonly<{ readonly kind: "begin-observe" }>
  | Readonly<{ readonly kind: "settle"; readonly outcome: ToolCallSettleOutcomeV1 }>
  | Readonly<{ readonly kind: "mark-unknown" }>;

export type ToolCallExecuteRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly state: ToolCallExecuteStateV1;
  readonly revision: number;
}>;

export type ToolCallExecuteFactsV1 = Readonly<{
  readonly externalOutcome: ToolCallExternalOutcomeV1;
}>;

export type ToolCallExecuteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<{ readonly record: ToolCallExecuteRecordV1 }> }>
  | Readonly<{ readonly status: "error"; readonly code: ToolCallExecuteErrorCodeV1 }>;

const STATES = Object.freeze([
  "authorized",
  "dispatching",
  "observing",
  "succeeded",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);
const TERMINAL = Object.freeze([
  "succeeded",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);
const OUTCOMES = Object.freeze(["none", "not-dispatched", "known-in-flight", "unknown"] as const);
const SETTLE_OUTCOMES = Object.freeze(["succeeded", "failed", "cancelled"] as const);
const BARE_KINDS = Object.freeze(["begin-dispatch", "begin-observe", "mark-unknown"] as const);
const ROOT_KEYS = Object.freeze(["record", "command", "facts"] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "state", "revision"] as const);
const COMMAND_REQUIRED = Object.freeze(["kind"] as const);
const COMMAND_OPTIONAL = Object.freeze(["outcome"] as const);
const FACTS_KEYS = Object.freeze(["externalOutcome"] as const);

function invalid(): ToolCallExecuteResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_CALL_INPUT_INVALID" as const });
}

function badEdge(): ToolCallExecuteResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_CALL_INVALID_TRANSITION" as const });
}

function ok(record: ToolCallExecuteRecordV1): ToolCallExecuteResultV1 {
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

function isState(value: unknown): value is ToolCallExecuteStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isOutcome(value: unknown): value is ToolCallExternalOutcomeV1 {
  return typeof value === "string" && (OUTCOMES as readonly string[]).includes(value);
}

function isSettleOutcome(value: unknown): value is ToolCallSettleOutcomeV1 {
  return typeof value === "string" && (SETTLE_OUTCOMES as readonly string[]).includes(value);
}

function isBareKind(value: unknown): value is "begin-dispatch" | "begin-observe" | "mark-unknown" {
  return typeof value === "string" && (BARE_KINDS as readonly string[]).includes(value);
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

function isTerminal(state: ToolCallExecuteStateV1): boolean {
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
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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

function decodeRecord(input: unknown): ToolCallExecuteRecordV1 | undefined {
  const values = readClosed(input, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isState(state) || !isRevision(revision)) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function decodeCommand(input: unknown): ToolCallExecuteCommandV1 | undefined {
  const values = readClosed(input, COMMAND_REQUIRED, COMMAND_OPTIONAL);
  if (!values) return undefined;
  const kind = values.get("kind");
  const hasOutcome = values.has("outcome");
  if (kind === "settle") {
    const outcome = values.get("outcome");
    if (!hasOutcome || !isSettleOutcome(outcome)) return undefined;
    return Object.freeze({ kind: "settle" as const, outcome });
  }
  if (!isBareKind(kind) || hasOutcome) return undefined;
  return Object.freeze({ kind });
}

function decodeFacts(input: unknown): ToolCallExecuteFactsV1 | undefined {
  const values = readClosed(input, FACTS_KEYS);
  if (!values) return undefined;
  const externalOutcome = values.get("externalOutcome");
  if (!isOutcome(externalOutcome)) return undefined;
  return Object.freeze({ externalOutcome });
}

function nextRevision(revision: number): number | undefined {
  if (revision >= Number.MAX_SAFE_INTEGER) return undefined;
  return revision + 1;
}

function nextRecord(state: ToolCallExecuteStateV1, revision: number): ToolCallExecuteRecordV1 {
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function apply(
  record: ToolCallExecuteRecordV1,
  command: ToolCallExecuteCommandV1,
  facts: ToolCallExecuteFactsV1,
): ToolCallExecuteResultV1 {
  if (isTerminal(record.state)) return badEdge();
  const revision = nextRevision(record.revision);
  if (revision === undefined) return invalid();
  if (command.kind === "begin-dispatch") {
    if (record.state !== "authorized" || facts.externalOutcome !== "none") return badEdge();
    return ok(nextRecord("dispatching", revision));
  }
  if (command.kind === "begin-observe") {
    if (record.state !== "dispatching" || facts.externalOutcome !== "known-in-flight") return badEdge();
    return ok(nextRecord("observing", revision));
  }
  if (command.kind === "mark-unknown") {
    if (
      (record.state !== "dispatching" && record.state !== "observing") ||
      facts.externalOutcome !== "unknown"
    ) {
      return badEdge();
    }
    return ok(nextRecord("reconciliation-required", revision));
  }
  if (command.outcome === "succeeded") {
    if (record.state !== "observing" || facts.externalOutcome !== "none") return badEdge();
    return ok(nextRecord("succeeded", revision));
  }
  if (command.outcome === "cancelled") {
    if (record.state !== "dispatching" || facts.externalOutcome !== "not-dispatched") return badEdge();
    return ok(nextRecord("cancelled", revision));
  }
  if (record.state === "observing" && facts.externalOutcome === "none") {
    return ok(nextRecord("failed", revision));
  }
  if (record.state === "dispatching" && facts.externalOutcome === "not-dispatched") {
    return ok(nextRecord("failed", revision));
  }
  return badEdge();
}

export function transitionToolCallExecuteV1(input: unknown): ToolCallExecuteResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const command = decodeCommand(root.get("command"));
    if (!command) return invalid();
    const facts = decodeFacts(root.get("facts"));
    if (!facts) return invalid();
    if (root.get("record") === null) return invalid();
    const record = decodeRecord(root.get("record"));
    if (!record) return invalid();
    return apply(record, command, facts);
  } catch {
    return invalid();
  }
}
