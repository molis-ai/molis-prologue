import { classifyToolCompletionOrderV1 } from "../domain/completion-order.js";
import { classifyToolScheduleV1 } from "../domain/schedule.js";
import { classifyToolSiblingCancelV1 } from "../domain/sibling-cancel.js";

export const TOOL_WAVE_ERROR_CODES = Object.freeze([
  "TOOL_SCHEDULE_INPUT_INVALID",
  "TOOL_DISPATCH_UNAVAILABLE",
] as const);

export type ToolWaveErrorCode = (typeof TOOL_WAVE_ERROR_CODES)[number];

export type ToolWaveError = Readonly<{
  name: "ToolWaveError";
  code: ToolWaveErrorCode;
  category: "validation" | "unavailable";
  retryable: false;
  recovery: "none";
}>;

export type ToolWaveResultV1 =
  | Readonly<{
    status: "dispatched";
    waves: readonly Readonly<{ ordinal: number; refs: readonly string[] }>[];
    dispatchRefs: readonly string[];
    cancelRefs: readonly string[];
    commitRefs: readonly string[];
  }>
  | Readonly<{ status: "rejected"; error: ToolWaveError }>;

const READ_BUILTINS = Object.freeze(["read-file", "search-files"] as const);
const LATER_BUILTINS = Object.freeze([
  "read-file",
  "search-files",
  "write-file",
  "run-command",
  "web-fetch",
  "ask-user",
] as const);
const ENVELOPE_KEYS = Object.freeze(["calls", "siblingFailurePolicy", "invoke"] as const);
const CALL_KEYS = Object.freeze([
  "logicalIndex",
  "concurrency",
  "lockKeys",
  "ref",
  "builtinId",
] as const);
const CALL_OPTIONAL = Object.freeze(["payload"] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "fetch",
  "execute",
  "grant",
  "fingerprint",
  "Date",
] as const);
const INVOKE_RESULT_KEYS = Object.freeze(["status", "occurredAtMs"] as const);
const INVOKE_STATUSES = Object.freeze(["succeeded", "failed"] as const);
const POLICIES = Object.freeze(["continue", "cancel-siblings"] as const);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type WaveCallV1 = Readonly<{
  logicalIndex: number;
  concurrency: Readonly<{ kind: "parallel" | "serial" }>;
  lockKeys: readonly string[];
  ref: string;
  builtinId: string;
  payload?: unknown;
}>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) freezeDeep(descriptor.value);
  }
  return Object.freeze(value);
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function hasForbidden(keys: readonly string[]): boolean {
  return keys.some((key) => (FORBIDDEN as readonly string[]).includes(key));
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  for (const key of keys) {
    if (!allow.has(key)) return key;
  }
  return undefined;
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

function isOccurredAt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function reject(code: ToolWaveErrorCode): ToolWaveResultV1 {
  return freezeDeep({
    status: "rejected" as const,
    error: {
      name: "ToolWaveError" as const,
      code,
      category: code === "TOOL_DISPATCH_UNAVAILABLE" ? "unavailable" as const : "validation" as const,
      retryable: false as const,
      recovery: "none" as const,
    },
  });
}

function decodeConcurrency(input: unknown): Readonly<{ kind: "parallel" | "serial" }> | undefined {
  const object = readClosedObject(input);
  if (!object || object.keys.length !== 1 || object.keys[0] !== "kind") return undefined;
  const kind = object.values.get("kind");
  if (kind !== "parallel" && kind !== "serial") return undefined;
  return Object.freeze({ kind });
}

function decodeLockKeys(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (!isRef(item) || seen.has(item)) return undefined;
    seen.add(item);
    keys.push(item);
  }
  return Object.freeze(keys);
}

