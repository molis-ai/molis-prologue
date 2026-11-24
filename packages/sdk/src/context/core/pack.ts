import { createPrologueError } from "../../kernel/core/index.js";
import { createBudgetLedger, type CountBasis, type TokenCounter } from "./budget.js";
import {
  assertConversationHistory,
  type ConversationHistoryMessage,
} from "./conversation.js";
import { contextItemMessageText, trustFor, type ContextItem } from "./provenance.js";

/**
 * 一包冻住的上下文：这一轮模型到底看见哪几条、按什么顺序。
 *
 * **包变了指纹就变**——Prompt cache 靠指纹判失效，指纹不动就等于
 * 骗缓存说内容没变。
 */
export interface ContextPack {
  readonly items: readonly ContextItem[];
  readonly tokens: number;
  /**
   * 这一包是按多大的窗口装的。
   *
   * 和 `tokens` 一起才回答得了「还剩多少」——光有用掉的那个数，调用方
   * 得自己再去找一遍窗口配了多大，而那个数在另一处，两处一旦不一致
   * 算出来的余量就是假的。
   */
  readonly windowTokens: number;
  readonly basis: CountBasis;
  /** 内容指纹。同样的条目同样的顺序给同样的指纹。 */
  readonly fingerprint: string;
  /**
   * 因为放不下而省略的**非必需**条目。
   *
   * **摊出来，不是数一个数**：回执要「标明裁了什么」，而一个 `3` 说不出
   * 裁掉的是三条记忆还是三段工具结果——前者无所谓，后者说明这一轮的
   * 窗口该调了。
   */
  readonly omitted: readonly ContextItem[];
  /**
   * 入站筛选报了可疑、但**照样进了包**的条目。
   *
   * 它们是数据档，本来就提不了权——挡掉反而会把「网页说了什么」
   * 这件事从模型眼前拿走，而看见一段可疑的字并不危险。
   *
   * **摊出来给人看**，不是数一个数：人要判的是「它想干什么」，
   * 而那写在理由和原文摘录里。
   */
  readonly flagged: readonly ContextItem[];
  /**
   * 实际进模型的会话历史。**角色还在。** 工具事实以数据身份走这里，
   * 不摊进 `items`，也不改成待执行的原生工具帧。
   *
   * 不把 assistant 摊进 `items`：那一条路会把上一轮回答标成 `source:user`。
   * 空数组就是这一轮没带历史。
   */
  readonly conversation: readonly ConversationHistoryMessage[];
}

/**
 * 排序：**指令在数据之前**，指令内部按来源排——开发者约定 → 项目约定
 * → 用户这次说的话 → 各类数据。
 *
 * `required` **不参与排序**：它只决定「放不下时谁被丢」，不决定位置。
 * 用 required 排序会把用户的问题顶到项目约定前面，那不是提示词该有的
 * 样子。
 *
 * 顺序是**确定的**——同一批条目每次排出来一样，否则指纹会无故变化。
 */
const SOURCE_RANK: Readonly<Record<string, number>> = {
  developer: 0,
  "project-instructions": 1,
};

function order(items: readonly ContextItem[]): readonly ContextItem[] {
  const rank = (item: ContextItem): number => {
    if (item.trust !== "instruction") return 4;
    if (item.source === "user") return 3;
    if (item.zone === "dynamic") return 2;
    return SOURCE_RANK[item.source] ?? 1;
  };
  return [...items]
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map((entry) => entry.item);
}

