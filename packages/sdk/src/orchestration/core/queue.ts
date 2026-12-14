import { checkQueueIdentity, createQueueAdmission, sameQueueTask, validTask } from "./queue-admission.js";
import { createPrologueError, isPrologueError, mintRef, isWireIdentifier, type ExactRef } from "../../kernel/core/index.js";

/**
 * 把一次执行排进本机队列，到点唤醒。
 *
 * 本机队列由有界面或无界面的 Runtime 驱动。App 选择一次性或完成后的固定间隔，
 * 决定错过的业务工作如何处理。排程与重试不改变该期的授权要求。
 */

export type QueuedState =
  | "queued"
  | "running"
  | "done"
  | "failed"
  /** 派出过但结果未知。**永远不自动再派**；出口是人经 `resolveReconcile` 选再排一次或作罢。 */
  | "reconcile-required"
  | "cancelled";

/** 人对一条待对账任务的裁定：`retry` 再排一次（立刻到点），`cancel` 作罢。 */
export type QueueReconcileDecision = "retry" | "cancel";

/** 要跑什么。**可序列化**——它要落盘，重启之后照着它重挂。 */
export interface QueuedWork {
  /** App 自己的词汇。SDK 不认识它的含义，只负责原样交还给执行器。 */
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** Only the App that performs the work can declare a new attempt safe. No result means success. */
export interface QueueWorkResult {
  readonly outcome: "retry" | "refused" | "skip" | "reconcile-required";
}

export interface QueueRetry {
  readonly firstDelayMs: number;
  readonly factor: number;
  readonly maxDelayMs: number;
}

export interface QueuedTask {
  readonly ref: ExactRef<"queued-task">;
  /** 幂等键。**同一个键排两次是同一条**，不是两条。 */
  readonly key: string;
  readonly sessionRef: ExactRef<"session">;
  readonly work: QueuedWork;
  readonly state: QueuedState;
  /** The next eligible attempt. A retry moves only this clock. */
  readonly dueAtMs: number;
  /** Original due time of this occurrence. */
  readonly scheduledAtMs: number;
  /** No dispatch while true. The next clock reading establishes the full delay. */
  readonly awaitingClock?: true;
  /** Stable across automatic retries and a human decision on an uncertain attempt. */
  readonly occurrence: number;
  readonly everyMs?: number;
  /** 试过几次。 */
  readonly attempts: number;
  readonly maxAttempts: number;
  /** 真的开过几次执行。**没触发就取消掉的话，这个数是零。** */
  readonly runs: number;
  /** Safe SDK code or queue-owned reason. Never the raw exception message. */
  readonly lastFailure: string | undefined;
}

export interface QueueInput {
  readonly key: string;
  readonly sessionRef: ExactRef<"session">;
  readonly work: QueuedWork;
  readonly dueAtMs: number;
  readonly maxAttempts?: number;
  /** Repeat after this interval from successful completion. Omit for a single occurrence. */
  readonly everyMs?: number;
}

/** Only this admission uses these live checks. They are never persisted or given to a timer. */
export interface QueueEnqueueOptions {
  readonly signal?: AbortSignal;
  readonly beforeCommit?: () => Promise<void | (() => void)>;
}

/** 一次 `tick` 的结果。 */
export interface QueueReceipt {
  /** 这一轮开了几次执行。 */
  readonly runs: number;
  /** 其中成了几次。 */
  readonly done: number;
}

/**
 * 队列能不能兑现「关窗口仍在跑」。
 *
 * **不是一个布尔值加一句祝福**：说不能的时候要说得出为什么，不然
 * 上层只会把它当成一个可以忽略的 flag。
 */
export interface BackgroundClaim {
  readonly survivesWindowClose: boolean;
  readonly why: string;
}

/** 落盘那一行。**执行器不在里面**——函数不落盘。 */
export interface StoredTask extends Omit<QueuedTask, "ref" | "sessionRef"> {
  readonly id: string;
  readonly sessionId: string;
}

/**
 * 队列所需的保存、精确核实和恢复窄口。完整合同在 `runtime/`，
 * 从这里 import 回去会成环（§3.6）。装配根把真的那一份传进来。
 */
export interface TaskRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly shape: number;
    readonly value: StoredTask;
    readonly expectedAt?: number;
    readonly signal?: AbortSignal;
    readonly beforeCommit?: NonNullable<QueueEnqueueOptions["beforeCommit"]>;
  }): Promise<unknown>;
  get(scope: { readonly kind: "global" }, id: string): Promise<{ readonly value: StoredTask; readonly shape: number } | undefined>;
  list(scope: { readonly kind: "global" }, onUnreadable?: () => void): Promise<readonly { readonly value: StoredTask }[]>;
}

