import { createPrologueError, errorFromUnknown, redactPublicText, type PrologueError } from "../../kernel/core/index.js";

// Execution facts survive a nested interruption. Never parse or trust a formatted error for these.
const progress = new WeakMap<object, { readonly unknownWrite: boolean; readonly completed: number }>();

/** Only the invoker's effect check creates this evidence. Never mark the executor's reusable error object. */
export function verifiedUnknownWrite(error: unknown): PrologueError {
  const mapped = errorFromUnknown(error);
  const verified = createPrologueError(mapped.code, redactPublicText(mapped.safeMessage), mapped);
  progress.set(verified, { unknownWrite: true, completed: progress.get(mapped)?.completed ?? 0 });
  return verified;
}

export function isUnknownWriteError(error: unknown): boolean {
  return typeof error === "object" && error !== null && progress.get(error)?.unknownWrite === true;
}

/** A scoped result can be consumed within its execution, but not copied into a detached error. */
export type StepOutput = string | { readonly scopedText: string };

const scoped = Symbol("scoped step result");
export function receiptText(output: StepOutput) {
  return typeof output === "string" ? { text: output } : { text: output.scopedText, [scoped]: true as const };
}

export interface StepReceipt {
  readonly stepId: string;
  readonly tool: string;
  readonly text: string;
  readonly [scoped]?: true;
}

/** Preserve the original control signal and sanitized receipts across script/recipe boundaries. */
export function rethrowStepInterruption(error: unknown, prior: readonly StepReceipt[]): void {
  const mapped = errorFromUnknown(error);
  const verified = isUnknownWriteError(error);
  if (!verified && mapped.code !== "EFFECT_RECONCILE_REQUIRED" && mapped.code !== "CANCELLED" && mapped.code !== "AGENT_BUDGET_EXCEEDED") return;
  if (prior.length === 0) throw error;
  throw withPriorSteps(mapped, prior, verified);
}

export function withPriorSteps(mapped: PrologueError, prior: readonly StepReceipt[], verified: boolean): PrologueError {
  // Later calls can use earlier output as input. Preserve their outcome even when no preview is safe.
  let protectedInput = false;
  const summary = prior.map(step => {
    protectedInput ||= step[scoped] === true;
    const text = protectedInput ? "succeeded" : redactPublicText(step.text);
    const preview = text.length > 160 ? text.slice(0, 160).toWellFormed() + "…" : text;
    return `${redactPublicText(step.stepId)} (${redactPublicText(step.tool)}): ${preview}`;
  }).join("; ");
  const nested = progress.get(mapped)?.completed ?? 0;
  // Nested error messages may themselves include previews of a value supplied by a parent.
  const reason = !protectedInput ? redactPublicText(mapped.safeMessage)
    : verified || mapped.code === "EFFECT_RECONCILE_REQUIRED"
      ? "The interrupted operation requires reconciliation. Do not repeat it."
      : "The operation was interrupted.";
  const extra = protectedInput && nested ? ` ${nested} nested ${nested === 1 ? "step" : "steps"} also completed.` : "";
  const enriched = createPrologueError(mapped.code,
    `${reason} (prior steps already ran and were not undone: ${summary})${extra}`, mapped);
  progress.set(enriched, { unknownWrite: verified, completed: prior.length + nested });
  return enriched;
}

// Abort notification is synchronous. A bounded interpreter records already completed steps and
// the executing leaf checks its own Effect before the outer timer returns its observation.
interface DeadlineSnapshot {
  readonly prior: StepReceipt[];
  readonly pending: (() => boolean)[];
}
const snapshots = new WeakMap<ToolTimeout, DeadlineSnapshot>();

export class ToolTimeout extends Error {
  readonly code = "TOOL_TIMEOUT";
  constructor(message: string) {
    super(message);
    snapshots.set(this, { prior: [], pending: [] });
  }
}

export function checkTimeoutWrite(reason: ToolTimeout, check: () => boolean): void {
  snapshots.get(reason)?.pending.push(check);
}

export function timeoutFailure(reason: ToolTimeout): PrologueError {
  const mapped = createPrologueError("TOOL_TIMEOUT", reason.message);
  const captured = snapshots.get(reason);
  const verified = captured?.pending.some((pending) => pending()) === true;
  if (captured?.prior.length) return withPriorSteps(mapped, captured.prior, verified);
  return verified ? verifiedUnknownWrite(mapped) : mapped;
}

export async function runWithStepReceipts<T>(signal: AbortSignal | undefined,
  prior: () => readonly StepReceipt[], run: () => Promise<T>): Promise<T> {
  if (signal === undefined) return run();
  const capture = (): void => {
    if (!(signal.reason instanceof ToolTimeout)) return;
    const captured = snapshots.get(signal.reason);
    if (captured) for (const step of prior()) captured.prior.push(step);
  };
  signal.addEventListener("abort", capture, { once: true });
  try { return await run(); }
  finally { signal.removeEventListener("abort", capture); }
}
