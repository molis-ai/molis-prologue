/**
 * **一步做完之后留下的那一行**：跑了什么、怎么结束的。
 *
 * 旧的一步离开窗口时，能再读一次的结果直接拿掉；命令、写入和被拒的调用拿不回来，也不该再做一遍，所以各留一行。
 * 完整的参数和输出仍在事件账里，这里只摘开头和结尾。开场从事件账重建、循环里从活的历史收起，用的是同一份写法。
 */

/** One string inside the arguments: a path or a command stays readable, a file body does not. */
const INPUT_VALUE_CHARS = 120;
const INPUT_CHARS = 320;
/** How a command ended is on its first line; what went wrong is usually at the end. */
const RESULT_HEAD_CHARS = 80;
const RESULT_TAIL_CHARS = 160;
/** A failure says first what it did not undo. That is what keeps the step from being done twice. */
const FAILURE_HEAD_CHARS = 480;

/**
 * 最多留多少行。再早的合成一条数目：几千步的长任务里，光是这些行也能占满窗口。
 * 一次退 `RECEIPT_STEP` 行，不是每多一行退一行——退一行就改动一次开头，对方的前缀缓存整段作废。
 */
const RECEIPTS_KEPT = 192;
const RECEIPT_STEP = 64;

function clip(text: string, head: number, tail = 0): string {
  const points = text.length > head + tail ? Array.from(text) : undefined;
  if (points === undefined || points.length <= head + tail) return text;
  const left = points.slice(0, head).join("");
  const right = tail === 0 ? "" : points.slice(-tail).join("");
  return `${left}…(${String(points.length - head - tail)} characters left out)…${right}`;
}

function clipInput(value: unknown): unknown {
  if (typeof value === "string") return clip(value, INPUT_VALUE_CHARS);
  if (Array.isArray(value)) return value.map(clipInput);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, clipInput(one)]));
  }
  return value;
}

/** A line reads the same whether the Run that did the step reduced it or a later one did: the call is named inside it. */
export const RECEIPT_ORIGIN = "step";

/** The fact a finished call leaves behind. The caller wraps it as data; nothing in it is an instruction. */
export function toolReceiptFact(step: {
  readonly name: string;
  /** What an App's own reader looks the full result up by. */
  readonly callId: string;
  readonly input: unknown;
  readonly text: string;
  readonly failed: boolean;
}): Readonly<Record<string, unknown>> {
  return {
    kind: "tool-receipt",
    name: step.name,
    callId: step.callId,
    input: clip(JSON.stringify(clipInput(step.input ?? {})), INPUT_CHARS),
    outcome: step.failed ? "failed" : "returned",
    text: clip(step.text, step.failed ? FAILURE_HEAD_CHARS : RESULT_HEAD_CHARS, RESULT_TAIL_CHARS),
  };
}

/** The line of a step that read what the App may take back (`readFrom`): what was done stays known, and none of what it read is quoted. */
export const READ_FROM_ANOTHER = "[What it returned was read from another source, and is not repeated here.]";

/** What stands where an output was, once it may no longer be used. */
export const WITHDRAWN_OUTPUT = "[The full observation is no longer available.]";

/** What was called, for a summarizer: a path or a command stays readable, a file body does not. */
export function toolCallFact(call: { readonly id: string; readonly name: string; readonly input: unknown }): Readonly<Record<string, unknown>> {
  return { kind: "tool-call", name: call.name, callId: call.id, input: clip(JSON.stringify(clipInput(call.input)), INPUT_CHARS) };
}

/** Tools that hand back a handle to something still going on. The line is where that handle is. */
const GOES_ON: ReadonlySet<string> = new Set(["start-command", "dispatch-subagent"]);

/** A row of history as this file needs it: a receipt line is a row whose whole text is its receipt. */
interface ReceiptRow {
  readonly text: string;
  readonly receipt?: string;
  readonly folded?: number;
  /** What it started may still be going on: this line outlives older ones, until the window cannot hold the lines at all. */
  readonly standing?: true;
}

export function standingReceipt(name: string): boolean {
  return GOES_ON.has(name);
}

export function isReceiptLine(row: ReceiptRow): boolean {
  return row.receipt !== undefined && row.receipt === row.text;
}

/**
 * The oldest receipt lines give way to one count. It moves in steps, so the text before the cut stays put.
 * `keep`: how many newest lines may stay, for a window that cannot hold them. With 0 every line goes.
 */
export function foldReceipts<T extends ReceiptRow>(rows: readonly T[], make: (count: number) => T, keep?: number): readonly T[] {
  const already = rows.reduce((sum, row) => sum + (row.folded ?? 0), 0);
  const foldable = (row: T): boolean => isReceiptLine(row) && (keep === 0 || !row.standing);
  const total = already + rows.filter(foldable).length;
  const wanted = Math.max(0, keep === undefined ? Math.floor((total - RECEIPTS_KEPT) / RECEIPT_STEP) * RECEIPT_STEP : total - keep);
  let left = wanted - already;
  if (left <= 0) return rows;
  const out: T[] = [];
  let placed = false;
  for (const row of rows) {
    const goes = row.folded !== undefined || (left > 0 && foldable(row));
    if (!goes) { out.push(row); continue; }
    if (row.folded === undefined) left -= 1;
    if (!placed) { out.push(make(wanted)); placed = true; }
  }
  return out;
}

export function foldedReceiptsFact(count: number): Readonly<Record<string, unknown>> {
  return { kind: "earlier-tool-receipts", count, text: "These earlier commands and writes were carried out too, before the ones listed. Look one up in the records before relying on it or doing it again." };
}

/** Said once where older content was taken out and no summary stands in for it. */
export const RELEASED_NOTE = Object.freeze({
  kind: "earlier-content-released",
  text: "Earlier replies, reads and full outputs were taken out to make room. The person's words are still here, and so is one line for each command and write that was carried out (the oldest may be given as a count): do not repeat those. For the rest of an output, look it up in the records by its callId if a tool offers that, instead of running the step again.",
});

/** An outcome nobody knows. Its step is never reduced: one line would read as if it had ended. */
export function outcomeUnknown(errorCode: string | undefined): boolean {
  return errorCode === "EFFECT_RECONCILE_REQUIRED" || errorCode === "TOOL_TIMEOUT";
}

/** Tools whose result is what the person said. Kept whole, like every other word of theirs. */
export function answeredByPerson(name: string): boolean {
  return name === "ask-user";
}
