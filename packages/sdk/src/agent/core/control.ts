import { createPrologueError } from "../../kernel/core/index.js";
import type { FrozenStart } from "./start-input.js";

/**
 * 人对一次进行中的 Agent 能做什么。
 *
 * **等人是引擎停住，转向是人推引擎。** 两件事不混。
 */
export type AgentControlState =
  | "running"
  | "paused"
  | "stopped"
  | "cancelled"
  | "completed"
  | "failed"
  | "reconcile-required";

/** 转向：给下一轮加一句话。**不新建 Turn，也不扩权。** */
export interface SteerInput {
  readonly text: string;
  /**
   * 打断当轮生成。
   *
   * 默认 `false`：等这一轮说完，在下一个模型边界插进去。人有时候
   * 一眼就看出它跑偏了，那时候等它把整段说完是浪费——所以给一个
   * 打断的选项。**打断不是取消**：这一跑接着走，只是当轮的话不要了。
   */
  readonly interrupt?: boolean;
}

export interface AgentControl {
  readonly state: AgentControlState;
  /** 这一轮冻住的配方。转向和续跑都改不了它。 */
  readonly frozen: FrozenStart;
  /** 已经落下回执的副作用数。恢复时**不重放**它们。 */
  readonly settledEffects: number;

  /** 停止/取消。**终态是取消或停止，不是成功。** */
  stop(reason: "stopped" | "cancelled"): void;
  /** 暂停。停在下一个安全模型边界，不是立刻掐断。 */
  pause(): void;
  /** 恢复。从那个边界继续，**不重放已有回执的副作用**。 */
  resume(): void;
  /**
   * 转向。**在下一模型边界生效**，当轮已冻住的东西一律不动。
   *
   * **排队，不覆盖。** 人连说两句话，第二句不该把第一句吃掉——那两句
   * 往往是一件事的两半（「换个方向」＋「顺便看下那个文件」）。
   */
  steer(input: SteerInput): void;
  /** 下一轮消费**一条**转向。队列空时是 `undefined`。 */
  takeSteer(): string | undefined;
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

export function createAgentControl(frozen: FrozenStart): AgentControl {
  let state: AgentControlState = "running";
  const steers: string[] = [];
  let interrupt = false;
  let settledEffects = 0;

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

  return {
    get state() {
      return state;
    },
    frozen,
    get settledEffects() {
      return settledEffects;
    },

    stop(reason): void {
      if (TERMINAL.includes(state)) {
        // 终态不能重开，也不能被改写成另一种终态。
        return;
      }
      state = reason;
    },

    pause(): void {
      assertLive("paused");
      state = "paused";
    },

    resume(): void {
      if (state !== "paused") {
        throw createPrologueError("AGENT_CONTROL_INVALID", `This agent run is ${state}, not paused.`);
      }
      // 恢复只是继续跑。已经落了回执的副作用一次都不重放——
      // 恢复不是重试。
      state = "running";
    },

    steer(input): void {
      const { text } = input;
      assertLive("steered");
      if (typeof text !== "string" || text.trim() === "") {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
      }
      // 只排队，不立刻插进当前轮——当前轮已经冻住了。
      steers.push(text);
      if (input.interrupt === true) {
        interrupt = true;
      }
    },

    takeSteer(): string | undefined {
      return steers.shift();
    },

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
    },

    get canRetry() {
      return state !== "reconcile-required";
    },

    shouldHaltAtBoundary(): boolean {
      return state === "paused" || TERMINAL.includes(state);
    },

    noteSettledEffect(): void {
      settledEffects += 1;
    },

    markReconcileRequired(): void {
      // 对账优先于其他终态：不知道有没有发生，比「已取消」更要紧。
      state = "reconcile-required";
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
