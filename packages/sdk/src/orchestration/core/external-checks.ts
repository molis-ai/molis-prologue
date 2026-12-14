import { validateAgainst, type JsonSchema } from "../../model/core/index.js";
import { armBoundedTimeout, awaitWhileActive, createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * A wait on something outside the Runtime, looked at by a checker the App registered (docs/slices/taskboard-collaboration.md,
 * 外部条件：检查器口). The App owns the truth of the thing and who may see it; the Runtime only asks, on a bounded schedule,
 * and never through a model. A checker is read-only: it reports what it sees and changes nothing.
 */

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** How often to look: first after `firstMs`, then doubling up to `maxIntervalMs`; each look bounded by `timeoutMs`; after `maxErrors` unknowns in a row looking stops and the condition is failed. */
export interface CheckSchedule {
  readonly firstMs: number;
  readonly maxIntervalMs: number;
  readonly timeoutMs: number;
  readonly maxErrors: number;
}

export interface ExternalCheck {
  /** A checker the App registered, at this version. */
  readonly checker: { readonly id: string; readonly version: string };
  /** Checked against any App budget and by the checker's own rule when the wait is registered. */
  readonly params: JsonValue;
  /** The thing it looks at, as the App names it. */
  readonly source?: { readonly kind: string; readonly id: string; readonly version?: string };
  /** Within the App's bounds; what is left out takes the bound (a model's wait never sets it). Stored as clamped. */
  readonly schedule?: Partial<CheckSchedule>;
}

/** What the App says of one of its checkers. */
export interface CheckerDescriptor {
  /** It only looks. A checker that may change anything is not one a wait rests on. */
  readonly readOnly: boolean;
  /**
   * The parameters' JSON Schema. The model sees it on `board-wait`, and parameters that do not match it are refused before
   * `checkParams` looks. The check is lenient: keywords outside the subset structured output checks are ignored, so
   * `checkParams` must enforce those itself. Without a schema the parameters stay untyped there.
   */
  readonly params?: Readonly<Record<string, unknown>>;
  /** Why these parameters are not acceptable; `undefined` when they are. */
  checkParams(params: JsonValue): string | undefined;
}

export interface CheckRequest {
  readonly check: ExternalCheck;
  /** The step that waits, at its generation: the App checks, every time, that this may still be looked at for it. */
  readonly scope: { readonly board: string; readonly node: string; readonly generation: number };
  readonly wait: { readonly ref: ExactRef<"wait">; readonly checkGeneration: number };
  /** Which look this is, from 1. */
  readonly attempt: number;
}

export interface CheckerResult {
  readonly status: "pending" | "satisfied" | "failed" | "unknown";
  readonly factAtMs?: number;
  readonly source?: { readonly ref?: string; readonly version?: string };
  readonly note?: string;
  /** The App's check did not pass (the grant was taken back, the install is gone): no more looks; the step needs a person. */
  readonly refused?: { readonly code: string };
}

/** The App's checkers: given to `createRuntime`. Without them a wait cannot rest on anything external. */
export interface ConditionCheckers {
  describe(id: string, version: string): CheckerDescriptor | undefined;
  /** The checkers a model may name, at their versions, so `board-wait` can show each one's parameters. Without it it shows none. */
  list?(): readonly { readonly id: string; readonly version: string }[];
  check(request: CheckRequest, signal: AbortSignal): Promise<CheckerResult>;
}

/** The App's bounds on every external schedule (`config.waits.external`). */
export interface ExternalLimits {
  readonly minFirstMs: number;
  readonly maxIntervalMs: number;
  readonly maxTimeoutMs: number;
  readonly maxErrors: number;
  /** JSON length, no implicit size rejection. */
  readonly maxParamsChars: number;
  /** Display text only. Infinity keeps the complete note. Identifiers are always exact. */
  readonly maxNoteChars?: number;
}

export const DEFAULT_EXTERNAL_LIMITS: ExternalLimits = Object.freeze({
  minFirstMs: 1_000,
  maxIntervalMs: 60 * 60 * 1000,
  maxTimeoutMs: 30_000,
  maxErrors: 5,
  maxParamsChars: Infinity,
  maxNoteChars: 400,
});

/** Where one external condition's looking stands. */
export interface CheckProgress {
  /** Looks made in this generation. */
  readonly attempt: number;
  /** Unknowns in a row. */
  readonly errors: number;
  readonly nextAtMs?: number;
  /** Looking stopped: refused by the App (the wait needs reconciliation), or too many unknowns in a row (the condition failed). */
  readonly stopped?: { readonly code: string };
}

const invalid = (message: string): never => { throw createPrologueError("WAIT_CONDITION_INVALID", message); };
export function checkNote(text: string, max = DEFAULT_EXTERNAL_LIMITS.maxNoteChars!): string {
  if (text.length <= max) return text;
  if (max <= 0) return "";
  const end = max - 1;
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end) + "…";
}

