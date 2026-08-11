import { describe, expect, it } from "vitest";
import {
  assertClockContinuity,
  validateClockReading,
} from "../../src/kernel/clock.js";

type SafeRuntimeHostError = Error & {
  readonly code: string;
  readonly retry: string;
  readonly recovery: string;
};

type MutableClockReading = {
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
};

function makeReading(overrides: Partial<MutableClockReading> = {}): MutableClockReading {
  return {
    wallTimeMs: 100,
    monotonicMs: 50,
    clockFingerprint: "clock:fixture/1",
    ...overrides,
  };
}

function capture(action: () => unknown): SafeRuntimeHostError {
  try {
    action();
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected an error");
}

function expectStableError(action: () => unknown, code: string): SafeRuntimeHostError {
  const error = capture(action);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe(code);
  expect(error.code).toBe(code);
  expect(error.retry).toBe("after_restart");
  expect(error.recovery).toBe("reopen_runtime");
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  return error;
}

function assertContinuity(input: unknown): ReturnType<typeof assertClockContinuity> {
  return assertClockContinuity(input as Parameters<typeof assertClockContinuity>[0]);
}

describe("CTR-ITEM-02-009 clock validation and continuity", () => {
  it("[CASE-01] accepts boundary clock times as a fresh frozen copy", () => {
    const inputs = [
      makeReading({ wallTimeMs: 0, monotonicMs: Number.MAX_SAFE_INTEGER }),
      makeReading({ wallTimeMs: Number.MAX_SAFE_INTEGER, monotonicMs: 0 }),
    ];

    for (const input of inputs) {
      const output = validateClockReading(input);
      expect(output).toEqual(input);
      expect(output).not.toBe(input);
      expect(Object.isFrozen(output)).toBe(true);
    }
  });

  it("[CASE-02] rejects invalid time and fingerprint values", () => {
    const candidates: unknown[] = [
      makeReading({ wallTimeMs: -1 }),
      makeReading({ monotonicMs: 1.5 }),
      makeReading({ wallTimeMs: Number.POSITIVE_INFINITY }),
      makeReading({ monotonicMs: Number.NEGATIVE_INFINITY }),
      makeReading({ monotonicMs: Number.NaN }),
      makeReading({ wallTimeMs: Number.MAX_SAFE_INTEGER + 1 }),
      makeReading({ wallTimeMs: -0 }),
      makeReading({ monotonicMs: -0 }),
      makeReading({ clockFingerprint: "" }),
      makeReading({ clockFingerprint: "clock secret" }),
      makeReading({ clockFingerprint: "a".repeat(257) }),
    ];

    for (const candidate of candidates) {
      expectStableError(() => validateClockReading(candidate), "HOST_RESPONSE_INVALID");
    }
  });

  it("[CASE-03] rejects closed-shape and trapping inputs without invoking accessors", () => {
    const extra = { ...makeReading(), unexpected: "injected" };
    expectStableError(() => validateClockReading(extra), "HOST_RESPONSE_INVALID");

    const missing = makeReading() as Partial<MutableClockReading>;
    delete missing.clockFingerprint;
    expectStableError(() => validateClockReading(missing), "HOST_RESPONSE_INVALID");

    const inherited = Object.create(makeReading()) as MutableClockReading;
    expectStableError(() => validateClockReading(inherited), "HOST_RESPONSE_INVALID");

    class ClockCandidate {
      wallTimeMs = 100;
      monotonicMs = 50;
      clockFingerprint = "clock:fixture/1";
    }
    expectStableError(() => validateClockReading(new ClockCandidate()), "HOST_RESPONSE_INVALID");
    expectStableError(() => validateClockReading([]), "HOST_RESPONSE_INVALID");
    expectStableError(() => validateClockReading(null), "HOST_RESPONSE_INVALID");

    const nonEnumerable = makeReading();
    Object.defineProperty(nonEnumerable, "monotonicMs", { enumerable: false, value: 50 });
    expectStableError(() => validateClockReading(nonEnumerable), "HOST_RESPONSE_INVALID");

    let accessorReads = 0;
    const accessor = makeReading();
    Object.defineProperty(accessor, "clockFingerprint", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("raw-clock-secret");
      },
    });
    const accessorError = expectStableError(() => validateClockReading(accessor), "HOST_RESPONSE_INVALID");
    expect(accessorReads).toBe(0);
    expect(accessorError.message).not.toContain("raw-clock-secret");

    const symbol = makeReading();
    Object.defineProperty(symbol, Symbol("injected"), { enumerable: true, value: "injected" });
    expectStableError(() => validateClockReading(symbol), "HOST_RESPONSE_INVALID");

    const proxied = new Proxy(makeReading(), {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    });
    const proxyError = expectStableError(() => validateClockReading(proxied), "HOST_RESPONSE_INVALID");
    expect(proxyError.message).not.toContain("raw-proxy-secret");

    const outerExtra = { previous: makeReading(), current: makeReading(), unexpected: "injected" };
    expectStableError(() => assertContinuity(outerExtra), "HOST_RESPONSE_INVALID");
    const outerMissing = { previous: makeReading() };
    expectStableError(() => assertContinuity(outerMissing), "HOST_RESPONSE_INVALID");
    const outerInherited = Object.create({ previous: makeReading(), current: makeReading() });
    expectStableError(() => assertContinuity(outerInherited), "HOST_RESPONSE_INVALID");
    let outerAccessorReads = 0;
    const outerAccessor = { previous: makeReading(), current: makeReading() };
    Object.defineProperty(outerAccessor, "current", {
      configurable: true,
      enumerable: true,
      get() {
        outerAccessorReads += 1;
        throw new Error("raw-continuity-accessor-secret");
      },
    });
    const outerAccessorError = expectStableError(() => assertContinuity(outerAccessor), "HOST_RESPONSE_INVALID");
    expect(outerAccessorReads).toBe(0);
    expect(outerAccessorError.message).not.toContain("raw-continuity-accessor-secret");
    const outerSymbol = { previous: makeReading(), current: makeReading() };
    Object.defineProperty(outerSymbol, Symbol("injected"), { enumerable: true, value: "injected" });
    expectStableError(() => assertContinuity(outerSymbol), "HOST_RESPONSE_INVALID");
    const outerProxy = new Proxy({ previous: makeReading(), current: makeReading() }, {
      ownKeys() {
        throw new Error("raw-continuity-proxy-secret");
      },
    });
    const outerProxyError = expectStableError(() => assertContinuity(outerProxy), "HOST_RESPONSE_INVALID");
    expect(outerProxyError.message).not.toContain("raw-continuity-proxy-secret");
  });

  it("[CASE-04] accepts an equal current reading as a fresh frozen copy", () => {
    const previous = makeReading();
    const current = makeReading();
    const output = assertContinuity({ previous, current });

    expect(output).toEqual(current);
    expect(output).not.toBe(current);
    expect(Object.isFrozen(output)).toBe(true);
  });

  it("[CASE-05] rejects either independent clock rollback", () => {
    const previous = makeReading({ wallTimeMs: 100, monotonicMs: 50 });
    const wallRollback = makeReading({ wallTimeMs: 99, monotonicMs: 50 });
    const monotonicRollback = makeReading({ wallTimeMs: 100, monotonicMs: 49 });

    expectStableError(() => assertContinuity({ previous, current: wallRollback }), "CLOCK_UNSAFE");
    expectStableError(() => assertContinuity({ previous, current: monotonicRollback }), "CLOCK_UNSAFE");
  });

  it("[CASE-06] rejects a clock fingerprint drift", () => {
    const previous = makeReading({ clockFingerprint: "clock:fixture/1" });
    const current = makeReading({
      wallTimeMs: previous.wallTimeMs + 1,
      monotonicMs: previous.monotonicMs + 1,
      clockFingerprint: "clock:fixture/2",
    });

    expectStableError(() => assertContinuity({ previous, current }), "CLOCK_UNSAFE");
  });

  it("[CASE-07] does not alias mutable validator or continuity inputs", () => {
    const reading = makeReading();
    const validated = validateClockReading(reading);
    const previous = makeReading({ wallTimeMs: 1, monotonicMs: 1 });
    const current = makeReading({ wallTimeMs: 2, monotonicMs: 2 });
    const continued = assertContinuity({ previous, current });
    const validatedBefore = JSON.stringify(validated);
    const continuedBefore = JSON.stringify(continued);

    reading.wallTimeMs = 999;
    reading.clockFingerprint = "clock:mutated";
    previous.monotonicMs = 999;
    current.wallTimeMs = 999;
    current.clockFingerprint = "clock:mutated";

    expect(JSON.stringify(validated)).toBe(validatedBefore);
    expect(JSON.stringify(continued)).toBe(continuedBefore);
    expect(Reflect.set(validated, "wallTimeMs", 0)).toBe(false);
    expect(Reflect.set(continued, "monotonicMs", 0)).toBe(false);
  });
});
