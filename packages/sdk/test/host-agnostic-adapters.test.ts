import { afterEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_IMAGE_ADAPTERS,
  BUILT_IN_SPEECH_ADAPTERS,
  BUILT_IN_TRANSCRIPT_ADAPTERS,
  BUILT_IN_WEB_SEARCH_ADAPTERS,
  OPENAI_IMAGES,
  OPENAI_TRANSCRIPTIONS,
} from "../src/index.js";

/**
 * **根入口装配起来的东西，两个 Host 上都得跑得了。**
 *
 * `src/index.ts` 上写着「根入口是 host-agnostic 的：它不含任何 Host
 * 实现……这样一个 WebView 消费者不会因为根入口而被拖进 `node:fs`」。
 * 随册发的那几份 adapter 是**根入口默认装上的**，所以这句话对它们同样
 * 成立。
 *
 * 这一条守的是一个真出过的洞：出图那条线写的是 `Buffer.from(text,
 * "base64")`，在 Node 上没问题，在 WebView 里是一句 `ReferenceError`。
 * 而它**崩在调用那一刻，不是装配那一刻**——装好之后一切看起来正常，
 * 直到有人真的要一张图。
 */

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x80, 0xff, 0xfe, 0x7f,
]);

/** 把 `Buffer` 从全局藏起来，装成 WebView 那种环境。 */
function withoutBuffer<T>(work: () => T): T {
  const holder = globalThis as { Buffer?: unknown };
  const held = holder.Buffer;
  delete holder.Buffer;
  try {
    return work();
  } finally {
    if (held !== undefined) {
      holder.Buffer = held;
    }
  }
}

afterEach(() => {
  expect((globalThis as { Buffer?: unknown }).Buffer).toBeDefined();
});

describe("随册发的 adapter 不许要 Node", () => {
  it("**出图解得开 base64**，没有 `Buffer` 也一样", () => {
    const encoded = btoa(String.fromCharCode(...PNG));
    const body = JSON.stringify({ data: [{ b64_json: encoded }] });
    const out = withoutBuffer(() => OPENAI_IMAGES.readOutcome(body));
    const first = out.images[0];
    expect([...(first !== undefined && "bytes" in first ? first.bytes : [])]).toEqual([...PNG]);
  });

  it("**改图拼得出 multipart**，没有 `Buffer` 也一样", () => {
    /*
     * 这条路更隐蔽：挑分隔串要在图片字节里找子串，而原来那一下是
     * `Buffer.from(bytes).toString("latin1")`。
     */
    const built = withoutBuffer(() =>
      OPENAI_IMAGES.buildBody({
        request: { model: "m", prompt: "night", from: [] },
        from: [{ bytes: PNG, mediaType: "image/png" }],
        mask: undefined,
      }),
    );
    expect(built.contentType ?? "").toContain("multipart/form-data");
    expect(built.bytes.byteLength).toBeGreaterThan(PNG.byteLength);
  });

  it("**听写拼得出 multipart**，没有 `Buffer` 也一样", () => {
    const built = withoutBuffer(() =>
      OPENAI_TRANSCRIPTIONS.buildBody({
        request: { model: "whisper-1", audio: { kind: "resource", id: "r", revision: 1 } as never },
        audio: { bytes: PNG, mediaType: "audio/mpeg" },
      }),
    );
    expect(built.contentType ?? "").toContain("multipart/form-data");
  });

  it("**每一份随册发的 adapter 都登记得上**，没有 `Buffer` 也一样", () => {
    // 建注册表会把每一份都摸一遍（读 `protocol`、查重名）。
    withoutBuffer(() => {
      expect(BUILT_IN_IMAGE_ADAPTERS.length).toBeGreaterThan(0);
      expect(BUILT_IN_SPEECH_ADAPTERS.length).toBeGreaterThan(0);
      expect(BUILT_IN_TRANSCRIPT_ADAPTERS.length).toBeGreaterThan(0);
      expect(BUILT_IN_WEB_SEARCH_ADAPTERS.length).toBeGreaterThan(0);
      for (const one of [
        ...BUILT_IN_IMAGE_ADAPTERS,
        ...BUILT_IN_SPEECH_ADAPTERS,
        ...BUILT_IN_TRANSCRIPT_ADAPTERS,
        ...BUILT_IN_WEB_SEARCH_ADAPTERS,
      ]) {
        expect(one.extraHeaders()).toBeDefined();
      }
    });
  });
});
