import { readFile } from "node:fs/promises";
import { getEventListeners } from "node:events";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  Runtime,
  RuntimeAdapter,
  RuntimeAdapterAttachment,
  RuntimeOperationGate,
  RuntimeState,
  ShutdownReceipt,
} from "../../src/composition/runtime-contract.js";
import {
  createRuntimeLifecycleScheduler,
} from "../../src/kernel/lifecycle-scheduler.js";
import type {
  RuntimeLifecycleBudgetOutcome,
  RuntimeLifecycleScheduler,
} from "../../src/kernel/lifecycle-scheduler.js";

type RuntimeTypeFixture = Readonly<{
  state: RuntimeState;
  runtime: Runtime;
  adapter: RuntimeAdapter;
  gate: RuntimeOperationGate;
  attachment: RuntimeAdapterAttachment;
  receipt: ShutdownReceipt;
}>;
type SchedulerTypeFixture = Readonly<{
  scheduler: RuntimeLifecycleScheduler;
  outcome: RuntimeLifecycleBudgetOutcome<string>;
}>;
type SafeRuntimeHostError = Error & Readonly<{
  code: string;
  retry: string;
  recovery: string;
}>;
type Deferred<T> = Readonly<{
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}>;

const COMPLETED_AT = Object.freeze({
  wallTimeMs: 1,
  monotonicMs: 1,
  clockFingerprint: "clock:test",
});
const COMMON_RECEIPT = {
  schemaVersion: 1,
  storageFlushed: true,
  unfinishedOperationRefs: [],
  incompleteAdapterIds: [],
  completedAt: COMPLETED_AT,
} as const;

const VALID_STOPPED_RECEIPT: ShutdownReceipt = {
  ...COMMON_RECEIPT,
  state: "stopped",
};
const VALID_FAILED_RECEIPT: ShutdownReceipt = {
  ...COMMON_RECEIPT,
  state: "failed",
  errorCode: "SHUTDOWN_TIMEOUT",
};
const INVALID_STOPPED_RECEIPT: ShutdownReceipt = {
  ...COMMON_RECEIPT,
  state: "stopped",
  // @ts-expect-error stopped receipts cannot carry an errorCode.
  errorCode: "SHUTDOWN_TIMEOUT",
};
// @ts-expect-error failed receipts require one of the two stable error codes.
const INVALID_FAILED_RECEIPT: ShutdownReceipt = {
  ...COMMON_RECEIPT,
  state: "failed",
};
void (null as RuntimeTypeFixture | SchedulerTypeFixture | null);
void VALID_STOPPED_RECEIPT;
void VALID_FAILED_RECEIPT;
void INVALID_STOPPED_RECEIPT;
void INVALID_FAILED_RECEIPT;

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function deferred<T>(): Deferred<T> {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return Object.freeze({ promise, resolve: resolvePromise, reject: rejectPromise });
}

function abortListenerCount(signal: AbortSignal): number {
  return getEventListeners(signal, "abort").length;
}