/** A schedule within the App's bounds; what the caller left out takes the bound. */
export function clampSchedule(schedule: Partial<CheckSchedule> | undefined, limits: ExternalLimits): CheckSchedule {
  const number = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
  return {
    firstMs: Math.max(limits.minFirstMs, number(schedule?.firstMs, limits.minFirstMs)),
    maxIntervalMs: Math.min(limits.maxIntervalMs, Math.max(limits.minFirstMs, number(schedule?.maxIntervalMs, limits.maxIntervalMs))),
    timeoutMs: Math.min(limits.maxTimeoutMs, number(schedule?.timeoutMs, limits.maxTimeoutMs)),
    maxErrors: Math.min(limits.maxErrors, Math.max(1, Math.floor(number(schedule?.maxErrors, limits.maxErrors)))),
  };
}

/** The wait after `attempt` looks: the first after `firstMs`, then doubling, never past `maxIntervalMs`. */
export function nextDelay(schedule: CheckSchedule, attempt: number): number {
  return Math.min(schedule.maxIntervalMs, schedule.firstMs * 2 ** Math.min(attempt, 30));
}

/** Registering: the checker is there, at that version, read-only, and takes these parameters. */
export function validateExternal(check: ExternalCheck, checkers: ConditionCheckers | undefined, limits: ExternalLimits): CheckerDescriptor {
  if (checkers === undefined) invalid("This Runtime has no checkers; a wait cannot rest on anything external.");
  const { id, version } = check.checker ?? {};
  if (typeof id !== "string" || typeof version !== "string" || id.length < 1 || version.length < 1) invalid("An external condition names a checker by id and version.");
  let descriptor: CheckerDescriptor | undefined;
  try { descriptor = checkers?.describe(id, version); }
  catch { return invalid("The checker could not provide its current declaration."); }
  if (descriptor === undefined) throw createPrologueError("WAIT_CHECKER_UNKNOWN", `There is no checker ${id}@${version}.`);
  if (descriptor.readOnly !== true) invalid(`Checker ${id}@${version} is not read-only; a wait rests only on checkers that just look.`);
  let text: string | undefined;
  try { text = JSON.stringify(check.params); } catch { text = undefined; }
  if (text === undefined) invalid("A checker's parameters are plain data.");
  if ((text as string).length > limits.maxParamsChars) invalid(`A checker's parameters are at most ${String(limits.maxParamsChars)} characters.`);
  let why: string | undefined;
  try { why = descriptor.checkParams(check.params); }
  catch { return invalid("The checker could not validate the parameters."); }
  if (why !== undefined) invalid(`Checker ${id}@${version} does not take these parameters: ${checkNote(String(why), limits.maxNoteChars)}`);
  return descriptor;
}

/**
 * One look, bounded by the schedule's timeout and the signal. Whatever goes wrong is unknown and says so (`checkerError`):
 * a throw, a timeout, an answer not in the four states. `stop` is set when the App refused.
 */
