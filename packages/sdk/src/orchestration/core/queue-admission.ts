import { createPrologueError, isJsonData, isWireIdentifier } from "../../kernel/core/index.js";
import type { QueueEnqueueOptions, QueueInput, QueuedTask, StoredTask, TaskRowStore } from "./queue.js";

/** A repeated key reads the first accepted work. Only a new key may change that work. */
export function checkQueueIdentity(input: QueueInput, held: Pick<QueuedTask, "work" | "everyMs"> & { readonly sessionId: string },
  signal?: AbortSignal): Promise<never> | undefined {
  if (signal?.aborted) return Promise.reject(createPrologueError("CANCELLED", "The repeated queue request was cancelled."));
  if (held.sessionId !== input.sessionRef.id || held.work.kind !== input.work.kind || held.everyMs !== input.everyMs)
    return Promise.reject(createPrologueError("RUNTIME_IDEMPOTENCY_CONFLICT", "This key belongs to another queued operation."));
  return undefined;
}

export function sameQueueTask(row: StoredTask, request: StoredTask): boolean {
  return row.id === request.id && row.sessionId === request.sessionId && row.key === request.key &&
    row.maxAttempts === request.maxAttempts && row.everyMs === request.everyMs && JSON.stringify(row.work) === JSON.stringify(request.work);
}

/** Validate at the persistence boundary, before arming any timer. */
export function validTask(row: StoredTask): boolean {
  return !!row && isWireIdentifier(row.id) && isWireIdentifier(row.sessionId) &&
    typeof row.key === "string" && !!row.key && typeof row.work?.kind === "string" && !!row.work.kind &&
    !!row.work.payload && typeof row.work.payload === "object" && !Array.isArray(row.work.payload) &&
    ["queued", "running", "done", "failed", "cancelled", "reconcile-required"].includes(row.state) &&
    (row.awaitingClock === undefined || (row.awaitingClock === true && (row.attempts > 0 || row.everyMs !== undefined))) &&
    Number.isFinite(row.dueAtMs) && Number.isFinite(row.scheduledAtMs) &&
    Number.isSafeInteger(row.occurrence) && row.occurrence > 0 &&
    (row.everyMs === undefined ? row.occurrence === 1 : Number.isSafeInteger(row.everyMs) && row.everyMs > 0) &&
    Number.isSafeInteger(row.attempts) && row.attempts >= 0 && Number.isSafeInteger(row.maxAttempts) && row.maxAttempts > 0 &&
    Number.isSafeInteger(row.runs) && row.runs >= 0 && (row.lastFailure === undefined || typeof row.lastFailure === "string");
}

const DEFAULT_MAX_ATTEMPTS = 3;

