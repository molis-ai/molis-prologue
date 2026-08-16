export type ToolScheduleConcurrencyKindV1 = "parallel" | "serial";

export type ToolScheduleCallV1 = Readonly<{
  readonly logicalIndex: number;
  readonly concurrency: Readonly<{ readonly kind: ToolScheduleConcurrencyKindV1 }>;
  readonly lockKeys: readonly string[];
  readonly ref: string;
}>;

export type ToolScheduleWaveV1 = Readonly<{
  readonly ordinal: number;
  readonly refs: readonly string[];
}>;

export type ToolScheduleValueV1 = Readonly<{
  readonly waves: readonly ToolScheduleWaveV1[];
}>;

export type ToolScheduleResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ToolScheduleValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "TOOL_SCHEDULE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["calls"] as const);
const CALL_KEYS = Object.freeze(["logicalIndex", "concurrency", "lockKeys", "ref"] as const);
const CONCURRENCY_KEYS = Object.freeze(["kind"] as const);
const KINDS = Object.freeze(["parallel", "serial"] as const);

function invalid(): ToolScheduleResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_SCHEDULE_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLogicalIndex(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function isRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && !value.includes("\0");
}

function isLockKey(value: unknown): value is string {
  return isRef(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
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

function decodeConcurrency(input: unknown): ToolScheduleConcurrencyKindV1 | undefined {
  const values = readClosed(input, CONCURRENCY_KEYS);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) return undefined;
  return kind as ToolScheduleConcurrencyKindV1;
}

function decodeLockKeys(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const keys: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < input.length; index += 1) {
    const key = input[index];
    if (!isLockKey(key) || seen.has(key)) return undefined;
    seen.add(key);
    keys.push(key);
  }
  return Object.freeze(keys);
}

function decodeCall(input: unknown): ToolScheduleCallV1 | undefined {
  const values = readClosed(input, CALL_KEYS);
  if (!values) return undefined;
  const logicalIndex = values.get("logicalIndex");
  const kind = decodeConcurrency(values.get("concurrency"));
  const lockKeys = decodeLockKeys(values.get("lockKeys"));
  const ref = values.get("ref");
  if (!isLogicalIndex(logicalIndex) || kind === undefined || !lockKeys || !isRef(ref)) {
    return undefined;
  }
  return Object.freeze({
    logicalIndex,
    concurrency: Object.freeze({ kind }),
    lockKeys,
    ref,
  });
}

function decodeCalls(input: unknown): ToolScheduleCallV1[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const calls: ToolScheduleCallV1[] = [];
  const indexes = new Set<number>();
  const refs = new Set<string>();
  for (let index = 0; index < input.length; index += 1) {
    const call = decodeCall(input[index]);
    if (!call) return undefined;
    if (indexes.has(call.logicalIndex) || refs.has(call.ref)) return undefined;
    indexes.add(call.logicalIndex);
    refs.add(call.ref);
    calls.push(call);
  }
  return calls;
}

function conflicts(left: ToolScheduleCallV1, right: ToolScheduleCallV1): boolean {
  if (left.concurrency.kind === "serial" || right.concurrency.kind === "serial") return true;
  const rightKeys = new Set(right.lockKeys);
  for (const key of left.lockKeys) {
    if (rightKeys.has(key)) return true;
  }
  return false;
}

function conflictsWithWave(call: ToolScheduleCallV1, wave: readonly ToolScheduleCallV1[]): boolean {
  for (const member of wave) {
    if (conflicts(call, member)) return true;
  }
  return false;
}

function freezeWave(ordinal: number, members: readonly ToolScheduleCallV1[]): ToolScheduleWaveV1 {
  const refs = members
    .slice()
    .sort((left, right) => left.logicalIndex - right.logicalIndex)
    .map((member) => member.ref);
  return Object.freeze({
    ordinal,
    refs: Object.freeze(refs),
  });
}

export function classifyToolScheduleV1(input: unknown): ToolScheduleResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const calls = decodeCalls(root.get("calls"));
    if (!calls) return invalid();
    const ordered = calls.slice().sort((left, right) => left.logicalIndex - right.logicalIndex);
    const waves: ToolScheduleCallV1[][] = [];
    for (const call of ordered) {
      const current = waves.length === 0 ? undefined : waves[waves.length - 1];
      if (current === undefined || conflictsWithWave(call, current)) {
        waves.push([call]);
        continue;
      }
      current.push(call);
    }
    const value = Object.freeze({
      waves: Object.freeze(waves.map((members, index) => freezeWave(index + 1, members))),
    });
    return Object.freeze({ status: "ok" as const, value });
  } catch {
    return invalid();
  }
}
