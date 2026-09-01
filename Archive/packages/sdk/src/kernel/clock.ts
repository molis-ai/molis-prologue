import { createRuntimeHostError } from "./runtime-error.js";

export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface ClockPort {
  now(): ClockReading;
}

const CLOCK_READING_KEYS = ["wallTimeMs", "monotonicMs", "clockFingerprint"] as const;
const CLOCK_CONTINUITY_KEYS = ["previous", "current"] as const;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

function rejectResponse(): never {
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function rejectUnsafeClock(): never {
  throw createRuntimeHostError("CLOCK_UNSAFE");
}

function readExactDataValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }

    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isClockTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isClockFingerprint(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= 1 && byteLength <= 256 && CLOCK_FINGERPRINT_PATTERN.test(value);
}

function copyClockReading(
  wallTimeMs: number,
  monotonicMs: number,
  clockFingerprint: string,
): ClockReading {
  return Object.freeze({ wallTimeMs, monotonicMs, clockFingerprint });
}

export function validateClockReading(input: unknown): ClockReading {
  const values = readExactDataValues(input, CLOCK_READING_KEYS);
  if (!values) {
    return rejectResponse();
  }

  const wallTimeMs = values[0];
  const monotonicMs = values[1];
  const clockFingerprint = values[2];
  if (!isClockTime(wallTimeMs) || !isClockTime(monotonicMs) || !isClockFingerprint(clockFingerprint)) {
    return rejectResponse();
  }
  return copyClockReading(wallTimeMs, monotonicMs, clockFingerprint);
}

export function assertClockContinuity(input: Readonly<{
  previous: ClockReading;
  current: ClockReading;
}>): ClockReading {
  const values = readExactDataValues(input, CLOCK_CONTINUITY_KEYS);
  if (!values) {
    return rejectResponse();
  }

  const previous = validateClockReading(values[0]);
  const current = validateClockReading(values[1]);
  if (
    previous.clockFingerprint !== current.clockFingerprint ||
    current.wallTimeMs < previous.wallTimeMs ||
    current.monotonicMs < previous.monotonicMs
  ) {
    return rejectUnsafeClock();
  }
  return copyClockReading(current.wallTimeMs, current.monotonicMs, current.clockFingerprint);
}

const CLOCK_PROJECTION_KEYS = ["baseline", "elapsedMs"] as const;

export function projectClockReading(input: Readonly<{
  baseline: ClockReading;
  elapsedMs: number;
}>): ClockReading {
  const values = readExactDataValues(input, CLOCK_PROJECTION_KEYS);
  if (!values) {
    return rejectResponse();
  }

  const baseline = validateClockReading(values[0]);
  const elapsedMs = values[1];
  if (!isClockTime(elapsedMs)) {
    return rejectUnsafeClock();
  }
  if (
    elapsedMs > Number.MAX_SAFE_INTEGER - baseline.wallTimeMs ||
    elapsedMs > Number.MAX_SAFE_INTEGER - baseline.monotonicMs
  ) {
    return rejectUnsafeClock();
  }
  return copyClockReading(
    baseline.wallTimeMs + elapsedMs,
    baseline.monotonicMs + elapsedMs,
    baseline.clockFingerprint,
  );
}
