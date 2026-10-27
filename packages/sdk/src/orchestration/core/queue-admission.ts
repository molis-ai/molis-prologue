import { createPrologueError } from "../../kernel/core/index.js";
import type { QueueEnqueueOptions, QueueInput, QueuedTask, StoredTask, TaskRowStore } from "./queue.js";

const DEFAULT_MAX_ATTEMPTS = 3;

/** First-save ownership: pending requests are not executable, and an uncertain save keeps its original identity. */
export function createQueueAdmission(store: TaskRowStore | undefined, newId: () => string,
  publish: (task: StoredTask) => Promise<QueuedTask>) {
  interface Pending { entry: StoredTask; outcome: "missing" | "unknown"; promise?: Promise<QueuedTask> }
  const pending = new Map<string, Pending>();
  const scope = { kind: "global" } as const;
  const uncertain = (message: string) => createPrologueError("STORAGE_RECONCILE_REQUIRED", message);
  const assertSignal = (signal?: AbortSignal) => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The queue admission was cancelled before commit.");
  };
  const reconcile = async (request: Pending): Promise<StoredTask> => {
    let row: Awaited<ReturnType<TaskRowStore["get"]>>;
    try { row = await store!.get(scope, request.entry.id, 1); }
    catch { throw uncertain("The original queue admission could not be read; no work was dispatched."); }
    if (!row) {
      request.outcome = "missing";
      throw uncertain("The original queue admission is absent; a fresh admission check is required.");
    }
    const value = row.value, original = request.entry;
    if (row.shape !== 1 || !value || value.id !== original.id || value.key !== original.key || value.sessionId !== original.sessionId
      || value.maxAttempts !== original.maxAttempts || JSON.stringify(value.work) !== JSON.stringify(original.work)
      || !["queued", "running", "done", "failed", "cancelled", "reconcile-required"].includes(value.state)
      || !Number.isFinite(value.dueAtMs) || (value.attempts === 0 && value.dueAtMs !== original.dueAtMs)
      || !Number.isSafeInteger(value.attempts) || value.attempts < 0
      || !Number.isSafeInteger(value.runs) || value.runs < 0 || !(value.lastFailure === undefined || typeof value.lastFailure === "string"))
      throw uncertain("The original queue admission is inconsistent; no work was dispatched.");
    // Admission reconciliation never turns an unknown execution into a new one.
    return { ...value, work: structuredClone(value.work), state: value.state === "running" ? "reconcile-required" : value.state };
  };
  const accept = async (request: Pending, options?: QueueEnqueueOptions): Promise<QueuedTask> => {
    let entry = request.entry;
    if (request.outcome === "unknown") entry = await reconcile(request);
    else {
      let refused = false;
      const beforeCommit = async () => {
        try {
          assertSignal(options?.signal);
          const current = await options?.beforeCommit?.();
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
            } catch (error) { refused = true; throw error; }
          };
        } catch (error) { refused = true; throw error; }
      };
      try {
        if (store) await store.put({ scope, id: entry.id, version: 1, shape: 1, value: entry, expectedAt: 0,
          ...(options?.signal ? { signal: options.signal } : {}), beforeCommit });
        else (await beforeCommit())();
      } catch (error) {
        if (refused || !store) { pending.delete(entry.key); throw error; }
        request.outcome = "unknown";
        entry = await reconcile(request);
      }
    }
    // The commit is now a fact. Later cancellation cannot erase it; the runner checks its own current authority.
    request.outcome = store ? "unknown" : "missing";
    const accepted = await publish(entry);
    pending.delete(entry.key);
    return accepted;
  };
  return (input: QueueInput, options?: QueueEnqueueOptions): Promise<QueuedTask> => {
    let request = pending.get(input.key);
    if (request?.promise) return request.promise;
    if (!request || request.outcome === "missing") {
      if (!input.work.kind) return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "A queued task needs a kind."));
      // Only a complete read proving absence permits fresh input; an unknown admission remains read-only.
      const entry: StoredTask = { id: request?.entry.id ?? newId(), key: input.key, sessionId: input.sessionRef.id, work: structuredClone(input.work),
        state: "queued", dueAtMs: input.dueAtMs, attempts: 0, maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, runs: 0, lastFailure: undefined };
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