export interface QueueDeps {
  readonly newId: () => string;
  /** 墙钟。**Host 那一份**，不是域代码自己去取的系统时钟。 */
  readonly now: () => Promise<number>;
  /**
   * 这台 Host 在窗口关掉之后还在吗。**来自握手回执**，不是这一册猜的。
   */
  readonly detached: () => boolean;
  /**
   * 到点跑什么。**由 App 在装配时挂一次**，重启之后重新挂。
   *
   * 落盘的是「跑什么」这份事实，不是这个函数——函数落不了盘，而
   * 把它写成能落盘的样子就等于承诺了重启后自己会跑，那是假的。
   *
   * `signal`：这一次执行的取消信号。`cancel()` 叫到正在跑的这一条时触发；执行器照它停下手里的活。
   * 已经派出、结果说不准的外部写照旧抛 `EFFECT_RECONCILE_REQUIRED`，那一条进对账，不算取消。
   */
  readonly runner: (task: QueuedTask, signal: AbortSignal) => Promise<void | QueueWorkResult>;
  /** 排一次定时，回一个取消函数。延时可能超过 24.85 天：实现要分段挂接（`armBoundedTimeout`），不能立刻触发。 */
  readonly arm: (delayMs: number, fire: () => void) => () => void;
  /**
   * 明确失败之后多久再试：第 n 次失败后等 `firstDelayMs × factor^(n-1)`，最多 `maxDelayMs`。
   * 不给用模块默认（1s → 4s → 16s …，封顶 15 分钟）。
   */
  readonly retry?: QueueRetry;
  /** 落在哪。**不给就是不落盘**，重启后队列是空的。 */
  readonly store?: TaskRowStore;
  readonly deferWake?: boolean;
}

/** 明确失败后的指数退避默认：1s → 4s → 16s → …，封顶 15 分钟。 */
export const DEFAULT_QUEUE_RETRY: QueueRetry = Object.freeze({ firstDelayMs: 1_000, factor: 4, maxDelayMs: 900_000 });

/**
 * 第 n 次明确失败之后等多久：`firstDelayMs × factor^(n-1)`，最多 `maxDelayMs`。
 *
 * 不成数的（非有限、≤ 0）回到默认：一个 NaN 落进 `dueAtMs`，这条任务就永远不到点。
 */
function retryBackoff(given: QueueDeps["retry"]): (failures: number) => number {
  const positive = (value: number | undefined, fallback: number): number =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
  const first = positive(given?.firstDelayMs, DEFAULT_QUEUE_RETRY.firstDelayMs);
  const factor = positive(given?.factor, DEFAULT_QUEUE_RETRY.factor);
  const max = positive(given?.maxDelayMs, DEFAULT_QUEUE_RETRY.maxDelayMs);
  return (failures) => Math.min(max, first * factor ** Math.max(0, failures - 1));
}

export interface RunQueue {
  /**
   * 排一条。
   *
   * **同一个幂等键回原来那条**，不新排一条——「每晚一次」那种任务在
   * 重启后会被再排一遍，没有这一条就会攒出一堆同样的活。
   */
  enqueue(input: QueueInput, options?: QueueEnqueueOptions): Promise<QueuedTask>;
  get(ref: ExactRef<"queued-task">): QueuedTask | undefined;
  find(key: string): QueuedTask | undefined;
  list(): readonly QueuedTask[];
  /**
   * 取消。**没触发的取消掉，执行次数为零。** 正在跑的：触发那一次执行的 `AbortSignal`，立刻回当前这一条
   * （仍是 `running`）；执行器停下之后记 `cancelled`、不再重试——它照样跑完了就是 `done`，它报结果未知就是
   * `reconcile-required`（取消不把一次可能已落地的外部写说成「没发生」）。已结束的原样回，重复取消无副作用。
   */
  cancel(ref: ExactRef<"queued-task">): Promise<QueuedTask>;
  /**
   * 待对账那一条的出口：人看过之后裁定。`retry`：再排一次、立刻到点（只有人明确选了才发生，SDK 从不自动再派）；
   * `cancel`：作罢，记 `cancelled`。只收 `reconcile-required`；已经作罢的再叫一次 `cancel` 原样回。
   */
  resolveReconcile(ref: ExactRef<"queued-task">, decision: QueueReconcileDecision, observedRuns?: number): Promise<QueuedTask>;
  /** 到点了就跑。 */
  tick(nowMs: number, recheck?: () => Promise<number | undefined>): Promise<QueueReceipt>;
  resumeTimers(): void;
  /** 关机时叫。停掉排着的定时器，不动任何一条的状态。 */
  runDue(): Promise<QueueReceipt>;
  settleStarts(): Promise<void>;
  detachTimers(): void;
  /** 能不能说「关窗口仍在跑」。 */
  claim(): BackgroundClaim;
  /** 从盘上把队列读回来。**在装配根里叫一次。** */
  hydrate(onUnreadable?: () => void): Promise<void>;
}

