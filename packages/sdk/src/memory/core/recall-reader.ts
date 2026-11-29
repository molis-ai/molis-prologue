import { createPrologueError, validateExactRef } from "../../kernel/core/index.js";
import { assertMemoryMeta, freezeMemoryValue } from "./memory-record.js";
import type { MemoryRecallCost, MemoryRecallReference, RecallQuery } from "./memory-recall.js";

const invalid = (message: string): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", message); };
const plain = (value: unknown, keys: readonly string[]): void => {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) invalid("That memory recall request has an unsupported shape.");
};

function normalizeReferences(input: RecallQuery): readonly MemoryRecallReference[] | undefined {
  if (input.references === undefined) {
    if (input.readMode === "resident") invalid("Resident recall needs explicit memory references.");
    return undefined;
  }
  if (!Array.isArray(input.references) || input.text !== undefined || input.keywords !== undefined) invalid("Reference recall cannot include a text query or keywords.");
  const references = new Map<string, MemoryRecallReference>();
  for (const one of input.references) {
    plain(one, ["scope", "owner", "ref", "version"]);
    if (!input.scopes.some((scope) => scope.scope === one.scope && scope.owner === one.owner)) invalid("A memory reference must belong to a declared scope.");
    const ref = validateExactRef(one.ref, "memory");
    if (ref.revision !== 1 || (one.version !== undefined && (!Number.isSafeInteger(one.version) || one.version < 1))) invalid("A memory reference needs a valid domain version.");
    const prior = references.get(ref.id);
    if (prior !== undefined && (prior.scope !== one.scope || prior.owner !== one.owner || prior.version !== one.version)) invalid("Repeated memory references must have the same scope and version.");
    if (prior === undefined) references.set(ref.id, { ...one, ref });
  }
  return [...references.values()];
}

/** Fix all public input before the first asynchronous boundary; signal alone stays live. */
export function normalizeRecall(input: RecallQuery): RecallQuery {
  plain(input, ["receiptId", "scopes", "readMode", "references", "text", "keywords", "filter", "exclude", "limits", "signal", "skip"]);
  if (typeof input.receiptId !== "string" || !input.receiptId.trim() || input.receiptId.length > 200) invalid("Memory recall needs a bounded receipt ID.");
  // An empty list is a valid answer of "nowhere to look": recall returns none with zero I/O.
  if (!Array.isArray(input.scopes)) invalid("Memory recall needs explicit scopes.");
  for (const scope of input.scopes) {
    plain(scope, ["scope", "owner"]);
    if (!["user", "app", "project", "session", "character"].includes(scope.scope) || typeof scope.owner !== "string" || !scope.owner.trim()) invalid("Memory recall needs valid scope owners.");
  }
  if (input.readMode !== undefined && !["explicit", "task", "resident"].includes(input.readMode)) invalid("That memory read mode is unsupported.");
  if (input.skip !== undefined && typeof input.skip !== "boolean") invalid("The recall skip decision must be boolean.");
  if (input.skip && input.readMode !== undefined && input.readMode !== "task") invalid("Only automatic task recall can be skipped.");
  if (input.text !== undefined && typeof input.text !== "string") invalid("The recall text must be a string.");
  if (input.keywords !== undefined && (!Array.isArray(input.keywords) || input.keywords.some((one) => typeof one !== "string"))) invalid("Recall keywords must be strings.");
  if (input.filter !== undefined) {
    plain(input.filter, ["namespace", "scenes", "kinds", "lifecycles", "extra"]);
    if (input.filter.namespace !== undefined && input.filter.namespace !== null) assertMemoryMeta({ namespace: input.filter.namespace });
  }
  if (input.exclude !== undefined) {
    if (!Array.isArray(input.exclude)) invalid("Recall exclusions must be memory references.");
    for (const one of input.exclude) {
      plain(one, ["ref", "version"]);
      if (validateExactRef(one.ref, "memory").revision !== 1 || !Number.isSafeInteger(one.version) || one.version < 1) invalid("Recall exclusions need a current memory version.");
    }
  }
  if (input.limits !== undefined) {
    plain(input.limits, ["maxScanned", "maxCandidates", "maxItems", "maxChars", "timeoutMs"]);
    if (Object.values(input.limits).some((one) => !Number.isSafeInteger(one) || one < 0)) invalid("Memory recall limits must be nonnegative integers.");
  }
  const references = normalizeReferences(input), { signal, ...data } = input;
  const fixed = freezeMemoryValue({ ...data, scopes: [...new Map(input.scopes.map((one) => [JSON.stringify([one.scope, one.owner]), one])).values()],
    ...(references === undefined ? {} : { references }) });
  return Object.freeze({ ...fixed, ...(signal === undefined ? {} : { signal }) });
}

