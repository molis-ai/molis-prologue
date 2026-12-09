import { createPrologueError, errorFromUnknown, redactPublicText, type PrologueError } from "../../kernel/core/index.js";

const unknownWriteErrors = new WeakSet<object>();

/** Only the invoker's effect check creates this evidence. Never mark the executor's reusable error object. */
export function verifiedUnknownWrite(error: unknown): PrologueError {
  const mapped = errorFromUnknown(error);
  const verified = createPrologueError(mapped.code, redactPublicText(mapped.safeMessage), mapped);
  unknownWriteErrors.add(verified);
  return verified;
}

export function isUnknownWriteError(error: unknown): boolean {
  return typeof error === "object" && error !== null && unknownWriteErrors.has(error);
}

interface StepReceipt {
  readonly stepId: string;
  readonly tool: string;
  readonly text: string;
}

/** Preserve the original control signal and sanitized receipts across script/recipe boundaries. */
export function rethrowStepInterruption(error: unknown, prior: readonly StepReceipt[]): void {
  const mapped = errorFromUnknown(error);
  const verified = isUnknownWriteError(error);
  if (!verified && mapped.code !== "EFFECT_RECONCILE_REQUIRED" && mapped.code !== "CANCELLED") return;
  if (prior.length === 0) throw error;
  throw withPriorSteps(mapped, prior, verified);
}

function withPriorSteps(mapped: PrologueError, prior: readonly StepReceipt[], verified: boolean): PrologueError {
  const receipts = prior.map((step) => {
    const text = redactPublicText(step.text);
    return Object.freeze({
      stepId: redactPublicText(step.stepId),
      tool: redactPublicText(step.tool),
      state: "succeeded" as const,
      text: text.length > 160 ? text.slice(0, 160).toWellFormed() + "…" : text,
    });
  });
  const summary = receipts.map((one) => `${one.stepId} (${one.tool}): ${one.text}`).join("; ");
  const enriched = createPrologueError(mapped.code,
    `${redactPublicText(mapped.safeMessage)} (prior steps already ran and were not undone: ${summary})`, mapped);
  Object.defineProperty(enriched, "priorCalls", { value: Object.freeze(receipts) });
  if (verified) unknownWriteErrors.add(enriched);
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
    if (signal.reason instanceof ToolTimeout) snapshots.get(signal.reason)?.prior.push(...prior());
  };
  signal.addEventListener("abort", capture, { once: true });
  try { return await run(); }
  finally { signal.removeEventListener("abort", capture); }
}
