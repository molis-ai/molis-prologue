import { describe, expect, it } from "vitest";
import { BUILT_IN_ADAPTERS, createRuntime, prepareWire } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { ModelEvent, ModelProtocol, ProtocolAdapter, Run } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function waitForTerminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

/** 用脚本化的帧驱动一次真实解析，收下全部事件。 */
async function stream(protocol: ModelProtocol, frames: readonly string[]) {
  const host = createMemoryHost({ script: { frames: [...frames] } });
  const runtime = await createRuntime({ app: APP, host, network: { model: true } });
  const snapshot = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new Uint8Array([9]) },
  });
  const session = await runtime.sessions.create();
  const run = await session.startRun({
    protocol,
    endpoint:
      protocol === "anthropic-compatible"
        ? "https://api.anthropic.com/v1/messages"
        : "https://api.openai.com/v1/chat/completions",
    model: "m",
    credentialRef: snapshot.ref,
    messages: [{ role: "user", text: "hi" }],
  });
  const seen: ModelEvent[] = [];
  run.subscribe((event) => seen.push(event));
  const terminal = await waitForTerminal(run);
  await runtime.shutdown();
  return { seen, terminal };
}

describe("两条协议的流事件形状一致", () => {
  it("推理和正文分开发——不把推理拼进 text-delta", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"let me think"}}\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    const reasoning = seen.filter((one) => one.type === "reasoning-delta");
    const text = seen.filter((one) => one.type === "text-delta");
    expect(reasoning).toHaveLength(1);
    expect(text).toHaveLength(1);
    // **推理不进正文。** 混在一起的话「说了什么」和「想了什么」就分不开了。
    expect(text.map((one) => (one as { text: string }).text).join("")).toBe("Hello");
  });

  it("openai 线的 reasoning_content 也走推理事件", async () => {
    const { seen } = await stream("openai-compatible", [
      'data: {"choices":[{"delta":{"reasoning_content":"thinking..."}}]}\n',
      'data: {"choices":[{"delta":{"content":"Hi"}}]}\n',
      'data: [DONE]\n',
    ]);
    expect(seen.filter((one) => one.type === "reasoning-delta")).toHaveLength(1);
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(1);
  });

  it("没有推理就是没有——不造一段假的", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(seen.filter((one) => one.type === "reasoning-delta")).toHaveLength(0);
  });

  it("认不出来的帧发 unknown，带有界元数据——不当成功也不默默扔掉", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"something_we_have_never_seen","payload":"x"}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    const unknown = seen.filter((one) => one.type === "unknown");
    expect(unknown).toHaveLength(1);
    expect((unknown[0] as { frame: string }).frame).toContain("something_we_have_never_seen");
    // 元数据有界——不把整条流搬进事件账。
    expect((unknown[0] as { frame: string }).frame.length).toBeLessThanOrEqual(512);
  });

  it("认识的控制帧不发 unknown——不然每一次调用都会刷一堆噪音", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"message_start"}\n',
      'data: {"type":"ping"}\n',
      'data: {"type":"content_block_start"}\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n',
      'data: {"type":"content_block_stop"}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(seen.filter((one) => one.type === "unknown")).toHaveLength(0);
  });

  it("终态带停止原因；对方没报就是 unknown，不默认成 end", async () => {
    const { terminal } = await stream("anthropic-compatible", [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(terminal.type).toBe("completed");
    expect((terminal as { stopReason?: string }).stopReason).toBe("max-tokens");

    const quiet = await stream("anthropic-compatible", [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect((quiet.terminal as { stopReason?: string }).stopReason).toBe("unknown");
  });

  it("**拒答是失败，不是完成**", async () => {
    const { terminal } = await stream("anthropic-compatible", [
      'data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(terminal.type).toBe("failed");
    expect((terminal as { error: { code: string } }).error.code).toBe("MODEL_REFUSED");
  });

  it("**内容过滤是失败，不是完成**（openai 线）", async () => {
    const { terminal } = await stream("openai-compatible", [
      'data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"content_filter"}]}\n',
      'data: [DONE]\n',
    ]);
    expect(terminal.type).toBe("failed");
    expect((terminal as { error: { code: string } }).error.code).toBe("MODEL_REFUSED");
  });

  /*
   * **正常流量上不许响 `unknown`。**
   *
   * 工具参数是分片来的，续帧只往已有那条上追加。我第一版用「工具表的
   * 大小变没变」来判认没认得——大小当然没变，于是**每一个续帧都被误报
   * 成 unknown**。`unknown` 一旦在正常流量上响，它就再也不能用来查
   * 「流里来过什么没读懂的东西」了。
   */
  it("工具参数续帧不发 unknown——它们是读懂了的", async () => {
    const { seen } = await stream("openai-compatible", [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"p"}}]}}]}\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ath\\":\\"a.ts\\"}"}}]}}]}\n',
      'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n',
      "data: [DONE]\n",
    ]);
    expect(seen.filter((one) => one.type === "unknown")).toHaveLength(0);
    const calls = seen.filter((one) => one.type === "tool-call");
    expect(calls).toHaveLength(1);
    // 分片真的拼起来了。
    expect((calls[0] as unknown as { call: { input: { path: string } } }).call.input.path).toBe("a.ts");
  });

  it("anthropic 线的工具参数续帧同理", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"t1","name":"read","input":{}}}\n',
      'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(seen.filter((one) => one.type === "unknown")).toHaveLength(0);
    expect(seen.filter((one) => one.type === "tool-call")).toHaveLength(1);
  });

  it("分帧 signature 不进 unknown，也不进 text-delta", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"let me think"}}\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-one"}}\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-two"}}\n',
      'data: {"type":"content_block_stop","index":0}\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n',
      'data: {"type":"message_stop"}\n',
    ]);
    expect(seen.filter((one) => one.type === "unknown")).toHaveLength(0);
    expect(
      seen.filter((one) => one.type === "text-delta").map((one) => (one as { text: string }).text).join(""),
    ).toBe("Hello");
    expect(
      seen
        .filter((one) => one.type === "reasoning-delta")
        .map((one) => (one as { text: string }).text)
        .join(""),
    ).toBe("let me think");
    expect(JSON.stringify(seen)).not.toContain("sig-one");
    expect(JSON.stringify(seen)).not.toContain("sig-two");
  });
});

