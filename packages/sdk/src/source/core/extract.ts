import { createPrologueError } from "../../kernel/core/index.js";
import { addCounts, type UsageReceipt } from "../../model/core/index.js";
import type { SourceCitation, SourceRegistry } from "./source.js";

/**
 * 用**一个小模型按这次的提示**从一份已摄入的资料里抽出答案。
 *
 * 不拥有：摄入、索引、检索游标、模型调用本身。
 *
 * 问「这个库的最低 Node 版本是多少」，抓回来的页有八万字；抽取只把
 * 那一句拿出来。主模型看到的是**一句话加出处**，不是八万字。
 *
 * 最要紧的一条在失败那一侧：**抽不到不许回落成整页注入**。回落听起来
 * 体贴，但它悄悄改变了披露量——人批准的是「抓一页、抽一句」，不是
 * 「把八万字塞进上下文」。
 */

/** 抽出来的那一份。**内容和出处一起给**，缺一不可。 */
export interface Extraction {
  /** 抽出来的正文。**有界**：超过 `maxChars` 的截到上限，并标 `truncated`。 */
  readonly text: string;
  /**
   * 原页出处。**必须带**——抽取产出的是不可信数据，和原页一样，
   * 而一句说不出从哪来的话没法让人核。
   */
  readonly citation: SourceCitation;
  /** 这一次抽取自己花了多少（分几段抽时是各段之和）。**进这次 Run 的预算**，不是免费的。 */
  readonly usage: UsageReceipt;
  /** 小模型回的比 `maxChars` 长，`text` 是截到上限的那一截。没截时不出现。 */
  readonly truncated?: boolean;
}

export interface ExtractLimits {
  /** 抽出来的最多多少字。超了截断、标 `truncated`，不弃。 */
  readonly maxChars: number;
  /**
   * 一次喂给小模型的原文最多多少字。**它也有窗口。** 原文更长时按块切成几段、
   * 每段各抽一次，各段的答案按原文顺序接起来。
   */
  readonly maxSourceChars: number;
}

export const DEFAULT_EXTRACT_LIMITS: ExtractLimits = {
  maxChars: 2_000,
  maxSourceChars: 100_000,
};

/**
 * 小模型那一次调用。**装配根接上**——这一册不认识怎么跟模型说话。
 *
 * 回来的 `text` 为空就是**抽不到**：这一册按那个判，而不是让小模型
 * 自己声明「我没找到」——一句自称找不到的话仍然是一段正文，而它会
 * 被当成答案。
 */
export type Extractor = (input: {
  readonly prompt: string;
  readonly text: string;
}) => Promise<{ readonly text: string; readonly usage: UsageReceipt }>;

/**
 * 把点名的那几块按原文顺序装成一段一段，每段不超过 `maxSourceChars`。
 *
 * **按块边界切**，一块本身就超窗口的才按长度硬切——和摄入切块同一个道理：
 * 从句子中间劈开，答案那一句可能正好被劈成两半、两段都抽不到。
 */
function windowsOf(texts: readonly string[], maxSourceChars: number): readonly string[] {
  const size = Math.max(1, Math.floor(maxSourceChars));
  const windows: string[] = [];
  let current = "";
  const push = (piece: string): void => {
    const joined = current.length === 0 ? piece : `${current}\n\n${piece}`;
    if (joined.length <= size) {
      current = joined;
      return;
    }
    if (current.length > 0) {
      windows.push(current);
    }
    current = piece;
  };
  for (const text of texts) {
    for (let at = 0; at < text.length; ) {
      let end = Math.min(at + size, text.length);
      // 硬切不劈开一个字：切口落在代理对中间就往前让一位（窗口只有 1 时没得让，整对放一段）。
      if (end < text.length && end - at > 1 && /[\uD800-\uDBFF]/.test(text[end - 1] ?? "")) {
        end -= 1;
      } else if (end < text.length && end - at === 1 && /[\uD800-\uDBFF]/.test(text[at] ?? "")) {
        end += 1;
      }
      push(text.slice(at, end));
      at = end;
    }
  }
  if (current.length > 0) {
    windows.push(current);
  }
  return windows;
}

/**
 * 两次调用的用量相加。token 那几项用 `model/` 那一份 `addCounts`（有一边不知道，和就不知道）；
 * 这里只多管费用（同币种、都有数才加）和 `promptIncludesCache`（两边都是才是）。
 */
function addUsage(a: UsageReceipt, b: UsageReceipt): UsageReceipt {
  const sameCurrency =
    a.cost.amount !== undefined && b.cost.amount !== undefined && a.cost.currency === b.cost.currency &&
    a.cost.source !== "unknown" && b.cost.source !== "unknown";
  const promptIncludesCache = a.promptIncludesCache === true && b.promptIncludesCache === true;
  return {
    input: addCounts(a.input, b.input),
    output: addCounts(a.output, b.output),
    cacheRead: addCounts(a.cacheRead, b.cacheRead),
    cacheWrite: addCounts(a.cacheWrite, b.cacheWrite),
    cost: sameCurrency
      ? {
          source: a.cost.source === "reported" && b.cost.source === "reported" ? "reported" : "estimated",
          amount: (a.cost.amount ?? 0) + (b.cost.amount ?? 0),
          currency: a.cost.currency,
        }
      : { source: "unknown", amount: undefined, currency: undefined },
    ...(promptIncludesCache ? { promptIncludesCache } : {}),
  };
}

