import type { Guardrail, GuardrailStage } from "../core/index.js";

export interface TermGuardrailInput {
  /** 护栏名，进绊停事件。 */
  readonly name: string;
  /**
   * App 给的字面词。**不是正则**——字面匹配是线性的，没有回溯可炸（ReDoS）。SDK 不带任何一个词：
   * 拦什么是 App 的产品判断。空白词跳过。
   */
  readonly terms: readonly string[];
  /** 核哪一头。不给就输入、输出都核。 */
  readonly stages?: readonly GuardrailStage[];
  /** 绊线时给人看的一句话。不给就用一句只报「第几条词」的话；**两种都不含被拦下的原文**。 */
  readonly why?: string;
  /** 原样交给 `Guardrail.timeoutMs`。 */
  readonly timeoutMs?: number;
}

/**
 * 官方可选默认件：**词表护栏机制**（`D-46` 的「基础护栏」）。
 *
 * 它只是机制：词由 App 给，SDK 只做有界的字面匹配，绊线时交回一句不含原文的 `why`。App 显式装进
 * `slots.guardrail.impl` 才有；不装，`guardrail` 照旧 `unavailable`、调用次数为零。
 *
 * 匹配前文本与词都做 NFKC 归一并转小写：全角、兼容写法和大小写不至于让同一个词溜过去。
 */
export function createTermGuardrail(input: TermGuardrailInput): Guardrail {
  const terms = input.terms.map(normalize).filter((term) => term.trim().length > 0);
  const stages = input.stages;
  return {
    name: input.name,
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    async check({ stage, text }) {
      if (stages !== undefined && !stages.includes(stage)) return { tripped: false, why: undefined };
      const haystack = normalize(text);
      const hit = terms.findIndex((term) => haystack.includes(term));
      if (hit < 0) return { tripped: false, why: undefined };
      return {
        tripped: true,
        why: input.why ?? `The ${stage} matched term #${String(hit + 1)} of the "${input.name}" list.`,
      };
    },
  };
}

function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}
