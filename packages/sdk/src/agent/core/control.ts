import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { inputFingerprint, snapshotInput, DEFAULT_INPUT_ORIGINAL_CHARS, type InputOriginal, type ModelTarget, type SteerSource } from "../../model/core/index.js";
import type { FrozenStart } from "./start-input.js";

/**
 * 人对一次进行中的 Agent 能做什么。
 *
 * **等人是引擎停住，转向是人推引擎。** 两件事不混。
 */
export type AgentControlState =
  | "running"
  | "pausing"
  | "paused"
  /** 自节奏休眠：到下一个模型边界停住，到点自己接着。 */
  | "sleeping"
  | "stopped"
  | "cancelled"
  | "completed"
  | "failed"
  | "reconcile-required";

/** 转向：给下一轮加一句话。**不新建 Turn，也不扩权。** */
export interface SteerInput {
  readonly text: string;
  /** The current run only. Use session.queueInput to leave an instruction for another run. */
  readonly mode?: "next-boundary" | "interrupt";
  /**
   * 打断当轮生成。
   *
   * 默认 `false`：等这一轮说完，在下一个模型边界插进去。人有时候
   * 一眼就看出它跑偏了，那时候等它把整段说完是浪费——所以给一个
   * 打断的选项。**打断不是取消**：这一跑接着走，只是当轮的话不要了。
   */
  readonly interrupt?: boolean;
  /**
   * App 的幂等键。同键同内容（文本、来源、指向）再来一次，回的是原来那一条——
   * 不再落账，也不再打断一次；同键换了内容是冲突。键要当得了寻址片段。
   * 键表从这条会话开跑时已知的键起头（排着的、带走的、撤回的、之前几跑里带键的），
   * 所以以一个已知的键再作补充，回的是会话里原来那一条——它在哪就在哪，不进这一跑的账。
   */
  readonly key?: string;
  /** 谁说的。缺省是人；`app`、`peer` 以数据入模，不冒充人说的话。 */
  readonly source?: SteerSource;
  /** App-attested person original; requires source:app and does not grant source access. */
  readonly original?: InputOriginal;
  /** 这一条针对的那条旧输入（例如纠正）。只记在账上。 */
  readonly about?: string;
}

/** 一条补充要求被收下的回执。 */
export interface SteerReceipt {
  readonly steerId: string;
  /** 同键同内容的重复提交：回的是原来那一条，账上没有多一笔。 */
  readonly replayed: boolean;
}

/**
 * 撤回一条补充的结果。**不抛错**，按结果分三种：
 * - `withdrawn`：还排着，已经移出，不会入模，账上一笔撤回（同一编号再撤一次也回它）；
 * - `already-applied`：已经放进了模型上下文，撤不回来——要改口就再发一条；
 * - `not-found`：这一跑没有这一条还排着（编号不对，或这一跑已经结束、没读到的那几条已回到会话排队里——去撤会话那一条）。
 */
export interface SteerWithdrawal {
  readonly steerId: string;
  readonly outcome: "withdrawn" | "already-applied" | "not-found";
}

/** 自节奏休眠被收下：睡到什么时候（墙钟毫秒），实际睡多久（超上限夹到上限）。 */
export interface SleepReceipt {
  readonly untilMs: number;
  readonly ms: number;
}

/** 模型边界取走的一条补充。 */
export interface TakenSteer {
  readonly steerId: string;
  readonly text: string;
  readonly source: SteerSource;
}

export interface AgentControl {
  readonly state: AgentControlState;
  /** 这一轮冻住的配方。转向和续跑都改不了它。 */
  readonly frozen: FrozenStart;
  /** 已经落下回执的副作用数。恢复时**不重放**它们。 */
  readonly settledEffects: number;

