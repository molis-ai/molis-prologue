import { describe, expect, it } from "vitest";
import {
  createRuntime,
  OPENAI_SPEECH,
  type PrologueError,
  type Runtime,
  type SpeechAdapter,
  type TranscribeInput,
  type TranscriptAdapter,
  type UsageReceipt,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostFrame,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/**
 * 一段**真的二进制**。第二个字节 0xFB 在 UTF-8 里解不出来——这正是这一
 * 组要证明的事：拿文本那条路收它会把它读坏。
 */
const MP3 = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x11, 0x22, 0x33, 0x44, 0x80, 0xc3]);
/** 一段真的 WAV 头。认类型是按字节来的，所以不能拿假的糊弄。 */
const WAV = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
]);

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

async function ready(
  frames: readonly MemoryHostFrame[],
  options: {
    readonly speechAdapters?: readonly SpeechAdapter[];
    readonly transcriptAdapters?: readonly TranscriptAdapter[];
    readonly probe?: MemoryHostPrepareProbe;
  } = {},
) {
  const host = createMemoryHost(
    { network: { model: true }, script: { frames } },
    options.probe ?? {},
  );
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    ...(options.speechAdapters === undefined ? {} : { speechAdapters: options.speechAdapters }),
    ...(options.transcriptAdapters === undefined
      ? {}
      : { transcriptAdapters: options.transcriptAdapters }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { runtime, host, cred };
}

const say = (over: Record<string, unknown> = {}) => ({
  protocol: "openai-speech",
  endpoint: "https://api.openai.com/v1/audio/speech",
  model: "gpt-4o-mini-tts",
  text: "the tide turns before sunrise",
  ...over,
});

const hear = (
  over: Pick<TranscribeInput, "audio"> & Partial<Omit<TranscribeInput, "audio" | "credentialRef">>,
): Omit<TranscribeInput, "credentialRef"> => ({
  protocol: "openai-transcriptions",
  endpoint: "https://api.openai.com/v1/audio/transcriptions",
  model: "whisper-1",
  ...over,
});

/** 往库里放一段，拿到引用。**不说它是什么类型**——类型该由字节说了算。 */
function publish(runtime: Runtime, bytes: Uint8Array, label: string) {
  const staged = runtime.resources.stage({
    mediaKind: "binary",
    byteLength: bytes.byteLength,
    label,
  });
  staged.write(bytes);
  return staged.publish().ref;
}

/**
 * **App 不起 Agent 也要念得出、听得懂。**
 *
 * 和出图同一个理由：只做成一个给模型点的工具的话，App 想合一段语音，
 * 得先假装派一个 Agent 出来。
 */
describe("说话", () => {
  it("**音频字节一个不差地回来了**", async () => {
    /*
     * 这一条是整条二进制出网路径存在的理由。以前这条门只交文本：
     * 0xFB 这个字节 UTF-8 解不出来，会变成替换字符——而一份解码过的
     * 音频不是一份坏掉的音频，它是一份别的东西。
     */
    const { runtime, cred } = await ready([MP3]);
    const made = await runtime.speech.speak({ ...say(), credentialRef: cred.ref });
    const chunk = await runtime.resources.readChunk(made.audio, 0);
    expect([...chunk.bytes]).toEqual([...MP3]);
    expect(made.byteLength).toBe(MP3.byteLength);
    await runtime.shutdown();
  });

  it("**回执里没有字节**", async () => {
    // 一段音频几百 KB，塞进回执就等于把上下文烧掉。
    const { runtime, cred } = await ready([MP3]);
    const made = await runtime.speech.speak({ ...say(), credentialRef: cred.ref });
    expect(JSON.stringify(made)).not.toContain("255");
    expect(made.audio.kind).toBe("resource");
    await runtime.shutdown();
  });

  it("类型**认不出就留空，不猜一个**", async () => {
    // 猜错了下游会拿一份标着 mp3 的 wav 去播，而它只在播放那一刻才坏。
    const { runtime, cred } = await ready([Uint8Array.from([0x01, 0x02, 0x03, 0x04])]);
    const made = await runtime.speech.speak({ ...say(), credentialRef: cred.ref });
    expect(made.mediaType).toBeUndefined();
    await runtime.shutdown();
  });

  it("认得出的就说得出", async () => {
    const { runtime, cred } = await ready([WAV]);
    const made = await runtime.speech.speak({ ...say(), credentialRef: cred.ref });
    expect(made.mediaType).toBe("audio/wav");
    await runtime.shutdown();
  });

  it("**一段零长度的音频是失败，不是「这次没什么可念的」**", async () => {
    // 当成成功的话，调用方会把它存下来、发出去，然后在播放那一刻才发现。
    const { runtime, cred } = await ready([Uint8Array.from([])]);
    expect(
      (await failure(() => runtime.speech.speak({ ...say(), credentialRef: cred.ref }))).code,
    ).toBe("MODEL_RESPONSE_INVALID");
    await runtime.shutdown();
  });

  it("**对方回了一份错误 JSON：当场失败，不当成音频存下来**", async () => {
    /*
     * 钥匙过期、模型名写错、超配额都走这条路。不拦的话那份「音频」里
     * 写的是错误信息，而它会一路存进资源库。
     */
    const { runtime, cred } = await ready([
      new TextEncoder().encode('{"error":{"message":"invalid api key"}}'),
    ]);
    const failed = await failure(() =>
      runtime.speech.speak({ ...say(), credentialRef: cred.ref }),
    );
    expect(failed.code).toBe("MODEL_RESPONSE_INVALID");
    // 只交闭集归类，对方原话不进消息。
    expect(failed.providerReason).toBe("auth-invalid");
    expect(failed.message).not.toContain("invalid api key");
    await runtime.shutdown();
  });

  it("**响应头说是音频就是音频**；头说是 JSON 才按错误看", () => {
    const errorJson = new TextEncoder().encode('{"error":{"message":"invalid api key"}}');
    // 头说音频：哪怕字节解得出一个带 error 的对象，也照音频收。
    expect(OPENAI_SPEECH.readOutcome({ bytes: errorJson, contentType: "audio/mpeg" }).mediaType).toBe("audio/mpeg");
    expect(() => OPENAI_SPEECH.readOutcome({ bytes: errorJson, contentType: "application/json; charset=utf-8" }))
      .toThrow(expect.objectContaining({ code: "MODEL_RESPONSE_INVALID", providerReason: "auth-invalid" }));
    // 头说 JSON 但不带 error：也不是音频。
    expect(() => OPENAI_SPEECH.readOutcome({ bytes: new TextEncoder().encode('{"ok":1}'), contentType: "application/json" }))
      .toThrow(expect.objectContaining({ code: "MODEL_RESPONSE_INVALID" }));
  });

  it("没有响应头时**真解一遍**：解不出 JSON 的 `{` 开头字节照常当音频", async () => {
    const odd = Uint8Array.from([0x7b, 0x00, 0xff, 0x10, 0x20]);
    const { runtime, cred } = await ready([odd]);
    const made = await runtime.speech.speak({ ...say(), credentialRef: cred.ref });
    expect(made.byteLength).toBe(odd.byteLength);
    await runtime.shutdown();
  });

  it("`signal` 取消：不落资源、不记成成功", async () => {
    const { runtime, cred } = await ready([MP3]);
    const stop = new AbortController();
    stop.abort();
    await expect(runtime.speech.speak({ ...say(), credentialRef: cred.ref, signal: stop.signal })).rejects.toBeDefined();
    await runtime.shutdown();
  });
});

describe("出网之前就该拦下的几样", () => {
  it("**空文本：出网次数为零**", async () => {
    // 几家会回一段零长度的音频而不是报错，而那在调用方那边看起来就是
    // 「合成成功了」。
    const { runtime, host, cred } = await ready([MP3]);
    const before = host.commandCount();
    expect(
      (
        await failure(() =>
          runtime.speech.speak({ ...say({ text: "  " }), credentialRef: cred.ref }),
        )
      ).code,
    ).toBe("MODEL_REQUEST_INVALID");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });

  it("**念多长不在这边卡**：长文本照常发出，上限归对方", async () => {
    const { runtime, cred } = await ready([MP3]);
    const made = await runtime.speech.speak({ ...say({ text: "x".repeat(10_000) }), credentialRef: cred.ref });
    expect(made.byteLength).toBe(MP3.byteLength);
    await runtime.shutdown();
  });

  it("**零或者负的语速：拦**", async () => {
    // 几家会把它当成 1 照常合成——于是调用方以为自己调慢了，听到的是原速。
    const { runtime, cred } = await ready([MP3]);
    expect(
      (
        await failure(() =>
          runtime.speech.speak({ ...say({ speed: 0 }), credentialRef: cred.ref }),
        )
      ).code,
    ).toBe("MODEL_REQUEST_INVALID");
    await runtime.shutdown();
  });

  it("**没登记的协议：明确不可用，不悄悄换一条线**", async () => {
    const { runtime, host, cred } = await ready([MP3]);
    const before = host.commandCount();
    expect(
      (
        await failure(() =>
          runtime.speech.speak({ ...say({ protocol: "elevenlabs" }), credentialRef: cred.ref }),
        )
      ).code,
    ).toBe("MODEL_PROTOCOL_UNSUPPORTED");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });
});

describe("听写", () => {
  const spoken = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ text: "the tide turns before sunrise", ...over });

  it("**一段从来没落过盘的录音也听得懂**", async () => {
    // 收的是资源引用不是路径：刚录完的一段、刚下载的一份附件本来就没有
    // 路径，而路径那一读还绕开了授权根和忽略规则。
    const { runtime, cred } = await ready([spoken()]);
    const heard = await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
      credentialRef: cred.ref,
    });
    expect(heard.text).toContain("tide turns");
    await runtime.shutdown();
  });

  it("转出来的文字**接得回那段声音**", async () => {
    const { runtime, cred } = await ready([spoken()]);
    const audio = publish(runtime, MP3, "note.mp3");
    const heard = await runtime.speech.transcribe({
      ...hear({ audio }),
      credentialRef: cred.ref,
    });
    const walk = await runtime.resources.lineageOf(heard.ref);
    expect(walk.rootedInOriginal).toBe(true);
    expect(walk.chain.length).toBeGreaterThan(1);
    // `output` 不是 `preview`：它是一份新东西，不是那段音频的缩略版。
    expect(walk.chain[0]?.kind).toBe("output");
    await runtime.shutdown();
  });

  it("**没有文本是失败，不是「这段里没人说话」**", async () => {
    // 回空串的话，调用方会一本正经地说这段录音是静音的。
    const { runtime, cred } = await ready([JSON.stringify({ duration: 3 })]);
    expect(
      (
        await failure(() =>
          runtime.speech.transcribe({
            ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
            credentialRef: cred.ref,
          }),
        )
      ).code,
    ).toBe("MODEL_RESPONSE_INVALID");
    await runtime.shutdown();
  });

  it("对方说不出语言就是 `undefined`，**不猜一个**", async () => {
    const { runtime, cred } = await ready([spoken()]);
    const heard = await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
      credentialRef: cred.ref,
    });
    expect(heard.language).toBeUndefined();
    expect(heard.durationSeconds).toBeUndefined();
    await runtime.shutdown();
  });

  it("分段带得回来", async () => {
    const { runtime, cred } = await ready([
      spoken({ segments: [{ start: 0, end: 1.5, text: "the tide" }], language: "en", duration: 2 }),
    ]);
    const heard = await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
      credentialRef: cred.ref,
    });
    expect(heard.segments).toEqual([{ startSeconds: 0, endSeconds: 1.5, text: "the tide" }]);
    expect(heard.language).toBe("en");
    expect(heard.durationSeconds).toBe(2);
    await runtime.shutdown();
  });

  it("**有一段没有时间：文本照留，整份不给分段**（不留半截分段冒充全部）", async () => {
    const { runtime, cred } = await ready([
      spoken({ segments: [{ start: 0, end: 1, text: "a" }, { text: "b" }] }),
    ]);
    const heard = await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
      credentialRef: cred.ref,
    });
    expect(heard.text).toContain("tide turns");
    expect(heard.segments).toEqual([]);
    await runtime.shutdown();
  });

  it("**静音的空串照收**；`json` 档发 `response_format: json`", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready([JSON.stringify({ text: "" })], { probe });
    const heard = await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3"), model: "gpt-4o-transcribe", responseFormat: "json" }),
      credentialRef: cred.ref,
    });
    expect(heard.text).toBe("");
    expect(heard.segments).toEqual([]);
    expect(probe.bodyText).toMatch(/name="response_format"\r\n\r\njson\r\n/);
    await runtime.shutdown();
  });

  describe("这一次用了多少，交给叫它的人", () => {
    const usage = { type: "tokens", input_tokens: 120, output_tokens: 8, total_tokens: 128 };
    const hearing = async (frame: string, over: Partial<Pick<TranscribeInput, "onUsage" | "signal">>, options: Parameters<typeof ready>[1] = {}) => {
      const { runtime, cred } = await ready([frame], options);
      const result = await runtime.speech.transcribe({ ...hear({ audio: publish(runtime, MP3, "note.mp3"), ...over }), credentialRef: cred.ref })
        .then(heard => heard.text, (error: PrologueError) => error.code);
      const recorded = runtime.usageEntries().map(entry => entry.receipt);
      await runtime.shutdown();
      return { result, recorded };
    };

    it("和账上记的是同一份，每次一份", async () => {
      const told: UsageReceipt[] = [];
      const { result, recorded } = await hearing(spoken({ usage }), { onUsage: receipt => told.push(receipt) });
      expect(result).toContain("tide turns");
      expect(told).toEqual(recorded);
      expect(told.map(receipt => [receipt.input, receipt.output])).toEqual([[{ source: "reported", tokens: 120 }, { source: "reported", tokens: 8 }]]);
    });

    it("**付了钱却没听出来也说**；对方没报数就是 `unknown`，不是零", async () => {
      const told: UsageReceipt[] = [];
      expect((await hearing(JSON.stringify({ usage }), { onUsage: receipt => told.push(receipt) })).result).toBe("MODEL_RESPONSE_INVALID");
      expect((await hearing(spoken(), { onUsage: receipt => told.push(receipt) })).result).toContain("tide turns");
      expect(told.map(receipt => receipt.input)).toEqual([{ source: "reported", tokens: 120 }, { source: "unknown", tokens: undefined }]);
    });

    it("没发出去就不说", async () => {
      const told: UsageReceipt[] = [];
      expect((await hearing(spoken({ usage }), { onUsage: receipt => told.push(receipt), signal: AbortSignal.abort() })).recorded).toEqual([]);
      expect(told).toEqual([]);
    });

    it("听的人自己出错，文字照样交回：当场抛的和过后才拒绝的都一样", async () => {
      const unhandled: unknown[] = [];
      const note = (reason: unknown) => { unhandled.push(reason); };
      process.on("unhandledRejection", note);
      try {
        for (const onUsage of [() => { throw new Error("listener"); }, async () => { throw new Error("listener"); }]) {
          const { result, recorded } = await hearing(spoken({ usage }), { onUsage });
          expect(result).toContain("tide turns");
          expect(recorded).toHaveLength(1);
        }
        await new Promise(resolve => setImmediate(resolve));
        expect(unhandled).toEqual([]);
      } finally { process.off("unhandledRejection", note); }
    });

    it("念也一样", async () => {
      const told: UsageReceipt[] = [];
      const { runtime, cred } = await ready([MP3]);
      await runtime.speech.speak({ ...say(), credentialRef: cred.ref, onUsage: receipt => told.push(receipt) });
      expect(told).toEqual(runtime.usageEntries().map(entry => entry.receipt));
      expect(told).toHaveLength(1);
      await runtime.shutdown();
    });
  });

  it("**引用不在库里就明确说不在**，不是听出一段空的", async () => {
    const { runtime, host, cred } = await ready([spoken()]);
    const ref = publish(runtime, MP3, "note.mp3");
    const before = host.commandCount();
    const gone = { ...ref, id: `${ref.id}-not-a-real-one` } as typeof ref;
    const failed = await failure(() =>
      runtime.speech.transcribe({ ...hear({ audio: gone }), credentialRef: cred.ref }),
    );
    expect(failed.code).toBe("RESOURCE_NOT_PUBLISHED");
    // 说的是**这一次听写没发生**，不是一句笼统的「读不出来」——后者
    // 听起来像那段音频坏了，而实际上是引用指错了。
    expect(failed.message).toContain("nothing was transcribed");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });

  it("**发的是 multipart，音频字节原样在里面**", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready([spoken()], { probe });
    await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3"), language: "en", hint: "tide" }),
      credentialRef: cred.ref,
    });
    expect(probe.extraHeaders?.["content-type"] ?? "").toContain("multipart/form-data");
    /*
     * **看字节，不看文本。** `bodyText` 对二进制是失真的：0xFB 解出来是
     * 替换字符，而替换字符占的字节数和原来那个也不一样。
     */
    const sent = probe.bodyBytes ?? new Uint8Array();
    expect(indexOfBytes(sent, MP3)).toBeGreaterThan(-1);
    const asLatin = Buffer.from(sent).toString("latin1");
    expect(asLatin).toContain('name="file"');
    expect(asLatin).toContain("verbose_json");
    expect(asLatin).toContain("en");
    expect(asLatin).toContain("tide");
    await runtime.shutdown();
  });

  it("文件名**跟着认出来的类型走**", async () => {
    /*
     * OpenAI 按扩展名认格式：一段叫 `audio.bin` 的 wav 会被直接拒。而
     * 类型是这一层按字节嗅出来的，不是登记的时候说的（上面那几段都是
     * 按 `binary` 登记进来的）。
     */
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready([spoken()], { probe });
    await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, WAV, "note") }),
      credentialRef: cred.ref,
    });
    expect(Buffer.from(probe.bodyBytes ?? new Uint8Array()).toString("latin1")).toContain(
      'filename="audio.wav"',
    );
    await runtime.shutdown();
  });

  it("**太大的一段：出网次数为零**", async () => {
    // 发出去再被拒已经花了一次往返，而那一次往返是要把整段音频推上去的。
    const small: TranscriptAdapter = {
      ...(await import("../src/index.js")).OPENAI_TRANSCRIPTIONS,
      protocol: "tiny",
      maxAudioBytes: 4,
    };
    const { runtime, host, cred } = await ready([spoken()], { transcriptAdapters: [small] });
    const before = host.commandCount();
    expect(
      (
        await failure(() =>
          runtime.speech.transcribe({
            ...hear({ protocol: "tiny", audio: publish(runtime, MP3, "note.mp3") }),
            credentialRef: cred.ref,
          }),
        )
      ).code,
    ).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });
});