function decodeCall(input: unknown): WaveCallV1 | undefined {
  const object = readClosedObject(input);
  if (!object || hasForbidden(object.keys)) return undefined;
  const allow = new Set<string>([...CALL_KEYS, ...CALL_OPTIONAL]);
  if (extraKey(object.keys, allow) !== undefined) return undefined;
  for (const key of CALL_KEYS) {
    if (!object.values.has(key)) return undefined;
  }
  const logicalIndex = object.values.get("logicalIndex");
  const concurrency = decodeConcurrency(object.values.get("concurrency"));
  const lockKeys = decodeLockKeys(object.values.get("lockKeys"));
  const ref = object.values.get("ref");
  const builtinId = object.values.get("builtinId");
  if (
    !isLogicalIndex(logicalIndex) ||
    !concurrency ||
    !lockKeys ||
    !isRef(ref) ||
    !isRef(builtinId)
  ) {
    return undefined;
  }
  const call: {
    logicalIndex: number;
    concurrency: Readonly<{ kind: "parallel" | "serial" }>;
    lockKeys: readonly string[];
    ref: string;
    builtinId: string;
    payload?: unknown;
  } = { logicalIndex, concurrency, lockKeys, ref, builtinId };
  if (object.values.has("payload")) call.payload = object.values.get("payload");
  return Object.freeze(call);
}

function decodeCalls(input: unknown): WaveCallV1[] | undefined {
  if (!Array.isArray(input) || input.length < 1) return undefined;
  const calls: WaveCallV1[] = [];
  const refs = new Set<string>();
  const indexes = new Set<number>();
  for (const item of input) {
    const call = decodeCall(item);
    if (!call || refs.has(call.ref) || indexes.has(call.logicalIndex)) return undefined;
    refs.add(call.ref);
    indexes.add(call.logicalIndex);
    calls.push(call);
  }
  return calls;
}

function isPolicy(value: unknown): value is "continue" | "cancel-siblings" {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
}

function readInvoke(input: unknown): ((payload: unknown) => Promise<unknown>) | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const method = Reflect.get(input, "invoke");
    if (typeof method !== "function") return undefined;
    return (payload: unknown) => Promise.resolve(method.call(input, payload));
  } catch {
    return undefined;
  }
}

function decodeInvokeResult(input: unknown): Readonly<{
  status: "succeeded" | "failed";
  occurredAtMs: number;
}> | undefined {
  const object = readClosedObject(input);
  if (!object) return undefined;
  if (extraKey(object.keys, new Set(INVOKE_RESULT_KEYS)) !== undefined) return undefined;
  const status = object.values.get("status");
  const occurredAtMs = object.values.get("occurredAtMs");
  if (
    typeof status !== "string" ||
    !(INVOKE_STATUSES as readonly string[]).includes(status) ||
    !isOccurredAt(occurredAtMs)
  ) {
    return undefined;
  }
  return Object.freeze({
    status: status as "succeeded" | "failed",
    occurredAtMs,
  });
}

function scheduleCalls(calls: readonly WaveCallV1[]): ReturnType<typeof classifyToolScheduleV1> {
  return classifyToolScheduleV1(Object.freeze({
    calls: Object.freeze(calls.map((call) => Object.freeze({
      logicalIndex: call.logicalIndex,
      concurrency: call.concurrency,
      lockKeys: call.lockKeys,
      ref: call.ref,
    }))),
  }));
}

function isRead(id: string): boolean {
  return (READ_BUILTINS as readonly string[]).includes(id);
}

function isLaterAllowed(id: string): boolean {
  return (LATER_BUILTINS as readonly string[]).includes(id);
}

function resolveWaveCalls(
  refs: readonly string[],
  byRef: ReadonlyMap<string, WaveCallV1>,
): WaveCallV1[] | undefined {
  const resolved: WaveCallV1[] = [];
  for (const ref of refs) {
    const call = byRef.get(ref);
    if (!call) return undefined;
    resolved.push(call);
  }
  return resolved;
}