  /** 停止/取消。**终态是取消或停止，不是成功。** */
  /** With a reply-only stop, already dispatched background children keep their original authority. */
  stop(reason: "stopped" | "cancelled", options?: { readonly replyOnly: true }): void;
  /**
   * 让出：派完这一批工具，这一跑在**下一个模型边界**以 `completed`
   * 收工，把唤醒权交给这几个孩子的终态。不是停止也不是取消——账上
   * 是完成，事件上标着让给了谁。
   */
  requestYield(child: ExactRef<"subagent">): void;
  /**
   * 现在就整理：下一次请求模型之前先压缩一次，不等装满。这一次已经发出去的请求不打断。
   *
   * 和装满时用的是同一套压缩、同样的事件；没有旧内容可整理时发 `compaction-skipped`。没装摘要器的跑不会变。
   */
  compact(): void;
  /** 循环在发出前取走整理请求。**取走即清**。 */
  takeCompactionRequest(): boolean;
  /** 循环在模型边界取走让出请求。**取走即清**。 */
  takeYield(): readonly ExactRef<"subagent">[];
  /**
   * 请求暂停。立即进入 `pausing`，到下一个安全模型边界才进入 `paused`。
   *
   * **不终结 Run。** 已经派出的操作仍按原审批收尾；下一模型请求在真正
   * 恢复前为零。重复请求保持当前暂停状态。
   */
  pause(): void;
  /**
   * 恢复。从那个边界继续，**不重放已有回执的副作用**。睡着的也用它叫醒。
   * 本来就在跑的是空操作；已经结束的报 `RUN_NOT_RUNNING`。
   */
  resume(): void;
  /**
   * 自节奏休眠：这一跑睡一段有界时间，到下一个模型边界停住，到点从那个边界接着。
   *
   * **不新开 Session，不排进等待队列。** 取消 / 停止盖过它；`resume()` 提前叫醒；
   * 期间的转向排着队，醒来那一刻一次带上。超上限（`config.agent.sleep.maxMs`）夹到上限，回执里的 `ms` 是实际睡多久；
   * 没接定时器的跑睡不了（`AGENT_CONTROL_INVALID`）。
   */
  sleep(ms: number): Promise<SleepReceipt>;
  /** 睡到什么时候（墙钟毫秒）。没睡就是 `undefined`。 */
  readonly sleepUntilMs: number | undefined;
  /**
   * 观察 `state` 与 `queuedSteers`。订阅时立即通知一次。
   *
   * 控制面仍是唯一状态主人，不把副本写给调用方去改。
   */
  subscribe(listener: () => void): () => void;
  /**
   * 真正暂停时等待。恢复后为 `true`，终态为 `false`。
   *
   * 若还在 `pausing`，先落到 `paused` 再等——模型边界之外不会假称已经停住。
   */
  waitAtBoundary(): Promise<boolean>;
  /** 终态：该停，而不是边界上的暂停。 */
  shouldStop(): boolean;
  /**
   * 转向。**在下一模型边界生效**，当轮已冻住的东西一律不动。
   *
   * **排队，不覆盖。** 人连说两句话，第二句不该把第一句吃掉——那两句
   * 往往是一件事的两半（「换个方向」＋「顺便看下那个文件」）。
   */
  steer(input: SteerInput): Promise<SteerReceipt>;
  /**
   * 撤回一条还没放进上下文的补充。它不会入模，账上留一笔撤回。结果见 {@link SteerWithdrawal}，不抛错
   * （落账失败照旧拒绝）。
   *
   * **放进上下文之后撤不回来**（`already-applied`）：已经进了模型视野的话，
   * 账上抹掉只会让账和模型看到的东西对不上——要改口就再发一条。
   */
  withdrawSteer(steerId: string): Promise<SteerWithdrawal>;
  /**
   * 中途换模型：从**下一个模型边界**起发往新目标，这一跑不结束、不新开。
   *
   * 和转向分开——转向明写不改冻住的模型，这是另一条命令。校验在这里
   * 就做（协议装了没有、冻住的 params 新协议支不支持），不通过零变化。
   * 边界到来之前再换一次，**后一次盖前一次**。凭据不给时只有和开始那个目标同一个来源（协议 + 主机 + 端口）才沿用开始时那把；
   * 来源不同就不带钥匙（C-02），只有 App 放行的回环或点了名的主机收。
   */
  switchModel(target: ModelTarget, acceptance?: { readonly beforeAccept: () => void }): Promise<void>;
  /** 循环在边界取走排着的换模型。没有就是 `undefined`。 */
  takeModelSwitch(): ModelTarget | undefined;
  /** 等待已接收要求的持久回执，模型边界不得抢先消费。 */
  waitForSteers(): Promise<void>;
  /** 下一轮消费**一条**转向。队列空时是 `undefined`。只给文字，留给自定义循环。 */
  takeSteer(): string | undefined;
  /** 同 `takeSteer`，但带着编号和来源——内置循环用它决定怎么入模。 */
  takeSteerInput(): TakenSteer | undefined;
  /**
   * 循环把一段回复**留进了历史**：已放进上下文、还没读到的那几条，记成被这一次调用读到。
   *
   * 只在回复被留下时调——被打断、失败、重采样、被打回的都不调。不调的循环，
   * 它的补充一律算「没读到」，这是如实，不是猜。
   */
  noteReplyKept(callId: string | undefined): void;
  /** 这一条已被一次留下的回复读到（`steer-read` 记过）。撤回的、还在队里的、放进上下文还没等到回复的都不算。 */
  hasRead(steerId: string): boolean;
  /** 排着几条还没轮到的转向。 */
  readonly queuedSteers: number;
  /**
   * 当轮该不该被打断。
   *
   * 和 `shouldHaltAtBoundary` 不是一回事：那个是「到边界就别往下走了」，
   * 这个是「这一轮的话不要了，但这一跑接着走」。
   */
  shouldInterrupt(): boolean;
  /** 打断已经生效，清掉标记。 */
  clearInterrupt(): void;
  /**
   * 这一跑到终点了，**把终态写回来**。
   *
   * 不写回来的话，`control.state` 会永远停在 `running`——消费方据此
   * 画的界面就永远显示「还在跑」。
   *
   * **已经是终态就不改写**：人在模型还在吐字时点了停止，这一次不能
   * 因为后面那句 `completed` 就变成成功。
   */
  settle(state: "completed" | "failed" | "cancelled" | "stopped"): void;
  /** 现在还能不能安全地再试一次。结果未知时不能。 */
  readonly canRetry: boolean;
  /** 到了模型边界该不该停下。 */
  shouldHaltAtBoundary(): boolean;
  /** 记一笔已落回执的副作用。 */
  noteSettledEffect(): void;
  /**
   * 某笔副作用结果未知。整个 Run 进对账态——**这是终态**，
   * 之后不许重试，因为「再点一次」可能重复一件已经发生的事。
   */
  markReconcileRequired(): void;
  /** 重试。**必须和对账一致**：结果未知时不许再点一次偷偷重做。 */
  assertRetryable(): void;
}

