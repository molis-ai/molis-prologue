import { errorFromUnknown } from "../../kernel/core/index.js";

/**
 * 一条护栏的判定。
 *
 * **绊停不是失败。** 失败是没跑成；绊停是跑成了但不许放行——两件事
 * 在事件里必须分得开，否则「模型答完了但内容不合规」会被读成「调用挂了」。
 */
export interface GuardrailVerdict {
  readonly tripped: boolean;
  /** 绊线时给人看的一句话。不含被拦下的原文。 */
  readonly why: string | undefined;
}

/** 护栏跑在哪一头。 */
export type GuardrailStage = "input" | "output";

/**
 * 一条护栏。**SDK 不内置任何一条具体规则**——内置规则会变成产品判断。
 */
export interface Guardrail {
  readonly name: string;
  /**
   * 这条护栏自己的超时。**护栏不能把 Run 拖死。**
   * 不给就用 `DEFAULT_GUARDRAIL_TIMEOUT_MS`。到点没答：跳过这一条、接着核下一条（不绊停，`D-46`）。
   * 一条「答不出就必须拦」的护栏，在自己的期限里答 `tripped`，并把这里设得比它长。
   */
  readonly timeoutMs?: number;
  check(input: {
    readonly stage: GuardrailStage;
    /** 要核的文本。**有界**——超长的部分调用方先截。 */
    readonly text: string;
  }): Promise<GuardrailVerdict>;
}

/** 护栏自己出错时按哪边算。**默认保守：算绊停。** */
export type GuardrailErrorPolicy = "trip" | "allow";

export const DEFAULT_GUARDRAIL_TIMEOUT_MS = 30_000;

/** 一次护栏跑下来的结果。 */
export type GuardrailOutcome =
  | { readonly kind: "passed" }
  /** 有一条判定绊线。 */
  | { readonly kind: "tripped"; readonly rail: string; readonly why: string }
  /** 有一条自己挂了，而策略是按绊停算。**和「被拦下」分开报。** */
  | { readonly kind: "failed"; readonly rail: string; readonly why: string };

/**
 * 依次跑护栏。**第一条绊线就停**——后面几条的判定对结果没有影响，
 * 跑它们只是多花时间和钱。
 *
 * 没挂护栏时**调用次数为零**：不给一条「默认放行」的假护栏。
 */
export async function runGuardrails(input: {
  readonly rails: readonly Guardrail[];
  readonly stage: GuardrailStage;
  readonly text: string;
  readonly onError: GuardrailErrorPolicy;
  /** 取消了就按未通过算——见分册「取消」。 */
  readonly isCancelled: () => boolean;
}): Promise<GuardrailOutcome> {
  for (const rail of input.rails) {
    if (input.isCancelled()) {
      return { kind: "tripped", rail: rail.name, why: "This run was cancelled while guardrails ran." };
    }
    let verdict: GuardrailVerdict | typeof TIMED_OUT;
    try {
      verdict = await withTimeout(
        rail.check({ stage: input.stage, text: input.text }),
        rail.timeoutMs ?? DEFAULT_GUARDRAIL_TIMEOUT_MS,
      );
    } catch (error) {
      /*
       * 护栏自己挂了。
       *
       * **默认按绊停算。** 一条核不动的护栏等于没核过，而「没核过就
       * 放行」是把保守档偷偷降成宽松档。要放行得 App 明说。
       */
      const why = errorFromUnknown(error).safeMessage;
      if (input.onError === "allow") {
        continue;
      }
      return { kind: "failed", rail: rail.name, why };
    }
    /*
     * 到点没答：**跳过这一条，接着核下一条**（`D-46`）。慢不是判定，也不是挂了——一次网络抖动不该让整跑绊停。
     * 取消仍在下一条之前、以及护栏跑完之后由循环判。
     */
    if (verdict === TIMED_OUT) {
      continue;
    }
    if (verdict.tripped) {
      return {
        kind: "tripped",
        rail: rail.name,
        why: verdict.why ?? "This guardrail tripped without giving a reason.",
      };
    }
  }
  return { kind: "passed" };
}

const TIMED_OUT = Symbol("guardrail-timed-out");

/** 给一条护栏套上它自己的表。到点交回 `TIMED_OUT`，不抛：超时不算它挂了。 */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
