import { createQueueAdmission } from "./queue-admission.js";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 把一次执行排进本机队列，到点唤醒。
 *
 * 不拥有：心跳、云虚拟机、无界面 Host 如何落地。
 *
 * **心跳不能冒充本能力。** 心跳只保证进程还在；这一册要的是「窗口关了
 * 也还在」，而那要么有无界面进程接着，要么就不许这么说。所以这一册
 * 自己不判断「有没有进程接着」——它问 Host 那份回执，然后**照实说**。
 *
 * 第一版**只做本机单用户，一条任务只跑一次**。「每晚一次」由 App 在
 * 跑完之后再排一条：这样就没有「进程停了一周，欠下七次该补几次」那
 * 个问题——而那个问题一旦有默认答案，答案总有一半场景是错的。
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

export interface QueuedTask {
  readonly ref: ExactRef<"queued-task">;
  /** 幂等键。**同一个键排两次是同一条**，不是两条。 */
  readonly key: string;
  readonly sessionRef: ExactRef<"session">;
  readonly work: QueuedWork;
  readonly state: QueuedState;
  /**
   * 什么时候跑。**墙钟。**
   *
   * 和心跳不一样：心跳只活在这个进程里，所以它用单调钟；这一条要
   * 跨重启，而单调钟一重启就从头开始——「今晚三点」在新进程里会变成
   * 「开机三小时后」。
   */
  readonly dueAtMs: number;
  /** 试过几次。 */
  readonly attempts: number;
  readonly maxAttempts: number;
  /** 真的开过几次执行。**没触发就取消掉的话，这个数是零。** */
  readonly runs: number;
  /** 上一次为什么没成。**已经是安全文本**（由执行器那侧负责）。 */
  readonly lastFailure: string | undefined;
}

export interface QueueInput {
  readonly key: string;
  readonly sessionRef: ExactRef<"session">;
  readonly work: QueuedWork;
  readonly dueAtMs: number;
  readonly maxAttempts?: number;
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
export interface StoredTask {
  readonly id: string;
  readonly key: string;
  readonly sessionId: string;
  readonly work: QueuedWork;
  readonly state: QueuedState;
  readonly dueAtMs: number;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly runs: number;
  readonly lastFailure: string | undefined;
}

/**
 * 队列所需的保存、精确核实和恢复窄口。完整合同在 `runtime/`，
 * 从这里 import 回去会成环（§3.6）。装配根把真的那一份传进来。
 */
export interface TaskRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredTask;
    readonly expectedAt?: number;
    readonly signal?: AbortSignal;
    readonly beforeCommit?: NonNullable<QueueEnqueueOptions["beforeCommit"]>;
  }): Promise<unknown>;
  get(scope: { readonly kind: "global" }, id: string, version: number): Promise<{ readonly value: StoredTask; readonly shape: number } | undefined>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredTask }[]>;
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
  readonly runner: (task: QueuedTask, signal: AbortSignal) => Promise<void>;
  /** 排一次定时，回一个取消函数。延时可能超过 24.85 天：实现要分段挂接（`armBoundedTimeout`），不能立刻触发。 */
  readonly arm: (delayMs: number, fire: () => void) => () => void;
  /**
   * 明确失败之后多久再试：第 n 次失败后等 `firstDelayMs × factor^(n-1)`，最多 `maxDelayMs`。
   * 不给用模块默认（1s → 4s → 16s …，封顶 15 分钟）。
   */
  readonly retry?: { readonly firstDelayMs: number; readonly factor: number; readonly maxDelayMs: number };
  /** 落在哪。**不给就是不落盘**，重启后队列是空的。 */
  readonly store?: TaskRowStore;
}

/** 明确失败后的指数退避默认：1s → 4s → 16s → …，封顶 15 分钟。 */
const DEFAULT_QUEUE_RETRY: NonNullable<QueueDeps["retry"]> = Object.freeze({ firstDelayMs: 1_000, factor: 4, maxDelayMs: 900_000 });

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