const TERMINAL: readonly AgentControlState[] = [
  "stopped",
  "cancelled",
  "completed",
  "failed",
  "reconcile-required",
];

export function createAgentControl(
  frozen: FrozenStart,
  hooks?: {
    readonly onStop?: (reason: "stopped" | "cancelled", replyOnly?: boolean) => void;
    readonly onSteer?: (id: string, input: SteerInput) => Promise<void>;
    readonly onSteerApplied?: (id: string) => void;
    /** 铸补充的编号。装配根给的是跨 Run 不重复的；不给就是本 Run 内的 `steer-N`。 */
    readonly newSteerId?: () => string;
    /** 撤回落账。和接收同一条顺序链：撤回那一笔一定在它的接收之后。 */
    readonly onSteerWithdrawn?: (id: string) => Promise<void>;
    /** 读到落账。同步：它跟着回复入历史的那一刻走，不等任何东西。 */
    readonly onSteerRead?: (ids: readonly string[], callId: string) => void;
    /**
     * 换模型的校验。**装配根给**：控制面自己不认识协议，也不知道这一跑
     * 冻住了哪些 params。抛了就是拒绝，零变化。
     */
    readonly onModelSwitch?: (target: ModelTarget) => Promise<void>;
    /**
     * 睡眠的定时器归装配根：这一层不碰时钟也不起定时器。到点叫 `wake()`（旧调用方也可继续直接叫 `resume()`）。
     * 回来的是「现在几点」——**从 Host 的钟读**，所以是异步的；`untilMs` 由它算，账上才对得上 Host 的钟；
     * 可选返回 `disarm` 供取消 / 提前恢复 / 终态时立刻撤掉定时器。
     */
    readonly onSleep?: (ms: number, wake?: () => void) => Promise<{ readonly nowMs: number; readonly disarm?: () => void }>;
    /** 一次能睡多久。不给就是不许睡。 */
    readonly maxSleepMs?: number;
    /** Admission bound for original text; Runtime uses config.session. */
    readonly maxInputOriginalChars?: number;
  },
  /**
   * 开跑时就有的事实。装配根给：
   * - `applied`：开跑时从会话排队里带进来的那几条，开场即在上下文里——撤不回来，第一段被留下的回复读到它们；
   * - `keys`：这条会话已知的键（键 → 编号与内容指纹），以它们再作补充回原来那一条。
   */
  seed?: {
    readonly applied?: readonly string[];
    readonly keys?: ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>;
  },
): AgentControl {
  return createRunControl(frozen, hooks, seed);
}

