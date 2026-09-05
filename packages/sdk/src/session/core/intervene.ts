import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";

/**
 * 在一条已有轨迹的**某个锚点**插入一次干预。
 *
 * 不拥有：转向、等人、任务图改图、子任务发话。
 *
 * 和转向的区别：转向作用于**当前这一轮之后**；插入作用于**指定锚点**。
 * 和 `rewind` 的分工：回退是**丢掉后面**；插入是**在中间加一条**，
 * 后面还在。
 *
 * **人插入，模型不能给自己插**——那等于让它改写自己的历史。这一册
 * 结构上做不到那件事：它没有任何一个入口暴露给模型这一侧的工具目录。
 */

/**
 * 锚点：事件账里一个**具体序号**。
 *
 * 不用时间戳：一轮里几条事件常常落在同一毫秒上，那时「第六轮那个
 * 位置」指向哪儿说不清。
 */
export interface Anchor {
  readonly runId: string;
  /** 第几条事件之后。`0` 表示插在最前面。 */
  readonly after: number;
}

/** 插进去的那一条。**有界**——一次干预不是一篇文章。 */
export const MAX_INTERVENTION_CHARS = 4_000;

export interface Intervention {
  readonly anchor: Anchor;
  readonly text: string;
  /** **崩溃后按它问得出插没插进去。** */
  readonly idempotencyKey: string;
}

export type InterventionState = "submitted" | "applied" | "cancelled";

export interface InterventionReceipt {
  readonly ref: ExactRef<"intervention">;
  readonly anchor: Anchor;
  readonly idempotencyKey: string;
  readonly state: InterventionState;
}

export interface InterventionStore {
  /**
   * 提交一次干预。
   *
   * **同一幂等键不会插两次**：再提交一次回的是原来那一份回执，而
   * 不是第二条干预。
   */
  submit(input: Intervention): InterventionReceipt;
  /** 已提交未生效的可取消。**取消是零变更**——它从来没进过历史。 */
  cancel(ref: ExactRef<"intervention">): InterventionReceipt;
  /** 生效。**轨迹上看得出这里被插过。** */
  apply(ref: ExactRef<"intervention">): InterventionReceipt;
  get(ref: ExactRef<"intervention">): InterventionReceipt | undefined;
  /**
   * 那一条到底说了什么。
   *
   * **回执上不带正文。** 回执会进事件账、会被列出来给人看；正文是
   * 人当面说的话，它只在真正要织进历史那一刻才取。
   */
  textOf(ref: ExactRef<"intervention">): string;
  /** 这一条 Run 上还等着生效的那几条，**按锚点顺序**。 */
  pending(runId: string): readonly InterventionReceipt[];
}

/**
 * 锚点合规吗。
 *
 * **不存在、越过太远、轨迹已终态都拒绝，而且零变更。** 插在一个不
 * 存在的位置上，最好的下场是插到末尾——而那正是人不想要的那种。
 */
export function assertAnchorUsable(input: {
  readonly anchor: Anchor;
  readonly ledger: readonly ModelEvent[] | undefined;
  /** 这一条 Run 到终态了没有。 */
  readonly terminal: boolean;
}): void {
  if (input.ledger === undefined) {
    throw createPrologueError(
      "INTERVENTION_ANCHOR_INVALID",
      `There is no ledger for run "${input.anchor.runId}"; nothing was inserted.`,
    );
  }
  if (input.terminal) {
    /*
     * **终态轨迹不接受插入。**
     *
     * 那一跑已经结束了，往它中间插一条不会让任何模型再看见——而
     * 回执上写着「插进去了」，人会以为下一轮会不一样。
     */
    throw createPrologueError(
      "INTERVENTION_ANCHOR_INVALID",
      `Run "${input.anchor.runId}" already reached a terminal state; nothing was inserted.`,
    );
  }
  if (!Number.isInteger(input.anchor.after) || input.anchor.after < 0) {
    throw createPrologueError(
      "INTERVENTION_ANCHOR_INVALID",
      "An anchor is an event index; nothing was inserted.",
    );
  }
  if (input.anchor.after > input.ledger.length) {
    throw createPrologueError(
      "INTERVENTION_ANCHOR_INVALID",
      `That run has ${input.ledger.length} events; anchor ${input.anchor.after} is past the end and nothing was inserted.`,
    );
  }
}

