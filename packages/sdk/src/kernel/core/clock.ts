/**
 * Host 给的时间读数。领域用它回答「到点了没有」，不直取系统时钟。
 *
 * `wallTimeMs` 是人能对照的墙钟，可以往回跳（校时、时区、夏令时）。
 * `monotonicMs` 只增不减，用来算「过了多久」。两者不能互相代替：
 * 判过期要用单调差，显示时间要用墙钟。
 */
export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
}

function readNumber(value: Record<string, unknown>, key: string): number {
  const raw = value[key];
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    throw new Error("CLOCK_UNSAFE");
  }
  return raw;
}

export function validateClockReading(input: unknown): ClockReading {
  if (typeof input !== "object" || input === null) {
    throw new Error("CLOCK_UNSAFE");
  }
  const value = input as Record<string, unknown>;
  const wallTimeMs = readNumber(value, "wallTimeMs");
  const monotonicMs = readNumber(value, "monotonicMs");
  if (wallTimeMs <= 0 || monotonicMs < 0) {
    throw new Error("CLOCK_UNSAFE");
  }
  return { wallTimeMs, monotonicMs };
}

/**
 * 后一次读数必须不早于前一次的单调钟。Host 报了倒流的单调钟就是合同失败，
 * 不能当「机器抖了一下」放过去——过期和租约都压在这上面。
 */
export function assertClockAdvanced(previous: ClockReading, next: ClockReading): ClockReading {
  if (next.monotonicMs < previous.monotonicMs) {
    throw new Error("CLOCK_UNSAFE");
  }
  return next;
}

/** 两次读数之间过了多久。只看单调钟，墙钟可能被校时改过。 */
export function elapsedMs(from: ClockReading, to: ClockReading): number {
  return assertClockAdvanced(from, to).monotonicMs - from.monotonicMs;
}
