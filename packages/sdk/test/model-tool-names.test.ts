import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ADAPTERS,
  isPrologueError,
  prepareWire,
  type ModelEvent,
  type ProtocolAdapter,
  type ToolSpec,
  type WireMessage,
} from "../src/index.js";

const WIRE_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const TEXT = new TextDecoder();

const openai = BUILT_IN_ADAPTERS.find((one) => one.protocol === "openai-compatible") as ProtocolAdapter;
const anthropic = BUILT_IN_ADAPTERS.find(
  (one) => one.protocol === "anthropic-compatible",
) as ProtocolAdapter;

function spec(name: string, description = name): ToolSpec {
  return { name, description, parameters: { type: "object", properties: {} } };
}

function mappingOf(adapter: ProtocolAdapter, names: readonly string[]): Map<string, string> {
  const mapped = adapter.mapToolNames?.(names);
  expect(mapped).toBeDefined();
  return new Map(mapped);
}

function bodyOf(
  adapter: ProtocolAdapter,
  input: {
    readonly tools?: readonly ToolSpec[];
    readonly listedTools?: readonly string[];
    readonly transcript?: readonly WireMessage[];
  },
  events: ModelEvent[] = [],
) {
  const wire = prepareWire(
    adapter,
    {
      model: "m",
      messages: [{ role: "user", text: "hi" }],
      params: {},
      ...input,
    },
    (event) => {
      events.push(event);
    },
  );
  return {
    wire,
    events,
    parsed: JSON.parse(TEXT.decode(wire.body)) as {
      tools?: readonly {
        name?: string;
        description?: string;
        function?: { name?: string; description?: string };
      }[];
      messages?: readonly {
        role?: string;
        tool_calls?: readonly { function?: { name?: string } }[];
        content?: unknown;
      }[];
    },
  };
}

function advertised(parsed: {
  tools?: readonly {
    name?: string;
    description?: string;
    function?: { name?: string; description?: string };
  }[];
}): { name: string; description: string }[] {
  return (parsed.tools ?? []).map((tool) => {
    if (typeof tool.function?.name === "string") {
      return { name: tool.function.name, description: tool.function.description ?? "" };
    }
    return { name: tool.name ?? "", description: tool.description ?? "" };
  });
}

function openaiCall(name: string, args = "{}", id = "c1"): string {
  return `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":${JSON.stringify(
    name,
  )},"arguments":${JSON.stringify(args)}}}]}}]}\n`;
}

function anthropicCall(name: string, input: Record<string, unknown> = {}, id = "c1"): string {
  return `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":${JSON.stringify(
    name,
  )},"input":${JSON.stringify(input)}}}\n`;
}

function passthroughAdapter(seen: { names?: string[] }): ProtocolAdapter {
  return {
    protocol: "openai-compatible",
    authScheme: "bearer",
    supports: ["temperature"],
    supportsPromptCache: false,
    extraHeaders: () => ({}),
    buildBody: (input) => {
      seen.names = (input.tools ?? []).map((tool) => tool.name);
      return new TextEncoder().encode(JSON.stringify({ model: input.model, tools: seen.names }));
    },
    createParser: (emit) => ({
      push: () => undefined,
      finish: () => emit({ type: "completed", stopReason: "end" }),
      fail: (error) => emit({ type: "failed", error }),
    }),
  };
}

