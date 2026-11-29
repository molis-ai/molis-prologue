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
