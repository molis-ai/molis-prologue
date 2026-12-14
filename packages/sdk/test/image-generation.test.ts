import { describe, expect, it } from "vitest";
import {
  createRuntime,
  OPENAI_IMAGES,
  type ImageAdapter,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 一张最小的合法 PNG（1×1）。**真字节**，不是一句占位。 */
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);
const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

/** 对方回的那一份。整个正文一帧送回来——图片接口不是流式的。 */
const answer = (rows: readonly Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  frames: [JSON.stringify({ data: rows, ...extra })],
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

async function ready(
  script: { readonly frames: readonly string[] },
  imageAdapters?: readonly ImageAdapter[],
  images?: { readonly maxImageBytes?: number; readonly maxImages?: number },
) {
  const host = createMemoryHost({ network: { model: true }, script });
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    ...(imageAdapters === undefined ? {} : { imageAdapters }),
    ...(images === undefined ? {} : { config: { model: { images } } }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { runtime, host, cred };
}

const shot = (over: Record<string, unknown> = {}) => ({
  protocol: "openai-images",
  endpoint: "https://api.openai.com/v1/images/generations",
  model: "gpt-image-1",
  prompt: "a quiet harbour at dawn",
  ...over,
});

/**
 * **App 不起 Agent 也要得到图。**
 *
 * 这是把出图做成 adapter 而不是只做成一个给模型点的工具的全部理由：
 * 参照物里 Codex / Grok / OpenAI Agents JS 都只做了那个工具，于是他们的
 * App 想要一张图，得先假装派一个 Agent 出来。
 */
describe("出图是一种能力，不只是一个给模型点的按钮", () => {
  it("**App 直接要就拿得到，而且回的是引用不是字节**", async () => {
    const { runtime, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const made = await runtime.images.generate({ ...shot(), credentialRef: cred.ref });
    expect(made.images).toHaveLength(1);
    // **回执里没有字节。** 整份回执序列化之后也不该出现那串 base64。
    expect(JSON.stringify(made)).not.toContain(b64(PNG).slice(0, 24));
    // 引用读得回来，而且字节一个不差。
    const chunk = await runtime.resources.readChunk(made.images[0]!, 0);
    expect([...chunk.bytes]).toEqual([...PNG]);
    await runtime.shutdown();
  });

  it("**对方改写过的提示词带得回来**——人得看得见它照着什么画的", async () => {
    const { runtime, cred } = await ready(
      answer([{ b64_json: b64(PNG), revised_prompt: "a quiet harbour at dawn, soft light" }]),
    );
    const made = await runtime.images.generate({ ...shot(), credentialRef: cred.ref });
    expect(made.revisedPrompt).toContain("soft light");
    await runtime.shutdown();
  });

  it("**要几张就发布几份**", async () => {
    const { runtime, cred } = await ready(
      answer([{ b64_json: b64(PNG) }, { b64_json: b64(PNG) }, { b64_json: b64(PNG) }]),
    );
    const made = await runtime.images.generate({ ...shot(), n: 3, credentialRef: cred.ref });
    expect(made.images).toHaveLength(3);
    expect(new Set(made.images.map((one) => one.id)).size).toBe(3);
    await runtime.shutdown();
  });
});

describe("出网之前就该拦下的几样", () => {
  it("**张数不是正整数：出网次数为零**；一次要几张不在这边卡，归对方", async () => {
    const { runtime, host, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const before = host.commandCount();
    const error = await failure(() =>
      runtime.images.generate({ ...shot(), n: 1.5, credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_REQUEST_INVALID");
    expect(host.commandCount()).toBe(before);
    const made = await runtime.images.generate({ ...shot(), n: 11, credentialRef: cred.ref });
    expect(made.images).toHaveLength(1);
    await runtime.shutdown();
  });

  it("**提示词和输入图两样都没有：不成立**", async () => {
    const { runtime, host, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const before = host.commandCount();
    const error = await failure(() =>
      runtime.images.generate({ ...shot({ prompt: undefined }), credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_REQUEST_INVALID");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });

  it("**遮罩没有输入图：不成立**", async () => {
    /*
     * 遮罩是盖在某一张图上的。没有输入图的遮罩没有指向，而对方多半会
     * 忽略它然后照常出图——那是一次静默走样，比失败难查得多。
     */
    const { runtime, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const staged = runtime.resources.stage({ mediaKind: "binary", byteLength: PNG.byteLength, label: "m" });
    staged.write(PNG);
    const mask = staged.publish().ref;
    const error = await failure(() =>
      runtime.images.generate({ ...shot(), mask, credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_REQUEST_INVALID");
    await runtime.shutdown();
  });

  it("**没登记的协议：明确不可用，不悄悄换一条线**", async () => {
    const { runtime, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const error = await failure(() =>
      runtime.images.generate({ ...shot({ protocol: "acme-images" }), credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_PROTOCOL_UNSUPPORTED");
    await runtime.shutdown();
  });
});

describe("改图和生成走同一条路", () => {
  /** 一份**会改图**的 adapter。内置那条不会——见下面那一条。 */
  const editable: ImageAdapter = {
    ...OPENAI_IMAGES,
    protocol: "editable-images",
    buildBody({ request, from, mask }) {
      return {
        bytes: new TextEncoder().encode(
          JSON.stringify({
            model: request.model,
            prompt: request.prompt ?? "",
            image: from.map((one) => Buffer.from(one.bytes).toString("base64")),
            ...(mask === undefined ? {} : { mask: Buffer.from(mask.bytes).toString("base64") }),
          }),
        ),
      };
    },
  };

  it("**输入图的字节真的经接缝流到了 adapter**", async () => {
    /*
     * 这一条测的是**接缝**，不是内置那条线：`from` 收资源引用，这一层
     * 把它读出来递给 adapter。用内置那份来测的话，测的是它自己的格式
     * 对不对自己——那种测试永远绿。
     */
    let sent = "";
    const spy: ImageAdapter = {
      ...editable,
      protocol: "spy-images",
      buildBody(one) {
        const body = editable.buildBody(one);
        sent = new TextDecoder().decode(body.bytes);
        return body;
      },
    };
    const kit = await ready(answer([{ b64_json: b64(PNG) }]), [spy]);
    const staged = kit.runtime.resources.stage({
      mediaKind: "binary",
      byteLength: PNG.byteLength,
      label: "in",
    });
    staged.write(PNG);
    await kit.runtime.images.generate({
      ...shot({ protocol: "spy-images", prompt: "make it night" }),
      from: [staged.publish().ref],
      credentialRef: kit.cred.ref,
    });
    expect(sent).toContain(b64(PNG));
    expect(sent).toContain("make it night");
    await kit.runtime.shutdown();
  });

  it("空项不占用张数，超额的行也不解码", async () => {
    const kit = await ready(answer([{}, { b64_json: b64(PNG), revised_prompt: "chosen" }, { b64_json: "-" }]), undefined, { maxImages: 1 });
    try {
      const receipt = await kit.runtime.images.generate({ ...shot(), credentialRef: kit.cred.ref });
      expect(receipt.images).toHaveLength(1);
      expect(receipt.revisedPrompt).toBe("chosen");
    } finally { await kit.runtime.shutdown(); }
  });

  it("改图的 WebP 资源保留文件扩展名、类型和内容", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true }, script: answer([{ b64_json: b64(PNG) }]) }, probe);
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new Uint8Array([1]) } });
      const bytes = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
      const staged = runtime.resources.stage({ mediaKind: "binary", byteLength: bytes.length, label: "webp" });
      staged.write(bytes);
      await runtime.images.generate({ ...shot(), from: [staged.publish().ref], credentialRef: cred.ref });
      const form = await new Response(probe.bodyBytes, { headers: { "content-type": probe.extraHeaders!["content-type"]! } }).formData();
      const file = form.get("image[]") as File;
      expect(file.name).toBe("image.webp");
      expect(file.type).toBe("image/webp");
      expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes);
    } finally { await runtime.shutdown(); }
  });

  it("**内置那条线改图发的是真 multipart，不是把字节塞进 JSON**", async () => {
    /*
     * 官方的改图端点收的就是 multipart/form-data。第一版我把字节按
     * base64 塞进 JSON 发出去了——那是一个**打真服务必然被拒**的请求，
     * 而调用方要到第一次真改图时才发现。
     *
     * 更深一层：Host 那侧原来把 `content-type` **无条件盖成 JSON**，
     * adapter 在 `extraHeaders` 里写什么都被静默丢掉。所以这一条同时
     * 核两件事——请求体是 multipart，而且**那个类型真的写到线上了**。
     */
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true }, script: answer([{ b64_json: b64(PNG) }]) }, probe);
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const staged = runtime.resources.stage({
      mediaKind: "binary",
      byteLength: PNG.byteLength,
      label: "in",
    });
    staged.write(PNG);
    await runtime.images.generate({
      ...shot({ prompt: "make it night" }),
      from: [staged.publish().ref],
      credentialRef: cred.ref,
    });

    const type = probe.extraHeaders?.["content-type"] ?? "";
    expect(type).toContain("multipart/form-data");
    expect(type).toContain("boundary=");
    // 请求体真的按那个分隔串分段，而且图片字节在里面。
    const boundary = type.slice(type.indexOf("boundary=") + "boundary=".length);
    expect(probe.bodyText ?? "").toContain(`--${boundary}`);
    expect(probe.bodyText ?? "").toContain('name="image[]"');
    expect(probe.bodyText ?? "").toContain("make it night");
    // **不是 JSON。** 拼成 JSON 的那一版这里会是一个能 parse 的对象。
    expect(() => JSON.parse(probe.bodyText ?? "")).toThrow();
    await runtime.shutdown();
  });

  it("**拼出来的 multipart 被一个独立的解析器读得动**", async () => {
    /*
     * 上一条核的是「类型头出去了」，这一条核的是**请求体本身合法**。
     *
     * 这两件事是分开的：一份 CRLF 少一个、结束分隔串写错的表单，类型头
     * 照样对，而对方解出来是空的或者半份——报错多半只说「参数不对」，
     * 不会指到分隔串上。
     *
     * 用的是 **Node 自带的 `Response.formData()`**，不是我自己写一个
     * 解析器：自己写的那个会和写入端犯同一个误解，两边一起错还一起绿。
     */
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      { network: { model: true }, script: answer([{ b64_json: b64(PNG) }]) },
      probe,
    );
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const staged = runtime.resources.stage({
      mediaKind: "binary",
      byteLength: PNG.byteLength,
      label: "in",
    });
    staged.write(PNG);
    const formInput = {
      ...shot({ prompt: "make it night", size: "1024x1024" }),
      n: 2, from: [staged.publish().ref], credentialRef: cred.ref,
    };
    const submitted = runtime.images.generate(formInput);
    formInput.prompt = "late edit";
    formInput.n = 0;
    formInput.from.length = 0;
    await submitted;

    const type = probe.extraHeaders?.["content-type"] ?? "";
    /*
     * 用 `bodyBytes` 不用 `bodyText`：后者是 UTF-8 解出来的，**二进制在
     * 那儿是失真的**——PNG 头一个字节 0x89 解不出来，会变成替换字符，
     * 连长度都对不上。第一版我用的就是它，这条用例当场把它揪了出来。
     */
    const form = await new Response(probe.bodyBytes, {
      headers: { "content-type": type },
    }).formData();

    // 每个字段都解得出来，值也对得上。
    expect(form.get("model")).toBe("gpt-image-1");
    expect(form.get("prompt")).toBe("make it night");
    expect(form.get("n")).toBe("2");
    expect(form.get("size")).toBe("1024x1024");

    // **那张图是按文件字段进去的，而且字节一个不差。**
    const file = form.get("image[]");
    expect(file).toBeInstanceOf(Blob);
    const back = new Uint8Array(await (file as Blob).arrayBuffer());
    expect([...back]).toEqual([...PNG]);
    await runtime.shutdown();
  });

  it("**分隔串不会撞上图片里的字节**", async () => {
    /*
     * 固定分隔串在文本表单上没事，在二进制图片上是个真的坑：撞上那一次
     * 请求体会从中间裂开，而对方的报错不会提到分隔串。
     *
     * 这里拿一份**正文里就写着默认分隔串**的输入图去逼它换一个。
     */
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true }, script: answer([{ b64_json: b64(PNG) }]) }, probe);
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const poisoned = new TextEncoder().encode("prologue-0-boundary lives inside this image");
    const staged = runtime.resources.stage({
      mediaKind: "binary",
      byteLength: poisoned.byteLength,
      label: "in",
    });
    staged.write(poisoned);
    await runtime.images.generate({
      ...shot({ prompt: "x" }),
      from: [staged.publish().ref],
      credentialRef: cred.ref,
    });
    const type = probe.extraHeaders?.["content-type"] ?? "";
    // **换了一个**——没换的话，那串在正文里出现两次，表单就裂了。
    expect(type).toContain("boundary=");
    expect(type).not.toContain("boundary=prologue-0-boundary");
    await runtime.shutdown();
  });

  it("**一份输入图超过单张上限（`config.model.images.maxImageBytes`）：整份失败，不给半份**", async () => {
    // 改图要把整份字节读进内存再 base64 一遍：输入图和收回来的图同一个单张上限，按配置走。
    const big = new Uint8Array(5 * 1024 * 1024);
    big.set(PNG, 0);
    const kit = await ready(answer([{ b64_json: b64(PNG) }]), [editable], { maxImageBytes: 4 * 1024 * 1024 });
    const staged = kit.runtime.resources.stage({
      mediaKind: "binary",
      byteLength: big.byteLength,
      label: "big",
    });
    staged.write(big);
    const before = kit.host.commandCount();
    const error = await failure(() =>
      kit.runtime.images.generate({
        ...shot({ protocol: "editable-images" }),
        from: [staged.publish().ref],
        credentialRef: kit.cred.ref,
      }),
    );
    expect(error.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(kit.host.commandCount()).toBe(before);
    await kit.runtime.shutdown();
  });
});

describe("用量账上这一笔不说谎", () => {
  it("**token 记的是「不知道」，不是 0**", async () => {
    /*
     * 按张计费的调用报 0 token，会让预算那本账把一次真花了钱的调用算成
     * 免费。`unknownCalls` 单独记着它，就是为这个。
     */
    const { runtime, cred } = await ready(answer([{ b64_json: b64(PNG) }]));
    const before = runtime.usage.unknownCalls;
    await runtime.images.generate({ ...shot(), credentialRef: cred.ref });
    expect(runtime.usage.unknownCalls).toBe(before + 1);
    expect(runtime.usage.spentTokens).toBe(0);
    await runtime.shutdown();
  });
});

describe("对方回的东西不成立时", () => {
  it("**一张都没有是失败，不是「零张图」**", async () => {
    const { runtime, cred } = await ready(answer([]));
    const error = await failure(() =>
      runtime.images.generate({ ...shot(), credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_RESPONSE_INVALID");
    await runtime.shutdown();
  });

  it("**不是 JSON 就失败**", async () => {
    const { runtime, cred } = await ready({ frames: ["<html>nope</html>"] });
    const error = await failure(() =>
      runtime.images.generate({ ...shot(), credentialRef: cred.ref }),
    );
    expect(error.code).toBe("MODEL_RESPONSE_INVALID");
    await runtime.shutdown();
  });
});

/**
 * **模型那条路走的是同一个 adapter。**
 *
 * 这一组和上面几组测的不是同一件事：上面测能力，这里测「模型点得到，
 * 而且点到的是同一份能力」。两条路分叉的话，App 看到的图和模型看到的
 * 会来自不同的 provider。
 */
describe("闭集里的那个按钮", () => {
  const call = (id: string, name: string, args: unknown) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });
  const say = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  async function bench(maxImages?: number) {
    const turns: { readonly frames: readonly string[] }[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns } });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      ...(maxImages !== undefined && { config: { model: { images: { maxImages } } } }),
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
      ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, turns, cred, grant };
  }

  async function runOnce(kit: Awaited<ReturnType<typeof bench>>, packLimit?: number): Promise<readonly string[]> {
    const { run } = await kit.runtime.startAgentRun({
      session: await kit.runtime.sessions.create(packLimit === undefined ? {} : {
        pack: { id: "image.test", config: { model: { images: { maxImages: packLimit } } } },
      }),
      rootRef: kit.grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: kit.cred.ref,
        messages: [{ role: "user", text: "draw me a harbour" }],
      },
      agent: { idempotencyKey: `img-${Math.random()}`, mode: "build" },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") {
          results.push(event.text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return results;
  }

  it.each([undefined, 2])("场景出图不串会话，应用张数优先 %s", async maxImages => {
    const kit = await bench(maxImages);
    try {
      const defaults = { protocol: "openai-images", endpoint: "https://api.openai.com/v1/images/generations",
        model: "custom-image", credentialRef: kit.cred.ref };
      kit.runtime.images.useDefaults(defaults);
      const response = { frames: [JSON.stringify({ data: Array.from({ length: 11 }, () => ({ b64_json: b64(PNG) })) })] };
      for (const count of [1, 3]) {
        kit.turns.push(call("t1", "generate-image", { prompt: "harbour" }), response, say("done"));
        const lines = (await runOnce(kit, count))[0]!.split("\n");
        expect(lines[0]).toEqual(String(maxImages ?? count) + " image(s) made.");
        expect(lines.filter(line => line.includes(": resource "))).toHaveLength(maxImages ?? count);
      }
      kit.turns.push(response);
      expect((await kit.runtime.images.generate({ ...defaults, prompt: "mountains" })).images).toHaveLength(maxImages ?? 11);
    } finally { await kit.runtime.shutdown(); }
  });

  it("**模型点得到，回的是引用不是字节**", async () => {
    const kit = await bench();
    kit.runtime.images.useDefaults({
      protocol: "openai-images",
      endpoint: "https://api.openai.com/v1/images/generations",
      model: "gpt-image-1",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(
      call("t1", "generate-image", { prompt: "a quiet harbour" }),
      // 这一帧是出图那次调用的响应——它和模型那几轮共用同一个脚本。
      { frames: [JSON.stringify({ data: [{ b64_json: b64(PNG) }] })] },
      say("done"),
    );
    const results = await runOnce(kit);
    expect(results[0]).toContain("resource ");
    expect(results[0]).toContain("1 image(s) made");
    // **那串 base64 一个字都不该进这一轮的消息。**
    expect(results.join("\n")).not.toContain(b64(PNG).slice(0, 24));
    await kit.runtime.shutdown();
  }, 30_000);

  it("**没设默认配置：照实报不可用，工具仍在闭集里**", async () => {
    const kit = await bench();
    const entry = kit.runtime.systemTools.find((one) => one.name === "generate-image");
    expect(entry).toMatchObject({ available: false, unavailableBecause: expect.stringContaining("image defaults") });
    kit.turns.push(call("t1", "generate-image", { prompt: "anything" }), say("done"));
    const results = await runOnce(kit);
    expect(results.join("\n")).toContain("AGENT_TOOL_NOT_ALLOWED");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**尺寸形状不对当场失败**——不原样递下去让对方忽略它", async () => {
    const kit = await bench();
    kit.runtime.images.useDefaults({
      protocol: "openai-images",
      endpoint: "https://api.openai.com/v1/images/generations",
      model: "gpt-image-1",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(call("t1", "generate-image", { prompt: "x", size: "big" }), say("done"));
    const results = await runOnce(kit);
    expect(results.join("\n")).toContain("1024x1024");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("收图宽容一点，不为写法差异赔掉整次", () => {
  it("**base64 带换行和空白**照样解得出", () => {
    const folded = b64(PNG).replace(/(.{16})/g, "$1\n  ");
    const outcome = OPENAI_IMAGES.readOutcome(JSON.stringify({ data: [{ b64_json: folded }] }));
    expect(outcome.images).toHaveLength(1);
    expect("bytes" in outcome.images[0]! && outcome.images[0].bytes).toEqual(PNG);
  });

  it("**一行既没字节也没地址就跳过**，别的照收；一张都没有才失败", () => {
    const outcome = OPENAI_IMAGES.readOutcome(JSON.stringify({ data: [{ nothing: true }, { b64_json: b64(PNG) }] }));
    expect(outcome.images).toHaveLength(1);
    expect(() => OPENAI_IMAGES.readOutcome(JSON.stringify({ data: [{ nothing: true }] })))
      .toThrow(expect.objectContaining({ code: "MODEL_RESPONSE_INVALID" }));
  });

  it.each(["IMAGE/PNG; charset=binary", "image/x-png", "binary/octet-stream"])(
    "**对方声明的类型只是写法不同（`%s`）不拒**：先归一再和字节对",
    async (mediaType) => {
      const lenient: ImageAdapter = {
        ...OPENAI_IMAGES,
        protocol: "lenient-images",
        readOutcome: () => ({ images: [{ bytes: PNG, mediaType }], revisedPrompt: undefined, spend: { amount: undefined, currency: undefined, tokens: undefined } }),
      };
      const kit = await ready(answer([{ b64_json: b64(PNG) }]), [lenient]);
      const made = await kit.runtime.images.generate({ ...shot({ protocol: "lenient-images" }), credentialRef: kit.cred.ref });
      expect(made.images).toHaveLength(1);
      await kit.runtime.shutdown();
    },
  );
});
