export type VerificationModeV1 = "on" | "off";
export type VerificationStateV1 =
  | "verifying"
  | "passed"
  | "skipped"
  | "failed"
  | "repair-available"
  | "budget-exhausted";

export type VerificationBareKindV1 = "mark-pass" | "mark-fail" | "exhaust-budget";
export type VerificationErrorCodeV1 = "VERIFICATION_INPUT_INVALID" | "VERIFICATION_INVALID_TRANSITION";

export type VerificationCommandV1 =
  | Readonly<{ readonly kind: "begin-verify"; readonly mode: VerificationModeV1 }>
  | Readonly<{ readonly kind: VerificationBareKindV1 }>;

export type VerificationRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly mode: VerificationModeV1;
  readonly state: VerificationStateV1;
  readonly revision: number;
}>;

export type VerificationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<{ readonly record: VerificationRecordV1 }> }>
  | Readonly<{ readonly status: "error"; readonly code: VerificationErrorCodeV1 }>;

const MODES = Object.freeze(["on", "off"] as const);
const STATES = Object.freeze([
  "verifying",
  "passed",
  "skipped",
  "failed",
  "repair-available",
  "budget-exhausted",
] as const);
const BARE_KINDS = Object.freeze(["mark-pass", "mark-fail", "exhaust-budget"] as const);
const TERMINAL = Object.freeze([
  "passed",
  "skipped",
  "failed",
  "repair-available",
  "budget-exhausted",
] as const);
const ROOT_KEYS = Object.freeze(["record", "command", "facts"] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "mode", "state", "revision"] as const);
const COMMAND_REQUIRED = Object.freeze(["kind"] as const);
const COMMAND_OPTIONAL = Object.freeze(["mode"] as const);
const FACTS_OPTIONAL = Object.freeze(["budgetReservable"] as const);

function invalid(): VerificationResultV1 {
  return Object.freeze({ status: "error" as const, code: "VERIFICATION_INPUT_INVALID" as const });
}

function badEdge(): VerificationResultV1 {
  return Object.freeze({ status: "error" as const, code: "VERIFICATION_INVALID_TRANSITION" as const });
}

function ok(record: VerificationRecordV1): VerificationResultV1 {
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

function isMode(value: unknown): value is VerificationModeV1 {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

function isState(value: unknown): value is VerificationStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isBareKind(value: unknown): value is VerificationBareKindV1 {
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

function isTerminal(state: VerificationStateV1): boolean {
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

function decodeRecord(input: unknown): VerificationRecordV1 | undefined {
  const values = readClosed(input, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const mode = values.get("mode");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isMode(mode) || !isState(state) || !isRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1 as const, mode, state, revision });
}

function decodeCommand(input: unknown): VerificationCommandV1 | undefined {
  const values = readClosed(input, COMMAND_REQUIRED, COMMAND_OPTIONAL);
  if (!values) return undefined;
  const kind = values.get("kind");
  const hasMode = values.has("mode");
  if (kind === "begin-verify") {
    const mode = values.get("mode");
    if (!hasMode || !isMode(mode)) return undefined;
    return Object.freeze({ kind: "begin-verify" as const, mode });
  }
  if (!isBareKind(kind) || hasMode) return undefined;
  return Object.freeze({ kind });
}

function decodeFacts(
  input: unknown,
  kind: VerificationCommandV1["kind"],
): Readonly<{ budgetReservable?: boolean }> | undefined {
  if (kind === "mark-fail") {
    const values = readClosed(input, ["budgetReservable"]);
    if (!values) return undefined;
    const budgetReservable = values.get("budgetReservable");
    if (typeof budgetReservable !== "boolean") return undefined;
    return Object.freeze({ budgetReservable });
  }
  const values = readClosed(input, []);
  return values ? Object.freeze({}) : undefined;
}

function nextRevision(revision: number): number | undefined {
  if (revision >= Number.MAX_SAFE_INTEGER) return undefined;
  return revision + 1;
}

function nextRecord(
  mode: VerificationModeV1,
  state: VerificationStateV1,
  revision: number,
): VerificationRecordV1 {
  return Object.freeze({ schemaVersion: 1 as const, mode, state, revision });
}

function apply(
  record: VerificationRecordV1,
  command: VerificationCommandV1,
  facts: Readonly<{ budgetReservable?: boolean }>,
): VerificationResultV1 {
  if (command.kind === "begin-verify") return badEdge();
  if (isTerminal(record.state) || record.state !== "verifying") return badEdge();
  const revision = nextRevision(record.revision);
  if (revision === undefined) return invalid();
  if (command.kind === "mark-pass") return ok(nextRecord(record.mode, "passed", revision));
  if (command.kind === "exhaust-budget") return ok(nextRecord(record.mode, "budget-exhausted", revision));
  const nextState = facts.budgetReservable === true ? "repair-available" : "failed";
  return ok(nextRecord(record.mode, nextState, revision));
}

export function transitionVerificationV1(input: unknown): VerificationResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const command = decodeCommand(root.get("command"));
    if (!command) return invalid();
    const facts = decodeFacts(root.get("facts"), command.kind);
    if (!facts) return invalid();
    const rawRecord = root.get("record");
    if (rawRecord === null) {
      if (command.kind !== "begin-verify") return badEdge();
      const state = command.mode === "off" ? "skipped" : "verifying";
      return ok(nextRecord(command.mode, state, 1));
    }
    const record = decodeRecord(rawRecord);
    if (!record) return invalid();
    return apply(record, command, facts);
  } catch {
    return invalid();
  }
}
