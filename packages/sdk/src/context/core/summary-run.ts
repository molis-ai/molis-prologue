import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { summaryPrefix, summaryRoom, type ContextCompactor } from "./compaction.js";

/** Both warm and cold passes run a single model request with the same cancellation and usage semantics. */
export interface CompactionModelRun {
  /** Only true when no terminal event or further receipt can be published. */
  readonly sealed?: boolean;
  subscribe(listener: (event: ModelEvent) => void): () => void;
  cancel(): Promise<void>;
}

/** `<label name="…" …>`, however a provider spells its labels: `invoke`, `｜｜DSML｜｜ invoke`. */
const TAG = /^<([^<>/="]{1,64}?)((?:\s+[\w-]+="[^"<>]*")*)\s*>/;
type Element = { readonly named: boolean; readonly inner: string };

/** The text as elements side by side, with nothing said outside them. */
function elements(text: string): Element[] | undefined {
  const found: Element[] = [];
  for (let rest = text.trim(); rest; ) {
    const open = TAG.exec(rest);
    if (!open) return undefined;
    const close = `</${open[1]!}>`, end = rest.indexOf(close, open[0].length);
    if (end < 0) return undefined;
    found.push({ named: /\sname="[^"]/.test(open[2]!), inner: rest.slice(open[0].length, end) });
    rest = rest.slice(end + close.length).trimStart();
  }
  return found;
}

/** `<x name="tool">` that holds only `<y name="argument">…</y>`, or `<x>{"name":"tool","arguments":{…}}</x>`. */
function isCall({ named, inner }: Element): boolean {
  if (named) return elements(inner)?.every(argument => argument.named) === true;
  if (!inner.trimStart().startsWith("{")) return false;
  try {
    const call = JSON.parse(inner) as { name?: unknown; arguments?: unknown };
    return typeof call.name === "string" && typeof call.arguments === "object" && call.arguments !== null;
  } catch { return false; }
}

/**
 * A model can write a tool call out in its own markup instead of answering. That is told by its shape alone, never by its words:
 * the whole reply is calls, or one element around them, and not a word stands beside them. Prose in tags is still prose.
 */
function isWrittenCall(text: string): boolean {
  const whole = elements(text);
  if (!whole?.length) return false;
  if (whole.every(isCall)) return true;
  const inside = whole.length === 1 && !whole[0]!.named ? elements(whole[0]!.inner) : undefined;
  return inside !== undefined && inside.length > 0 && inside.every(isCall);
}

/** Resolves to the text of the reply, or to nothing when the model called a tool instead of writing a summary. No tool ever runs here. */
export function collectSummary(
  run: CompactionModelRun,
  signal: AbortSignal | undefined,
  reportUsage: Parameters<ContextCompactor>[0]["reportUsage"],
  ownership: "owned" | "external" = "external",
  maxSummaryBytes?: number,
): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    let done = false;
    let text = "";
    let called = false;
    let room = maxSummaryBytes === undefined ? undefined : summaryRoom(maxSummaryBytes);
    let pendingHigh = "";
    let full = false;
    let terminal = false;
    let cancellationConfirmed = false;
    const reports: Promise<void>[] = [];
    let detach: (() => void) | undefined;
    let cancellation: Promise<void> | undefined;
    const cancel = () => cancellation ??= Promise.resolve().then(() => run.cancel());
    const finish = (settle: () => void): void => {
      if (done) return;
      done = true;
      signal?.removeEventListener("abort", onAbort);
      detach?.();
      settle();
    };
    const resolveWithText = (): void => finish(() => resolve(Promise.all(reports).then(() => called || isWrittenCall(text) ? undefined : text)));
    const rejectAfterReports = (error: unknown): void =>
      finish(() => {
        void Promise.allSettled(reports).then(() => reject(error));
      });
    // 父 Run 取消时摘要那一跑的用量不再归父 Run（Runtime 那一笔照记）：父 Run 已经收场，不再改写它的账。
    function onAbort(): void {
      if (done) return;
      if (ownership === "owned") {
        // The SDK run drains usage before cancel() resolves. External implementations
        // need not settle at all, so they retain the non-blocking cancellation path.
        void cancel().catch(() => undefined).then(() => rejectAfterReports(cancelledSummary(signal?.reason)));
        return;
      }
      finish(() => reject(cancelledSummary(signal?.reason)));
      void cancel().catch(() => undefined);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    detach = run.subscribe((event) => {
      if (done) return;
      if (event.type === "text-delta") {
        if (full) return;
        text += event.text;
        if (room === undefined) return;
        // A surrogate pair may be delivered in two independent deltas.
        const combined = pendingHigh + event.text;
        const tail = combined.charCodeAt(combined.length - 1);
        pendingHigh = tail >= 0xd800 && tail <= 0xdbff ? combined.slice(-1) : "";
        const complete = pendingHigh ? combined.slice(0, -1) : combined;
        const { bytes, end } = summaryPrefix(complete, room);
        room -= bytes;
        if (end < complete.length) {
          full = true;
          // Usage may follow cancellation. Only a closed stream without a terminal event can finish here.
          void cancel().then(() => {
            cancellationConfirmed = true;
            if (!done && (terminal || run.sealed === true)) resolveWithText();
          }, rejectAfterReports);
        }
      } else if (event.type === "tool-call") {
        called = true;
      } else if (event.type === "usage-recorded" && reportUsage !== undefined) {
        // Start accounting synchronously but convert a thrown error to a rejected report.
        const report = (async () => reportUsage({ callId: event.callId, receipt: event.receipt }))();
        // 避免未捕获拒绝；成功交回时经 Promise.all 传播记账错误，失败收场时经 Promise.allSettled 保全已报用量。
        report.catch(() => undefined);
        reports.push(report);
      } else if (event.type === "completed" && event.stopReason === "max-tokens" && !full) {
        // 只有显式字节预算触发的取消才允许交回截短文本。模型自行达到输出上限时，快照还没写完。
        rejectAfterReports(createPrologueError("MODEL_OUTPUT_TRUNCATED", "The model reached its output limit before finishing the summary."));
      } else if (event.type === "completed" || (full && event.type === "cancelled")) {
        terminal = true;
        if (!full || cancellationConfirmed) resolveWithText();
      } else if (event.type === "tripped") {
        rejectAfterReports(
          createPrologueError(
            "GUARDRAIL_FAILED",
            event.why || `Compaction summary tripped guardrail "${event.rail}".`,
          ),
        );
      } else if (event.type === "failed") {
        rejectAfterReports(event.error);
      } else if (event.type === "cancelled") {
        rejectAfterReports(cancelledSummary(undefined));
      }
    });
    // 订阅时可能同步回放出终态，那时 `detach` 还没拿到。
    if (done) detach();
    if (signal?.aborted === true) onAbort();
  });
}

export function cancelledSummary(reason: unknown): PrologueError {
  const error = createPrologueError("CANCELLED", "The summary call was cancelled.");
  if (reason !== undefined) Object.defineProperty(error, "cause", { value: reason, enumerable: false });
  return error;
}