/**
 * 抽一次。
 *
 * 顺序刻意：**先核引用还能不能用，再喂模型**。反过来的话，一次指向
 * 已撤来源的抽取会先真的花掉一次模型调用。
 */
export async function extractFromSource(input: {
  readonly registry: SourceRegistry;
  readonly citation: SourceCitation;
  /** 这次问什么。 */
  readonly prompt: string;
  readonly extract: Extractor;
  /** 把这一次的花销记进这次 Run。**不记就是免费的**，而它不是。 */
  readonly noteUsage: (receipt: UsageReceipt) => void;
  readonly limits?: ExtractLimits;
  /** 每一段喂模型之前问一次。**一次调用发出去就不切断。** */
  readonly cancelled?: () => boolean;
  /**
   * 每一段喂模型之前调一次，抛出来就停在这里、后面的段不发（已经花掉的照样记了账）。
   * 装配根接的是用量预算（`usage.assertCanDispatch()`）：分段抽是好几次调用，预算耗尽
   * 不能等全部发完才知道。
   */
  readonly beforeWindow?: () => void;
}): Promise<Extraction> {
  const limits = input.limits ?? DEFAULT_EXTRACT_LIMITS;
  /*
   * **引用先核。**
   *
   * 源被撤、版本不是就绪的那一版、块不在里面——那几样在这里失败，
   * 而不是花一次模型调用之后才发现。
   */
  input.registry.assertCitationUsable(input.citation);

  if (input.prompt.trim().length < 1) {
    /*
     * **没有提示就不是「按提示抽取」。**
     *
     * 放行的话，小模型会自己决定这一页里什么算重点——而那正是这一
     * 册要替掉的东西。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_FAILED",
      "An extraction needs a prompt; without one the small model decides what matters.",
    );
  }

  /*
   * 把引用点名的那几块取出来。
   *
   * **取整版再筛**：空查询命中全部块，`limit` 给 `Infinity`。按点名的块数当 `limit` 的话
   * 拿到的是这一版**最前面**那几块——点的是后面的块时一块都筛不出来。
   */
  const found = input.registry.search({
    ref: input.citation.sourceRef,
    query: "",
    limit: Number.POSITIVE_INFINITY,
  });
  const wanted = new Set(input.citation.chunkIds);
  const texts = found.hits.filter((one) => wanted.has(one.chunk.id)).map((one) => one.chunk.text);
  if (texts.length === 0) {
    /*
     * 走到这儿只有一种情况：引用**一块都没点**。
     *
     * 「点了但不在那一版里」上面 `assertCitationUsable` 已经拦过了。
     * 一份不点任何块的引用抽出来是空的——那会把一段空正文喂给小
     * 模型，然后拿回一句它自己编的话。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_FAILED",
      "That citation names no chunks; there is nothing to extract from.",
    );
  }

  /*
   * **原文超过一次的窗口就分段抽**，不截一半喂过去、也不整份拒：截一半的话答案可能就在
   * 被切掉的后半截，人却以为这一页里真的没有；整份拒的话长文档永远抽不了。每段都是
   * 引用点名的块，披露量没变；每段各记一次账。
   */
  const answers: string[] = [];
  let usage: UsageReceipt | undefined;
  for (const text of windowsOf(texts, limits.maxSourceChars)) {
    if (input.cancelled?.() === true) {
      throw createPrologueError("SOURCE_EXTRACT_FAILED", "That extraction was cancelled.");
    }
    /*
     * **每一段发出前都再核一次引用。** 上一段在飞的时候源可能被撤、被清掉了——撤权之后
     * 一个字都不该再送出去，不能因为「这次抽取开始时它还在」就把后面几段照发。
     */
    input.registry.assertCitationUsable(input.citation);
    input.beforeWindow?.();
    const answered = await input.extract({ prompt: input.prompt, text });
    /*
     * **花销先记。**
     *
     * 哪怕这一段抽不到——那一次调用真的发生过，token 真的花掉了。
     * 只在成功时记的话，一串失败的抽取在账上等于免费。
     */
    input.noteUsage(answered.usage);
    usage = usage === undefined ? answered.usage : addUsage(usage, answered.usage);
    if (answered.text.trim().length > 0) {
      answers.push(answered.text);
    }
  }

  if (answers.length === 0) {
    /*
     * **抽不到就是抽不到。**
     *
     * 不许「根据常识补一个」，也**不回落成整页注入**——回落悄悄改变
     * 了披露量：人批准的是「抓一页、抽一句」。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_EMPTY",
      "The extractor found nothing for that prompt. The page was not injected instead — the amount disclosed is the amount that was approved.",
    );
  }
  const whole = answers.join("\n\n");
  /*
   * 抽出来的超界**截到上限、标出来**，不整份扔：那一次调用真的花了钱、答案多半就在
   * 前面；`truncated` 让读的人知道后面还有没给出来的。
   */
  const truncated = whole.length > limits.maxChars;
  let text = truncated ? whole.slice(0, Math.max(0, Math.floor(limits.maxChars))) : whole;
  // 截口不落在一个字的半中间（代理对的前一半）。
  if (truncated && /[\uD800-\uDBFF]$/.test(text)) {
    text = text.slice(0, -1);
  }

  return {
    text,
    // **出处原样带回**：抽的是哪一版的哪几块，说得出来。
    citation: input.citation,
    usage: usage as UsageReceipt,
    ...(truncated ? { truncated: true } : {}),
  };
}
