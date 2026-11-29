import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { BindingChecks, FrozenCharacter } from "../../character/core/index.js";

/**
 * 把**同一条对话**交给另一个 Agent 接着跑。
 *
 * 不拥有：派子 Agent、跨 Session 投递的「交接」信封、Character 档案。
 *
 * 三件容易混的事：
 * - 派子任务是**另开一条**、回来只给摘要；接管是**同一条**继续。
 * - 投递里那种「交接」信封是**跨 Session** 的，有送达和接受；这一册
 *   在一条会话之内换角色，不产生信封，也没有送达语义。
 * - 参考引擎的 handoff 多数把历史整份带过去、也不预检。这里两样都要。
 */

/**
 * 交过去之前怎么过滤历史。
 *
 * **过滤是显式的，不是默认丢一半。** 不写就是整份带过去——一个默认
 * 丢东西的接管，会让新角色在不知道自己少看了什么的情况下往下干。
 */
export interface HistoryFilter {
  /**
   * 丢掉这几类事件。**闭集**——开成任意谓词的话，一条接管能把历史
   * 改成任何样子，而事件上只写着「过滤了」。
   */
  readonly drop?: readonly HistoryFilterKind[];
}

/** 能丢的就这几类。 */
export type HistoryFilterKind =
  /** 别的角色的内部推理。 */
  | "reasoning"
  /** 工具调用的完整结果（引用还在，正文不带过去）。 */
  | "tool-results"
  /** 引擎附的那几条提醒。 */
  | "reminders";

export const HISTORY_FILTER_KINDS: readonly HistoryFilterKind[] = Object.freeze([
  "reasoning",
  "tool-results",
  "reminders",
]);

/** 一次接管的回执。**事件上看得出谁交给谁、过滤了什么。** */
export interface HandoffReceipt {
  readonly from: ExactRef<"character">;
  readonly to: ExactRef<"character">;
  /** 丢掉了哪几类。**空数组就是整份带过去。** */
  readonly dropped: readonly HistoryFilterKind[];
  /** 接管之后按哪一份配置干活。 */
  readonly frozen: FrozenCharacter;
}

/**
 * 角色登记表这一侧要回答的那两件事。**装配根接上。**
 *
 * `freeze` 那一步顺带做完绑定预检——这一册不重写一遍那套判据，
 * 重写就会有两份，而它们迟早不一样。
 */
export interface HandoffCharacters {
  /** 这个角色还在、还没停用吗。 */
  usable(ref: ExactRef<"character">): boolean;
  /** 冻一份给这次接管用。**预检不过就抛。** */
  freeze(input: {
    readonly ref: ExactRef<"character">;
    readonly ceilingTools: readonly string[];
    readonly knownTools?: readonly string[];
    readonly ceilingSandbox: "read-only" | "workspace-write" | "danger-full-access";
    readonly checks?: BindingChecks;
  }): FrozenCharacter;
}

function assertFilterKnown(filter: HistoryFilter | undefined): readonly HistoryFilterKind[] {
  const drop = filter?.drop ?? [];
  const unknown = drop.filter((one) => !HISTORY_FILTER_KINDS.includes(one));
  if (unknown.length > 0) {
    /*
     * **闭集之外的不认。**
     *
     * 认了的话，一个写错名字的过滤规则会静默地什么都不丢——而回执上
     * 写着「过滤了 X」，人以为那一类没交过去。
     */
    throw createPrologueError(
      "HANDOFF_FILTER_INVALID",
      `A handoff cannot drop ${unknown.map((one) => `"${one}"`).join(", ")}; history filters come from a closed set.`,
    );
  }
  return Object.freeze([...drop]);
}

/**
 * 准备一次接管。
 *
 * 顺序刻意：**先核目标在不在、再核绑定，最后才冻。** 反过来的话，
 * 一次指向已停用角色的接管会先跑完整套绑定预检——那几次检查里有
 * 要问登记表、问连接表的，白问一遍。
 *
 * **失败就是拒绝接管，原角色继续**——不是把 Run 弄死。所以这个函数
 * 只抛，不改任何状态：调用方接住就接着用原来那份冻结配置。
 */
export function prepareHandoff(input: {
  readonly from: ExactRef<"character">;
  readonly to: ExactRef<"character">;
  readonly characters: HandoffCharacters;
  /** 这一次 Run 的天花板。**接管不扩权**——新角色同样只能收紧。 */
  readonly ceilingTools: readonly string[];
  /** 这台 Runtime 上存在的工具名：新角色档案里点的、根本不存在的名字滤掉，不算扩权。 */
  readonly knownTools?: readonly string[];
  readonly ceilingSandbox: "read-only" | "workspace-write" | "danger-full-access";
  readonly filter?: HistoryFilter;
  readonly checks?: BindingChecks;
}): HandoffReceipt {
  if (input.from.id === input.to.id) {
    /*
     * **交给自己不是接管。**
     *
     * 放行的话，事件账上会出现一条什么都没发生的交接，而人查「这一段
     * 是谁跑的」时会以为中间换过人。
     */
    throw createPrologueError(
      "HANDOFF_TARGET_UNAVAILABLE",
      "A handoff needs a different character; handing off to the current one changes nothing.",
    );
  }
  if (!input.characters.usable(input.to)) {
    // 目标不存在或已停用 → **整次拒绝**。
    throw createPrologueError(
      "HANDOFF_TARGET_UNAVAILABLE",
      `Character ${input.to.id} is not available; the current character keeps going.`,
    );
  }
  const dropped = assertFilterKnown(input.filter);
  /*
   * 绑定预检走 `character/profile` 那一套。**全部可用才接管。**
   *
   * 预检不过时它抛，而这个函数不吞——吞掉的话，一次「缺 Skill 的
   * 接管」会以「接管成功」的身份进事件账，新角色跑到那一步才炸。
   */
  const frozen = input.characters.freeze({
    ref: input.to,
    ceilingTools: input.ceilingTools,
    ...(input.knownTools === undefined ? {} : { knownTools: input.knownTools }),
    ceilingSandbox: input.ceilingSandbox,
    ...(input.checks === undefined ? {} : { checks: input.checks }),
  });
  return { from: input.from, to: input.to, dropped, frozen };
}

/** 一条给新角色看的历史条目。**这一册只认这几样。** */
export interface HistoryEntry {
  readonly kind: "text" | "reasoning" | "tool-result" | "reminder";
  readonly text: string;
}

/**
 * 按规则过滤历史。
 *
 * **只丢，不改写。** 留下来的那几条一个字都不动——接管改的是「谁接
 * 着说」，不是「前面说过什么」。
 */
export function filterHistory(
  history: readonly HistoryEntry[],
  dropped: readonly HistoryFilterKind[],
): readonly HistoryEntry[] {
  const drop = new Set(dropped);
  return Object.freeze(
    history.filter((one) => {
      if (one.kind === "reasoning") {
        return !drop.has("reasoning");
      }
      if (one.kind === "tool-result") {
        return !drop.has("tool-results");
      }
      if (one.kind === "reminder") {
        return !drop.has("reminders");
      }
      /*
       * **说过的话一律留着。**
       *
       * 它不在可丢的闭集里：人和模型说过什么是这条会话的主干，丢了
       * 之后新角色接手的是一段没有上下文的对话。
       */
      return true;
    }),
  );
}
