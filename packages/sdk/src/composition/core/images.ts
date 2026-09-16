import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  assertImageCount,
  assertImageRequest,
  unknownUsage,
  type ImagePayload,
  type ImageRequest,
  type SelectImageAdapter,
  type UsageLedger,
} from "../../model/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import { readAllBytes, type ResourceStore } from "../../resource/core/index.js";

/**
 * 一张输入图最多多大。
 *
 * **比资源库那道存储上限更严，这是有意的。** 资源库管「能不能存」（单份
 * 8MB）；这一层管「一次读进内存受不受得了」——改图要把整份字节读出来再
 * base64 一遍，一张 8MB 的图峰值是原件加编码串加整个 JSON，三十来兆，
 * 而 `maxPerCall` 允许一次带好几张。
 *
 * 第一版这个数写的是 8MB，和资源库那道一样——于是它**永远轮不到生效**，
 * 存的那一关先拒了。一个够不着的上限和没有上限是同一件事。
 */
const MAX_INPUT_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * 出图接在装配根上。
 *
 * **App 不起 Agent 也要得到图**——这是把它做成 adapter 而不是只做成一个
 * 给模型点的工具的全部理由。参照物里 Codex / Grok / OpenAI Agents JS 都
 * 只做了那个工具，于是他们的 App 想要一张图，得先假装派一个 Agent。
 */

/** 一次出图的回执。**里面没有字节。** */
export interface ImageReceipt {
  /** 每一张一份资源引用。**正文只以引用出现**，字节从不进回执。 */
  readonly images: readonly ExactRef<"resource">[];
  /** 对方改写过的提示词。有些服务会重写，人得看得见它照着什么画的。 */
  readonly revisedPrompt: string | undefined;
}

export interface ImageGenerateInput extends ImageRequest {
  readonly protocol: string;
  readonly endpoint: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly timeoutMs?: number;
}

/** 模型那条路用哪一份配置。**模型说不出这几样，也不该说得出。** */
export interface ImageDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly timeoutMs?: number;
}

export interface ImageSurface {
  /**
   * 要几张图。生成、改图、局部重绘**走的是同一条路**——差别只在给不给
   * `from` 和 `mask`。
   */
  generate(input: ImageGenerateInput): Promise<ImageReceipt>;
  /**
   * 定下模型那条路用哪一份配置。
   *
   * **为什么不让模型点名**：用哪个 provider、往哪发、拿哪把钥匙，是这台
   * Runtime 的配置。让模型在工具参数里点，等于把选 provider 和选钥匙的
   * 权力交给了提示词——而提示词可能是从网页上读来的。
   *
   * **为什么不做成构造参数**：钥匙引用是 `runtime.credentials.write`
   * 之后才有的东西，而那要先有 Runtime。
   *
   * 不设就是模型那条路不可用——工具**仍在闭集里**，调用时照实报。
   */
  useDefaults(defaults: ImageDefaults): void;
  /** 现在定的是哪一份。没设过就是 `undefined`。 */
  defaults(): ImageDefaults | undefined;
}

export function createImageSurface(deps: {
  readonly host: PrologueHost;
  readonly resources: ResourceStore;
  readonly usage: UsageLedger;
  readonly selectAdapter: SelectImageAdapter;
  readonly assertReady: () => void;
  readonly defaultTimeoutMs: number;
}): ImageSurface {
  /**
   * 把一份输入图读出来。**读和上限都归 `resource`**——这一层只说得出
   * 「我受得了多大」，说不出「按块读怎么算读完」。
   */
  const bytesOf = async (ref: ExactRef<"resource">): Promise<ImagePayload> => ({
    bytes: await readAllBytes(deps.resources, ref, MAX_INPUT_IMAGE_BYTES),
    mediaType: undefined,
  });

  let defaults: ImageDefaults | undefined;

  return {
    useDefaults(next): void {
      deps.assertReady();
      defaults = next;
    },

    defaults(): ImageDefaults | undefined {
      return defaults;
    },

    async generate(input): Promise<ImageReceipt> {
      deps.assertReady();
      const adapter = deps.selectAdapter(input.protocol);
      /*
       * **两道校验都在出网之前。**
       *
       * 要多了发出去再被拒，已经花了一次往返；而有些服务是**截到上限
       * 就返回**——那时调用方拿到「要了十张回来四张」，还以为是全部。
       */
      assertImageRequest(input);
      assertImageCount(input, adapter);

      const from: ImagePayload[] = [];
      for (const ref of input.from ?? []) {
        from.push(await bytesOf(ref));
      }
      const mask = input.mask === undefined ? undefined : await bytesOf(input.mask);
      const body = adapter.buildBody({ request: input, from, mask });

      const handle = await deps.host.prepareModelNetwork({
        // **同一条出网门、同一个通道。** 出图不另开一条路。
        channel: "model",
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        body: body.bytes,
        timeoutMs: input.timeoutMs ?? deps.defaultTimeoutMs,
        authScheme: adapter.authScheme,
        /*
         * **类型跟着请求体走。** adapter 说了才写；没说就让 Host 用它的
         * 默认（JSON）。改图那条路发的是 multipart，而它的 boundary 是
         * 按这一次的内容算出来的——所以只能在这儿一起递。
         */
        extraHeaders: {
          ...adapter.extraHeaders(),
          ...(body.contentType === undefined ? {} : { "content-type": body.contentType }),
        },
      });
      let raw = "";
      await deps.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          raw += chunk;
        },
      });
      const outcome = adapter.readOutcome(raw);

      /*
       * 记一笔用量。**token 那几项留空，不补零。**
       *
       * 按张计费的调用报 0 token，会让预算那本账把一次真花了钱的调用
       * 算成免费。`unknownUsage()` 本来就是这个意思——未知单独记着。
       */
      deps.usage.record({
        ...unknownUsage(),
        ...(outcome.spend.amount === undefined && outcome.spend.currency === undefined
          ? {}
          : {
              cost: {
                source: "reported" as const,
                amount: outcome.spend.amount,
                currency: outcome.spend.currency,
              },
            }),
      });

      /*
       * 字节落进资源库，回执里只带引用。
       *
       * **这不是为出图新立的规矩**——「大正文只给引用」这一册本来就有。
       * Codex 那边是回来之后再把 base64 从历史里擦掉（`result.clear()`），
       * 我们早一步：它从一开始就没进过事件账。
       */
      const images: ExactRef<"resource">[] = [];
      for (const [index, image] of outcome.images.entries()) {
        const stage = deps.resources.stage({
          mediaKind: "binary",
          byteLength: image.bytes.byteLength,
          label: `generated image ${String(index + 1)} of ${String(outcome.images.length)}`,
        });
        stage.write(image.bytes);
        images.push(stage.publish().ref);
      }
      return {
        images: Object.freeze(images),
        revisedPrompt: outcome.revisedPrompt,
      };
    },
  };
}
