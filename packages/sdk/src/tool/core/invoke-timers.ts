import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import type { ToolRegistration } from "./catalog.js";
import type { ToolAbort } from "./invoke.js";

export function createToolAbort(): ToolAbort & { fire(): Promise<void> } {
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
    async fire() {
      if (requested) {
        return;
      }
      requested = true;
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
  onFire?: () => void | Promise<void>,
): {
  race<T>(work: Promise<T>): Promise<T>;
  pause(): void;
  resume(): void;
  clear(): void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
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

  const arm = (): void => {
    timer = setTimeout(() => {
      deadlineFired = true;
      void Promise.resolve()
        .then(() => onFire?.())
        .then(
          () => fired?.(timeoutError()),
          () => fired?.(timeoutError()),
        );
    }, ms);
    timer.unref?.();
  };
  const disarm = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  arm();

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
            if (isUnknownOutcome(workError)) {
              finish(() => reject(keepUnknownWithTimeout(workError, timeoutError())));
              return;
            }
            finish(() => reject(error));
          },
        );
      }),
    pause: disarm,
    resume: () => {
      if (timer === undefined && !deadlineFired) {
        arm();
      }
    },
    clear: disarm,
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

export async function runSafeReadTimed<T>(
  registration: ToolRegistration,
  args: Readonly<Record<string, unknown>>,
  run: (input: {
    readonly callId?: string;
    readonly registration: ToolRegistration;
    readonly args: Readonly<Record<string, unknown>>;
    readonly abort?: ToolAbort;
    readonly signal?: AbortSignal;
  }) => Promise<T>,
  signal: AbortSignal | undefined,
  callId: string | undefined,
): Promise<T> {
  if (signal?.aborted) throw createPrologueError("CANCELLED", `The "${registration.name}" read was cancelled.`);
  const readAbort = createToolAbort();
  const readDeadline = toolDeadline(registration.timeoutMs, registration.name, () => readAbort.fire());
  const onSignalAbort = (): void => { void readAbort.fire(); };
  signal?.addEventListener("abort", onSignalAbort, { once: true });
  try {
    return await readDeadline.race(run({
      registration,
      args,
      abort: readAbort,
      ...(signal === undefined ? {} : { signal }),
      ...(callId === undefined ? {} : { callId }),
    }));
  } finally {
    signal?.removeEventListener("abort", onSignalAbort);
    readDeadline.clear();
  }
}
