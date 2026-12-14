import { readReportedUsage } from "../core/usage.js";
import { DEFAULT_IMAGE_LIMITS } from "../core/image.js";
import { imageBytes } from "./image-bytes.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { buildMultipart, type MultipartFile } from "./multipart.js";
import type {
  ImageAdapter,
  ImageBody,
  ImageOutcome,
  ImagePayload,
  ImageRequest,
} from "../core/index.js";

/**
 * OpenAI 兼容的出图线。
 *
 * 和 `openai-compatible` / `anthropic-compatible` 同一个位置：SDK 自带
 * 一份，App 想接别家自己登记。**它不是「唯一那一种」**，只是最常见的
 * 那一种。
 *
 * 选 `b64_json` 而不是 URL 有两个实在的理由：URL 会过期，而且那意味着
 * 还要再出一次网才拿得到字节——而第二次出网走的可能是另一条没过门的
 * 路。要字节就一次要到。
 */

interface ImagesResponse {
  readonly data?: readonly {
    readonly b64_json?: unknown;
    readonly url?: unknown;
    readonly revised_prompt?: unknown;
  }[];
  readonly usage?: {
    readonly total_tokens?: unknown;
    readonly input_tokens?: unknown;
    readonly output_tokens?: unknown;
  };
}

/**
 * 改图那条路的 multipart。
 *
 * **官方的改图端点收的就是这个**，不是 JSON。第一版我把字节按 base64
 * 塞进 JSON 发出去了——那是一个打真服务必然被拒的请求，而调用方要到第
 * 一次真改图时才发现。
 *
 * `boundary` **按这一次的内容算**：随手定一个固定串，它迟早会在某张图
 * 的字节里撞上，而撞上那一次的请求体会从中间裂开。所以先找一个不在任何
 * 一段字节里出现的。
 */
function editBody(
  request: ImageRequest,
  from: readonly ImagePayload[],
  mask: ImagePayload | undefined,
): ImageBody {
  // 文件名跟着类型走：对方按扩展名认格式，一张叫 `image.png` 的 JPEG 会被拒。说不出类型留 `.png`。
  const extension = (one: ImagePayload): string => {
    const sub = (one.mediaType ?? "").split("/")[1]?.split(";")[0]?.trim().toLowerCase() ?? "";
    return sub === "jpeg" || sub === "jpg" ? "jpg" : sub === "webp" || sub === "gif" ? sub : "png";
  };
  const file = (one: ImagePayload): MultipartFile => ({
    bytes: one.bytes,
    filename: `image.${extension(one)}`,
    mediaType: one.mediaType,
  });
  return buildMultipart([
    { name: "model", value: request.model },
    { name: "n", value: String(request.n ?? 1) },
    ...(request.prompt === undefined ? [] : [{ name: "prompt", value: request.prompt }]),
    ...(request.size === undefined ? [] : [{ name: "size", value: request.size }]),
    ...from.map((one) => ({ name: "image[]", value: file(one) })),
    ...(mask === undefined ? [] : [{ name: "mask", value: file(mask) }]),
  ]);
}

export const OPENAI_IMAGES: ImageAdapter = {
  protocol: "openai-images",
  authScheme: "bearer",
  extraHeaders: () => ({}),

  buildBody({ request, from, mask }) {
    /*
     * 有输入图就是改图那条路。两条路的**请求体和类型都不一样**，而判据
     * 是有没有输入图，不是调用方说自己在干嘛——说法和内容对不上的时候，
     * 内容说了算。
     */
    if (from.length > 0) {
      return editBody(request, from, mask);
    }
    const body: Record<string, unknown> = {
      model: request.model,
      ...(request.n === undefined ? {} : { n: request.n }),
    };
    if (request.prompt !== undefined) {
      body.prompt = request.prompt;
    }
    if (request.size !== undefined) {
      body.size = request.size;
    }
    if (request.seed !== undefined) {
      body.seed = request.seed;
    }
    return { bytes: new TextEncoder().encode(JSON.stringify(body)) };
  },

  readOutcome(raw, limits = DEFAULT_IMAGE_LIMITS, reportUsage): ImageOutcome {
    let parsed: ImagesResponse;
    try {
      parsed = JSON.parse(raw) as ImagesResponse;
    } catch {
      throw createPrologueError("MODEL_RESPONSE_INVALID", "The image response was not JSON.");
    }
    const usage = readReportedUsage(parsed?.usage, { promptIncludesCache: true });
    if (usage) reportUsage?.(usage);
    const rows = Array.isArray(parsed?.data) ? parsed.data.slice(0, limits.maxImages) : [];
    if (rows.length === 0) {
      /*
       * **空名单是失败，不是「零张图」。**
       *
       * 回一个空数组的话，调用方拿到的是一次「成功但什么也没有」，而
       * 它多半会接着往下走。
       */
      throw createPrologueError("MODEL_RESPONSE_INVALID", "The image response carried no images.");
    }
    // 一行既没字节也没地址就跳过这一行，别的照收；一张都没有才失败。
    const images: ImageOutcome["images"] = rows.flatMap((row): ImageOutcome["images"][number][] => {
      if (typeof row.b64_json === "string") return [{ bytes: imageBytes(row.b64_json, limits.maxImageBytes), mediaType: undefined }];
      if (typeof row.url === "string") return [{ url: row.url, mediaType: undefined }];
      return [];
    });
    if (images.length === 0) throw createPrologueError("MODEL_RESPONSE_INVALID", "An image response needs bytes or a URL.");
    const revised = rows.find((row) => typeof row.revised_prompt === "string")?.revised_prompt;
    return {
      images: Object.freeze(images),
      revisedPrompt: typeof revised === "string" ? revised : undefined,
      spend: {
        // 这条线不报钱，只偶尔报 token。**不知道就是不知道。**
        amount: undefined,
        currency: undefined,
        tokens: usage?.total?.tokens,
      },
    };
  },
};