/** First-save ownership: pending requests are not executable, and an uncertain save keeps its original identity. */
export function createQueueAdmission(store: TaskRowStore | undefined, newId: () => string,
  publish: (task: StoredTask) => Promise<QueuedTask>, enterCommit: () => () => void, assertOpen: () => void) {
  interface Pending { entry: StoredTask; outcome: "missing" | "unknown"; promise?: Promise<QueuedTask> }
  const pending = new Map<string, Pending>();
  const scope = { kind: "global" } as const;
  const uncertain = (message: string) => createPrologueError("STORAGE_RECONCILE_REQUIRED", message);
  const assertSignal = (signal?: AbortSignal) => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The queue admission was cancelled before commit.");
  };
  const reconcile = async (request: Pending): Promise<StoredTask> => {
    let row: Awaited<ReturnType<TaskRowStore["get"]>>;
    try { row = await store!.get(scope, request.entry.id); }
    catch { throw uncertain("The original queue admission could not be read; no work was dispatched."); }
    if (!row) {
      request.outcome = "missing";
      throw uncertain("The original queue admission is absent; a fresh admission check is required.");
    }
    const value = row.value, original = request.entry;
    if (row.shape !== 1 || !validTask(value) || !sameQueueTask(value, original) ||
      (value.occurrence === original.occurrence && (value.scheduledAtMs !== original.scheduledAtMs ||
        (value.attempts === 0 && value.runs === 0 && value.dueAtMs !== original.dueAtMs))))
      throw uncertain("The original queue admission is inconsistent; no work was dispatched.");
    // Admission reconciliation never turns an unknown execution into a new one.
    return { ...value, work: structuredClone(value.work), state: value.state === "running" ? "reconcile-required" : value.state };
  };
  const accept = async (request: Pending, options?: QueueEnqueueOptions): Promise<QueuedTask> => {
    let entry = request.entry;
    if (request.outcome === "unknown") entry = await reconcile(request);
    else {
      let refused = false, release: (() => void) | undefined;
      const beforeCommit = async () => {
        try {
          assertSignal(options?.signal);
          assertOpen();
          const current = await options?.beforeCommit?.();
          assertOpen();
          return () => {
            try {
              const result: unknown = current?.();
              if (result !== undefined) {
                // TypeScript's void also accepts async functions; an unfinished check cannot authorize a commit.
                if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result)
                  void Promise.resolve(result).catch(() => undefined);
                throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The queue admission's final check must return synchronously without a value.");
              }
              assertSignal(options?.signal);
              release ??= enterCommit();
            } catch (error) { refused = true; throw error; }
          };
        } catch (error) { refused = true; throw error; }
      };
      try {
        if (store) await store.put({ scope, id: entry.id, shape: 1, value: entry, expectedAt: 0,
          ...(options?.signal ? { signal: options.signal } : {}), beforeCommit });
        else (await beforeCommit())();
      } catch (error) {
        if (refused || !store) { pending.delete(entry.key); throw error; }
        if (!release) assertOpen();
        request.outcome = "unknown";
        entry = await reconcile(request);
      } finally { release?.(); }
    }
    // The commit is now a fact. Later cancellation cannot erase it; the runner checks its own current authority.
    request.outcome = store ? "unknown" : "missing";
    const accepted = await publish(entry);
    pending.delete(entry.key);
    return accepted;
  };
  return (input: QueueInput, options?: QueueEnqueueOptions): Promise<QueuedTask> => {
    let request = pending.get(input.key);
    if (request && (request.promise || request.outcome === "unknown")) {
      const refusal = checkQueueIdentity(input, request.entry, options?.signal);
      if (refusal) return refusal;
    }
    if (request?.promise) {
      const other = request.promise, signal = options?.signal;
      if (!signal) return other;
      return new Promise((resolve, reject) => {
        const cancel = () => reject(createPrologueError("CANCELLED", "The repeated queue request was cancelled."));
        signal.addEventListener("abort", cancel, { once: true });
        void other.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
      });
    }
    if (!request || request.outcome === "missing") {
      if (!input.key || typeof input.key !== "string" || typeof input.work?.kind !== "string" ||
        !input.work.payload || typeof input.work.payload !== "object" || Array.isArray(input.work.payload))
        return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "Queued work requires a key, a Session and a work descriptor."));
      if ((input.everyMs !== undefined && (!Number.isSafeInteger(input.everyMs) || input.everyMs <= 0 || input.dueAtMs + input.everyMs <= input.dueAtMs)) ||
        (input.maxAttempts !== undefined && (!Number.isSafeInteger(input.maxAttempts) || input.maxAttempts <= 0)))
        return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "Queue intervals and attempt counts must be positive integers."));
      if (!Number.isFinite(input.dueAtMs)) return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "A queued task needs a finite due time."));
      if (!input.work.kind) return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "A queued task needs a kind."));
      let work: QueuedTask["work"];
      try {
        work = structuredClone(input.work);
        if (!isJsonData(work)) throw new TypeError();
      } catch {
        return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "Queued work must be representable as JSON across restarts."));
      }
      // Only a complete read proving absence permits fresh input; an unknown admission remains read-only.
      const entry: StoredTask = { id: request?.entry.id ?? newId(), key: input.key, sessionId: input.sessionRef.id, work,
        state: "queued", dueAtMs: input.dueAtMs, scheduledAtMs: input.dueAtMs, occurrence: 1,
        ...(input.everyMs !== undefined && { everyMs: input.everyMs }), attempts: 0, maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, runs: 0, lastFailure: undefined };
      request = { entry, outcome: "missing" };
      pending.set(input.key, request);
    }
    const original = request, signal = options?.signal, beforeCommit = options?.beforeCommit;
    const control: QueueEnqueueOptions = { ...(signal ? { signal } : {}), ...(beforeCommit ? { beforeCommit } : {}) };
    // Set the shared promise before any callback or storage read can re-enter enqueue.
    const promise = Promise.resolve().then(() => accept(original, control));
    original.promise = promise;
    void promise.catch(() => { delete original.promise; });
    return promise;
  };
}