export interface LocalQueue extends Pick<RunQueue, "enqueue" | "get" | "find" | "list" | "cancel" | "runDue" | "claim"> {
  /** A decision on one observed attempt cannot restart a later unknown operation. */
  resolveReconcile(task: Pick<QueuedTask, "ref" | "runs">, decision: QueueReconcileDecision): Promise<QueuedTask>;
}

export function appQueue(run: RunQueue, ready: () => void): LocalQueue {
  const face: LocalQueue = {
    get: run.get, list: run.list, find: run.find, claim: run.claim,
    enqueue(input, options) {
      ready();
      if (typeof input?.work?.kind !== "string" || input.work.kind.startsWith("prologue:")) {
        return Promise.reject(createPrologueError("QUEUE_KIND_RESERVED", "This work kind is reserved for the Runtime."));
      }
      return run.enqueue(input, options);
    },
    cancel(ref) { ready(); return run.cancel(ref); },
    runDue() { ready(); return run.runDue(); },
    async resolveReconcile(task, decision) {
      ready();
      if (!task?.ref || !Number.isSafeInteger(task.runs) || task.runs < 0) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Read the queued task and identify its attempt before resolving it.");
      }
      return run.resolveReconcile(task.ref, decision, task.runs);
    },
  };
  return Object.freeze(face);
}