export async function dispatchToolWaveV1(input: unknown): Promise<ToolWaveResultV1> {
  const object = readClosedObject(input);
  if (!object || hasForbidden(object.keys)) return reject("TOOL_SCHEDULE_INPUT_INVALID");
  if (extraKey(object.keys, new Set(ENVELOPE_KEYS)) !== undefined) {
    return reject("TOOL_SCHEDULE_INPUT_INVALID");
  }
  for (const key of ENVELOPE_KEYS) {
    if (!object.values.has(key)) return reject("TOOL_SCHEDULE_INPUT_INVALID");
  }
  const calls = decodeCalls(object.values.get("calls"));
  const policy = object.values.get("siblingFailurePolicy");
  const invoke = readInvoke(object.values.get("invoke"));
  if (!calls || !isPolicy(policy) || !invoke) return reject("TOOL_SCHEDULE_INPUT_INVALID");
  const scheduled = scheduleCalls(calls);
  if (scheduled.status !== "ok") return reject("TOOL_SCHEDULE_INPUT_INVALID");
  const waves = scheduled.value.waves;
  if (waves[0] === undefined) return reject("TOOL_SCHEDULE_INPUT_INVALID");
  const byRef = new Map(calls.map((call) => [call.ref, call]));
  for (let ordinal = 0; ordinal < waves.length; ordinal += 1) {
    const wave = waves[ordinal];
    if (wave === undefined) return reject("TOOL_SCHEDULE_INPUT_INVALID");
    const waveCalls = resolveWaveCalls(wave.refs, byRef);
    if (!waveCalls) return reject("TOOL_SCHEDULE_INPUT_INVALID");
    if (ordinal === 0) {
      if (waveCalls.some((call) => !isRead(call.builtinId))) {
        return reject("TOOL_DISPATCH_UNAVAILABLE");
      }
    } else if (waveCalls.some((call) => !isLaterAllowed(call.builtinId))) {
      return reject("TOOL_DISPATCH_UNAVAILABLE");
    }
  }
  const dispatchRefs: string[] = [];
  const completions: Array<Readonly<{ ref: string; logicalIndex: number; occurredAtMs: number }>> = [];
  for (const wave of waves) {
    const currentCalls = resolveWaveCalls(wave.refs, byRef);
    if (!currentCalls) return reject("TOOL_SCHEDULE_INPUT_INVALID");
    const siblings: Array<Readonly<{ ref: string; dispatched: boolean }>> = currentCalls.map((call) =>
      Object.freeze({ ref: call.ref, dispatched: false }),
    );
    for (let index = 0; index < currentCalls.length; index += 1) {
      const call = currentCalls[index];
      if (call === undefined) return reject("TOOL_SCHEDULE_INPUT_INVALID");
      const payload: {
        ref: string;
        builtinId: string;
        payload?: unknown;
      } = { ref: call.ref, builtinId: call.builtinId };
      if ("payload" in call) payload.payload = call.payload;
      let raw: unknown;
      try {
        raw = await invoke(Object.freeze(payload));
      } catch {
        return reject("TOOL_SCHEDULE_INPUT_INVALID");
      }
      const result = decodeInvokeResult(raw);
      if (!result) return reject("TOOL_SCHEDULE_INPUT_INVALID");
      dispatchRefs.push(call.ref);
      siblings[index] = Object.freeze({ ref: call.ref, dispatched: true });
      if (result.status === "succeeded") {
        completions.push(Object.freeze({
          ref: call.ref,
          logicalIndex: call.logicalIndex,
          occurredAtMs: result.occurredAtMs,
        }));
        continue;
      }
      const cancel = classifyToolSiblingCancelV1(Object.freeze({
        siblingFailurePolicy: policy,
        siblings: Object.freeze(siblings.map((item) => Object.freeze({ ...item }))),
      }));
      if (cancel.status !== "ok") return reject("TOOL_SCHEDULE_INPUT_INVALID");
      const ordered = classifyToolCompletionOrderV1(Object.freeze({
        completions: Object.freeze(completions),
      }));
      if (ordered.status !== "ok") return reject("TOOL_SCHEDULE_INPUT_INVALID");
      return freezeDeep({
        status: "dispatched" as const,
        waves,
        dispatchRefs: Object.freeze(dispatchRefs),
        cancelRefs: cancel.value.cancelRefs,
        commitRefs: ordered.value.commitRefs,
      });
    }
  }
  const ordered = classifyToolCompletionOrderV1(Object.freeze({
    completions: Object.freeze(completions),
  }));
  if (ordered.status !== "ok") return reject("TOOL_SCHEDULE_INPUT_INVALID");
  return freezeDeep({
    status: "dispatched" as const,
    waves,
    dispatchRefs: Object.freeze(dispatchRefs),
    cancelRefs: Object.freeze([] as const),
    commitRefs: ordered.value.commitRefs,
  });
}
