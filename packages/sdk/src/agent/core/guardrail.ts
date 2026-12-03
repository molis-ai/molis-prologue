import { armBoundedTimeout, createPrologueError, errorFromUnknown } from "../../kernel/core/index.js";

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
   * 不给就用 `DEFAULT_GUARDRAIL_TIMEOUT_MS`（30 秒）。到点没答和抛错一样按 `guardrailOnError` 算：
   * 默认绊停，App 配成 `allow` 才跳过这一条、接着核下一条。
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

/** 一条护栏默认等多久（`D-46`：从 5 秒放宽，偶尔慢一点的审核服务不至于被当成挂了）。 */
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
  /** 这一跑的取消信号。给了的话，一条还没答的护栏不拖住取消：信号一到就按未通过收，不等它的表。 */
  readonly signal?: AbortSignal;
}): Promise<GuardrailOutcome> {
  const cancelledAt = (rail: string): GuardrailOutcome =>
    ({ kind: "tripped", rail, why: "This run was cancelled while guardrails ran." });
  for (const rail of input.rails) {
    if (input.isCancelled() || input.signal?.aborted === true) {
      return cancelledAt(rail.name);
    }
    let verdict: GuardrailVerdict | typeof CANCELLED;
    try {
      verdict = await withTimeout(
        rail.check({ stage: input.stage, text: input.text }),
        rail.timeoutMs ?? DEFAULT_GUARDRAIL_TIMEOUT_MS,
        rail.name,
        input.signal,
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
    if (verdict === CANCELLED) {
      return cancelledAt(rail.name);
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

const CANCELLED = Symbol("guardrail-cancelled");

/**
 * 给一条护栏套上它自己的表。
 *
 * 超时**算这条护栏挂了**，不算它放行——和抛错一样交给 `guardrailOnError`。这一跑被取消时不等表：交回 `CANCELLED`。
 */
async function withTimeout<T>(work: Promise<T>, ms: number, name: string, signal: AbortSignal | undefined): Promise<T | typeof CANCELLED> {
  // 防止超时或取消赢得 race 后，在途 work 随后 reject 演化为 UnhandledPromiseRejection。
  work.catch(() => undefined);
  if (signal?.aborted === true) {
    return CANCELLED;
  }
  let disarm: (() => void) | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        disarm = armBoundedTimeout(ms, () =>
          reject(createPrologueError("GUARDRAIL_FAILED", `The guardrail "${name}" did not finish within ${ms}ms.`)),
        );
      }),
      new Promise<typeof CANCELLED>((resolve) => {
        if (signal === undefined) return;
        onAbort = () => resolve(CANCELLED);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    disarm?.();
    if (onAbort !== undefined) signal?.removeEventListener("abort", onAbort);
  }
}