describe("内置线上名", () => {
  it("两个内置适配器都显式提供 mapToolNames", () => {
    expect(openai.mapToolNames).toEqual(expect.any(Function));
    expect(anthropic.mapToolNames).toEqual(expect.any(Function));
  });

  it("原本合法的名字保持，非法名变成 [A-Za-z0-9_-]{1,64}", () => {
    const names = ["read", "mcp:wire/wait", "ok_name-1"];
    for (const adapter of [openai, anthropic]) {
      const mapped = mappingOf(adapter, names);
      expect(mapped.get("read")).toBe("read");
      expect(mapped.get("ok_name-1")).toBe("ok_name-1");
      const wire = mapped.get("mcp:wire/wait");
      expect(wire).toEqual(expect.any(String));
      expect(wire).not.toBe("mcp:wire/wait");
      expect(wire).toMatch(WIRE_NAME);
    }
  });

  it("同一集合不同顺序得到同一份映射", () => {
    const names = ["mcp:b/wait", "read", "mcp:a/wait", "mcp_a_wait"];
    const left = mappingOf(openai, names);
    const right = mappingOf(openai, [...names].reverse());
    expect(Object.fromEntries(left)).toEqual(Object.fromEntries(right));
  });

  it("预留合法名，标点差、多服务器、长名都不串线", () => {
    const longA = `wait_${"a".repeat(80)}`;
    const longB = `wait_${"a".repeat(80)}b`;
    const names = [
      "mcp_wire_wait",
      "mcp:wire/wait",
      "mcp:wire_wait",
      "mcp:one/wait",
      "mcp:two/wait",
      longA,
      longB,
    ];
    const mapped = mappingOf(openai, names);
    expect(mapped.get("mcp_wire_wait")).toBe("mcp_wire_wait");
    const wires = [...mapped.values()];
    expect(new Set(wires).size).toBe(wires.length);
    for (const wire of wires) {
      expect(wire).toMatch(WIRE_NAME);
    }
    expect(mapped.get("mcp:one/wait")).not.toBe(mapped.get("mcp:two/wait"));
    expect(mapped.get(longA)).not.toBe(mapped.get(longB));
    expect(mapped.get("mcp:wire/wait")).not.toBe("mcp_wire_wait");
    expect(mapped.get("mcp:wire/wait")).not.toBe(mapped.get("mcp:wire_wait"));
  });
});

describe("prepareWire 只翻译线上名", () => {
  it("不改调用方对象，声明和历史都换成线上名", () => {
    const tools = Object.freeze([spec("mcp:wire/wait", "mcp wait on wire"), spec("read")]);
    const call = Object.freeze({ id: "c1", name: "mcp:old/echo", input: Object.freeze({}) });
    const transcript = Object.freeze([
      Object.freeze({
        kind: "assistant-tools" as const,
        text: "",
        calls: Object.freeze([call]),
      }),
      Object.freeze({ kind: "tool-result" as const, callId: "c1", name: "mcp:old/echo", text: "ok" }),
    ]);
    const { parsed } = bodyOf(openai, { tools, transcript });
    expect(tools[0]?.name).toBe("mcp:wire/wait");
    expect(call.name).toBe("mcp:old/echo");
    const names = advertised(parsed).map((one) => one.name);
    expect(names.every((name) => WIRE_NAME.test(name))).toBe(true);
    expect(names).toContain("read");
    expect(names).not.toContain("mcp:wire/wait");
    const historyName = parsed.messages
      ?.flatMap((message) => message.tool_calls ?? [])
      .map((one) => one.function?.name)
      .find((name) => typeof name === "string");
    expect(historyName).toMatch(WIRE_NAME);
    expect(historyName).not.toBe("mcp:old/echo");
  });

  it("同 protocol 字符串的自定义适配器不会被套进内置格式", () => {
    const seen: { names?: string[] } = {};
    const { parsed } = bodyOf(passthroughAdapter(seen), {
      tools: [spec("mcp:wire/wait", "mcp wait on wire")],
    });
    expect(seen.names).toEqual(["mcp:wire/wait"]);
    expect(parsed.tools).toEqual(["mcp:wire/wait"]);
  });
});