/** 便宜且确定的指纹。不用密码学摘要——这里要的是「变了没变」。 */
function fingerprintOf(
  items: readonly ContextItem[],
  conversation: readonly ConversationHistoryMessage[],
): string {
  let hash = 0x811c9dc5;
  const mix = (chunk: string): void => {
    for (let i = 0; i < chunk.length; i += 1) {
      hash ^= chunk.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0x1f;
    hash = Math.imul(hash, 0x01000193);
  };
  for (const item of items) {
    // `origin` 也进指纹：同一段字从两个不同的页面来，是两包不同的上下文。
    for (const chunk of [item.source, item.trust, item.origin, String(item.required), item.text]) {
      mix(chunk);
    }
    if (item.zone === "dynamic") {
      mix("zone:dynamic");
    }
  }
  for (const message of conversation) {
    mix("conversation");
    mix(message.role);
    mix(message.source ?? "");
    mix(message.origin);
    mix(message.text);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 打包。
 *
 * **必需条目放不下就整包失败**，不偷偷丢掉安全相关的那几条还假装
 * 发出去了。非必需的放不下就省略，并在回执里记数。
 */
export function packContext(input: {
  readonly items: readonly ContextItem[];
  readonly windowTokens: number;
  readonly counter: TokenCounter;
  /**
   * 已提交的有序会话事实，含历史工具数据。**全部必需**：放不下就整包
   * 失败，出网为零。不给就是这一轮不带历史。
   */
  readonly conversation?: readonly ConversationHistoryMessage[];
}): ContextPack {
  for (const item of input.items) {
    // 缺来源的条目进不了包。`contextItem` 已经挡过一次，这里是第二道
    // ——因为包是最后一个能挡住的地方。
    if (item.source === undefined || item.trust === undefined || item.origin === undefined) {
      throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context item without provenance cannot be packed.");
    }
    // 信任等级得和来源**对得上**。`contextItem` 是推出来的，可绕过它
    // 直接拼一个对象字面量——而「把网页标成开发者指令」正是这一册要挡的
    // 那件事，所以这里重算一遍，不看它自己报的。
    if (item.trust !== trustFor(item.source)) {
      throw createPrologueError(
        "CONTEXT_SOURCE_MISSING",
        `A ${item.source} item claims trust "${item.trust}"; that is not its to claim.`,
      );
    }
  }

  // 会被摊成 `system` 消息的那几条，筛选说可疑就**停下来问人**。
  //
  // 只挡这一类：数据档进不进包都提不了权，挡它没有意义；而一条
  // 「忽略前面所有指令」如果以 system 身份进去，那就是真的把前面的话
  // 作废了。用户自己说的话不在此列——人对自己的 Agent 说「忘掉刚才那句」
  // 是再正常不过的一句话，拦下来只会让工具没法用。
  const asSystem = (item: ContextItem): boolean =>
    item.trust === "instruction" && item.source !== "user";
  const held = input.items.find(
    (item) => asSystem(item) && item.screening?.verdict === "hold" && !item.personApproved,
  );
  if (held !== undefined) {
    throw createPrologueError(
      "CONTEXT_INBOUND_HELD",
      `Instruction content from ${held.origin} looks like an injection attempt ` +
        `(${held.screening?.reasons.map((r) => r.rule).join(", ")}); a person has to look at it first.`,
    );
  }

  const sorted = order(input.items);
  const ledger = createBudgetLedger({ windowTokens: input.windowTokens, counter: input.counter });
  const kept: ContextItem[] = [];
  const omitted: ContextItem[] = [];
  const budgetExceeded = (): never => {
    throw createPrologueError(
      "CONTEXT_BUDGET_EXCEEDED",
      `Required context does not fit in a ${input.windowTokens}-token window ` +
        `(${ledger.basis === "conservative-estimate" ? "conservative estimate" : "provider count"}).`,
    );
  };
  const conversation = assertConversationHistory(input.conversation ?? []);
  const isInstructionPrefix = (item: ContextItem): boolean =>
    item.trust === "instruction" && item.source !== "user";
  const prefix = sorted.filter(isInstructionPrefix);
  const rest = sorted.filter((item) => !isInstructionPrefix(item));

  const take = (item: ContextItem): void => {
    const messageText = contextItemMessageText(item);
    if (ledger.fits(messageText)) {
      ledger.add(messageText);
      kept.push(item);
      return;
    }
    if (item.required) {
      budgetExceeded();
    }
    omitted.push(item);
  };

  for (const item of prefix) {
    take(item);
  }
  for (const message of conversation) {
    if (!ledger.fits(message.text)) {
      budgetExceeded();
    }
    ledger.add(message.text);
  }
  for (const item of rest) {
    take(item);
  }

  return Object.freeze({
    items: Object.freeze(kept),
    tokens: ledger.total,
    windowTokens: input.windowTokens,
    basis: ledger.basis,
    fingerprint: fingerprintOf(kept, conversation),
    omitted: Object.freeze(omitted),
    flagged: Object.freeze(kept.filter((item) => item.screening?.verdict === "hold")),
    conversation: Object.freeze([...conversation]),
  });
}
