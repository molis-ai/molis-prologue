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
  /** 转向。**在下一模型边界生效**，当轮已冻住的东西一律不动。 */
  steer(input: SteerInput): void;
  /** 下一轮要不要消费一条转向；消费掉就还原。 */
  takeSteer(): string | undefined;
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
  let pendingSteer: string | undefined;
  let settledEffects = 0;

  const assertLive = (what: string): void => {
    if (TERMINAL.includes(state)) {
      throw createPrologueError(
        "AGENT_CONTROL_INVALID",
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

    steer({ text }): void {
      assertLive("steered");
      if (typeof text !== "string" || text.trim() === "") {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
      }
      // 只排队，不立刻插进当前轮——当前轮已经冻住了。
      pendingSteer = text;
    },

    takeSteer(): string | undefined {
      const held = pendingSteer;
      pendingSteer = undefined;
      return held;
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
