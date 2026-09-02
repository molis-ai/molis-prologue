export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
}

export function validateClockReading(input: unknown): ClockReading {
  if (typeof input !== "object" || input === null) {
    throw new Error("CLOCK_UNSAFE");
  }
  const value = input as Record<string, unknown>;
  if (typeof value.wallTimeMs !== "number" || !Number.isFinite(value.wallTimeMs)) {
    throw new Error("CLOCK_UNSAFE");
  }
  if (typeof value.monotonicMs !== "number" || !Number.isFinite(value.monotonicMs)) {
    throw new Error("CLOCK_UNSAFE");
  }
  return { wallTimeMs: value.wallTimeMs, monotonicMs: value.monotonicMs };
}
