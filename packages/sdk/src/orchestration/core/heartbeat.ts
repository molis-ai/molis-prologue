import { createPrologueError, mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";

/**
 * Runtime 还活着时，按节奏唤醒原来的会话继续。
 *
 * 不拥有：可脱离前台的队列、无界面 Host 进程、Agent 循环本身。
 *
 * **这只保证进程还在。** 用户把 App 关掉，心跳就停——它不能冒充后台
 * 队列。旧版正是在这儿被误用过：「关窗口还在跑」听起来像心跳做得到，
 * 于是没人再去做本机队列，而窗口一关，那些「在跑」的东西全没了。
 *
 * 两类触发器分开：要关窗口继续跑，走队列和无界面进程。
 */

export type HeartbeatState = "beating" | "stopped";

export interface HeartbeatInput {
  /** 续哪一条会话。**是原来那条**，不是新开一条无关的。 */
  readonly sessionRef: ExactRef<"session">;
  readonly everyMs: number;
  /** 最多跳几次。不给就一直跳到被停或 Runtime 关掉。 */
  readonly maxBeats?: number;
  /**
   * 到点做什么。
   *
   * **在进程里，不落盘。** 心跳只保证进程还在——把它写成一条能重启后
   * 复活的记录，就等于承诺了它给不了的东西。
   */
  readonly beat: () => Promise<void>;
}

export interface Heartbeat {
  readonly ref: ExactRef<"heartbeat">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: HeartbeatState;
  readonly everyMs: number;
  /** 真的跳了几次。**关掉 Runtime 之后这个数不再涨。** */
  readonly beats: number;
  /** 跳了但那一下自己炸了的次数。**炸了不停表**，但也不当没发生。 */
  readonly failures: number;
  /** 下一次到点（单调钟）。停了就是 `undefined`。 */
  readonly dueAtMs: number | undefined;
}

/** 一次 `tick` 的结果。 */
export interface HeartbeatReceipt {
  /** 这一轮真的跳了几次。 */
  readonly beats: number;
  /**
   * 为什么一次都没跳。
   *
   * - `runtime-stopped`：Runtime 已经关了。**这是零的原因，不是错误。**
   * - `unsettled-effects`：还有结果未知的副作用挡着。
   * - `undefined`：没到点，或者跳过了。
   */
  readonly held: "runtime-stopped" | "unsettled-effects" | undefined;
}

export interface HeartbeatDeps {
  readonly newId: () => string;
  /**
   * Runtime 还活着吗。**只有装配根答得出**——这一册看不见 Runtime。
   */
  readonly alive: () => boolean;
  /**
   * 还有几笔结果未知的副作用。
   *
   * **有就挡住自动续跑。** 不知道上一次做没做成就接着跑，等于替人
   * 决定「大概没做成，再来一遍」。
   */
  readonly unsettled: () => number;
  /**
   * 排一次定时，回一个取消函数。
   *
   * **时钟是 Host 的，定时器是环境的**：这一册两样都不自己造，所以
   * 它在测试里跑得确定，在真进程里跑得真。
   */
  readonly arm: (delayMs: number, fire: () => void) => () => void;
}

export interface HeartbeatRegistry {
  /**
   * 登记一次心跳。
   *
   * **Runtime 不在就当场失败**——登记上然后永远不跳的话，界面上会显示
   * 「在盯着」，而实际上没有任何东西在盯。
   */
  register(input: HeartbeatInput, now: ClockReading): Heartbeat;
  get(ref: ExactRef<"heartbeat">): Heartbeat | undefined;
  /** 按登记顺序。 */
  list(): readonly Heartbeat[];
  /**
   * 停一条。
   *
   * **不动已有 Run 的终态**——停的是「以后还跳不跳」，不是「刚才那次
   * 算没发生」。
   */
  stop(ref: ExactRef<"heartbeat">): Heartbeat;
  /** 全停。Runtime 关闭时叫它。 */
  stopAll(): void;
  /**
   * 到点了就跳。由定时器或调用方驱动。
   *
   * 收的是**单调钟读数**，不是整份 `ClockReading`——这里从头到尾只用
   * 得上单调那一半。收整份的话，定时器那条路就得**编一份**读数出来
   * （`wallTimeMs: 0`），而编出来的东西迟早会被人当真读一次。
   */
  tick(monotonicMs: number): Promise<HeartbeatReceipt>;
}

interface Held {
  readonly ref: ExactRef<"heartbeat">;
  readonly sessionRef: ExactRef<"session">;
  readonly everyMs: number;
  readonly maxBeats: number | undefined;
  readonly beat: () => Promise<void>;
  state: HeartbeatState;
  beats: number;
  failures: number;
  dueAtMs: number;
}

export function createHeartbeatRegistry(deps: HeartbeatDeps): HeartbeatRegistry {
  const held = new Map<string, Held>();
  let disarm: (() => void) | undefined;
  let lastNowMs = 0;

  const view = (one: Held): Heartbeat => ({
    ref: one.ref, sessionRef: one.sessionRef, state: one.state, everyMs: one.everyMs,
    beats: one.beats, failures: one.failures, dueAtMs: one.state === "beating" ? one.dueAtMs : undefined,
  });

  const entryOf = (ref: ExactRef<"heartbeat">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) throw createPrologueError("RUNTIME_NOT_READY", "There is no such heartbeat.");
    return found;
  };

  const rearm = (nowMs: number, minDelayMs = 0): void => {
    disarm?.();
    disarm = undefined;
    let soonest: number | undefined;
    let smallestInterval: number | undefined;
    for (const one of held.values()) {
      if (one.state !== "beating") continue;
      soonest = soonest === undefined ? one.dueAtMs : Math.min(soonest, one.dueAtMs);
      smallestInterval = smallestInterval === undefined ? one.everyMs : Math.min(smallestInterval, one.everyMs);
    }
    if (soonest === undefined) return;
    const floor = minDelayMs > 0 ? Math.max(minDelayMs, smallestInterval ?? minDelayMs) : 0;
    const delay = Math.max(floor, soonest - nowMs);
    const wakeAt = Math.max(soonest, nowMs + delay);
    disarm = deps.arm(delay, () => { void registry.tick(wakeAt).catch(() => undefined); });
  };

  const registry: HeartbeatRegistry = {
    register(input, now): Heartbeat {
      if (!deps.alive()) {
        throw createPrologueError(
          "RUNTIME_NOT_READY",
          "This Runtime is not running, so nothing can be scheduled to wake it.",
        );
      }
      if (!Number.isFinite(input.everyMs) || input.everyMs <= 0) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A heartbeat interval must be a positive number of milliseconds.");
      }
      const entry: Held = {
        ref: mintRef("heartbeat", deps.newId()),
        sessionRef: input.sessionRef,
        everyMs: input.everyMs,
        maxBeats: input.maxBeats,
        beat: input.beat,
        state: "beating",
        beats: 0,
        failures: 0,
        /*
         * 起点是**单调钟**。
         *
         * 用墙钟的话，一次校时就能把「过了多久」算错——夏令时那一跳
         * 会让一条五分钟的心跳要么立刻连跳一小时份，要么一小时不跳。
         */
        dueAtMs: now.monotonicMs + input.everyMs,
      };
      held.set(entry.ref.id, entry);
      lastNowMs = Math.max(lastNowMs, now.monotonicMs);
      rearm(now.monotonicMs);
      return view(entry);
    },

    get(ref): Heartbeat | undefined {
      const found = held.get(ref.id);
      return found === undefined ? undefined : view(found);
    },

    list(): readonly Heartbeat[] {
      return Object.freeze([...held.values()].map(view));
    },

    stop(ref): Heartbeat {
      const entry = entryOf(ref);
      entry.state = "stopped";
      rearm(lastNowMs);
      return view(entry);
    },

    stopAll(): void {
      for (const one of held.values()) one.state = "stopped";
      disarm?.();
      disarm = undefined;
    },

    async tick(nowMs): Promise<HeartbeatReceipt> {
      lastNowMs = Math.max(lastNowMs, nowMs);
      if (!deps.alive()) {
        registry.stopAll();
        return { beats: 0, held: "runtime-stopped" };
      }
      if (deps.unsettled() > 0) {
        // 按住不推 `dueAtMs`，但至少退避一个节奏再重试，避免 0ms 忙等死循环。
        rearm(nowMs, 1);
        return { beats: 0, held: "unsettled-effects" };
      }
      let beats = 0;
      for (const one of held.values()) {
        if (one.state !== "beating" || one.dueAtMs > nowMs) {
          continue;
        }
        one.beats += 1;
        beats += 1;
        /*
         * 下一次是**从这一刻起再隔一个节奏**，不是在原来那个点上加。
         *
         * 在原来那个点上加的话，一次迟到的 tick 之后下一个点仍然在
         * 过去——于是接下来每一次 tick 都会再跳一下，把欠的悄悄补完。
         * 那既不是「补一堆」也不是「不补」，是**看不出来地补**。
         * 心跳的语义是「隔一段时间看一眼」，欠下的那几眼没有意义。
         */
        one.dueAtMs = nowMs + one.everyMs;
        if (one.maxBeats !== undefined && one.beats >= one.maxBeats) {
          one.state = "stopped";
        }
        try {
          await one.beat();
        } catch {
          /*
           * 那一下自己炸了。**记下来，但不停表**——一次续跑失败不该
           * 让「隔一段时间看一眼」这件事永远停掉；而吞掉不记的话，
           * 一条一直在炸的心跳看起来和一条正常的一模一样。
           *
           * 也**必须接住**：不接的话，一条炸了的心跳会把这一轮里排在
           * 它后面的全部饿死。
           */
          one.failures += 1;
        }
      }
      rearm(nowMs);
      return { beats, held: undefined };
    },
  };

  return registry;
}
