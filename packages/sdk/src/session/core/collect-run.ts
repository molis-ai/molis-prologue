import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent, ToolCall, UsageReceipt } from "../../model/core/index.js";
import { isTerminalEventType, type Run, type TerminalRunState } from "./run.js";

interface RunCollected {
  readonly ref: ExactRef<"run">;
  /** Collected text; when `truncated`, cut at the caller's `maxTextChars`. */
  readonly text: string;
  readonly reportedModels: readonly string[];
  readonly usage: readonly UsageReceipt[];
  /**
   * The model's tool calls in ledger order, arguments exactly as parsed (never re-encoded as text). A single call
   * that declared `start.tools` gets them back here unexecuted; a failed terminal still carries the calls it rejected.
   */
  readonly toolCalls: readonly ToolCall[];
}

/**
 * What one observation of a Run saw. `truncated: true` means the caller's bounds were reached first:
 * collection stopped there, while the Run itself kept running toward its own terminal.
 */
export type RunCompletion =
  | (RunCollected & {
    readonly state: TerminalRunState;
    readonly terminal: Extract<ModelEvent, { type: TerminalRunState }>;
    readonly truncated?: undefined;
  })
  | (RunCollected & { readonly truncated: true; readonly state?: undefined; readonly terminal?: undefined });

/** Observe one original Run, including committed replay. Does not start, retry or bill a model call. */
export function collectRun(run: Run, options: {
  readonly signal: AbortSignal;
  readonly maxTextChars: number;
  readonly maxEvents: number;
  readonly onEvent?: (event: ModelEvent) => void;
}): Promise<RunCompletion> {
  for (const limit of [options.maxTextChars, options.maxEvents]) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Run collection bounds must be positive safe integers.");
    }
  }
  return new Promise((resolve, reject) => {
    // collecting → (truncated →) done. After truncation the caller's signal still cancels the Run until it ends.
    let phase: "collecting" | "truncated" | "done" = "collecting";
    let detach: (() => void) | undefined, text = "", count = 0;
    const models = new Set<string>(), usage: UsageReceipt[] = [], toolCalls: ToolCall[] = [];
    const release = () => { phase = "done"; options.signal.removeEventListener("abort", abort); detach?.(); };
    const stop = (error: unknown) => {
      if (phase === "done") return;
      const collecting = phase === "collecting";
      release();
      void run.cancel().catch(() => undefined);
      if (collecting) reject(error);
    };
    const abort = () => stop(options.signal.reason);
    options.signal.addEventListener("abort", abort, { once: true });
    if (options.signal.aborted) { abort(); return; }
    // Reaching the caller's bounds only ends collection; the Run is not cancelled.
    const truncate = () => {
      phase = "truncated";
      resolve({ ref: run.ref, text, reportedModels: [...models], usage, toolCalls, truncated: true });
    };
    try {
      detach = run.subscribe(event => {
        if (phase === "done") return;
        if (phase === "truncated") {
          // Keep watching only to release the signal once the Run reaches its own terminal.
          if (isTerminalEventType(event.type)) release();
          return;
        }
        try {
          if (++count > options.maxEvents) { truncate(); return; }
          if (event.type === "text-delta" && text.length + event.text.length > options.maxTextChars) {
            const room = options.maxTextChars - text.length;
            const cut =
              room > 0 && isHighSurrogate(event.text.charCodeAt(room - 1))
                ? room - 1
                : room;
            text += event.text.slice(0, cut);
            truncate();
            return;
          }
          if (event.type === "text-delta") text += event.text;
          if (event.type === "model-reported") models.add(event.model);
          if (event.type === "usage-recorded") usage.push(event.receipt);
          if (event.type === "tool-call") toolCalls.push(event.call);
          options.onEvent?.(event);
          // The observer may synchronously abort; never turn that cancellation into completion.
          if (phase !== "collecting") return;
          if (isTerminalEventType(event.type)) {
            release();
            resolve({ ref: run.ref, state: event.type, terminal: event as Extract<ModelEvent, { type: TerminalRunState }>, text,
              reportedModels: [...models], usage, toolCalls });
          }
        } catch (error) { stop(error); }
      });
      // subscribe may synchronously replay a terminal event before returning its disposer (the listener moved `phase`).
      if ((phase as typeof phase | "done") === "done") detach();
    } catch (error) { stop(error); }
  });
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