describe("parser 拼完再还原", () => {
  it("openai 线用实际声明的线上名回到规范名，流片段先不发 tool-call", () => {
    const events: ModelEvent[] = [];
    const { wire, parsed } = bodyOf(
      openai,
      { tools: [spec("mcp:wire/wait", "mcp wait on wire"), spec("read")] },
      events,
    );
    const name = advertised(parsed).find((one) => one.description.includes("mcp wait on wire"))?.name;
    expect(name).toMatch(WIRE_NAME);
    wire.parser.push(
      `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":${JSON.stringify(
        name?.slice(0, 3),
      )}}}]}}]}\n`,
    );
    expect(events.filter((one) => one.type === "tool-call")).toEqual([]);
    wire.parser.push(openaiCall(name ?? "", '{"text":"go"}'));
    expect(events.filter((one) => one.type === "tool-call")).toEqual([]);
    wire.parser.finish("completed");
    const calls = events.filter((one) => one.type === "tool-call");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      type: "tool-call",
      call: { id: "c1", name: "mcp:wire/wait", input: { text: "go" } },
    });
    expect(events.some((one) => one.type === "completed")).toBe(true);
  });

  it("anthropic 线同样按声明的线上名还原", () => {
    const events: ModelEvent[] = [];
    const { wire, parsed } = bodyOf(
      anthropic,
      { tools: [spec("mcp:wire/wait", "mcp wait on wire")] },
      events,
    );
    const name = advertised(parsed)[0]?.name;
    expect(name).toMatch(WIRE_NAME);
    wire.parser.push(anthropicCall(name ?? "", { text: "go" }));
    expect(events.filter((one) => one.type === "tool-call")).toEqual([]);
    wire.parser.finish("completed");
    expect(events.filter((one) => one.type === "tool-call")).toMatchObject([
      { call: { name: "mcp:wire/wait", input: { text: "go" } } },
    ]);
  });

  it("只列了名字的延后工具不上线，但模型照名字调用照收：原名、线上名都认；别的名字照旧整批拒", () => {
    const tools = [spec("read")];
    const listedTools = ["mcp:wire/wait", "calendar-list-events"];
    const sent = advertised(bodyOf(openai, { tools, listedTools }).parsed).map((one) => one.name);
    expect(sent).toEqual(["read"]);
    for (const name of ["mcp:wire/wait", "calendar-list-events"]) {
      const events: ModelEvent[] = [];
      const { wire } = bodyOf(openai, { tools, listedTools }, events);
      wire.parser.push(openaiCall(name, '{"x":1}'));
      wire.parser.finish("completed");
      expect(events.filter((event) => event.type === "tool-call"), name).toMatchObject([{ call: { name } }]);
      expect(events.some((event) => event.type === "failed"), name).toBe(false);
    }
    const wireName = mappingOf(openai, ["read", ...listedTools]).get("mcp:wire/wait");
    expect(wireName).toMatch(WIRE_NAME);
    const viaWire: ModelEvent[] = [];
    const listed = bodyOf(openai, { tools, listedTools }, viaWire);
    listed.wire.parser.push(openaiCall(wireName ?? "", '{"x":1}'));
    listed.wire.parser.finish("completed");
    expect(viaWire.filter((event) => event.type === "tool-call")).toMatchObject([{ call: { name: "mcp:wire/wait" } }]);
    const stranger: ModelEvent[] = [];
    const other = bodyOf(openai, { tools, listedTools }, stranger);
    other.wire.parser.push(openaiCall("not_listed_tool", '{"x":1}'));
    other.wire.parser.finish("completed");
    expect(stranger.filter((event) => event.type === "failed")).toMatchObject([{ error: { code: "MODEL_TOOL_NOT_DECLARED" } }]);
  });

  it("未知、仅历史、原内部非法名都只失败一次，不发 tool-call 也不发 completed", () => {
    const tools = [spec("mcp:wire/wait", "mcp wait on wire"), spec("read")];
    const transcript: WireMessage[] = [
      {
        kind: "assistant-tools",
        text: "",
        calls: [{ id: "old", name: "mcp:old/echo", input: {} }],
      },
      { kind: "tool-result", callId: "old", name: "mcp:old/echo", text: "done" },
    ];
    const cases = [
      { label: "unknown", name: "not_advertised_tool" },
      { label: "canonical", name: "mcp:wire/wait" },
    ];
    for (const one of cases) {
      const events: ModelEvent[] = [];
      const { wire } = bodyOf(openai, { tools, transcript }, events);
      wire.parser.push(openaiCall(one.name, '{"x":1}'));
      wire.parser.finish("completed");
      expect(events.filter((event) => event.type === "tool-call"), one.label).toEqual([]);
      expect(events.some((event) => event.type === "completed"), one.label).toBe(false);
      const failed = events.filter((event) => event.type === "failed");
      expect(failed).toHaveLength(1);
      if (failed[0]?.type === "failed") {
        expect(isPrologueError(failed[0].error)).toBe(true);
        expect(failed[0].error.code).toBe("MODEL_TOOL_NOT_DECLARED");
        expect(JSON.stringify(failed[0].error)).not.toContain("mcp:wire/wait");
        expect(JSON.stringify(failed[0].error)).not.toContain("not_advertised_tool");
        expect(JSON.stringify(failed[0].error)).not.toContain('"x":1');
      }
    }
    const historyEvents: ModelEvent[] = [];
    const { wire, parsed } = bodyOf(openai, { tools, transcript }, historyEvents);
    const declared = new Set(advertised(parsed).map((one) => one.name));
    const historyName = parsed.messages
      ?.flatMap((message) => message.tool_calls ?? [])
      .map((one) => one.function?.name)
      .find((name): name is string => typeof name === "string" && !declared.has(name));
    expect(historyName).toMatch(WIRE_NAME);
    wire.parser.push(openaiCall(historyName ?? ""));
    wire.parser.finish("completed");
    expect(historyEvents.filter((event) => event.type === "tool-call")).toEqual([]);
    expect(historyEvents.some((event) => event.type === "completed")).toBe(false);
    const historyFailed = historyEvents.filter((event) => event.type === "failed");
    expect(historyFailed).toHaveLength(1);
    if (historyFailed[0]?.type === "failed") {
      expect(isPrologueError(historyFailed[0].error)).toBe(true);
      expect(historyFailed[0].error.code).toBe("MODEL_TOOL_NOT_DECLARED");
      expect(JSON.stringify(historyFailed[0].error)).not.toContain("mcp:old/echo");
    }
  });

  it("anthropic 原生块保留线上名；未知名仍拒绝，不绕过规范化", () => {
    const events: ModelEvent[] = [];
    const { wire, parsed } = bodyOf(
      anthropic,
      { tools: [spec("mcp:wire/wait", "mcp wait on wire")] },
      events,
    );
    const wireName = advertised(parsed)[0]?.name ?? "";
    expect(wireName).toMatch(WIRE_NAME);
    wire.parser.push(
      `data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n`,
    );
    wire.parser.push(
      `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"plan"}}\n`,
    );
    wire.parser.push(
      `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG"}}\n`,
    );
    wire.parser.push(`data: {"type":"content_block_stop","index":0}\n`);
    wire.parser.push(
      `data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"c1","name":${JSON.stringify(
        wireName,
      )},"input":{}}}\n`,
    );
    wire.parser.push(
      `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":${JSON.stringify(
        JSON.stringify({ text: "go" }),
      )}}}\n`,
    );
    wire.parser.push(`data: {"type":"content_block_stop","index":1}\n`);
    wire.parser.push(`data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n`);
    wire.parser.push(`data: {"type":"message_stop"}\n`);
    wire.parser.finish("completed");
    expect(events.filter((one) => one.type === "tool-call")).toMatchObject([
      { call: { name: "mcp:wire/wait", input: { text: "go" } } },
    ]);
    expect(wire.parser.nativeContent?.()).toEqual([
      { type: "thinking", thinking: "plan", signature: "SIG" },
      { type: "tool_use", id: "c1", name: wireName, input: { text: "go" } },
    ]);

    const native = wire.parser.nativeContent?.();
    expect(native).toBeDefined();
    if (native === undefined) {
      throw new Error("native content was missing");
    }
    const replayed = bodyOf(anthropic, {
      tools: [spec("mcp:wire/wait", "mcp wait on wire")],
      transcript: [
        {
          kind: "assistant-tools",
          text: "",
          calls: [{ id: "c1", name: "mcp:wire/wait", input: { text: "go" } }],
          native,
        },
        { kind: "tool-result", callId: "c1", name: "mcp:wire/wait", text: "ok" },
      ],
    });
    const assistant = replayed.parsed.messages?.find((message) => message.role === "assistant");
    expect(assistant?.content).toEqual([
      { type: "thinking", thinking: "plan", signature: "SIG" },
      { type: "tool_use", id: "c1", name: wireName, input: { text: "go" } },
    ]);

    const mismatch = bodyOf(anthropic, {
      tools: [spec("mcp:wire/wait", "mcp wait on wire")],
      transcript: [
        {
          kind: "assistant-tools",
          text: "portable",
          calls: [{ id: "c1", name: "mcp:wire/wait", input: { text: "go" } }],
          native: [{ type: "thinking", thinking: "plan", signature: "SIG" }],
        },
        { kind: "tool-result", callId: "c1", name: "mcp:wire/wait", text: "ok" },
      ],
    });
    expect(mismatch.parsed.messages?.find((message) => message.role === "assistant")?.content).toEqual([
      { type: "text", text: "portable" },
      { type: "tool_use", id: "c1", name: wireName, input: { text: "go" } },
    ]);

    const rejected: ModelEvent[] = [];
    const unknown = bodyOf(anthropic, { tools: [spec("mcp:wire/wait", "mcp wait on wire")] }, rejected);
    unknown.wire.parser.push(anthropicCall("not_advertised_tool", { text: "go" }));
    unknown.wire.parser.finish("completed");
    expect(rejected.filter((event) => event.type === "tool-call")).toEqual([]);
    expect(rejected.some((event) => event.type === "completed")).toBe(false);
    expect(rejected.filter((event) => event.type === "failed")).toHaveLength(1);
  });
});