/** Only the assembly needs the applied target for future children. A queued switch has no such authority. */
export function createRunControl(
  frozen: FrozenStart, hooks: Parameters<typeof createAgentControl>[1], seed: Parameters<typeof createAgentControl>[2],
  onSwitchTaken?: (target: ModelTarget) => void,
): AgentControl {
  let state: AgentControlState = "running";
  const steers: { id: string; text: string; source: SteerSource; ready: boolean; interrupt: boolean }[] = [];
  let steerSequence = 0;
  /** 键 → 那一条的指纹和回执。从会话已知的键起头。 */
  const keyed = new Map<string, { readonly fingerprint: string; readonly receipt: Promise<SteerReceipt> }>(
    [...(seed?.keys ?? [])].map(([key, known]) => [key, { fingerprint: known.fingerprint, receipt: Promise.resolve({ steerId: known.inputId, replayed: false }) }]),
  );
  /** 已放进上下文的（撤不回来了）。带进来的那几条开场就在。 */
  const applied = new Set<string>(seed?.applied ?? []);
  /** 已放进上下文、还没被一次留下的回复读到的，按取走的顺序。 */
  const appliedUnread: string[] = [...(seed?.applied ?? [])];
  const read = new Set<string>(); // 已被一次留下的回复读到的。
  /** 已撤回的：同一条再撤一次回原来那一笔。 */
  const withdrawals = new Map<string, Promise<SteerWithdrawal>>();
  const receiving = new Set<Promise<void>>();
  let receivingTail = Promise.resolve();
  let steerFailure: unknown;
  let interrupt = false;
  let pendingSwitch: ModelTarget | undefined;
  let settledEffects = 0;
  const yields: ExactRef<"subagent">[] = [];
  let compactionRequested = false;
  let sleepUntilMs: number | undefined;
  let sleepEpoch = 0;
  let disarmSleep: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const waiters: ((continued: boolean) => void)[] = [];

  const clearSleep = (): void => {
    sleepEpoch += 1;
    sleepUntilMs = undefined;
    const disarm = disarmSleep;
    disarmSleep = undefined;
    if (disarm !== undefined) {
      try {
        disarm();
      } catch {
        // 外部撤表失败不得阻断状态切换（终态 / 对账 / 暂停 / 恢复）。
      }
    }
  };

  const assertLive = (what: string): void => {
    if (TERMINAL.includes(state)) {
      /*
       * **「来晚了」和「你说的话不对」分开报。**
       *
       * 前者是这一跑已经结束——调用方该去看它的终态，重发一遍没有意义；
       * 后者是这次调用本身有毛病（空转向、太长），改一下再来就行。
       * 混成一个码，调用方只能对两种完全不同的处境做同一件事。
       */
      throw createPrologueError(
        "RUN_NOT_RUNNING",
        `This agent run is ${state}; it cannot be ${what}.`,
      );
    }
  };

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const wake = (continued: boolean): void => {
    const pending = waiters.splice(0, waiters.length);
    for (const waiter of pending) {
      waiter(continued);
    }
  };

  const takeSteerInput = (): TakenSteer | undefined => {
    if (steers[0]?.ready === false) {
      throw createPrologueError("AGENT_CONTROL_INVALID", "Wait for the steer receipt before applying it.");
    }
    const next = steers.shift();
    if (next === undefined) {
      return undefined;
    }
    applied.add(next.id);
    appliedUnread.push(next.id);
    hooks?.onSteerApplied?.(next.id);
    notify();
    return { steerId: next.id, text: next.text, source: next.source };
  };

  return {
    get state() {
      return state;
    },
    frozen,
    get settledEffects() {
      return settledEffects;
    },

    stop(reason, options): void {
      if (TERMINAL.includes(state)) {
        // 终态不能重开，也不能被改写成另一种终态。
        return;
      }
      state = reason;
      clearSleep();
      wake(false);
      notify();
      // 停止/取消要立刻通知前台命令。暂停不走这里。
      if (reason === "stopped" && options?.replyOnly === true) hooks?.onStop?.(reason, true);
      else hooks?.onStop?.(reason);
    },

    pause(): void {
      if (state === "pausing" || state === "paused") {
        // 重复请求保持当前暂停状态，不报成功也不改写。
        return;
      }
      assertLive("paused");
      state = "pausing";
      clearSleep();
      notify();
    },

    resume(): void {
      if (state === "running") {
        // 本来就在跑：恢复是空操作。
        return;
      }
      assertLive("resumed");
      // 恢复只是继续跑。已经落了回执的副作用一次都不重放——
      // 恢复不是重试。
      state = "running";
      clearSleep();
      wake(true);
      notify();
    },

    async sleep(ms): Promise<SleepReceipt> {
      assertLive("put to sleep");
      if (state !== "running") {
        throw createPrologueError("AGENT_CONTROL_INVALID", `This agent run is ${state}; only a running run can sleep.`);
      }
      if (!Number.isSafeInteger(ms) || ms <= 0) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A sleep needs a positive whole number of milliseconds.");
      }
      const max = hooks?.maxSleepMs;
      if (max === undefined || hooks?.onSleep === undefined) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "This run cannot sleep: no timer is wired for it.");
      }
      // 超上限夹到上限；回执里的 `ms` 是实际睡多久，模型照它知道睡了多久。
      const slept = Math.min(ms, max);
      clearSleep();
      const myEpoch = sleepEpoch;
      state = "sleeping";
      const wakeThisSleep = (): void => {
        if (sleepEpoch !== myEpoch || state !== "sleeping") return;
        state = "running";
        clearSleep();
        wake(true);
        notify();
      };
      let returned: { readonly nowMs: number; readonly disarm?: () => void };
      try {
        returned = await hooks.onSleep(slept, wakeThisSleep);
      } catch (error) {
        if (sleepEpoch === myEpoch && state === "sleeping") {
          state = "running";
          clearSleep();
          wake(true);
          notify();
        }
        throw error;
      }
      const currentState = (): AgentControlState => state;
      if (sleepEpoch !== myEpoch || currentState() !== "sleeping") {
        // 读钟这一瞬里已被提前叫醒、暂停、取消或进入终态：立刻撤掉刚返回的新定时器。
        try {
          returned.disarm?.();
        } catch {
          // 撤表失败不影响当前已切换的状态与返回值。
        }
        const nowState = currentState();
        if (nowState !== "running") {
          throw createPrologueError("AGENT_CONTROL_INVALID", `This agent run is ${nowState}; only a running run can sleep.`);
        }
        return { untilMs: returned.nowMs + slept, ms: slept };
      }
      const untilMs = returned.nowMs + slept;
      disarmSleep = returned.disarm;
      sleepUntilMs = untilMs;
      notify();
      return { untilMs, ms: slept };
    },

    get sleepUntilMs() {
      return sleepUntilMs;
    },

    compact(): void {
      assertLive("compacted");
      compactionRequested = true;
    },

    takeCompactionRequest(): boolean {
      const asked = compactionRequested;
      compactionRequested = false;
      return asked;
    },

    requestYield(child): void {
      assertLive("yielded");
      yields.push(child);
    },

    takeYield(): readonly ExactRef<"subagent">[] {
      return yields.splice(0, yields.length);
    },

    subscribe(listener): () => void {
      listeners.add(listener);
      listener();
      return () => {
        listeners.delete(listener);
      };
    },

    waitAtBoundary(): Promise<boolean> {
      if (TERMINAL.includes(state)) {
        return Promise.resolve(false);
      }
      if (state === "running") {
        return Promise.resolve(true);
      }
      // 睡着的和暂停的在这里等的是同一件事：有人叫醒（到点、resume）或终态。
      const arrived = state === "pausing";
      if (arrived) {
        state = "paused";
      }
      return new Promise((resolve) => {
        waiters.push(resolve);
        if (arrived) {
          notify();
        }
      });
    },

    shouldStop(): boolean {
      return TERMINAL.includes(state);
    },

    steer(submitted): Promise<SteerReceipt> {
      // 队列与异步落账共用提交时的值，不保留调用方可变对象。
      assertLive("steered");
      const input = snapshotInput(submitted, "AGENT_CONTROL_INVALID", hooks?.maxInputOriginalChars ?? DEFAULT_INPUT_ORIGINAL_CHARS);
      const { mode, interrupt: legacy } = input;
      if ((mode !== undefined && mode !== "next-boundary" && mode !== "interrupt") ||
          (legacy !== undefined && (typeof legacy !== "boolean" || (mode !== undefined && legacy !== (mode === "interrupt"))))) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "Choose next-boundary or interrupt. For later runs use session.queueInput.");
      }
      const { text, source } = input;
      const fingerprint = inputFingerprint(text, source, input.about, input.original);
      if (input.key !== undefined) {
        const earlier = keyed.get(input.key);
        if (earlier !== undefined) {
          /*
           * **同键同内容是同一条，同键换了内容是冲突。** 冲突在这里就拒，零变化：
           * 不排队、不打断、不碰接收链——一次拿错了键的调用，不该让这一跑后面的补充都失败。
           */
          if (earlier.fingerprint !== fingerprint) {
            throw createPrologueError(
              "RUNTIME_IDEMPOTENCY_CONFLICT",
              `The steer key "${input.key}" was already used for a different input in this run.`,
            );
          }
          const replay = earlier.receipt.then((receipt) => ({ steerId: receipt.steerId, replayed: true }));
          void replay.catch(() => undefined);
          return replay;
        }
      }
      // 只排队，不立刻插进当前轮——当前轮已经冻住了。
      const id = hooks?.newSteerId?.() ?? `steer-${++steerSequence}`;
      const entry = { id, text, source, ready: hooks?.onSteer === undefined, interrupt: mode === "interrupt" || legacy === true };
      steers.push(entry);
      if (entry.interrupt) {
        interrupt = true;
      }
      notify();
      if (!hooks?.onSteer) {
        const receipt = Promise.resolve({ steerId: id, replayed: false });
        if (input.key !== undefined) keyed.set(input.key, { fingerprint, receipt });
        return receipt;
      }
      // 接收时刻和持久写入也按提交顺序，不能由两个异步 Host 调用抢排。
      const received = receivingTail.then(() => hooks.onSteer!(entry.id, input)).then(() => {
        entry.ready = true;
      }, (error: unknown) => {
        steerFailure = error;
        const index = steers.indexOf(entry);
        if (index >= 0) {
          steers.splice(index, 1);
          if (entry.interrupt && !steers.some((one) => one.interrupt)) {
            interrupt = false;
          }
        }
        notify();
        throw error;
      }).finally(() => { receiving.delete(received); });
      receiving.add(received);
      // 单次 onSteer 失败不得永久毒化串行链尾：调用方回执照旧拒绝，后续提交仍能继续走自己的 onSteer。
      receivingTail = received.catch(() => undefined);
      // Older callers may ignore the receipt; the model boundary still sees failure.
      void received.catch(() => undefined);
      const receipt = received.then(() => ({ steerId: id, replayed: false }));
      // 不看回执的老调用方不该引出一次没人接的拒绝；失败照样在模型边界被看见。
      void receipt.catch(() => undefined);
      if (input.key !== undefined) keyed.set(input.key, { fingerprint, receipt });
      return receipt;
    },

    withdrawSteer(steerId): Promise<SteerWithdrawal> {
      /*
       * 已经结束的跑不再改账，也不回此前的撤回回执：没读到的那几条已回到会话排队里，由会话那一层撤
       * （`not-found` 就是叫调用方去那边）。读到了的照实说 `already-applied`。
       */
      const settled = (): Promise<SteerWithdrawal> =>
        Promise.resolve({ steerId, outcome: applied.has(steerId) ? "already-applied" : "not-found" });
      if (TERMINAL.includes(state)) return settled();
      const earlier = withdrawals.get(steerId);
      if (earlier !== undefined) {
        return earlier;
      }
      const index = steers.findIndex((entry) => entry.id === steerId);
      if (index < 0) return settled();
      // **同步移出**：撤回和边界取走之间不能留缝，否则一条「撤回了」的话照样进了下一次请求。
      const [removed] = steers.splice(index, 1);
      if (removed?.interrupt === true && !steers.some((one) => one.interrupt)) {
        interrupt = false;
      }
      notify();
      const withdrawn: SteerWithdrawal = Object.freeze({ steerId, outcome: "withdrawn" });
      if (!hooks?.onSteerWithdrawn) {
        const done = Promise.resolve(withdrawn);
        withdrawals.set(steerId, done);
        return done;
      }
      // 排在它自己的接收之后落账；落不下去就和接收失败同一条规则：账不可信，下一边界不往下走。
      const logged = receivingTail.then(() => hooks.onSteerWithdrawn!(steerId)).then(() => undefined, (error: unknown) => {
        steerFailure = error;
        throw error;
      }).finally(() => { receiving.delete(logged); });
      receiving.add(logged);
      receivingTail = logged.catch(() => undefined);
      void logged.catch(() => undefined);
      const done = logged.then(() => withdrawn);
      void done.catch(() => undefined);
      withdrawals.set(steerId, done);
      return done;
    },

    async switchModel(target: ModelTarget, acceptance?: { readonly beforeAccept: () => void }): Promise<void> {
      assertLive("re-targeted");
      if (
        typeof target?.protocol !== "string" ||
        typeof target.endpoint !== "string" ||
        typeof target.model !== "string" ||
        target.model.length === 0
      ) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A model switch needs protocol, endpoint and model.");
      }
      // 校验先于排队：不通过就零变化，原目标照跑。
      const requested = Object.freeze({ protocol: target.protocol, endpoint: target.endpoint, model: target.model,
        ...(target.credentialRef && { credentialRef: Object.freeze({ ...target.credentialRef }) }) });
      await hooks?.onModelSwitch?.(requested);
      assertLive("re-targeted");
      const checked: unknown = acceptance?.beforeAccept();
      if (checked && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
        void Promise.resolve(checked).catch(() => undefined);
        throw createPrologueError("AGENT_CONTROL_INVALID", "A model switch acceptance check must be synchronous.");
      }
      pendingSwitch = requested;
      notify();
    },

    takeModelSwitch(): ModelTarget | undefined {
      const next = pendingSwitch;
      pendingSwitch = undefined;
      if (next) onSwitchTaken?.(next);
      return next;
    },

    async waitForSteers(): Promise<void> {
      while (receiving.size > 0) await Promise.all([...receiving]);
      if (steerFailure !== undefined) throw steerFailure;
    },

    takeSteer(): string | undefined {
      return takeSteerInput()?.text;
    },

    takeSteerInput,

    noteReplyKept(callId): void {
      // 没有调用身份就说不清是哪一次读到的：不报，宁可落成「没读到」。
      if (callId === undefined || appliedUnread.length < 1) {
        return;
      }
      const ids = appliedUnread.splice(0, appliedUnread.length);
      for (const id of ids) read.add(id);
      hooks?.onSteerRead?.(ids, callId);
    },

    hasRead: (steerId) => read.has(steerId),

    get queuedSteers() {
      return steers.length;
    },

    shouldInterrupt(): boolean {
      return interrupt;
    },

    clearInterrupt(): void {
      interrupt = false;
    },

    settle(next): void {
      if (TERMINAL.includes(state)) {
        // 终态不改写。人点过停止的这一次，不能因为后面那句
        // `completed` 就变成成功。
        return;
      }
      state = next;
      clearSleep();
      wake(false);
      notify();
    },

    get canRetry() {
      return state !== "reconcile-required";
    },

    shouldHaltAtBoundary(): boolean {
      return state === "pausing" || state === "paused" || state === "sleeping" || TERMINAL.includes(state);
    },

    noteSettledEffect(): void {
      settledEffects += 1;
    },

    markReconcileRequired(): void {
      // 对账优先于其他终态：不知道有没有发生，比「已取消」更要紧。
      state = "reconcile-required";
      clearSleep();
      wake(false);
      notify();
    },

    assertRetryable(): void {
      if (state === "reconcile-required") {
        throw createPrologueError(
          "AGENT_CONTROL_INVALID",
          "This run needs reconciliation; retrying could repeat an action that may already have happened.",
        );
      }
    },
  };
}
