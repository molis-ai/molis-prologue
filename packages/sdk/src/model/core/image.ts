import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelAuthScheme } from "./types.js";

/**
 * 出图。**和语言模型平级的另一种 adapter，不是它的一种。**
 *
 * 现有那份 `ProtocolAdapter` 从里到外是「流式吐文字」的形状：消息是
 * `{ role, text }`，解析器一段段收字符串，用量按 token 记。图片是一堆
 * 字节、按张计费。硬塞进去，文字那条主路从此一直背着图像分支。
 *
 * 所以是**同一册里的另一种**。共用凭据只进不出那条路、出网那道门、用量
 * 账本和「按协议名选，选不到就失败」；不共用消息形状、流式解析和计费
 * 单位。
 *
 * 学的是 Vercel AI 那个形状（`ImageModelV4` 和语言模型平起平坐）。不学
 * Codex / Grok / OpenAI Agents JS 那种「只做成一个给模型点的工具」——
 * 那样 App 自己想要一张图，得先假装派一个 Agent 出来。
 */

/** 一次要图。生成、改图、局部重绘**是同一个口**。 */
export interface ImageRequest {
  readonly model: string;
  /**
   * 要画什么。
   *
   * **可以没有**：放大、生成变体这类操作只要输入图，不要提示词。
   */
  readonly prompt?: string;
  /** 要几张。不给就是一张。 */
  readonly n?: number;
  /** `{宽}x{高}`。不给就用对方的默认。 */
  readonly size?: `${number}x${number}`;
  /** `{宽}:{高}`。不给就用对方的默认。 */
  readonly aspectRatio?: `${number}:${number}`;
  /** 同一个种子同一份输入应当给同一张图。对方支持才有意义。 */
  readonly seed?: number;
  /**
   * 拿这几张当输入：改图、变体、放大。
   *
   * **收的是资源引用，不是路径。** 路径要现读一遍盘，而那一读绕开了
   * 授权根和忽略规则；资源引用指的是**已经过过门**的那份内容。
   */
  readonly from?: readonly ExactRef<"resource">[];
  /** 局部重绘的遮罩。同样是资源引用。 */
  readonly mask?: ExactRef<"resource">;
}

/** 一张图的字节和它的类型。**adapter 解出来什么就是什么，不做无谓转换。** */
export interface ImagePayload {
  readonly bytes: Uint8Array;
  /** `image/png` 一类。认不出来就别猜——留空，由资源那侧按魔数嗅。 */
  readonly mediaType: string | undefined;
}

/** 对方把这一次的账报成什么样。**不知道就是不知道，不补零。** */
export interface ImageSpend {
  /**
   * 花了多少钱。对方报了才有。
   *
   * 按张计费的调用**没有 token 数**——那一栏留空，不填 0：填 0 会让预算
   * 那本账把一次真花了钱的调用算成免费。
   */
  readonly amount: number | undefined;
  readonly currency: string | undefined;
  /** 对方顺便报的 token（少数服务有）。没有就是没有。 */
  readonly tokens: number | undefined;
}

/** adapter 从响应正文里解出来的东西。 */
export interface ImageOutcome {
  readonly images: readonly (ImagePayload | { readonly url: string; readonly mediaType: string | undefined })[];
  /**
   * 对方改写过的提示词。**有些服务会重写**，而人得看得见它照着什么画的。
   */
  readonly revisedPrompt: string | undefined;
  readonly spend: ImageSpend;
}

/** 拼好的请求体。**字节和它的类型是一个决定，所以一起回。** */
export interface ImageBody {
  readonly bytes: Uint8Array;
  /** 不给就是 `application/json`。改图那条路在这儿写 multipart。 */
  readonly contentType?: string;
}

/**
 * 一份出图协议的实现。**App 或 SDK 提供**，按协议名登记。
 *
 * 和 `ProtocolAdapter` 分开是有意的：两者只在「按名字选」这件事上一样。
 */