describe("原生续接窄口", () => {
  const anthropic = BUILT_IN_ADAPTERS.find((one) => one.protocol === "anthropic-compatible") as ProtocolAdapter;
  const openai = BUILT_IN_ADAPTERS.find((one) => one.protocol === "openai-compatible") as ProtocolAdapter;

  function parserOf(adapter: ProtocolAdapter, events: ModelEvent[] = []) {
    return prepareWire(
      adapter,
      { model: "m", messages: [{ role: "user", text: "hi" }], params: {} },
      (event) => {
        events.push(event);
      },
    ).parser;
  }

  it("完整分帧块才返回原生数据；缺签名或取消则没有", () => {
    const complete = parserOf(anthropic);
    complete.push(
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n',
    );
    complete.push(
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"plan"}}\n',
    );
    complete.push(
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG"}}\n',
    );
    complete.push('data: {"type":"content_block_stop","index":0}\n');
    complete.push(
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n',
    );
    complete.push(
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hi"}}\n',
    );
    complete.push('data: {"type":"content_block_stop","index":1}\n');
    complete.push('data: {"type":"message_stop"}\n');
    complete.finish("completed");
    expect(complete.nativeContent?.()).toEqual([
      { type: "thinking", thinking: "plan", signature: "SIG" },
      { type: "text", text: "Hi" },
    ]);

    const missing = parserOf(anthropic);
    missing.push(
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n',
    );
    missing.push(
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"plan"}}\n',
    );
    missing.finish("completed");
    expect(missing.nativeContent?.()).toBeUndefined();

    const cancelled = parserOf(anthropic);
    cancelled.push(
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n',
    );
    cancelled.push(
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"plan"}}\n',
    );
    cancelled.push(
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG"}}\n',
    );
    cancelled.finish("cancelled");
    expect(cancelled.nativeContent?.()).toBeUndefined();
  });

  it("没有原生续接的兼容纯文本流不要求完整块", () => {
    const events: ModelEvent[] = [];
    const parser = parserOf(anthropic, events);
    parser.push('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n');
    parser.finish("completed");
    expect(events.filter((one) => one.type === "text-delta")).toHaveLength(1);
    expect(parser.nativeContent?.()).toBeUndefined();
    expect(parserOf(openai).nativeContent).toBeUndefined();
  });

  it("缺 content_block_stop、缺 message_stop、坏 JSON、错 index 都不能给出完整原生续接", () => {
    const think = "fixture-think";
    const sigOne = "fixture-signature-one";
    const sigTwo = "fixture-signature-two";
    const text = "fixture-text";
    const toolInput = { path: "a.ts" } as const;
    const completeFrames = [
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n',
      `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":${JSON.stringify(think)}}}\n`,
      `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":${JSON.stringify(sigOne)}}}\n`,
      `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":${JSON.stringify(sigTwo)}}}\n`,
      'data: {"type":"content_block_stop","index":0}\n',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n',
      `data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
      'data: {"type":"content_block_stop","index":1}\n',
      'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"t1","name":"read","input":{}}}\n',
      `data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":${JSON.stringify(JSON.stringify(toolInput))}}}\n`,
      'data: {"type":"content_block_stop","index":2}\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n',
      'data: {"type":"message_stop"}\n',
    ];

    const intactEvents: ModelEvent[] = [];
    const intact = parserOf(anthropic, intactEvents);
    for (const frame of completeFrames) {
      intact.push(frame);
    }
    intact.finish("completed");
    expect(intact.nativeContent?.()).toEqual([
      { type: "thinking", thinking: think, signature: `${sigOne}${sigTwo}` },
      { type: "text", text },
      { type: "tool_use", id: "t1", name: "read", input: toolInput },
    ]);

    const cases: readonly { readonly label: string; readonly frames: readonly string[] }[] = [
      {
        label: "no-block-stop",
        frames: completeFrames.filter((frame) => !frame.includes('"content_block_stop"')),
      },
      {
        label: "no-message-stop",
        frames: completeFrames.filter((frame) => !frame.includes('"message_stop"')),
      },
      {
        label: "bad-json",
        frames: completeFrames.flatMap((frame) =>
          frame.includes("signature_delta") && frame.includes(sigOne)
            ? ['data: {not-json\n', frame]
            : [frame],
        ),
      },
      {
        label: "signature-index-8",
        frames: completeFrames.map((frame) =>
          frame.includes("signature_delta") && frame.includes(sigOne)
            ? frame.replace('"index":0', '"index":8')
            : frame,
        ),
      },
    ];
    for (const one of cases) {
      const events: ModelEvent[] = [];
      const parser = parserOf(anthropic, events);
      for (const frame of one.frames) {
        parser.push(frame);
      }
      parser.finish("completed");
      expect(parser.nativeContent?.(), one.label).toBeUndefined();
      expect(
        events.filter((event) => event.type === "text-delta").map((event) => (event as { text: string }).text).join(""),
        one.label,
      ).toBe(text);
      expect(
        events.filter((event) => event.type === "tool-call"),
        one.label,
      ).toMatchObject([{ call: { id: "t1", name: "read", input: toolInput } }]);
    }
  });
});

