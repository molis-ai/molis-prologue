import type { ClockPort, ClockReading } from "../host/contract.js";
import { createRuntimeHostError } from "../host/errors.js";
import { projectClockReading } from "../kernel/clock.js";

const VIRTUAL_CLOCK_OPTION_KEYS = ["schemaVersion", "seed", "wallTimeMs", "monotonicMs"] as const;
const VIRTUAL_CLOCK_RESTART_KEYS = ["wallTimeMs", "monotonicMs"] as const;
const VIRTUAL_CLOCK_SEED_PATTERN = /^sha256:[a-f0-9]{64}$/;

export interface CreateVirtualClockOptions {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
}

export interface VirtualClock extends ClockPort {
  advanceBy(deltaMs: number): ClockReading;
  restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>): ClockReading;
}

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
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

function copyClockReading(
  wallTimeMs: number,
  monotonicMs: number,
  clockFingerprint: string,
): ClockReading {
  return Object.freeze({ wallTimeMs, monotonicMs, clockFingerprint });
}

function fingerprintFor(seedHex: string, epoch: number): string {
  return "virtual-clock:" + seedHex + ":" + String(epoch);
}

export function createVirtualClock(options: CreateVirtualClockOptions): VirtualClock {
  const values = readExactDataValues(options, VIRTUAL_CLOCK_OPTION_KEYS);
  if (!values) {
    return rejectOptions();
  }

  const schemaVersion = values[0];
  const seed = values[1];
  const wallTimeMs = values[2];
  const monotonicMs = values[3];
  if (
    schemaVersion !== 1 ||
    typeof seed !== "string" ||
    !VIRTUAL_CLOCK_SEED_PATTERN.test(seed) ||
    !isClockTime(wallTimeMs) ||
    !isClockTime(monotonicMs)
  ) {
    return rejectOptions();
  }

  const seedHex = seed.slice("sha256:".length);
  let epoch = 0;
  let current = copyClockReading(wallTimeMs, monotonicMs, fingerprintFor(seedHex, epoch));

  return Object.freeze({
    now(): ClockReading {
      return copyClockReading(current.wallTimeMs, current.monotonicMs, current.clockFingerprint);
    },
    advanceBy(deltaMs: number): ClockReading {
      const next = projectClockReading({
        baseline: current,
        elapsedMs: deltaMs,
      });
      current = next;
      return copyClockReading(next.wallTimeMs, next.monotonicMs, next.clockFingerprint);
    },
    restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>): ClockReading {
      const restartValues = readExactDataValues(input, VIRTUAL_CLOCK_RESTART_KEYS);
      const nextWall = restartValues?.[0];
      const nextMonotonic = restartValues?.[1];
      if (!restartValues || !isClockTime(nextWall) || !isClockTime(nextMonotonic)) {
        return rejectOptions();
      }
      if (epoch === Number.MAX_SAFE_INTEGER) {
        return rejectUnsafeClock();
      }
      epoch += 1;
      current = copyClockReading(nextWall, nextMonotonic, fingerprintFor(seedHex, epoch));
      return copyClockReading(current.wallTimeMs, current.monotonicMs, current.clockFingerprint);
    },
  });
}