export const emptyRecallCost = (): MemoryRecallCost => ({ recallerCalls: 0, directoryEntries: 0, directoryEnumerations: 0,
  directoryTraversal: "bounded", metadataReads: 0, bodyReads: 0, recordsScanned: 0,
  candidatesExposed: 0, elapsedMs: 0, complete: true });
export function discloseRecallCost(cost: MemoryRecallCost, visible: boolean): MemoryRecallCost {
  return visible ? Object.freeze({ ...cost }) : Object.freeze({ ...cost, directoryEntries: "unknown", directoryEnumerations: "unknown",
    directoryTraversal: "unknown", metadataReads: "unknown", bodyReads: "unknown", recordsScanned: "unknown" });
}

/** A bounded read lifetime; no late callback can reopen it or start more I/O. */
export class RecallWindow {
  readonly controller = new AbortController();
  readonly signal: AbortSignal = this.controller.signal;
  stopped: "timeout" | "cancelled" | undefined;
  elapsedMs = 0;
  private start = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private interrupt!: (error: Error) => void;
  private readonly interrupted = new Promise<never>((_resolve, reject) => { this.interrupt = reject; });
  private readonly cancel = () => this.stop("cancelled");
  constructor(private readonly now: () => Promise<number>, private readonly timeoutMs: number, private readonly caller?: AbortSignal) {
    // An already-cancelled call may stop before its first raced operation.
    void this.interrupted.catch(() => undefined);
  }
  async open(): Promise<void> {
    this.caller?.addEventListener("abort", this.cancel, { once: true });
    if (this.caller?.aborted) this.stop("cancelled");
    this.assertOpen();
    this.arm(this.timeoutMs);
    this.start = await Promise.race([this.now(), this.interrupted]);
    if (!Number.isFinite(this.start)) throw createPrologueError("HOST_RESPONSE_INVALID", "Memory recall requires a finite monotonic clock.");
    if (this.timeoutMs === 0) this.stop("timeout");
    this.assertOpen();
  }
  private arm(remaining: number): void {
    const delay = Math.min(remaining, 2_147_483_647);
    this.timer = setTimeout(() => {
      if (remaining > delay) this.arm(remaining - delay);
      else this.stop("timeout");
    }, delay);
  }
  private stop(reason: "timeout" | "cancelled"): void {
    if (this.stopped !== undefined || this.signal.aborted) return;
    this.stopped = reason;
    if (reason === "timeout") this.elapsedMs = Math.max(this.elapsedMs, this.timeoutMs);
    this.controller.abort();
    this.interrupt(createPrologueError("CANCELLED", "That memory recall window has closed."));
  }
  assertOpen(): void {
    if (this.signal.aborted) throw createPrologueError("CANCELLED", "That memory recall window has closed.");
  }
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.assertOpen();
    const result = await Promise.race([work(), this.interrupted]);
    await this.checkDeadline();
    return result;
  }
  private async checkDeadline(): Promise<void> {
    this.assertOpen();
    const at = await Promise.race([this.now(), this.interrupted]);
    if (!Number.isFinite(at) || at < this.start) throw createPrologueError("HOST_RESPONSE_INVALID", "Memory recall received an invalid monotonic clock.");
    this.elapsedMs = at - this.start;
    if (this.elapsedMs >= this.timeoutMs) this.stop("timeout");
    this.assertOpen();
  }
  /** Check the deadline first; after authorization, no further Host await precedes use. */
  async authorize<T>(work: () => Promise<T>): Promise<T> {
    await this.checkDeadline();
    const result = await Promise.race([work(), this.interrupted]);
    this.assertOpen();
    return result;
  }
  close(): void {
    clearTimeout(this.timer);
    this.caller?.removeEventListener("abort", this.cancel);
    this.controller.abort();
  }
}
