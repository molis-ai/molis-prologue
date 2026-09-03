import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 对方服务的提示缓存怎么用。
 *
 * **这不是把对话记在本地。** 它只影响对方那边同一前缀计不计费。
 *
 * - `off`：不加缓存字段，也不要求命中。
 * - `best-effort`：对方不支持也能继续，回执标明这次没缓存。
 * - `required`：不支持就**失败**，不自动换模型、不降级。
 */
export type PromptCacheMode = "off" | "best-effort" | "required";

/**
 * 本地这一侧的缓存状态。
 *
 * 「前缀变了」是**本地能判断**的事——打包指纹变了就是变了。所以过期
 * 判定不依赖对方回什么。
 */
export interface PromptCacheState {
  readonly mode: PromptCacheMode;
  /** 上一次发出去时的打包指纹。`undefined` 表示还没发过。 */
  readonly fingerprint: string | undefined;
}

export interface PromptCacheDecision {
  /** 这次请求里要不要带缓存字段。 */
  readonly useCache: boolean;
  /**
   * 本地是否认为旧缓存已失效。
   * 压缩、换模型、前缀变了都算。
   */
  readonly invalidated: boolean;
  /** 给回执用的一句话。`off` 时是 `undefined`。 */
  readonly note: string | undefined;
}

/**
 * 决定这次调用怎么用缓存。
 *
 * `required` 遇到「对方不支持」或「前缀已经失效」都要失败。**尤其是后者**
 * ——拿一个已经变过的前缀去要求「必须命中」，要么对方给你一份对不上的
 * 缓存，要么它照价收费而你以为省了。两种都比直接失败坏。
 */
export function decidePromptCache(input: {
  readonly state: PromptCacheState;
  /** 这次的打包指纹。 */
  readonly fingerprint: string;
  /** 对方这个模型支不支持提示缓存。四态里的「探不出来」按不支持算。 */
  readonly providerSupports: boolean | undefined;
}): PromptCacheDecision {
  const invalidated =
    input.state.fingerprint !== undefined && input.state.fingerprint !== input.fingerprint;

  if (input.state.mode === "off") {
    return { useCache: false, invalidated, note: undefined };
  }

  // 探不出来不能当支持。四态里 `undetermined` 一律按缺处理。
  const supported = input.providerSupports === true;

  if (input.state.mode === "required") {
    if (!supported) {
      throw createPrologueError(
        "MODEL_PROMPT_CACHE_UNAVAILABLE",
        "This call requires prompt caching, but that model does not report support for it. " +
          "Nothing was sent, and no other model was substituted.",
      );
    }
    if (invalidated) {
      throw createPrologueError(
        "MODEL_PROMPT_CACHE_UNAVAILABLE",
        "The packed prefix changed, so the cached prefix is stale; a required cache hit is impossible. " +
          "Nothing was sent.",
      );
    }
    return { useCache: true, invalidated, note: "prompt cache required" };
  }

  // best-effort：不支持也继续，但**回执要说明这次没缓存**，
  // 不让调用方以为省了钱。
  return {
    useCache: supported,
    invalidated,
    note: supported
      ? invalidated
        ? "prompt cache requested; the local prefix changed so a hit is unlikely"
        : "prompt cache requested"
      : "prompt cache was requested but this model does not report support; this call was not cached",
  };
}