describe("不收 maxResponseBytes 的 Host 上也念得出", () => {
  /** 像 Tauri Host 那样：给了 `maxResponseBytes` 就拒。 */
  async function strictHost(frames: readonly MemoryHostFrame[], config?: Record<string, unknown>) {
    const base = createMemoryHost({ network: { model: true }, script: { frames } });
    let sawBound = false;
    const host: typeof base = Object.assign(Object.create(Object.getPrototypeOf(base)) as typeof base, base, {
      prepareModelNetwork: (input: Parameters<typeof base.prepareModelNetwork>[0]) => {
        if (input.maxResponseBytes !== undefined) {
          sawBound = true;
          return Promise.reject(Object.assign(new Error("no"), { name: "PrologueError", code: "HOST_CAPABILITY_MISSING", safeMessage: "no" }));
        }
        return base.prepareModelNetwork(input);
      },
    });
    const runtime: Runtime = await createRuntime({ app: APP, host, network: { model: true }, ...(config === undefined ? {} : { config }) });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    return { runtime, cred, sawBound: () => sawBound };
  }

  it("合成照常完成，Host 没收到 maxResponseBytes", async () => {
    const kit = await strictHost([MP3]);
    const made = await kit.runtime.speech.speak({ ...say(), credentialRef: kit.cred.ref });
    expect(made.byteLength).toBe(MP3.byteLength);
    expect(kit.sawBound()).toBe(false);
    await kit.runtime.shutdown();
  });

  it("超过资源库单份上限的音频在 JS 这边截住：明确失败、不落资源", async () => {
    const kit = await strictHost([MP3], { resource: { publish: { maxBytes: 4 } } });
    const failed = await failure(() => kit.runtime.speech.speak({ ...say(), credentialRef: kit.cred.ref }));
    expect(failed.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(kit.runtime.resources.publishedBytes).toBe(0);
    await kit.runtime.shutdown();
  });

  it("对方回了、解不出音频也记一笔账", async () => {
    const kit = await strictHost([Uint8Array.from([])]);
    const before = kit.runtime.usageEntries().length;
    expect((await failure(() => kit.runtime.speech.speak({ ...say(), credentialRef: kit.cred.ref }))).code).toBe("MODEL_RESPONSE_INVALID");
    expect(kit.runtime.usageEntries().length).toBe(before + 1);
    await kit.runtime.shutdown();
  });
});

describe("两张表各自独立", () => {
  it("**只接了听写的构建，说话仍是明确不可用**", async () => {
    /*
     * 合成和听写常常不是同一家：AssemblyAI 只听写，几家 TTS 只说话。
     * 做成一份 adapter 的话，只干一样的那家得给另一半写两个「调了就抛」
     * 的方法——而那种方法在类型上看起来是有的。
     */
    const { runtime, cred } = await ready([JSON.stringify({ text: "heard it" })]);
    // 听写那条通的。
    await runtime.speech.transcribe({
      ...hear({ audio: publish(runtime, MP3, "note.mp3") }),
      credentialRef: cred.ref,
    });
    // 说话那条换个没登记的名字就不通——两张表分开查的。
    expect(
      (
        await failure(() =>
          runtime.speech.speak({ ...say({ protocol: "whisper-1" }), credentialRef: cred.ref }),
        )
      ).code,
    ).toBe("MODEL_PROTOCOL_UNSUPPORTED");
    await runtime.shutdown();
  });

  it("两份实现抢同一个协议名**在装配时就失败**", async () => {
    const twin: SpeechAdapter = { ...OPENAI_SPEECH };
    const host = createMemoryHost({ network: { model: true }, script: { frames: [MP3] } });
    await expect(
      createRuntime({ app: APP, host, network: { model: true }, speechAdapters: [twin, twin] }),
    ).rejects.toMatchObject({ code: "MODEL_PROTOCOL_UNSUPPORTED" });
  });
});

/** 在一堆字节里找另一堆。**没有现成的**，而这件事只在这个文件里要。 */
function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let at = 0; at + needle.length <= haystack.length; at += 1) {
    for (let step = 0; step < needle.length; step += 1) {
      if (haystack[at + step] !== needle[step]) {
        continue outer;
      }
    }
    return at;
  }
  return -1;
}

