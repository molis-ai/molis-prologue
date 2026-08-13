import { createRuntimeHostError } from "./runtime-error.js";

export type RuntimeLifecycleBudgetOutcome<T> =
  | Readonly<{ status: "completed"; value: T }>
  | Readonly<{ status: "failed"; reason: unknown }>
  | Readonly<{ status: "deadline" }>
  | Readonly<{ status: "cancelled" }>;

export interface RuntimeLifecycleScheduler {
  race<T>(input: Readonly<{
    phase: "startup" | "shutdown";
    deadlineMs: number;
    signal?: AbortSignal;
    operation: () => Promise<T>;
  }>): Promise<RuntimeLifecycleBudgetOutcome<T>>;
}

type ValidatedRaceInput<T> = Readonly<{
  phase: "startup" | "shutdown";
  deadlineMs: number;
  signal?: AbortSignal;
  operation: () => Promise<T>;
}>;

const STARTUP_KEYS = ["phase", "deadlineMs", "operation"] as const;
const STARTUP_SIGNAL_KEYS = ["phase", "deadlineMs", "signal", "operation"] as const;
const SHUTDOWN_KEYS = ["phase", "deadlineMs", "operation"] as const;
const ABORTED_GETTER = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
const ADD_EVENT_LISTENER = EventTarget.prototype.addEventListener;
const REMOVE_EVENT_LISTENER = EventTarget.prototype.removeEventListener;

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function readExactDataValuesSnapshot(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const ownKeys = Reflect.ownKeys(descriptors);
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return undefined;
    }

    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = descriptors[key];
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

function isPlatformAbortSignal(input: unknown): input is AbortSignal {
  if (typeof input !== "object" || input === null || ABORTED_GETTER === undefined) {
    return false;
  }
  try {
    Reflect.apply(ABORTED_GETTER, input, []);
    return true;
  } catch {
    return false;
  }
}

function readAborted(signal: AbortSignal): boolean {
  return Reflect.apply(ABORTED_GETTER as (this: AbortSignal) => boolean, signal, []) as boolean;
}

function addAbortListener(signal: AbortSignal, listener: EventListener): void {
  Reflect.apply(ADD_EVENT_LISTENER, signal, ["abort", listener, { once: true }]);
}

function removeAbortListener(signal: AbortSignal, listener: EventListener): void {
  Reflect.apply(REMOVE_EVENT_LISTENER, signal, ["abort", listener]);
}

function isDeadlineMs(input: unknown): input is number {
  return typeof input === "number" &&
    Number.isInteger(input) &&
    !Object.is(input, -0) &&
    input >= 1 &&
    input <= 300_000;
}

function validateRaceInput<T>(input: unknown): ValidatedRaceInput<T> {
  if (typeof input !== "object" || input === null) {
    return rejectOptions();
  }

  let selectedPhase: "startup" | "shutdown" | undefined;
  let expectedKeys: readonly string[] | undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return rejectOptions();
    }
    const phaseDescriptor = Object.getOwnPropertyDescriptor(input, "phase");
    if (!phaseDescriptor || !("value" in phaseDescriptor) || phaseDescriptor.enumerable !== true) {
      return rejectOptions();
    }
    const phase = phaseDescriptor.value;
    selectedPhase = phase === "startup" || phase === "shutdown" ? phase : undefined;
    expectedKeys = selectedPhase === "startup"
      ? (Object.prototype.hasOwnProperty.call(input, "signal") ? STARTUP_SIGNAL_KEYS : STARTUP_KEYS)
      : selectedPhase === "shutdown"
        ? SHUTDOWN_KEYS
        : undefined;
  } catch {
    return rejectOptions();
  }
  if (!expectedKeys || selectedPhase === undefined) {
    return rejectOptions();
  }

  const values = readExactDataValuesSnapshot(input, expectedKeys);
  if (!values) {
    return rejectOptions();
  }

  const phase = values[0];
  const deadlineMs = values[1];
  const hasSignal = expectedKeys === STARTUP_SIGNAL_KEYS;
  const signal = hasSignal ? values[2] : undefined;
  const operation = values[hasSignal ? 3 : 2];
  if (
    phase !== selectedPhase ||
    !isDeadlineMs(deadlineMs) ||
    typeof operation !== "function"
  ) {
    return rejectOptions();
  }

  if (hasSignal) {
    if (!isPlatformAbortSignal(signal)) {
      return rejectOptions();
    }
    return Object.freeze({
      phase: "startup",
      deadlineMs,
      signal,
      operation: operation as () => Promise<T>,
    });
  }
  return Object.freeze({
    phase: selectedPhase,
    deadlineMs,
    operation: operation as () => Promise<T>,
  });
}

function runRace<T>(input: ValidatedRaceInput<T>): Promise<RuntimeLifecycleBudgetOutcome<T>> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let listenerAttached = false;

    const finish = (outcome: RuntimeLifecycleBudgetOutcome<T>): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== undefined) {
        try {
          clearTimeout(timer);
        } catch {
          // Cleanup cannot replace or suppress the first terminal outcome.
        }
      }
      if (listenerAttached && input.signal) {
        listenerAttached = false;
        try {
          removeAbortListener(input.signal, onAbort);
        } catch {
          // Cleanup cannot replace or suppress the first terminal outcome.
        }
      }
      resolve(Object.freeze(outcome));
    };

    const onAbort = (): void => {
      finish({ status: "cancelled" });
    };

    if (input.signal && readAborted(input.signal)) {
      finish({ status: "cancelled" });
      return;
    }

    if (input.signal) {
      addAbortListener(input.signal, onAbort);
      listenerAttached = true;
      if (readAborted(input.signal)) {
        finish({ status: "cancelled" });
        return;
      }
    }

    timer = setTimeout(() => {
      finish({ status: "deadline" });
    }, input.deadlineMs);

    let operationPromise: Promise<T>;
    try {
      operationPromise = Promise.resolve(input.operation());
    } catch (reason) {
      finish({ status: "failed", reason });
      return;
    }

    operationPromise.then(
      (value) => {
        finish({ status: "completed", value });
      },
      (reason: unknown) => {
        finish({ status: "failed", reason });
      },
    );
  });
}

export function createRuntimeLifecycleScheduler(): RuntimeLifecycleScheduler {
  return Object.freeze({
    async race<T>(input: Readonly<{
      phase: "startup" | "shutdown";
      deadlineMs: number;
      signal?: AbortSignal;
      operation: () => Promise<T>;
    }>): Promise<RuntimeLifecycleBudgetOutcome<T>> {
      return runRace(validateRaceInput<T>(input));
    },
  });
}
