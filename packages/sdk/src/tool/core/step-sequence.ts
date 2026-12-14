import { armBoundedTimeout, errorFromUnknown, redactPublicText } from "../../kernel/core/index.js";
import { receiptText, rethrowStepInterruption, runWithStepReceipts, withPriorSteps, type StepOutput, type StepReceipt } from "./step-failure.js";

interface ToolStep {
  readonly id: string;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

interface StepCallReceipt extends StepReceipt {
  readonly state: "succeeded" | "failed";
}

/** A stopped plan can include many successful calls. It must never be restarted from step one. */
export class StepStop extends Error {
  constructor(readonly stepId: string, readonly why: string, readonly kind: "failed" | "cancelled") {
    super(why);
  }
}

// Scheduling cadence only. A long plan must let pending cancellation events run.
const stepsPerYield = 4096;

/** The caller owns syntax and preflight. Only this loop starts calls and records their outcomes. */
export async function runToolSequence<S extends { readonly id: string }>(input: {
  readonly steps: Iterable<S>;
  /** A structural loop visit can advance the plan without starting a tool. */
  readonly prepare: (step: S, calls: number) => ToolStep | undefined;
  readonly run: (step: ToolStep) => Promise<StepOutput>;
  readonly completed?: (id: string, text: string) => void;
  readonly beforeStep?: (id: string, check: () => void) => Promise<void>;
  readonly signal?: AbortSignal | undefined;
  readonly cancelled?: (() => boolean) | undefined;
}) {
  const { signal, cancelled } = input;
  const calls: StepCallReceipt[] = [];
  const check = (id: string) => {
    if (signal?.aborted || cancelled?.()) throw new StepStop(id, "cancelled before this step", "cancelled");
  };
  let sinceYield = 0;
  try {
    await runWithStepReceipts(signal, () => calls, async () => {
      for (const visit of input.steps) {
        if ((signal || cancelled) && ++sinceYield >= stepsPerYield) {
          sinceYield = 0;
          await new Promise<void>(resume => armBoundedTimeout(0, resume, { keepAlive: true }));
        }
        check(visit.id);
        if (input.beforeStep) {
          await input.beforeStep(visit.id, () => check(visit.id));
          check(visit.id);
        }
        let step: ToolStep | undefined;
        try {
          step = input.prepare(visit, calls.length);
        } catch (error) {
          if (error instanceof StepStop || !calls.length) throw error;
          throw withPriorSteps(errorFromUnknown(error), calls, false);
        }
        if (!step) continue;
        const { id: stepId, tool } = step;
        let output: StepOutput;
        try {
          output = await input.run(Object.freeze(step));
        } catch (error) {
          rethrowStepInterruption(error, calls);
          const text = redactPublicText(error instanceof Error ? error.message : String(error));
          calls.push({ stepId, tool, state: "failed", text });
          throw new StepStop(stepId, text, "failed");
        }
        const receipt = receiptText(output);
        calls.push({ stepId, tool, state: "succeeded", ...receipt });
        input.completed?.(stepId, receipt.text);
      }
    });
    return { calls: Object.freeze(calls) };
  } catch (error) {
    if (!(error instanceof StepStop)) throw error;
    return { calls: Object.freeze(calls), stop: error };
  }
}
