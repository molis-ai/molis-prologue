import { createPrologueError } from "../../../packages/sdk/src/kernel/core/index.js";
import type { ImageAdapter, ImageOutcome } from "../../../packages/sdk/src/index.js";

/**
 * MiniMax 的出图线。**住在 test 里，不在 `src/`。**
 *
 * 它存在是为了证明一件光靠内置那份证明不了的事：**这个接缝真的能接上
 * 另一种形状的 provider**。MiniMax 的响应和 OpenAI 那条线长得不一样——
 *
 * ```text
 * OpenAI   { data: [ { b64_json } ] }
 * MiniMax  { data: { image_base64: [ … ] }, base_resp: { status_code } }
 * ```
 *
 * 一份只被内置 adapter 实现过的接缝看起来总是对的，因为内置那份是照着
 * 接缝写的。
 */

const ENDPOINT = "https://api.minimaxi.com/v1/image_generation";

export const MINIMAX_IMAGES_ENDPOINT = ENDPOINT;

interface MiniMaxResponse {
  readonly data?: { readonly image_base64?: unknown };
  readonly base_resp?: { readonly status_code?: unknown; readonly status_msg?: unknown };
}

export const MINIMAX_IMAGES: ImageAdapter = {
  protocol: "minimax-images",
  authScheme: "bearer",
  maxPerCall: 9,
  extraHeaders: () => ({}),

  buildBody({ request }) {
    // 这条线只会生成，请求体是 JSON——**类型不给就是 Host 的默认**。
    return {
      bytes: new TextEncoder().encode(
        JSON.stringify({
          model: request.model,
          prompt: request.prompt ?? "",
          response_format: "base64",
          n: request.n ?? 1,
          ...(request.aspectRatio === undefined ? {} : { aspect_ratio: request.aspectRatio }),
        }),
      ),
    };
  },

  readOutcome(raw): ImageOutcome {
    let parsed: MiniMaxResponse;
    try {
      parsed = JSON.parse(raw) as MiniMaxResponse;
    } catch {
      throw createPrologueError("MODEL_RESPONSE_INVALID", "The image response was not JSON.");
    }
    /*
     * **200 里面也可能是一次失败。**
     *
     * 这条线把错误放在正文的 `base_resp` 里，HTTP 状态照样是 200。只看
     * 状态码的 adapter 会把一次失败当成「成功但零张图」往下走。
     */
    const code = parsed.base_resp?.status_code;
    if (typeof code === "number" && code !== 0) {
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        `This provider refused the request (status ${String(code)}).`,
      );
    }
    const rows = parsed.data?.image_base64;
    if (!Array.isArray(rows) || rows.length === 0) {
      throw createPrologueError("MODEL_RESPONSE_INVALID", "The image response carried no images.");
    }
    return {
      images: Object.freeze(
        rows.map((one) => {
          if (typeof one !== "string" || one.trim().length === 0) {
            throw createPrologueError("MODEL_RESPONSE_INVALID", "An image came back empty.");
          }
          return {
            bytes: Uint8Array.from(Buffer.from(one.trim(), "base64")),
            mediaType: undefined,
          };
        }),
      ),
      // 这条线不回改写过的提示词，也不报账。**不知道就是不知道。**
      revisedPrompt: undefined,
      spend: { amount: undefined, currency: undefined, tokens: undefined },
    };
  },
};
