import { createPrologueError } from "../../kernel/core/index.js";
import { createBudgetLedger, type CountBasis, type TokenCounter } from "./budget.js";
import type { ContextItem } from "./provenance.js";

/**
 * 一包冻住的上下文：这一轮模型到底看见哪几条、按什么顺序。
 *
 * **包变了指纹就变**——Prompt cache 靠指纹判失效，指纹不动就等于
 * 骗缓存说内容没变。
 */
export interface ContextPack {
  readonly items: readonly ContextItem[];
  readonly tokens: number;
  readonly basis: CountBasis;
  /** 内容指纹。同样的条目同样的顺序给同样的指纹。 */
  readonly fingerprint: string;
  /** 因为放不下而省略的**非必需**条目数。 */
  readonly omitted: number;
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
  user: 2,
};

function order(items: readonly ContextItem[]): readonly ContextItem[] {
  const rank = (item: ContextItem): number =>
    item.trust === "instruction" ? (SOURCE_RANK[item.source] ?? 2) : 3;
  return [...items]
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map((entry) => entry.item);
}

/** 便宜且确定的指纹。不用密码学摘要——这里要的是「变了没变」。 */
function fingerprintOf(items: readonly ContextItem[]): string {
  let hash = 0x811c9dc5;
  for (const item of items) {
    for (const chunk of [item.source, item.trust, String(item.required), item.text]) {
      for (let i = 0; i < chunk.length; i += 1) {
        hash ^= chunk.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
      }
      hash ^= 0x1f;
      hash = Math.imul(hash, 0x01000193);
    }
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
}): ContextPack {
  for (const item of input.items) {
    // 缺来源的条目进不了包。`contextItem` 已经挡过一次，这里是第二道
    // ——因为包是最后一个能挡住的地方。
    if (item.source === undefined || item.trust === undefined) {
      throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context item without provenance cannot be packed.");
    }
  }

  const sorted = order(input.items);
  const ledger = createBudgetLedger({ windowTokens: input.windowTokens, counter: input.counter });
  const kept: ContextItem[] = [];
  let omitted = 0;

  for (const item of sorted) {
    if (ledger.fits(item.text)) {
      ledger.add(item.text);
      kept.push(item);
      continue;
    }
    if (item.required) {
      // 必需的放不下：整包失败，出网次数为零。
      throw createPrologueError(
        "CONTEXT_BUDGET_EXCEEDED",
        `Required context does not fit in a ${input.windowTokens}-token window ` +
          `(${ledger.basis === "conservative-estimate" ? "conservative estimate" : "provider count"}).`,
      );
    }
    omitted += 1;
  }

  return Object.freeze({
    items: Object.freeze(kept),
    tokens: ledger.total,
    basis: ledger.basis,
    fingerprint: fingerprintOf(kept),
    omitted,
  });
}