export async function lookOnce(input: {
  readonly checkers: ConditionCheckers;
  readonly request: CheckRequest;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
  readonly maxNoteChars?: number | undefined;
  readonly nowMs: () => Promise<number>;
}): Promise<{ readonly status: CheckerResult["status"]; readonly atMs: number; readonly factAtMs?: number; readonly source?: { readonly ref?: string; readonly version?: string };
  readonly note?: string; readonly checkerError?: { readonly code: string }; readonly stop?: { readonly code: string } }> {
  const local = new AbortController();
  const signal = AbortSignal.any([input.signal, local.signal]);
  signal.throwIfAborted();
  const disarm = armBoundedTimeout(input.timeoutMs, () => local.abort());
  let raw: unknown;
  let failed = false;
  try {
    raw = await awaitWhileActive(input.checkers.check(input.request, signal), signal);
  } catch {
    failed = true;
  } finally { disarm(); }
  input.signal.throwIfAborted();
  const atMs = await awaitWhileActive(input.nowMs(), input.signal);
  const unknown = (code: string, note: string) => ({
    status: "unknown" as const, atMs, note: checkNote(note, input.maxNoteChars), checkerError: { code },
  });
  if (local.signal.aborted) return unknown("CHECKER_TIMEOUT", `the checker took longer than ${String(input.timeoutMs)} ms`);
  if (failed) return unknown("CHECKER_FAILED", "The read-only checker failed.");
  const result = raw as Partial<CheckerResult> | null | undefined;
  const refused = result?.refused;
  if (refused !== undefined) {
    const code = typeof refused?.code === "string" && refused.code.length > 0 ? refused.code : "CHECKER_REFUSED";
    return { ...unknown(code, "the App no longer lets this be looked at"), stop: { code } };
  }
  const status = result?.status;
  if (status !== "pending" && status !== "satisfied" && status !== "failed" && status !== "unknown") return unknown("CHECKER_INVALID", "the checker's answer is not one of pending, satisfied, failed, unknown");
  const factAtMs = typeof result?.factAtMs === "number" && Number.isFinite(result.factAtMs) ? result.factAtMs : undefined;
  const source = result?.source == null ? undefined : {
    ...(typeof result.source.ref === "string" ? { ref: result.source.ref } : {}),
    ...(typeof result.source.version === "string" ? { version: result.source.version } : {}),
  };
  return {
    status, atMs,
    ...(factAtMs === undefined ? {} : { factAtMs }),
    ...(source === undefined ? {} : { source }),
    ...(typeof result?.note === "string" ? { note: checkNote(result.note, input.maxNoteChars) } : {}),
    ...(status === "unknown" ? { checkerError: { code: "CHECKER_UNKNOWN" } } : {}),
  };
}

/**
 * 登记等待时先按检查器自己给的 schema 核参数（宽容：认不得的关键字不管），对上了才轮到它自己的规则。
 *
 * 逐项转给 App 的那一份，不展开它：App 的检查器可能是一个类的实例，展开会丢掉原型上的方法。
 */
export function checkedAgainstParams(checkers: ConditionCheckers): ConditionCheckers {
  return {
    describe: (id, version) => {
      const descriptor = checkers.describe(id, version);
      const schema = descriptor?.params;
      if (descriptor === undefined || schema === undefined) return descriptor;
      return {
        readOnly: descriptor.readOnly,
        params: schema,
        checkParams: (params) => {
          const bad = validateAgainst(params, schema as JsonSchema);
          if (bad.length > 0) return bad.slice(0, 3).map((one) => `${one.path}: ${one.why}`).join("; ");
          return descriptor.checkParams(params);
        },
      };
    },
    ...(checkers.list === undefined ? {} : { list: () => checkers.list?.() ?? [] }),
    check: (request, signal) => checkers.check(request, signal),
  };
}
