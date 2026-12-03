import { armBoundedTimeout, createPrologueError, type ExactRef } from "../../kernel/core/index.js";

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
  /** Bounded, and checked by the checker's own rule when the wait is registered. */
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

/** The App's bounds on every external schedule (`config.orchestration.waits.external`). */
export interface ExternalLimits {
  readonly minFirstMs: number;
  readonly maxIntervalMs: number;
  readonly maxTimeoutMs: number;
  readonly maxErrors: number;
  readonly maxParamsChars: number;
}

export const DEFAULT_EXTERNAL_LIMITS: ExternalLimits = Object.freeze({
  minFirstMs: 1_000,
  maxIntervalMs: 60 * 60 * 1000,
  maxTimeoutMs: 30_000,
  maxErrors: 5,
  maxParamsChars: 4_000,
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
const MAX_NOTE_CHARS = 400;
const MAX_REF_CHARS = 200;
const bounded = (text: string, max = MAX_NOTE_CHARS): string => text.length > max ? `${text.slice(0, max - 1)}…` : text;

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
export function validateExternal(check: ExternalCheck, checkers: ConditionCheckers | undefined, limits: ExternalLimits): void {
  if (checkers === undefined) invalid("This Runtime has no checkers; a wait cannot rest on anything external.");
  const { id, version } = check.checker ?? {};
  if (typeof id !== "string" || typeof version !== "string" || id.length < 1 || version.length < 1) invalid("An external condition names a checker by id and version.");
  const descriptor = checkers?.describe(id, version);
  if (descriptor === undefined) throw createPrologueError("WAIT_CHECKER_UNKNOWN", `There is no checker ${id}@${version}.`);
  if (descriptor.readOnly !== true) invalid(`Checker ${id}@${version} is not read-only; a wait rests only on checkers that just look.`);
  let text: string | undefined;
  try { text = JSON.stringify(check.params); } catch { text = undefined; }
  if (text === undefined) invalid("A checker's parameters are plain data.");
  if ((text as string).length > limits.maxParamsChars) invalid(`A checker's parameters are at most ${String(limits.maxParamsChars)} characters.`);
  const why = descriptor.checkParams(check.params);
  if (why !== undefined) invalid(`Checker ${id}@${version} does not take these parameters: ${bounded(String(why))}`);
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
  readonly nowMs: () => Promise<number>;
}): Promise<{ readonly status: CheckerResult["status"]; readonly atMs: number; readonly factAtMs?: number; readonly source?: { readonly ref?: string; readonly version?: string };
  readonly note?: string; readonly checkerError?: { readonly code: string }; readonly stop?: { readonly code: string } }> {
  const timeoutMs = input.timeoutMs;
  const local = new AbortController();
  const onOuterAbort = (): void => { local.abort(input.signal.reason); };
  if (input.signal.aborted) {
    local.abort(input.signal.reason);
  } else {
    input.signal.addEventListener("abort", onOuterAbort, { once: true });
  }
  let disarm: (() => void) | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    disarm = armBoundedTimeout(timeoutMs, () => {
      // 先结算 timeout 再中止局部信号，确保超时归类为 CHECKER_TIMEOUT 同时立刻停止后台检查器。
      resolve("timeout");
      local.abort();
    });
  });
  let raw: unknown;
  try {
    const checkPromise = Promise.resolve().then(() => input.checkers.check(input.request, local.signal));
    checkPromise.catch(() => undefined);
    raw = await Promise.race([checkPromise, timedOut]);
  } catch (error) {
    raw = { thrown: error };
  } finally {
    disarm?.();
    input.signal.removeEventListener("abort", onOuterAbort);
  }
  const atMs = await input.nowMs();
  const unknown = (code: string, note: string) => ({ status: "unknown" as const, atMs, note: bounded(note), checkerError: { code } });
  if (raw === "timeout") return unknown("CHECKER_TIMEOUT", `the checker took longer than ${String(timeoutMs)} ms`);
  if (raw !== null && typeof raw === "object" && "thrown" in raw) {
    const thrown = (raw as { thrown: unknown }).thrown;
    return unknown("CHECKER_FAILED", `the checker failed: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
  }
  const result = raw as Partial<CheckerResult> | null | undefined;
  const refused = result?.refused;
  if (refused !== undefined) {
    const code = typeof refused.code === "string" && refused.code.length > 0 ? bounded(refused.code, 64) : "CHECKER_REFUSED";
    return { ...unknown(code, "the App no longer lets this be looked at"), stop: { code } };
  }
  const status = result?.status;
  if (status !== "pending" && status !== "satisfied" && status !== "failed" && status !== "unknown") return unknown("CHECKER_INVALID", "the checker's answer is not one of pending, satisfied, failed, unknown");
  const factAtMs = typeof result?.factAtMs === "number" && Number.isFinite(result.factAtMs) ? result.factAtMs : undefined;
  const source = result?.source === undefined ? undefined : {
    ...(typeof result.source.ref === "string" ? { ref: bounded(result.source.ref, MAX_REF_CHARS) } : {}),
    ...(typeof result.source.version === "string" ? { version: bounded(result.source.version, MAX_REF_CHARS) } : {}),
  };
  return {
    status, atMs,
    ...(factAtMs === undefined ? {} : { factAtMs }),
    ...(source === undefined ? {} : { source }),
    ...(typeof result?.note === "string" ? { note: bounded(result.note) } : {}),
    ...(status === "unknown" ? { checkerError: { code: "CHECKER_UNKNOWN" } } : {}),
  };
}