export function createLocalQueue(deps: QueueDeps): RunQueue {
  type Held = { -readonly [K in keyof QueuedTask]: QueuedTask[K] };
  const held = new Map<string, Held>();
  const byKey = new Map<string, string>();
  /** 正在跑的那几条各自的取消把手。只在本进程：重启之后正在跑的那一条读回来已是待对账。 */
  const reservations = new Set<Promise<void>>();
  const running = new Map<string, AbortController>();
  /**
   * 正在落盘的取消或对账裁定：同一条的下一个裁定等它落定再看，两个人的选择不互相覆盖；`tick` 也不取它
   * （落盘那一刻还排着的那一条不会被开出去）。
   */
  const resolving = new Map<string, Promise<unknown>>();
  const scope = { kind: "global" } as const;
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;
  let alarm: { cancel(): void } | undefined;
  let detached = false;
  let suspended = deps.deferWake ?? false;
  const assertOpen = () => {
    if (detached) throw createPrologueError("CANCELLED", "Queue shutdown has started.");
  };
  const reserve = () => {
    assertOpen();
    const reservation = Promise.withResolvers<void>();
    reservations.add(reservation.promise);
    return () => { reservations.delete(reservation.promise); reservation.resolve(); };
  };
  const retryDelayMs = retryBackoff(deps.retry);

  const view = (one: Held): QueuedTask => structuredClone(one);
  const fromRow = ({ id, sessionId, ...data }: StoredTask): Held => ({
    ...data, ref: mintRef("queued-task", id), sessionRef: mintRef("session", sessionId),
  });
  const save = async (one: Held): Promise<void> => {
    const store = deps.store;
    if (!store) return;
    const { ref, sessionRef, ...data } = one;
    const value: StoredTask = { ...data, id: ref.id, sessionId: sessionRef.id };
    try {
      await store.put({ scope, id: ref.id, shape: SHAPE, value });
    } catch (error) {
      // The same transition written by a different owner is not our lost acknowledgement.
      if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") {
        const entry = held.get(ref.id);
        if (entry) entry.state = "reconcile-required";
        throw error;
      }
      // A lost acknowledgement must never let a cancelled task run or a finished one be sent twice.
      const row = await store.get(scope, ref.id).catch(() => undefined);
      if (!row || row.shape !== SHAPE || !validTask(row.value) || !sameQueueTask(row.value, value)) {
        const entry = held.get(ref.id);
        if (entry) entry.state = "reconcile-required";
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The queue write could not be confirmed.");
      }
      const saved = row.value;
      if (saved.runs !== one.runs || saved.attempts !== one.attempts || saved.state !== one.state ||
        saved.dueAtMs !== one.dueAtMs || saved.occurrence !== one.occurrence || saved.scheduledAtMs !== one.scheduledAtMs ||
        saved.awaitingClock !== one.awaitingClock || saved.lastFailure !== one.lastFailure) throw error;
    }
  };
  // A late reply cannot move an already armed alarm into the future. Compare request order, never wall values.
  let requested = 0, answered = 0, latest: number | undefined;
  const readTime = async (): Promise<number> => {
    const order = ++requested;
    try {
      const time = await deps.now();
      if (!Number.isFinite(time)) throw createPrologueError("HOST_RESPONSE_INVALID", "The queue clock returned no usable time.");
      if (order > answered) { answered = order; latest = time; }
    } catch (error) {
      if (order > answered) { answered = order; latest = undefined; }
      if (latest === undefined) throw error;
    }
    if (latest === undefined) throw createPrologueError("HOST_RESPONSE_INVALID", "A newer clock reading is unavailable.");
    return latest;
  };
  const wallTime = (): Promise<number | undefined> => readTime().catch(() => undefined);

  const rearm = (nowMs: number | undefined): void => {
    alarm?.cancel();
    alarm = undefined;
    if (detached || suspended) return;
    let soonest: number | undefined;
    for (const one of held.values()) {
      if (one.state !== "queued" || running.has(one.ref.id) || resolving.has(one.ref.id)) continue;
      const due = one.awaitingClock ? (nowMs ?? 0) + retryDelayMs(1) : one.dueAtMs;
      soonest = soonest === undefined ? due : Math.min(soonest, due);
    }
    if (soonest === undefined) return;
    // Timers wake us up. Only a fresh Host reading can authorize dispatch after sleep or a clock change.
    const delay = nowMs === undefined ? retryDelayMs(1) : Math.max(0, soonest - nowMs);
    const wake = async (): Promise<void> => {
      if (current !== alarm) return;
      const now = await wallTime();
      if (current !== alarm) return;
      if (now === undefined) rearm(undefined);
      else await queue.tick(now, wallTime);
    };
    const current: { cancel(): void } = { cancel() {} };
    alarm = current;
    const cancel = deps.arm(delay, () => { void wake().catch(() => undefined); });
    if (alarm === current) current.cancel = cancel;
    else cancel();
  };

  const admit = createQueueAdmission(deps.store, deps.newId, async task => {
    const entry = fromRow(task);
    const now = entry.state === "queued" ? await readTime() : undefined;
    held.set(entry.ref.id, entry); byKey.set(entry.key, entry.ref.id);
    if (now !== undefined) rearm(now);
    return view(entry);
  }, reserve, assertOpen);
  // Publication follows the durable transition. A failed tail write may leave only running on disk.
  const commitOutcome = async (entry: Held, next: Held, started: boolean, control: AbortController): Promise<void> => {
    const id = entry.ref.id;
    const landing = (async () => {
      await save(next);
      // A cancel while writing the retry still controls the next dispatch.
      if (next.state === "queued" && control.signal.aborted) {
        const stopped: Held = { ...next, state: "cancelled" };
        try { await save(stopped); } catch (error) {
          if (entry.state !== "reconcile-required") Object.assign(entry, next);
          throw error;
        }
        next = stopped;
      }
      Object.assign(entry, next);
    })();
    resolving.set(id, landing);
    try {
      await landing;
    } catch (error) {
      if (entry.state === "running") {
        entry.state = started ? "reconcile-required" : "queued";
        if (!started) entry.dueAtMs = next.dueAtMs;
      }
      throw error;
    } finally {
      if (resolving.get(id) === landing) resolving.delete(id);
    }
  };

  // A broken completion clock cannot turn a slow job into an immediately due one.
  const delayed = (entry: Held, base: number, retry: boolean, waiting: boolean): Held => {
    const delay = retry ? retryDelayMs(entry.attempts) : entry.everyMs!;
    const due = base + delay;
    const next: Held = { ...entry, state: "queued", dueAtMs: due };
    if (!Number.isFinite(due) || due <= base) return { ...entry, state: "failed", lastFailure: "QUEUE_TIME_OUT_OF_RANGE" };
    if (!retry) {
      next.scheduledAtMs = due;
      next.attempts = 0;
      if (!entry.awaitingClock) next.occurrence++;
    }
    if (waiting) next.awaitingClock = true;
    else delete next.awaitingClock;
    return next;
  };
  const anchor = async (entry: Held, nowMs: number): Promise<boolean> => {
    const next = delayed(entry, nowMs, entry.attempts > 0, false);
    const landing = save(next);
    resolving.set(entry.ref.id, landing);
    try {
      await landing;
      delete entry.awaitingClock;
      Object.assign(entry, next);
    } finally {
      resolving.delete(entry.ref.id);
      rearm(await wallTime());
    }
    return false;
  };
  const execute = async (entry: Held, nowMs: number, recheck: (() => Promise<number | undefined>) | undefined,
    dispatched: () => void): Promise<boolean> => {
    const id = entry.ref.id;
    const control = new AbortController();
    running.set(id, control);
    entry.state = "running";
    entry.attempts++;
    entry.runs++;
    const release = reserve();
    let started = false;
    try {
      let outcome: QueueWorkResult["outcome"] | "done" | "failed";
      try {
        await save(entry);
        started = true;
      } catch (error) {
        if (held.get(id)?.state === "reconcile-required") throw error;
        // The persisted row is still queued. Nothing was dispatched.
        entry.runs--;
        entry.lastFailure = "QUEUE_START_NOT_SAVED";
      }
      // tick can be given a fixed instant by a virtual clock. Host dispatch always refreshes the reading.
      const at = started && recheck && !control.signal.aborted && !detached ? await recheck() : nowMs;
      if (control.signal.aborted || detached || at === undefined || at < entry.dueAtMs) {
        if (started) entry.runs--;
        entry.attempts--;
        await commitOutcome(entry, { ...entry, state: control.signal.aborted ? "cancelled" : "queued" }, started, control);
        return false;
      }

      if (started) {
        release();
        try {
          const task = view(entry);
          dispatched();
          const result = await deps.runner(task, control.signal);
          if (result === undefined) outcome = "done";
          else if (result && ["retry", "refused", "skip", "reconcile-required"].includes(result.outcome)) outcome = result.outcome;
          else outcome = "failed";
          entry.lastFailure = outcome === "done" || outcome === "skip" ? undefined :
            outcome === "retry" ? "QUEUE_RETRY_REQUESTED" :
            outcome === "refused" ? "QUEUE_REFUSED" :
            outcome === "reconcile-required" ? "EFFECT_RECONCILE_REQUIRED" : "QUEUE_INVALID_RESULT";
        } catch (error) {
          const code = (error as { code?: unknown } | undefined)?.code;
          const unknown = code === "EFFECT_RECONCILE_REQUIRED" || code === "STORAGE_RECONCILE_REQUIRED";
          outcome = unknown ? "reconcile-required" : "failed";
          entry.lastFailure = unknown ? code : isPrologueError(error) ? error.code : "QUEUE_RUNNER_FAILED";
        }
      } else {
        outcome = "retry";
      }

      const successful = outcome === "done" || outcome === "skip";
      let next: Held;
      if (outcome === "reconcile-required") {
        next = { ...entry, state: "reconcile-required" };
      } else if (successful) {
        next = { ...entry, state: "done" };
        if (entry.everyMs !== undefined && !control.signal.aborted) {
          const finished = await wallTime();
          if (!control.signal.aborted) {
            next = delayed(entry, finished ?? nowMs, false, finished === undefined);
          }
        }
      } else if (control.signal.aborted) {
        next = { ...entry, state: "cancelled" };
      } else if (outcome === "retry" && entry.attempts < entry.maxAttempts) {
        const failedAt = await wallTime();
        next = control.signal.aborted ? { ...entry, state: "cancelled" }
          : delayed(entry, failedAt === undefined || (!recheck && failedAt < nowMs) ? nowMs : failedAt, true, failedAt === undefined);
      } else {
        next = { ...entry, state: "failed" };
      }
      await commitOutcome(entry, next, started, control);
      return successful;
    } finally {
      release();
      running.delete(id);
      if (held.get(id)?.state === "queued" && !detached) {
        const savedAt = await wallTime();
        rearm(savedAt === undefined || recheck ? savedAt : Math.max(nowMs, savedAt));
      }
    }
  };

  const queue: RunQueue = {
    enqueue(input, options): Promise<QueuedTask> {
      const sessionRef = { ...input.sessionRef };
      if (sessionRef.kind !== "session" || sessionRef.revision !== 1 || !isWireIdentifier(sessionRef.id)) {
        return Promise.reject(createPrologueError("RUNTIME_OPTIONS_INVALID", "Queued work needs an exact Session reference."));
      }
      input = { ...input, sessionRef };
      const already = byKey.get(input.key);
      if (already === undefined) return admit(input, options);
      const accepted = held.get(already)!;
      return checkQueueIdentity(input, { ...accepted, sessionId: accepted.sessionRef.id }, options?.signal) ?? Promise.resolve(view(accepted));
    },

    get(ref): QueuedTask | undefined {
      const found = held.get(ref.id);
      return found === undefined ? undefined : view(found);
    },

    find(key): QueuedTask | undefined {
      const id = byKey.get(key);
      const found = id === undefined ? undefined : held.get(id);
      return found === undefined ? undefined : view(found);
    },

    list(): readonly QueuedTask[] {
      return Object.freeze([...held.values()].map(view));
    },

    async cancel(ref): Promise<QueuedTask> {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "There is no such queued task.");
      }
      for (;;) {
        if (entry.state === "running") {
          /*
           * **正在跑的：叫停那一次执行，不改这一行。**
           *
           * 现在就标 `cancelled`，一次可能已经改了外面的执行就被写成「没发生」。所以只触发它的信号，
           * 落到哪一态由执行器怎么收场决定（`tick` 里）：停下了是 `cancelled`，跑完了是 `done`，
           * 说不准是 `reconcile-required`。
           */
          running.get(entry.ref.id)?.abort(createPrologueError("CANCELLED", "The queued task was cancelled."));
          // Once the outcome write has started, the caller must see a rejected cancellation write.
          const landing = resolving.get(entry.ref.id);
          if (landing) await landing;
          return view(entry);
        }
        const busy = resolving.get(entry.ref.id);
        if (busy !== undefined) {
          await busy.catch(() => undefined);
          continue;
        }
        break;
      }
      if (entry.state === "queued") {
        // 先落盘，落了才算取消：写不下去照实报错、这一条仍排着；落盘期间 `tick` 不取它。
        const next: Held = { ...entry, state: "cancelled" };
        delete next.awaitingClock;
        const landing = save(next);
        resolving.set(entry.ref.id, landing);
        try {
          await landing;
          entry.state = "cancelled";
          delete entry.awaitingClock;
        } finally {
          resolving.delete(entry.ref.id);
          rearm(await wallTime());
        }
      }
      return view(entry);
    },

    async resolveReconcile(ref, decision, observedRuns): Promise<QueuedTask> {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "There is no such queued task.");
      }
      // 钟先读：下面「核对 + 改」之间不再有 await，并发的另一个裁定看到的是这一个落定之后的样子。
      // 人是对着那时的那一跑裁定的：等的这段时间里它又跑过一次（又进了对账），这个裁定就陈旧了，原样回。
      const runsSeen = observedRuns ?? entry.runs;
      const now = await readTime();
      for (let busy = resolving.get(entry.ref.id); busy !== undefined; busy = resolving.get(entry.ref.id)) {
        await busy.catch(() => undefined);
      }
      if (entry.runs !== runsSeen) return view(entry);
      // 同一个裁定已经生效的原样回：作罢过的再作罢，再排过（排着或已在跑，或已跑过一次）的再排。
      if ((decision === "cancel" && entry.state === "cancelled") || (decision === "retry" && ((entry.state === "queued" && entry.attempts === 0 && entry.runs > 0) || entry.state === "running"))) {
        return view(entry);
      }
      if (entry.state !== "reconcile-required" || (decision !== "retry" && decision !== "cancel")) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          `Only a task waiting on reconciliation can be resolved with "retry" or "cancel"; this one is ${entry.state}.`,
        );
      }
      // 人确认过上一次的结果，才再排一次：立刻到点、次数从头算，照常过执行器和副作用链。
      const next: Held = decision === "cancel"
        ? { ...entry, state: "cancelled" }
        : { ...entry, state: "queued", dueAtMs: now, attempts: 0, lastFailure: undefined };
      delete next.awaitingClock;
      // 先落盘，落了才换进内存：写不下去这一条仍是待对账，裁定照实失败。落盘期间它仍是待对账，`tick` 不取。
      const landing = save(next);
      resolving.set(entry.ref.id, landing);
      try {
        await landing;
      } finally {
        resolving.delete(entry.ref.id);
      }
      delete entry.awaitingClock;
      Object.assign(entry, next);
      // A retry is already due. Publish the alarm in the same turn as its queued state.
      rearm(decision === "retry" ? now : await wallTime());
      return view(entry);
    },

    async tick(nowMs, recheck): Promise<QueueReceipt> {
      if (!Number.isFinite(nowMs)) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A queue tick needs a finite wall time.");
      if (detached || suspended) return { runs: 0, done: 0 };
      // **每条到点的各走各的道**：等外部条件的活不堵队头。这一轮到点的全部开出去，再立刻按剩下排着的重挂定时器。
      const due = [...held.values()].filter((one) => one.state === "queued" && (one.awaitingClock || one.dueAtMs <= nowMs) && !running.has(one.ref.id) && !resolving.has(one.ref.id));
      // 标成 running 在第一个 await 之前、同步做完：同一时刻再来一轮 tick 也不会把它再开一次。
      let runs = 0;
      const outcomes = due.map(one => one.awaitingClock ? anchor(one, nowMs) : execute(one, nowMs, recheck, () => { runs++; }));
      rearm(nowMs);
      const done = (await Promise.all(outcomes)).filter(Boolean).length;
      return { runs, done };
    },

    async runDue() { return queue.tick(await readTime(), wallTime); },
    resumeTimers() {
      if (detached || !suspended) return;
      suspended = false;
      if ([...held.values()].some(one => one.state === "queued")) void wallTime().then(rearm);
    },
    async settleStarts() {
      await Promise.all([...reservations, ...resolving.values()].map(job => job.catch(() => undefined)));
    },
    detachTimers(): void {
      detached = true;
      alarm?.cancel();
      alarm = undefined;
    },

    claim(): BackgroundClaim {
      if (deps.detached()) {
        return {
          survivesWindowClose: true,
          why: "This Host keeps running after the window closes, so queued work really does continue.",
        };
      }
      /*
       * **没有接着的进程就不许说这句话。**
       *
       * 分册里那条失败正是它：「没有接着的进程还声称已在后台跑」。
       * 心跳也不算——心跳只保证进程还在。
       */
      return {
        survivesWindowClose: false,
        why: "This Host stops when its window does, so queued work only runs while this process is alive; a headless Host is needed to keep it going.",
      };
    },

    async hydrate(onUnreadable?: () => void): Promise<void> {
      if (deps.store === undefined) {
        return;
      }
      for (const row of await deps.store.list(scope, onUnreadable)) {
        if (!validTask(row.value)) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A queued task cannot be recovered.");
        const one = fromRow(row.value);
        if (one.state === "running") {
          /*
           * 上一个进程死在这一条上。**结果未知**，不是「没跑成」。
           *
           * 判成 `queued` 就等于自动再派一次，而我们连它上次做没做成
           * 都不知道；判成 `failed` 则是替它断言「没发生」。两句话都
           * 说不得，所以留在对账里——出口是人经 `resolveReconcile` 裁定再排一次或作罢。
           */
          one.state = "reconcile-required";
        }
        held.set(one.ref.id, one);
        byKey.set(one.key, one.ref.id);
      }
      /*
       * **没有排着的就不读表。**
       *
       * `hydrate` 在装配根里跑，而装配这一段的规矩是「只握手加设放行，
       * 别碰别的」——一次读时钟也是一条命令。盘上空着的时候（绝大多数
       * 创建都是），这一读什么都换不来。
       */
      if (!suspended && [...held.values()].some((one) => one.state === "queued")) {
        rearm(await readTime());
      }
    },
  };

  return queue;
}