export interface LocalQueue {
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
  resolveReconcile(ref: ExactRef<"queued-task">, decision: QueueReconcileDecision): Promise<QueuedTask>;
  /** 到点了就跑。 */
  tick(nowMs: number): Promise<QueueReceipt>;
  /** 关机时叫。停掉排着的定时器，不动任何一条的状态。 */
  detachTimers(): void;
  /** 能不能说「关窗口仍在跑」。 */
  claim(): BackgroundClaim;
  /** 从盘上把队列读回来。**在装配根里叫一次。** */
  hydrate(): Promise<void>;
}

export function createLocalQueue(deps: QueueDeps): LocalQueue {
  interface Held {
    readonly ref: ExactRef<"queued-task">;
    readonly key: string;
    readonly sessionRef: ExactRef<"session">;
    readonly work: QueuedWork;
    state: QueuedState;
    dueAtMs: number;
    attempts: number;
    maxAttempts: number;
    runs: number;
    lastFailure: string | undefined;
  }
  const held = new Map<string, Held>();
  const byKey = new Map<string, string>();
  /** 正在跑的那几条各自的取消把手。只在本进程：重启之后正在跑的那一条读回来已是待对账。 */
  const running = new Map<string, AbortController>();
  /**
   * 正在落盘的取消或对账裁定：同一条的下一个裁定等它落定再看，两个人的选择不互相覆盖；`tick` 也不取它
   * （落盘那一刻还排着的那一条不会被开出去）。
   */
  const resolving = new Map<string, Promise<unknown>>();
  const scope = { kind: "global" } as const;
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;
  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是形状指纹，不是「这条改了几次」。拿重试次数
   * 之类的计数去当它，一条重试过三次的任务会在盘上留下四条记录，而
   * `list` 按记录 id 的**字典序**回来——读回来落定的是哪一条全看运气。
   */
  const ROW_VERSION = 1;
  let disarm: (() => void) | undefined;
  let detached = false;
  const retryDelayMs = retryBackoff(deps.retry);

  const view = (one: Held): QueuedTask => ({
    ref: one.ref,
    key: one.key,
    sessionRef: one.sessionRef,
    work: one.work,
    state: one.state,
    dueAtMs: one.dueAtMs,
    attempts: one.attempts,
    maxAttempts: one.maxAttempts,
    runs: one.runs,
    lastFailure: one.lastFailure,
  });

  const save = async (one: Held): Promise<void> => {
    if (deps.store === undefined) {
      return;
    }
    await deps.store.put({
      scope,
      id: one.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      value: {
        id: one.ref.id,
        key: one.key,
        sessionId: one.sessionRef.id,
        work: one.work,
        state: one.state,
        dueAtMs: one.dueAtMs,
        attempts: one.attempts,
        maxAttempts: one.maxAttempts,
        runs: one.runs,
        lastFailure: one.lastFailure,
      },
    });
  };

  const rearm = (nowMs: number): void => {
    disarm?.();
    disarm = undefined;
    if (detached) {
      return;
    }
    let soonest: number | undefined;
    for (const one of held.values()) {
      if (one.state !== "queued") {
        continue;
      }
      soonest = soonest === undefined ? one.dueAtMs : Math.min(soonest, one.dueAtMs);
    }
    if (soonest === undefined) {
      return;
    }
    const when = soonest;
    disarm = deps.arm(Math.max(0, when - nowMs), () => {
      void queue.tick(when).catch(() => undefined);
    });
  };

  const admit = createQueueAdmission(deps.store, deps.newId, async task => {
    const entry: Held = { ...task, ref: mintRef("queued-task", task.id), sessionRef: mintRef("session", task.sessionId) };
    const now = entry.state === "queued" ? await deps.now() : undefined;
    held.set(entry.ref.id, entry); byKey.set(entry.key, entry.ref.id);
    if (now !== undefined) rearm(now);
    return view(entry);
  });
  const queue: LocalQueue = {
    enqueue(input, options): Promise<QueuedTask> {
      const already = byKey.get(input.key);
      return already === undefined ? admit(input, options) : Promise.resolve(view(held.get(already) as Held));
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
        const landing = save({ ...entry, state: "cancelled" });
        resolving.set(entry.ref.id, landing);
        try {
          await landing;
        } finally {
          if (resolving.get(entry.ref.id) === landing) resolving.delete(entry.ref.id);
        }
        entry.state = "cancelled";
      }
      rearm(await deps.now());
      return view(entry);
    },

    async resolveReconcile(ref, decision): Promise<QueuedTask> {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "There is no such queued task.");
      }
      // 钟先读：下面「核对 + 改」之间不再有 await，并发的另一个裁定看到的是这一个落定之后的样子。
      // 人是对着那时的那一跑裁定的：等的这段时间里它又跑过一次（又进了对账），这个裁定就陈旧了，原样回。
      const runsSeen = entry.runs;
      const now = await deps.now();
      for (let busy = resolving.get(entry.ref.id); busy !== undefined; busy = resolving.get(entry.ref.id)) {
        await busy.catch(() => undefined);
      }
      // 同一个裁定已经生效的原样回：作罢过的再作罢，再排过（排着或已在跑，或已跑过一次）的再排。
      if ((decision === "cancel" && entry.state === "cancelled") || (decision === "retry" && (entry.state === "queued" || entry.state === "running" || entry.runs !== runsSeen))) {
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
      // 先落盘，落了才换进内存：写不下去这一条仍是待对账，裁定照实失败。落盘期间它仍是待对账，`tick` 不取。
      const landing = save(next);
      resolving.set(entry.ref.id, landing);
      try {
        await landing;
      } finally {
        resolving.delete(entry.ref.id);
      }
      entry.state = next.state;
      entry.dueAtMs = next.dueAtMs;
      entry.attempts = next.attempts;
      entry.lastFailure = next.lastFailure;
      rearm(now);
      return view(entry);
    },

    async tick(nowMs): Promise<QueueReceipt> {
      // **每条到点的各走各的道**：等外部条件的活不堵队头。这一轮到点的全部开出去，再立刻按剩下排着的重挂定时器。
      const due = [...held.values()].filter((one) => one.state === "queued" && one.dueAtMs <= nowMs && !resolving.has(one.ref.id));
      // 标成 running 在第一个 await 之前、同步做完：同一时刻再来一轮 tick 也不会把它再开一次。
      const outcomes = due.map(async (one): Promise<boolean> => {
        one.state = "running";
        one.attempts += 1;
        one.runs += 1;
        // 把手在第一个 await 之前就挂上：落盘那一刻叫到的取消也接得住。
        const control = new AbortController();
        running.set(one.ref.id, control);
        // 「开跑」没落盘：盘上还是排着；这一次的结局也要先落盘再算（见下面叫停那一路）。
        let unsaved = false, settled = false;
        try {
          try {
            await save(one);
          } catch (error) {
            // 执行器一次也没叫到：按明确失败走（有限次退避，或叫停即取消），不卡在 running。
            one.runs -= 1;
            unsaved = true;
            throw error;
          }
          if (control.signal.aborted) {
            // 执行器还没叫到就被叫停：一次都没跑，次数退回去。
            one.attempts -= 1;
            one.runs -= 1;
            one.state = "cancelled";
            return false;
          }
          await deps.runner(view(one), control.signal);
          one.state = "done";
          one.lastFailure = undefined;
          return true;
        } catch (error) {
          const code = (error as { code?: unknown } | undefined)?.code;
          one.lastFailure = (error as { message?: string } | undefined)?.message ?? "";
          if (code === "EFFECT_RECONCILE_REQUIRED") {
            /*
             * **派出过但结果未知：不重试，永远不。**
             *
             * 重试一次可能就是做了第二遍。这一条只能靠人或对账收口，
             * 而在那之前它得一直看得见——所以不是 `failed`。
             */
            one.state = "reconcile-required";
            return false;
          }
          if (control.signal.aborted && unsaved) {
            /*
             * 开跑没落盘时叫停：一次都没跑（次数全退回），而盘上还是「排着」。取消要先落盘才算——不然重启
             * 读回来的是排着，照跑一遍。写不下去就回到盘上那个样子（排着），照实报错，人可以再取消一次。
             */
            one.attempts -= 1;
            settled = true;
            const cancelLanding = save({ ...one, state: "cancelled" });
            resolving.set(one.ref.id, cancelLanding);
            try {
              await cancelLanding;
            } catch (saveError) {
              one.state = "queued";
              throw saveError;
            } finally {
              if (resolving.get(one.ref.id) === cancelLanding) resolving.delete(one.ref.id);
            }
            one.state = "cancelled";
            return false;
          }
          if (control.signal.aborted) {
            // 叫停的：停下了就是取消，不再重试。
            one.state = "cancelled";
            return false;
          }
          if (one.attempts < one.maxAttempts) {
            // 明确失败才重试，**有限次、指数退避**（立刻再来会在一秒里打满次数）；读不到钟就按这一轮的钟算，不卡在 running。
            const failedAt = Math.max(nowMs, await deps.now().catch(() => nowMs));
            if (control.signal.aborted) {
              // 读钟那一刻叫停的：照样是取消，不再排。
              one.state = "cancelled";
              return false;
            }
            const nextDueAtMs = failedAt + retryDelayMs(one.attempts);
            // 先在 resolving 保护下完成落盘，再更新内存态与重挂定时器，消除与并发 cancel()/tick() 写盘竞态。
            settled = true;
            const landing = save({ ...one, state: "queued", dueAtMs: nextDueAtMs });
            resolving.set(one.ref.id, landing);
            try {
              await landing;
            } catch (saveError) {
              // 若开跑本身未落盘（盘上仍是 queued），内存对齐回盘上状态；
              // 若盘上已是 running，进入待对账态（与重启读回语义一致），给出明确核销/重试出口，绝不留内存 running 僵尸态。
              one.state = unsaved ? "queued" : "reconcile-required";
              throw saveError;
            } finally {
              if (resolving.get(one.ref.id) === landing) resolving.delete(one.ref.id);
            }
            if (control.signal.aborted) {
              // 重试落盘期间被叫停：立即按取消落盘，不重挂定时器。
              const cancelLanding = save({ ...one, state: "cancelled" });
              resolving.set(one.ref.id, cancelLanding);
              try {
                await cancelLanding;
              } catch (saveError) {
                // 盘上已落为 queued；取消落盘失败时对齐回盘上状态，允许人/App 重新 cancel，绝不留内存 running 僵尸态。
                one.state = "queued";
                one.dueAtMs = nextDueAtMs;
                throw saveError;
              } finally {
                if (resolving.get(one.ref.id) === cancelLanding) resolving.delete(one.ref.id);
              }
              one.state = "cancelled";
              return false;
            }
            one.state = "queued";
            one.dueAtMs = nextDueAtMs;
            running.delete(one.ref.id);
            rearm(failedAt); // 落盘成功后再立刻按它重挂，不等同一轮里慢的那几条。
            return false;
          }
          one.state = "failed";
          return false;
        } finally {
          if (!settled) {
            const landing = save(one);
            resolving.set(one.ref.id, landing);
            running.delete(one.ref.id);
            try {
              await landing;
            } finally {
              if (resolving.get(one.ref.id) === landing) resolving.delete(one.ref.id);
            }
          } else {
            running.delete(one.ref.id);
          }
        }
      });
      rearm(nowMs);
      return { runs: due.length, done: (await Promise.all(outcomes)).filter(Boolean).length };
    },

    detachTimers(): void {
      detached = true;
      disarm?.();
      disarm = undefined;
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

    async hydrate(): Promise<void> {
      if (deps.store === undefined) {
        return;
      }
      for (const row of await deps.store.list(scope)) {
        const one: Held = {
          // 引用**重新铸**：存下去的那个是上一个进程铸的。
          ref: mintRef("queued-task", row.value.id),
          key: row.value.key,
          sessionRef: mintRef("session", row.value.sessionId),
          work: row.value.work,
          state: row.value.state,
          dueAtMs: row.value.dueAtMs,
          attempts: row.value.attempts,
          maxAttempts: row.value.maxAttempts,
          runs: row.value.runs,
          lastFailure: row.value.lastFailure,
        };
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
      if ([...held.values()].some((one) => one.state === "queued")) {
        rearm(await deps.now());
      }
    },
  };

  return queue;
}