async function captureRejection(promise: Promise<unknown>): Promise<SafeRuntimeHostError> {
  try {
    await promise;
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected rejection");
}

function expectOptionsError(error: SafeRuntimeHostError): void {
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.retry).toBe("never");
  expect(error.recovery).toBe("fix_input");
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(Object.isFrozen(error)).toBe(true);
  expect(error.stack).toBeUndefined();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("CTR-ITEM-02-001 runtime source types", () => {
  it("[CASE-01/02] resolves all six runtime symbols from the single type owner", async () => {
    expect(VALID_STOPPED_RECEIPT.state).toBe("stopped");
    expect(VALID_FAILED_RECEIPT.errorCode).toBe("SHUTDOWN_TIMEOUT");

    const source = await readFile(
      new URL("../../src/composition/runtime-contract.ts", import.meta.url),
      "utf8",
    );
    const declarations = [...source.matchAll(/export\s+(?:type|interface)\s+(RuntimeState|RuntimeAdapterAttachment|RuntimeAdapter|RuntimeModuleProjectionV1|RuntimeOperationGate|Runtime|ShutdownReceipt)\b/g)]
      .map((match) => match[1])
      .sort();
    expect(declarations).toEqual([
      "Runtime",
      "RuntimeAdapter",
      "RuntimeAdapterAttachment",
      "RuntimeModuleProjectionV1",
      "RuntimeOperationGate",
      "RuntimeState",
      "ShutdownReceipt",
    ]);
    expect(source).toMatch(/^import type /m);
    expect(source).not.toMatch(/^import (?!type)/m);
  });
});

describe("CTR-ITEM-02-001 lifecycle total-budget scheduler", () => {
  it("[CASE-03] freezes completed and failed first-terminal outcomes and cleans resources", async () => {
    vi.useFakeTimers();
    const scheduler = createRuntimeLifecycleScheduler();
    const completedController = new AbortController();
    const value = Object.freeze({ result: "ok" });
    const completed = await scheduler.race({
      phase: "startup",
      deadlineMs: 10,
      signal: completedController.signal,
      operation: async () => {
        expect(abortListenerCount(completedController.signal)).toBe(1);
        return value;
      },
    });
    expect(completed).toEqual({ status: "completed", value });
    expect(Object.isFrozen(completed)).toBe(true);
    expect(abortListenerCount(completedController.signal)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const reason = Object.freeze({ opaque: true });
    const failedController = new AbortController();
    const failed = await scheduler.race({
      phase: "startup",
      deadlineMs: 10,
      signal: failedController.signal,
      operation: () => {
        expect(abortListenerCount(failedController.signal)).toBe(1);
        throw reason;
      },
    });
    expect(failed).toEqual({ status: "failed", reason });
    expect((failed as { reason: unknown }).reason).toBe(reason);
    expect(Object.isFrozen(failed)).toBe(true);
    expect(abortListenerCount(failedController.signal)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const rejectedReason = Object.freeze({ rejected: true });
    const rejected = await scheduler.race({
      phase: "shutdown",
      deadlineMs: 10,
      operation: () => Promise.reject(rejectedReason),
    });
    expect(rejected).toEqual({ status: "failed", reason: rejectedReason });
    expect((rejected as { reason: unknown }).reason).toBe(rejectedReason);
    expect(Object.isFrozen(rejected)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("[CASE-03] gives the actually first terminal callback ownership", async () => {
    vi.useFakeTimers();
    const scheduler = createRuntimeLifecycleScheduler();
    const pending = deferred<string>();
    let calls = 0;
    const result = scheduler.race({
      phase: "shutdown",
      deadlineMs: 10,
      operation: () => {
        calls += 1;
        return pending.promise;
      },
    });
    await vi.advanceTimersByTimeAsync(10);
    const deadline = await result;
    expect(deadline).toEqual({ status: "deadline" });
    expect(Object.isFrozen(deadline)).toBe(true);
    expect(calls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);

    pending.resolve("late");
    await Promise.resolve();
    expect(await result).toBe(deadline);

    const controller = new AbortController();
    const completed = scheduler.race({
      phase: "startup",
      deadlineMs: 10,
      signal: controller.signal,
      operation: async () => "first",
    });
    await Promise.resolve();
    controller.abort();
    expect(await completed).toEqual({ status: "completed", value: "first" });
  });

  it("[CASE-04/08] cuts off already-aborted and lost-window startup before the thunk", async () => {
    vi.useFakeTimers();
    const scheduler = createRuntimeLifecycleScheduler();
    const already = new AbortController();
    already.abort();
    const alreadyOperation = vi.fn(async () => "unreachable");
    expect(await scheduler.race({
      phase: "startup",
      deadlineMs: 10,
      signal: already.signal,
      operation: alreadyOperation,
    })).toEqual({ status: "cancelled" });
    expect(alreadyOperation).not.toHaveBeenCalled();
    expect(abortListenerCount(already.signal)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const originalAbortedDescriptor = Object.getOwnPropertyDescriptor(
      AbortSignal.prototype,
      "aborted",
    );
    if (!originalAbortedDescriptor?.get) {
      throw new Error("AbortSignal.prototype.aborted getter unavailable");
    }
    const originalAbortedGetter = originalAbortedDescriptor.get;
    const lostWindow = new AbortController();
    let abortedReads = 0;
    Object.defineProperty(AbortSignal.prototype, "aborted", {
      ...originalAbortedDescriptor,
      get(this: AbortSignal): boolean {
        abortedReads += 1;
        if (abortedReads === 3) {
          lostWindow.abort();
        }
        return Reflect.apply(originalAbortedGetter, this, []) as boolean;
      },
    });
    vi.resetModules();
    let createLostWindowScheduler: typeof createRuntimeLifecycleScheduler;
    try {
      ({ createRuntimeLifecycleScheduler: createLostWindowScheduler } = await import(
        "../../src/kernel/lifecycle-scheduler.js"
      ));
    } finally {
      Object.defineProperty(AbortSignal.prototype, "aborted", originalAbortedDescriptor);
      vi.resetModules();
    }
    const lostOperation = vi.fn(async () => "unreachable");
    expect(await createLostWindowScheduler().race({
      phase: "startup",
      deadlineMs: 10,
      signal: lostWindow.signal,
      operation: lostOperation,
    })).toEqual({ status: "cancelled" });
    expect(lostOperation).not.toHaveBeenCalled();
    expect(abortedReads).toBe(3);
    expect(abortListenerCount(lostWindow.signal)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("[CASE-05] does not abort work and consumes late resolve/reject after deadline/cancel", async () => {
    vi.useFakeTimers();
    const scheduler = createRuntimeLifecycleScheduler();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const lateDeadline = deferred<string>();
      const deadlineResult = scheduler.race({
        phase: "shutdown",
        deadlineMs: 10,
        operation: () => lateDeadline.promise,
      });
      await vi.advanceTimersByTimeAsync(10);
      const deadline = await deadlineResult;
      expect(deadline).toEqual({ status: "deadline" });
      lateDeadline.reject(new Error("opaque-late-deadline"));
      await Promise.resolve();
      await Promise.resolve();
      expect(await deadlineResult).toBe(deadline);

      const controller = new AbortController();
      const lateCancel = deferred<string>();
      let receivedArguments = -1;
      const cancelResult = scheduler.race({
        phase: "startup",
        deadlineMs: 10,
        signal: controller.signal,
        operation: function operation() {
          receivedArguments = arguments.length;
          return lateCancel.promise;
        },
      });
      controller.abort();
      const cancelled = await cancelResult;
      expect(cancelled).toEqual({ status: "cancelled" });
      expect(receivedArguments).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      lateCancel.reject(new Error("opaque-late-cancel"));
      await Promise.resolve();
      await Promise.resolve();
      expect(await cancelResult).toBe(cancelled);

      const resolveController = new AbortController();
      const lateResolve = deferred<string>();
      const resolveResult = scheduler.race({
        phase: "startup",
        deadlineMs: 10,
        signal: resolveController.signal,
        operation: () => lateResolve.promise,
      });
      resolveController.abort();
      const resolveCancelled = await resolveResult;
      lateResolve.resolve("late");
      await Promise.resolve();
      expect(await resolveResult).toBe(resolveCancelled);
      expect(resolveCancelled).toEqual({ status: "cancelled" });

      const hostileController = new AbortController();
      let abortedAccessorReads = 0;
      let addOverrideCalls = 0;
      let removeAccessorReads = 0;
      Object.defineProperties(hostileController.signal, {
        aborted: {
          configurable: true,
          get() {
            abortedAccessorReads += 1;
            throw new Error("unsafe-aborted-secret");
          },
        },
        addEventListener: {
          configurable: true,
          value: (): never => {
            addOverrideCalls += 1;
            throw new Error("unsafe-add-secret");
          },
        },
        removeEventListener: {
          configurable: true,
          get(): never {
            removeAccessorReads += 1;
            throw new Error("unsafe-remove-secret");
          },
        },
      });
      const hostileResult = await scheduler.race({
        phase: "startup",
        deadlineMs: 10,
        signal: hostileController.signal,
        operation: async () => "safe",
      });
      expect(hostileResult).toEqual({ status: "completed", value: "safe" });
      expect(abortedAccessorReads).toBe(0);
      expect(addOverrideCalls).toBe(0);
      expect(removeAccessorReads).toBe(0);
      expect(abortListenerCount(hostileController.signal)).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      const originalRemoveDescriptor = Object.getOwnPropertyDescriptor(
        EventTarget.prototype,
        "removeEventListener",
      );
      if (!originalRemoveDescriptor || !("value" in originalRemoveDescriptor)) {
        throw new Error("EventTarget.prototype.removeEventListener unavailable");
      }
      Object.defineProperty(EventTarget.prototype, "removeEventListener", {
        ...originalRemoveDescriptor,
        value: (): never => {
          throw new Error("unsafe-cleanup-secret");
        },
      });
      vi.resetModules();
      let createCleanupFaultScheduler: typeof createRuntimeLifecycleScheduler;
      try {
        ({ createRuntimeLifecycleScheduler: createCleanupFaultScheduler } = await import(
          "../../src/kernel/lifecycle-scheduler.js"
        ));
      } finally {
        Object.defineProperty(
          EventTarget.prototype,
          "removeEventListener",
          originalRemoveDescriptor,
        );
        vi.resetModules();
      }
      const cleanupController = new AbortController();
      const cleanupLateReject = deferred<string>();
      const cleanupFaultResult = createCleanupFaultScheduler().race({
        phase: "startup",
        deadlineMs: 10,
        signal: cleanupController.signal,
        operation: () => cleanupLateReject.promise,
      });
      await vi.advanceTimersByTimeAsync(10);
      const cleanupFaultDeadline = await cleanupFaultResult;
      expect(cleanupFaultDeadline).toEqual({ status: "deadline" });
      expect(abortListenerCount(cleanupController.signal)).toBe(1);
      cleanupController.abort();
      cleanupLateReject.reject(new Error("opaque-after-cleanup-fault"));
      await Promise.resolve();
      await Promise.resolve();
      expect(await cleanupFaultResult).toBe(cleanupFaultDeadline);
      expect(abortListenerCount(cleanupController.signal)).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(unhandled).toEqual([]);
    } finally {
      process.removeListener("unhandledRejection", onUnhandled);
    }
  });

  it("[CASE-06] rejects every closed-input violation before operation/listener/timer", async () => {
    vi.useFakeTimers();
    const scheduler = createRuntimeLifecycleScheduler();
    const operation = vi.fn(async () => "unreachable");
    const signalController = new AbortController();
    const addSpy = vi.spyOn(signalController.signal, "addEventListener");
    const timerSpy = vi.spyOn(globalThis, "setTimeout");
    let accessorReads = 0;
    const accessor = { phase: "startup", deadlineMs: 10, operation };
    Object.defineProperty(accessor, "operation", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("opaque-accessor");
      },
    });
    const symbol = { phase: "startup", deadlineMs: 10, operation };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const nonEnumerable = { phase: "startup", deadlineMs: 10, operation };
    Object.defineProperty(nonEnumerable, "deadlineMs", { enumerable: false, value: 10 });
    class Candidate {
      phase = "startup";
      deadlineMs = 10;
      operation = operation;
    }
    const fakeSignal = {
      aborted: false,
      addEventListener() {},
      removeEventListener() {},
    };
    const trapped = new Proxy({ phase: "startup", deadlineMs: 10, operation }, {
      ownKeys() {
        throw new Error("opaque-proxy");
      },
    });
    const descriptorTrapped = new Proxy({ phase: "startup", deadlineMs: 10, operation }, {
      getOwnPropertyDescriptor(target, key) {
        if (key === "signal") {
          throw new Error("opaque-signal-probe");
        }
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    let statefulPhaseReads = 0;
    const statefulPhase = new Proxy({ phase: "startup", deadlineMs: 10, operation }, {
      getOwnPropertyDescriptor(target, key) {
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        if (key !== "phase" || !descriptor || !("value" in descriptor)) {
          return descriptor;
        }
        statefulPhaseReads += 1;
        return {
          ...descriptor,
          value: statefulPhaseReads === 1 ? "startup" : "invalid-after-variant-selection",
        };
      },
    });
    const invalidInputs: unknown[] = [
      null,
      undefined,
      [],
      Object.create(null),
      new Candidate(),
      Object.create({ phase: "startup", deadlineMs: 10, operation }),
      { phase: "startup", deadlineMs: 10, operation, extra: true },
      { phase: "startup", deadlineMs: 10 },
      symbol,
      accessor,
      nonEnumerable,
      trapped,
      descriptorTrapped,
      statefulPhase,
      { phase: "startup", deadlineMs: 10, signal: undefined, operation },
      { phase: "startup", deadlineMs: 10, signal: fakeSignal, operation },
      { phase: "startup", deadlineMs: 10, signal: Object.create(AbortSignal.prototype), operation },
      { phase: "shutdown", deadlineMs: 10, signal: signalController.signal, operation },
      { phase: "shutdown", deadlineMs: 10, signal: undefined, operation },
      { phase: "other", deadlineMs: 10, operation },
      { phase: "startup", deadlineMs: 0, operation },
      { phase: "startup", deadlineMs: -0, operation },
      { phase: "startup", deadlineMs: 300_001, operation },
      { phase: "startup", deadlineMs: 1.5, operation },
      { phase: "startup", deadlineMs: Number.NaN, operation },
      { phase: "startup", deadlineMs: Number.POSITIVE_INFINITY, operation },
      { phase: "startup", deadlineMs: "1", operation },
      { phase: "startup", deadlineMs: 10, operation: "not-a-function" },
    ];

    let previousError: SafeRuntimeHostError | undefined;
    for (const invalid of invalidInputs) {
      const error = await captureRejection(scheduler.race(invalid as never));
      expectOptionsError(error);
      if (previousError) {
        expect(error).not.toBe(previousError);
      }
      previousError = error;
    }
    expect(accessorReads).toBe(0);
    expect(statefulPhaseReads).toBe(2);
    expect(operation).not.toHaveBeenCalled();
    expect(addSpy).not.toHaveBeenCalled();
    expect(timerSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("[CASE-07] keeps scheduler and public binding source boundaries closed", async () => {
    const schedulerSource = await readFile(
      new URL("../../src/kernel/lifecycle-scheduler.ts", import.meta.url),
      "utf8",
    );
    expect(schedulerSource).toContain('from "./runtime-error.js"');
    expect(schedulerSource).not.toMatch(/\b(?:Date|performance|timeOrigin|AbortController)\b/);
    expect(schedulerSource).not.toMatch(/\b(?:host|cancelHost|kill|terminate)\b/i);

    const packageJson = await readFile(`${ROOT}/packages/sdk/package.json`, "utf8");
    expect(packageJson).not.toContain("runtime-contract");
    expect(packageJson).not.toContain("lifecycle-scheduler");
  });
});