/**
 * **一帧可以同时带好几样。**
 *
 * 这不是假想：MiniMax 的 OpenAI 兼容端点就把 `</think>` 那一截正文和
 * 第一个 `tool_calls` 放在同一帧里。解析器读完正文就 `return` 的话，
 * 那次工具请求被静默吞掉，而调用方看到的是「模型什么也没做就完成了」
 * ——一次完整的 Agent 回合凭空消失，而且没有任何地方报错。
 */
describe("一帧多样", () => {
  it("openai：同一帧里的正文和工具请求都要出来", async () => {
    const { seen } = await stream("openai-compatible", [
      'data: {"choices":[{"index":0,"delta":{"content":"here goes","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
      'data: {"choices":[{"finish_reason":"tool_calls","index":0,"delta":{}}]}\n',
      "data: [DONE]\n",
    ]);
    expect(
      seen.filter((e) => e.type === "text-delta").map((e) => (e as { text: string }).text).join(""),
    ).toBe("here goes");
    const calls = seen.filter(
      (e): e is Extract<ModelEvent, { type: "tool-call" }> => e.type === "tool-call",
    );
    expect(calls.map((one) => one.call.name)).toEqual(["read"]);
    // 而且这一帧是读懂了的——不该另外冒一条 `unknown` 出来。
    expect(seen.some((e) => e.type === "unknown")).toBe(false);
  });

  it("openai：同一帧里的正文和停止原因都要出来", async () => {
    const { seen } = await stream("openai-compatible", [
      'data: {"choices":[{"index":0,"delta":{"content":"blocked"},"finish_reason":"content_filter"}]}\n',
      "data: [DONE]\n",
    ]);
    // 内容过滤是失败，不是完成——正文先发出去不该把它盖掉。
    expect(seen.at(-1)?.type).toBe("failed");
  });

});

/**
 * 有些服务把推理**塞在正文里**，用 `<think>…</think>` 包着（MiniMax 的
 * OpenAI 兼容端点就是）。原样透传的话，「模型说了什么」和「模型想了
 * 什么」再也分不开——一段只想了没答的回合，看起来像答了一大段。
 */
