import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../../packages/sdk/src/index.js";
import { testNodeHost } from "../../packages/sdk/test/support/node-host.js";
import { MINIMAX_IMAGES, MINIMAX_IMAGES_ENDPOINT } from "./fixtures/minimax-images.js";

const APP = { appId: "prologue.image.live", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../.env.local", import.meta.url));

/** 真实证据用的 Key：环境变量优先，否则读仓库根未跟踪的 `.env.local`。 */
function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("MINIMAX_API_KEY=")) {
      continue;
    }
    const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
    return value.length > 0 ? value : undefined;
  }
  return undefined;
}

const KEY = loadKey();

/** 认得出来的图片魔数。**回来的得真是一张图**，不是一段错误正文。 */
function sniff(bytes: Uint8Array): string | undefined {
  const head = [...bytes.slice(0, 4)];
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    return "image/png";
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46) {
    return "image/webp";
  }
  return undefined;
}

/**
 * **真的出一张图。**
 *
 * 上面那一组用的是脚本化的响应——而脚本是照着 adapter 写的，它永远同意
 * adapter。这一组回答的是另一个问题：**这个接缝真的接得上一个形状不同的
 * provider 吗？**
 *
 * MiniMax 的响应和内置那条 OpenAI 兼容线长得不一样：
 *
 * ```text
 * OpenAI   { data: [ { b64_json } ] }
 * MiniMax  { data: { image_base64: [ … ] }, base_resp: { status_code } }
 * ```
 *
 * 而且它把错误放在 200 的正文里。两样都只有真机上看得出来。
 */
describe.skipIf(KEY === undefined)("真实 provider 上的出图", () => {
  async function ready() {
    const runtime = await createRuntime({
      app: APP,
      host: testNodeHost(),
      network: { model: true },
      imageAdapters: [MINIMAX_IMAGES],
    });
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY ?? "") },
    });
    return { runtime, cred };
  }

  it("**一张真的图回来了，而且落进了资源库**", async () => {
    const { runtime, cred } = await ready();
    const made = await runtime.images.generate({
      protocol: "minimax-images",
      endpoint: MINIMAX_IMAGES_ENDPOINT,
      model: "image-01",
      credentialRef: cred.ref,
      prompt: "a small red cube on a plain white table, studio lighting",
      aspectRatio: "1:1",
    });
    expect(made.images).toHaveLength(1);

    // 读回来，**核魔数**：回来的是一张图，不是一段错误正文。
    const chunk = await runtime.resources.readChunk(made.images[0]!, 0);
    const kind = sniff(chunk.bytes);
    expect(kind).toBeDefined();
    expect(chunk.bytes.byteLength).toBeGreaterThan(1000);

    // **回执里没有字节。** 整份序列化之后也不该出现那一大串 base64。
    expect(JSON.stringify(made).length).toBeLessThan(500);
    await runtime.shutdown();
  }, 180_000);

  it("**用量账上这一笔是「不知道」，不是 0**", async () => {
    const { runtime, cred } = await ready();
    const before = runtime.usage.unknownCalls;
    await runtime.images.generate({
      protocol: "minimax-images",
      endpoint: MINIMAX_IMAGES_ENDPOINT,
      model: "image-01",
      credentialRef: cred.ref,
      prompt: "a single green leaf on white",
      aspectRatio: "1:1",
    });
    expect(runtime.usage.unknownCalls).toBe(before + 1);
    expect(runtime.usage.spentTokens).toBe(0);
    await runtime.shutdown();
  }, 180_000);

  it("**200 里面的失败也是失败**——只看 HTTP 状态会把它当成功", async () => {
    /*
     * 这条线把错误放在正文的 `base_resp` 里，HTTP 状态照样 200。只看状态
     * 码的 adapter 会把一次失败当成「成功但零张图」接着往下走。
     *
     * 拿一个不存在的模型去触发它——**真机上才出得来这个形状**。
     */
    const { runtime, cred } = await ready();
    const error = await runtime.images
      .generate({
        protocol: "minimax-images",
        endpoint: MINIMAX_IMAGES_ENDPOINT,
        model: "no-such-model-at-all",
        credentialRef: cred.ref,
        prompt: "anything",
      })
      .then(
        () => undefined,
        (one: unknown) => one as PrologueError,
      );
    expect(error?.code).toBe("MODEL_RESPONSE_INVALID");
    /*
     * **核那个状态码，不只是核「失败了」。**
     *
     * 这一路的正文是 `{ data: null, base_resp: { status_code: 2013 } }`
     * ——`data` 为空那一关也会拦下它，于是只断言「失败了」的话，把
     * `base_resp` 那一关拆掉测试照样绿。带上状态码，这一关才是承重的。
     *
     * 不带对方那句 `status_msg`：它是对方说的话，可能回显提示词。状态码
     * 够分辨了。
     */
    expect(error?.safeMessage).toContain("2013");
    await runtime.shutdown();
  }, 180_000);
});