/**
 * 把一条干预织进历史。
 *
 * **从那个锚点之后，模型看到的历史变了**；锚点之前的一个字都没动，
 * 之后的也都还在——那正是它和回退的分别。
 */
export function weave(
  ledger: readonly ModelEvent[],
  at: number,
  text: string,
  atMs: number,
): readonly ModelEvent[] {
  return Object.freeze([
    ...ledger.slice(0, at),
    /*
     * 以**人说的话**的身份进去。
     *
     * 不是系统提示：插进来的是人当面说的一句话，而人说的话本来就
     * 是 `user`。标成 `system` 会让它看起来像这台机器自己定的规矩。
     */
    { type: "prompt" as const, role: "user" as const, text, atMs },
    ...ledger.slice(at),
  ]);
}

export function createInterventionStore(newId: () => string): InterventionStore {
  interface Held {
    receipt: InterventionReceipt;
    readonly text: string;
  }
  const held = new Map<string, Held>();
  /** 幂等键 → 引用。**同一键只出一条。** */
  const byKey = new Map<string, string>();

  const refOf = (ref: ExactRef<"intervention">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) {
      throw createPrologueError(
        "INTERVENTION_NOT_FOUND",
        "That intervention does not exist.",
      );
    }
    return found;
  };

  return {
    submit(input): InterventionReceipt {
      if (input.text.trim().length < 1) {
        throw createPrologueError(
          "INTERVENTION_ANCHOR_INVALID",
          "An intervention needs something to say; nothing was inserted.",
        );
      }
      if (input.text.length > MAX_INTERVENTION_CHARS) {
        throw createPrologueError(
          "INTERVENTION_ANCHOR_INVALID",
          `That intervention is ${input.text.length} characters; the limit is ${MAX_INTERVENTION_CHARS}.`,
        );
      }
      const already = byKey.get(input.idempotencyKey);
      if (already !== undefined) {
        /*
         * **同一键回原来那一份。**
         *
         * 崩溃之后重放一次提交是常事；插成两条的话，人只说过一次的
         * 那句话会在历史里出现两遍。
         */
        return (held.get(already) as Held).receipt;
      }
      const receipt: InterventionReceipt = {
        ref: mintRef("intervention", newId()),
        anchor: input.anchor,
        idempotencyKey: input.idempotencyKey,
        state: "submitted",
      };
      held.set(receipt.ref.id, { receipt, text: input.text });
      byKey.set(input.idempotencyKey, receipt.ref.id);
      return receipt;
    },

    cancel(ref): InterventionReceipt {
      const found = refOf(ref);
      if (found.receipt.state === "applied") {
        /*
         * **生效过的取消不了。**
         *
         * 它已经在历史里了；把回执改成「取消」只会让账和模型看到的
         * 东西对不上。要撤那一条得走回退。
         */
        throw createPrologueError(
          "INTERVENTION_ALREADY_APPLIED",
          "That intervention is already part of the history; rewind to undo it.",
        );
      }
      found.receipt = { ...found.receipt, state: "cancelled" };
      return found.receipt;
    },

    apply(ref): InterventionReceipt {
      const found = refOf(ref);
      if (found.receipt.state === "cancelled") {
        throw createPrologueError(
          "INTERVENTION_NOT_FOUND",
          "That intervention was cancelled; it never entered the history.",
        );
      }
      // 已经生效的再生效一次**回原来那一份**，不插第二遍。
      found.receipt = { ...found.receipt, state: "applied" };
      return found.receipt;
    },

    get(ref): InterventionReceipt | undefined {
      return held.get(ref.id)?.receipt;
    },

    textOf(ref): string {
      return refOf(ref).text;
    },

    pending(runId): readonly InterventionReceipt[] {
      return Object.freeze(
        [...held.values()]
          .map((one) => one.receipt)
          .filter((one) => one.anchor.runId === runId && one.state === "submitted")
          // **按锚点顺序**：两条插在不同位置的干预，顺序由锚点定，
          // 不由谁先提交定。
          .sort((a, b) => a.anchor.after - b.anchor.after),
      );
    },
  };
}