describe("正文里的 `<think>`", () => {
  const textOf = (seen: readonly ModelEvent[], type: "text-delta" | "reasoning-delta") =>
    seen.filter((e) => e.type === type).map((e) => (e as { text: string }).text).join("");

  const say = (...chunks: readonly string[]) =>
    chunks.map(
      (chunk) => `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(chunk)}}}]}\n`,
    );

  it("开头那一段走推理，其余走正文", async () => {
    const { seen } = await stream("openai-compatible", [
      ...say("<think>weighing it up</think>", "the answer is 42"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "reasoning-delta")).toBe("weighing it up");
    expect(textOf(seen, "text-delta")).toBe("the answer is 42");
  });

  it("标签被切在两帧之间也认得", async () => {
    // 服务分帧是随意的：`<thi` + `nk>` 和 `</thi` + `nk>` 都会真的发生。
    const { seen } = await stream("openai-compatible", [
      ...say("<thi", "nk>", "half a thought", "</thi", "nk>", "done"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "reasoning-delta")).toBe("half a thought");
    expect(textOf(seen, "text-delta")).toBe("done");
  });

  it("只想没答时，正文是空的——不是「答了一大段」", async () => {
    const { seen } = await stream("openai-compatible", [
      ...say("<think>I will look around.</think>\n\n"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "reasoning-delta")).toBe("I will look around.");
    expect(textOf(seen, "text-delta")).toBe("\n\n");
  });

  it("没有 `<think>` 的照旧全是正文", async () => {
    const { seen } = await stream("openai-compatible", [...say("plain ", "answer"), "data: [DONE]\n"]);
    expect(textOf(seen, "text-delta")).toBe("plain answer");
    expect(textOf(seen, "reasoning-delta")).toBe("");
  });

  it("只认开头那一个——正文里提到 `<think>` 按字面算", async () => {
    // 一个在讲 HTML 的回答里出现这几个字是正常的，吞掉它才是错的。
    const { seen } = await stream("openai-compatible", [
      ...say("use ", "<think> in your markup"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "text-delta")).toBe("use <think> in your markup");
    expect(textOf(seen, "reasoning-delta")).toBe("");
  });

  it("推理没收尾就断了，攒着的那一截照样发出去", async () => {
    // 扣着不发等于把内容吃掉。少一截推理没人看得见，比少一截更糟。
    const { seen } = await stream("openai-compatible", [
      ...say("<think>cut off mid-"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "reasoning-delta")).toBe("cut off mid-");
  });

  it("开头就断在半个标签上，按正文发", async () => {
    const { seen } = await stream("openai-compatible", [...say("<thi"), "data: [DONE]\n"]);
    expect(textOf(seen, "text-delta")).toBe("<thi");
  });

  it("`<think>` 前的换行和空白跳过，照样拆出推理（哪怕空白单独一帧）", async () => {
    const { seen } = await stream("openai-compatible", [
      ...say("\n  ", "<think>pondering</think>", "the answer"),
      "data: [DONE]\n",
    ]);
    expect(textOf(seen, "reasoning-delta")).toBe("pondering");
    expect(textOf(seen, "text-delta")).toBe("the answer");
  });

  it("前导空白后面是正文：空白原样留在正文里", async () => {
    const { seen } = await stream("openai-compatible", [...say("\n", "hello"), "data: [DONE]\n"]);
    expect(textOf(seen, "text-delta")).toBe("\nhello");
    expect(textOf(seen, "reasoning-delta")).toBe("");
  });
});

describe("流里的错误帧", () => {
  it.each([
    ["anthropic-compatible", 'data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n'],
    ["openai-compatible", 'data: {"error":{"type":"rate_limit_error","code":"rate_limit_exceeded","message":"slow down"}}\n'],
  ] as const)("%s：忙 / 限流标 retryable，对方原话不进消息", async (protocol, frame) => {
    const { seen } = await stream(protocol, [frame]);
    const failed = seen.find((event): event is Extract<ModelEvent, { type: "failed" }> => event.type === "failed");
    expect(failed?.error).toMatchObject({ code: "MODEL_HTTP_ERROR", retryable: true });
    expect(failed?.error.message).not.toMatch(/Overloaded|slow down/);
  });

  it("别的错误类型不标 retryable", async () => {
    const { seen } = await stream("anthropic-compatible", [
      'data: {"type":"error","error":{"type":"invalid_request_error","message":"bad"}}\n',
    ]);
    const failed = seen.find((event): event is Extract<ModelEvent, { type: "failed" }> => event.type === "failed");
    expect(failed?.error.code).toBe("MODEL_HTTP_ERROR");
    expect(failed?.error.retryable).toBeUndefined();
  });
});
