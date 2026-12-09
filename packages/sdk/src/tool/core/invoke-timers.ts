import { armBoundedTimeout, createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { isUnknownWriteError, timeoutFailure, ToolTimeout } from "./step-failure.js";
import type { ToolAbort, ToolRunner } from "./invoke.js";

const abortReasons = new WeakMap<ToolAbort, ToolTimeout>();

export function toolTimeoutReason(abort: ToolAbort | undefined): ToolTimeout | undefined {
  return abort === undefined ? undefined : abortReasons.get(abort);
}

export function createToolAbort(): ToolAbort & { fire(reason?: ToolTimeout): Promise<void> } {
  let requested = false;
  const listeners = new Set<() => void | Promise<void>>();
  return {
    requested: () => requested,
    subscribe(listener) {
      listeners.add(listener);
      if (requested) {
        try {
          void Promise.resolve(listener()).catch(() => undefined);
        } catch {
          // 同步抛错不改已经发出的停止意图。
        }
      }
      return () => {
        listeners.delete(listener);
      };
    },
    async fire(reason) {
      if (requested) {
        return;
      }
      requested = true;
      if (reason !== undefined) abortReasons.set(this, reason);
      const jobs = [...listeners].map((listener) => {
        try {
          return Promise.resolve(listener());
        } catch (error) {
          return Promise.reject(error);
        }
      });
      await Promise.allSettled(jobs);
    },
  };
}

export function toolDeadline(
  ms: number,
  name: string,
  onFire?: (reason: ToolTimeout) => void | Promise<void>,
  options?: { readonly startPaused?: boolean },
): {
  race<T>(work: Promise<T>): Promise<T>;
  expire(reason: ToolTimeout): void;
  pause(): boolean;
  resume(): void;
  clear(): void;
} {
  let timer: (() => void) | undefined;
  let fired: ((reason: unknown) => void) | undefined;
  let deadlineFired = false;
  const timeoutError = (): ReturnType<typeof createPrologueError> =>
    createPrologueError(
      "TOOL_TIMEOUT",
      `The tool "${name}" did not finish within its registered ${ms}ms.`,
    );
  const rang = new Promise<never>((_, reject) => {
    fired = reject;
  });
  rang.catch(() => undefined);

  const expire = (reason: ToolTimeout, inherited = false): void => {
    if (deadlineFired) return;
    deadlineFired = true;
    const finish = (): void => fired?.(timeoutFailure(reason));
    if (inherited) {
      // The enclosing deadline has already expired. An unresponsive abort listener cannot prevent
      // this dispatched effect from recording its unknown outcome.
      void Promise.resolve(onFire?.(reason)).catch(() => undefined);
      finish();
    } else {
      // Own deadlines wait for transport cancellation and its final error to reach the runner.
      void Promise.resolve().then(() => onFire?.(reason)).then(finish, finish);
    }
  };
  const arm = (): void => {
    timer = armBoundedTimeout(ms, () => expire(new ToolTimeout(timeoutError().safeMessage)));
  };
  const disarm = (): boolean => {
    if (timer !== undefined) {
      timer();
      timer = undefined;
      return true;
    }
    return false;
  };
  if (options?.startPaused !== true) {
    arm();
  }

  return {
    race: <T>(work: Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        let settled = false;
        const finish = (apply: () => void): void => {
          if (settled) {
            return;
          }
          settled = true;
          disarm();
          apply();
        };
        let workError: unknown;
        void work.then(
          (value) => {
            if (deadlineFired) {
              return;
            }
            finish(() => resolve(value));
          },
          (error) => {
            workError = error;
            if (deadlineFired) {
              return;
            }
            finish(() => reject(error));
          },
        );
        void rang.then(
          () => undefined,
          (error) => {
            if (isUnknownWriteError(error)) {
              finish(() => reject(error));
              return;
            }
            if (isUnknownWriteError(workError)) {
              finish(() => reject(workError));
              return;
            }
            if (isUnknownOutcome(workError)) {
              finish(() => reject(keepUnknownWithTimeout(workError, timeoutError())));
              return;
            }
            finish(() => reject(error));
          },
        );
      }),
    expire: (reason) => expire(reason, true),
    pause: disarm,
    resume: () => {
      if (timer === undefined && !deadlineFired) {
        arm();
      }
    },
    clear: () => {
      disarm();
    },
  };
}

function isUnknownOutcome(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "EFFECT_RECONCILE_REQUIRED"
  );
}

function keepUnknownWithTimeout(error: unknown, timeout: ReturnType<typeof createPrologueError>) {
  const prior = isPrologueError(error)
    ? error.safeMessage
    : "The dispatched action has no final result.";
  return createPrologueError("EFFECT_RECONCILE_REQUIRED", `${prior} ${timeout.safeMessage}`);
}

/**
 * 不造 Effect 的那一档（`read`）怎么跑：登记的超时照掐，**等人那一段不算**（普通提问停表等回答），派出之后要收的
 * 结果（派子 Agent）在超时之外收；Run 取消时通知真正动手的那一位。
 */
export async function runDirectTimed(
  input: Omit<Parameters<ToolRunner>[0], "abort" | "waitForInput" | "afterDispatch" | "gate">,
  run: ToolRunner,
): Promise<Awaited<ReturnType<ToolRunner>>> {
  const { registration, signal } = input;
  if (signal?.aborted) throw createPrologueError("CANCELLED", `The "${registration.name}" call was cancelled.`);
  const abort = createToolAbort();
  const deadline = toolDeadline(registration.timeoutMs, registration.name, (reason) => abort.fire(reason));
  const onSignalAbort = (): void => {
    if (signal?.reason instanceof ToolTimeout) deadline.expire(signal.reason);
    else void abort.fire();
  };
  signal?.addEventListener("abort", onSignalAbort, { once: true });
  const waitForInput = async <T>(work: Promise<T>): Promise<T> => {
    const armed = deadline.pause();
    try { return await work; } finally { if (armed) deadline.resume(); }
  };
  let collect: (() => Promise<string>) | undefined;
  try {
    const body = await deadline.race(run({ ...input, abort, waitForInput, afterDispatch: (later) => { collect = later; } }));
    if (collect === undefined) return body;
    deadline.clear();
    return await collect();
  } finally {
    signal?.removeEventListener("abort", onSignalAbort);
    deadline.clear();
  }
}
