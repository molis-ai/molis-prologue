import { createPrologueError } from "../../kernel/core/index.js";
import type { UsageReceipt } from "../../model/core/index.js";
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
  /** 抽出来的正文。**有界。** */
  readonly text: string;
  /**
   * 原页出处。**必须带**——抽取产出的是不可信数据，和原页一样，
   * 而一句说不出从哪来的话没法让人核。
   */
  readonly citation: SourceCitation;
  /** 这一次抽取自己花了多少。**进这次 Run 的预算**，不是免费的。 */
  readonly usage: UsageReceipt;
}

export interface ExtractLimits {
  /** 抽出来的最多多少字。 */
  readonly maxChars: number;
  /** 喂给小模型的原文最多多少字。**它也有窗口。** */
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
  /** 喂模型之前问一次。**一次调用发出去就不切断。** */
  readonly cancelled?: () => boolean;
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
   * 上界给的是**块数**，不是字数——这两个数不是一回事，混用的话
   * 一份块很多但每块很短的资料会被无声截掉后面几块。真正管字数的
   * 是下面 `maxSourceChars` 那一句。
   */
  const found = input.registry.search({
    ref: input.citation.sourceRef,
    query: "",
    limit: input.citation.chunkIds.length,
  });
  const wanted = new Set(input.citation.chunkIds);
  const body = found.hits
    .filter((one) => wanted.has(one.chunk.id))
    .map((one) => one.chunk.text)
    .join("\n\n");
  if (body.length === 0) {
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
  if (body.length > limits.maxSourceChars) {
    /*
     * **原文超界就失败，不截一半喂过去。**
     *
     * 截一半抽出来的东西和整页抽的长得一模一样，而答案可能就在被
     * 切掉的后半截——那时它会「抽不到」，人却以为这一页里真的没有。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_FAILED",
      `That source version is ${body.length} characters; the extractor reads at most ${limits.maxSourceChars} and nothing partial is sent.`,
    );
  }

  if (input.cancelled?.() === true) {
    throw createPrologueError("SOURCE_EXTRACT_FAILED", "That extraction was cancelled.");
  }

  const answered = await input.extract({ prompt: input.prompt, text: body });
  /*
   * **花销先记。**
   *
   * 哪怕这一次抽不到——那一次调用真的发生过，token 真的花掉了。
   * 只在成功时记的话，一串失败的抽取在账上等于免费。
   */
  input.noteUsage(answered.usage);

  if (answered.text.trim().length === 0) {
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
  if (answered.text.length > limits.maxChars) {
    /*
     * 抽出来的超界同样失败。
     *
     * 截断的话，一句被切掉后半截的答案读起来仍然像一句完整的答案。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_FAILED",
      `That extraction is ${answered.text.length} characters; the limit is ${limits.maxChars}.`,
    );
  }

  return {
    text: answered.text,
    // **出处原样带回**：抽的是哪一版的哪几块，说得出来。
    citation: input.citation,
    usage: answered.usage,
  };
}
