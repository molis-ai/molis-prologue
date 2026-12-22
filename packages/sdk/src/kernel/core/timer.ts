/**
 * The longest delay one `setTimeout` honours: 2^31 - 1 ms (about 24.85 days).
 *
 * Past it Node and browsers fire after ~1 ms instead of waiting, so a job due in 30 days would run at once.
 * This is the JS 32-bit timer limit (an `L5` physical floor), not a business cap.
 */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/**
 * **Arm one timer for any delay, return its disarm.**
 *
 * Delays past `MAX_TIMER_DELAY_MS` are chained in slices, so they fire when due rather than at once. A non-finite
 * delay (`Infinity`: never due) arms nothing. By default the timer does not hold the process open (a far wake-up must
 * not keep a CLI alive); `keepAlive` keeps the old behaviour for a deadline that should. Disarming is idempotent and
 * stops every later slice.
 */
export function armBoundedTimeout(delayMs: number, fire: () => void, options?: { readonly keepAlive?: boolean }): () => void {
  if (delayMs === Number.POSITIVE_INFINITY) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disarmed = false;
  const step = (remaining: number): void => {
    const slice = Math.min(remaining, MAX_TIMER_DELAY_MS);
    timer = setTimeout(() => {
      if (disarmed) return;
      if (remaining > slice) step(remaining - slice);
      else fire();
    }, slice);
    if (options?.keepAlive !== true) (timer as { unref?: () => void }).unref?.();
  };
  step(Number.isNaN(delayMs) ? 0 : Math.max(0, delayMs));
  return () => {
    disarmed = true;
    clearTimeout(timer);
  };
}

/**
 * Wait at most `ms` for `work`, then reject with `late()`. The timer goes with the wait, and a `work` that rejects after the wait
 * is over does not become an unhandled rejection.
 */
export async function withinTimeout<T>(work: Promise<T>, ms: number, late: () => Error): Promise<T> {
  work.catch(() => undefined);
  let disarm: (() => void) | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_resolve, reject) => {
      disarm = armBoundedTimeout(ms, () => reject(late()));
    })]);
  } finally {
    disarm?.();
  }
}

/** Coalesce relative delays on one physical timer. Elapsed time only compares
 * timers, never supplies a timestamp for a business decision or a receipt. */
export function createWakeTimer(wake: () => void): { within(delayMs: number): void; cancel(): void } {
  let due = Infinity;
  let disarm: (() => void) | undefined;
  function cancel(): void {
    disarm?.();
    disarm = undefined;
    due = Infinity;
  }
  return {
    within(delayMs) {
      const delay = Math.max(0, delayMs);
      const next = performance.now() + delay;
      if (next >= due) return;
      disarm?.();
      due = next;
      disarm = armBoundedTimeout(delay, () => {
        disarm = undefined;
        due = Infinity;
        wake();
      });
    },
    cancel,
  };
}

/** Stop waiting immediately. If cancellation won, the owner reclaims any late value.
 * The caller must still check authorization before acting on a delivered value. */
export function awaitWhileActive<T>(
  work: Promise<T>, signal?: AbortSignal, releaseLate?: (value: T) => Promise<void>,
): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    void work.then(value => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) return releaseLate?.(value);
      resolve(value);
    }, error => {
      signal.removeEventListener("abort", abort);
      reject(error);
    }).catch(() => {}); // Late cleanup cannot change the cancelled result.
  });
}