/**
 * **模型那条路走的是同一份 adapter。**
 *
 * 上面几组测能力，这一组测「模型点得到，而且点到的是同一份能力」。两条
 * 路分叉的话，App 合出来的音和模型合出来的会来自不同的 provider。
 */
describe("闭集里的那两个按钮", () => {
  const call = (id: string, name: string, args: unknown) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });
  const done = {
    frames: [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n',
      'data: {"type":"message_stop"}\n',
    ],
  };

  async function bench() {
    const turns: { readonly frames: readonly MemoryHostFrame[] }[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns } });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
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

  async function runOnce(kit: Awaited<ReturnType<typeof bench>>): Promise<readonly string[]> {
    const { run } = await kit.runtime.startAgentRun({
      session: await kit.runtime.sessions.create(),
      rootRef: kit.grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: kit.cred.ref,
        messages: [{ role: "user", text: "read this out" }],
      },
      agent: { idempotencyKey: `speech-${Math.random()}`, mode: "build" },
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

  it("**模型点得到说话，回的是引用不是字节**", async () => {
    const kit = await bench();
    kit.runtime.speech.useSpeechDefaults({
      protocol: "openai-speech",
      endpoint: "https://api.openai.com/v1/audio/speech",
      model: "gpt-4o-mini-tts",
      credentialRef: kit.cred.ref,
    });
    // 这一帧是合成那次调用的响应——它和模型那几轮共用同一个脚本。
    kit.turns.push(call("t1", "speak", { text: "the tide turns" }), { frames: [MP3] }, done);
    const results = await runOnce(kit);
    expect(results[0]).toContain("audio ");
    expect(results[0]).toContain("audio/mpeg");
    // **那一串字节一个都不该进这一轮的消息。**
    expect(results.join("\n")).not.toContain("255");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**模型点得到听写**", async () => {
    const kit = await bench();
    kit.runtime.speech.useTranscriptDefaults({
      protocol: "openai-transcriptions",
      endpoint: "https://api.openai.com/v1/audio/transcriptions",
      model: "whisper-1",
      credentialRef: kit.cred.ref,
    });
    const audio = publish(kit.runtime, MP3, "note.mp3");
    kit.turns.push(
      call("t1", "transcribe", { audio: audio.id }),
      { frames: [JSON.stringify({ text: "the tide turns before sunrise" })] },
      done,
    );
    const results = await runOnce(kit);
    expect(results[0]).toContain("tide turns before sunrise");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**两个各自判各自的默认**：设了听写不等于说话也接好了", async () => {
    const kit = await bench();
    expect(kit.runtime.systemTools.map((one) => one.name)).toContain("speak");
    expect(kit.runtime.systemTools.map((one) => one.name)).toContain("transcribe");
    kit.runtime.speech.useTranscriptDefaults({
      protocol: "openai-transcriptions",
      endpoint: "https://api.openai.com/v1/audio/transcriptions",
      model: "whisper-1",
      credentialRef: kit.cred.ref,
    });
    expect(kit.runtime.systemTools.find((one) => one.name === "transcribe")).toMatchObject({ available: true });
    expect(kit.runtime.systemTools.find((one) => one.name === "speak")).toMatchObject({
      available: false,
      unavailableBecause: expect.stringContaining("speech defaults"),
    });
    kit.turns.push(call("t1", "speak", { text: "anything" }), done);
    const results = await runOnce(kit);
    expect(results.join("\n")).toContain("AGENT_TOOL_NOT_ALLOWED");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("出网口上的 HTTP 拒绝", () => {
  it("非 2xx 读一小截正文归进闭集 providerReason，对方原话不进消息", async () => {
    const { createModelResponses } = await import("../src/model/core/index.js");
    const host = {
      prepareModelNetwork: async () => ({ id: "h1" }),
      cancelModelNetwork: async () => undefined,
      executeModelNetwork: async (input: {
        onResponse?: (info: { status: number; contentType?: string }) => void;
        onBytes?: (chunk: Uint8Array) => void;
      }) => {
        input.onResponse?.({ status: 401, contentType: "application/json" });
        input.onBytes?.(new TextEncoder().encode('{"error":{"code":"invalid_api_key","message":"Incorrect API key sk-abc"}}'));
        return "completed" as const;
      },
    };
    const responses = createModelResponses(host as never);
    const failed = await responses
      .request({ channel: "model", endpoint: "https://api.openai.com/v1/audio/transcriptions", authScheme: "bearer", body: new Uint8Array(), timeoutMs: 1000 })
      .then(() => undefined, (error: unknown) => error as PrologueError);
    expect(failed).toMatchObject({ code: "MODEL_HTTP_ERROR", status: 401, providerReason: "auth-invalid" });
    expect(failed?.message).not.toContain("sk-abc");
    await responses.close();
  });
});