export interface ImageAdapter {
  /** 协议名。和语言模型那张表**各自独立**——同名不冲突，两张表。 */
  readonly protocol: string;
  readonly authScheme: ModelAuthScheme;
  /**
   * 一次最多几张。**要多了在出网之前失败**，不是发出去再被对方拒。
   *
   * 学 Vercel 的 `maxImagesPerCall`：这个数只有 provider 自己知道。
   */
  readonly maxPerCall: number;
  extraHeaders(): Readonly<Record<string, string>>;
  /**
   * 拼请求体，**连同它是什么类型**。
   *
   * 两样一起回是有意的：改图那条路要发 multipart，而它的 `boundary` 是
   * **按这一次的内容算的**——`extraHeaders()` 不收参数，生不出它。分成
   * 两处的话 adapter 只能用一个固定 boundary，而固定的那串迟早会在某张
   * 图的字节里撞上。
   *
   * `from` / `mask` 那几份字节由调用方先读出来递进来——adapter 不认识
   * 资源库，就像语言模型那份不认识工作区一样。
   */
  buildBody(input: {
    readonly request: ImageRequest;
    readonly from: readonly ImagePayload[];
    readonly mask: ImagePayload | undefined;
  }): ImageBody;
  /** 从响应正文里解出图片。**解不出来要抛**，不回一个空数组。 */
  readOutcome(body: string, limits?: ImageLimits): ImageOutcome;
}

export type SelectImageAdapter = (protocol: string) => ImageAdapter;

export function createImageAdapterRegistry(
  adapters: readonly ImageAdapter[],
): SelectImageAdapter {
  const byProtocol = new Map<string, ImageAdapter>();
  for (const adapter of adapters) {
    if (byProtocol.has(adapter.protocol)) {
      // 两份实现抢同一个协议名，取到哪份要看装配顺序——那是不确定的。
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `Two image adapters both claim the protocol "${adapter.protocol}".`,
      );
    }
    byProtocol.set(adapter.protocol, adapter);
  }
  return (protocol) => {
    const held = byProtocol.get(protocol);
    if (held === undefined) {
      /*
       * **没登记就是没有这个能力**，不是「先用文字那份顶一下」。
       *
       * 静默回落到别的协议会让 App 以为自己接上了，而实际发出去的是
       * 另一条路。
       */
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `No image adapter is assembled for the protocol "${protocol}".`,
      );
    }
    return held;
  };
}

/**
 * 这一次要的张数说不说得过去。**在出网之前判。**
 *
 * 判在这儿而不是让对方拒：发出去再被拒已经花了一次往返，而且有些服务
 * 会**截到上限就返回**——那时调用方拿到的是「要了十张回来四张」，而它
 * 以为自己拿到了全部。
 */
export function assertImageCount(request: ImageRequest, adapter: ImageAdapter): number {
  const wanted = request.n ?? 1;
  if (!Number.isInteger(wanted) || wanted < 1) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      `An image request needs a whole number of images; ${String(request.n)} is not one.`,
    );
  }
  if (wanted > adapter.maxPerCall) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      `This adapter makes at most ${String(adapter.maxPerCall)} image(s) per call; ${String(wanted)} were asked for.`,
    );
  }
  return wanted;
}

/**
 * 这一次要的东西成不成立。**提示词和输入图不能同时没有。**
 *
 * 两样都没有的话，那一次调用没有任何内容可言——对方多半回一个含糊的
 * 错，而真正的原因在这一侧就看得出来。
 */
export function assertImageRequest(request: ImageRequest): void {
  const prompt = request.prompt?.trim() ?? "";
  if (prompt.length === 0 && (request.from ?? []).length === 0) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      "An image request needs a prompt, an input image, or both.",
    );
  }
  if (request.mask !== undefined && (request.from ?? []).length === 0) {
    /*
     * 遮罩是**盖在某一张图上**的。没有输入图的遮罩没有指向，而对方多半
     * 会忽略它然后照常出图——那是一次静默走样，比失败难查得多。
     */
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      "A mask only means something over an input image; this request has no input image.",
    );
  }
}

export interface ImageLimits {
  readonly maxResponseBytes: number;
  readonly maxImageBytes: number;
  readonly maxImages: number;
}
export const DEFAULT_IMAGE_LIMITS: ImageLimits = Object.freeze({ maxResponseBytes: 40 * 1024 * 1024, maxImageBytes: 20 * 1024 * 1024, maxImages: 10 });
