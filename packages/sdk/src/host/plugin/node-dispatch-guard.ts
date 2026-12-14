/** A cancelled dispatch no longer owns its id, even while an App callback is pending.
 * A callback may also synchronously cancel itself before returning its promise.
 */
export async function awaitDispatchGuard<T>(run: () => T | Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  const work = run();
  const cancelled = Promise.withResolvers<never>();
  const abort = () => cancelled.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted) abort();
    const result = await Promise.race([cancelled.promise, work]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
