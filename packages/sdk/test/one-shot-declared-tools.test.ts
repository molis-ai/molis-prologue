import { sessionCommands } from "../src/session/core/index.js";
import { describe, expect, it } from "vitest";
import {
  collectRun,
  createRuntime,
  type JsonSchema,
  type ModelParams,
  type PrologueError,
  type StartRunInput,
  type ToolSpec,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const ANSWER: JsonSchema = {
  type: "object",
  required: ["title", "score"],
  properties: { title: { type: "string", minLength: 1 }, score: { type: "integer" } },
};
const SUBMIT: ToolSpec = { name: "submit_answer", description: "Submit the answer.", parameters: ANSWER };

const anthropicFrames = (args: Record<string, unknown>, name = SUBMIT.name) => [
  'data: {"type":"message_start","message":{"id":"msg_1","model":"reported-a"}}\n',
  `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"${name}","input":{}}}\n`,
  `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":${JSON.stringify(JSON.stringify(args))}}}\n`,
  'data: {"type":"content_block_stop","index":0}\n',
  'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n',
  'data: {"type":"message_stop"}\n',
];
const openaiFrames = (args: Record<string, unknown>, name = SUBMIT.name) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"${name}","arguments":${JSON.stringify(JSON.stringify(args))}}}]},"finish_reason":null}]}\n`,
  'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n',
  "data: [DONE]\n",
];
const textFrames = {
  "anthropic-compatible": [
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"plain"}}\n',
    'data: {"type":"content_block_stop","index":0}\n',
    'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n',
    'data: {"type":"message_stop"}\n',
  ],
  "openai-compatible": [
    'data: {"choices":[{"index":0,"delta":{"content":"plain"},"finish_reason":null}]}\n',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n',
    "data: [DONE]\n",
  ],
} as const;

type Protocol = "anthropic-compatible" | "openai-compatible";
const PROTOCOLS: readonly Protocol[] = ["anthropic-compatible", "openai-compatible"];
const toolFrames = (protocol: Protocol, args: Record<string, unknown>, name?: string) =>
  protocol === "anthropic-compatible" ? anthropicFrames(args, name) : openaiFrames(args, name);

async function oneShot(protocol: Protocol, frames: readonly string[], extra: { tools?: readonly ToolSpec[]; params?: ModelParams }) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { frames } }, probe);
  const runtime = await createRuntime({ app: APP, host, network: { model: true } });
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("secret-value") } })).ref;
  const session = await runtime.sessions.create({ ephemeral: true });
  const start: StartRunInput = {
    protocol,
    endpoint: "https://model.example/v1",
    model: "m",
    credentialRef,
    messages: [{ role: "user", text: "Rate this." }],
    ...extra,
  };
  try {
    const run = await session.startRun(start);
    const result = await collectRun(run, { signal: AbortSignal.timeout(10_000), maxTextChars: 1000, maxEvents: 100 });
    return { result, body: JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>, probe };
  } finally {
    await runtime.shutdown();
  }
}

describe("单次调用带声明的工具", () => {
  for (const protocol of PROTOCOLS) {
    it(`${protocol}：强制工具发出去，参数原样作为结构化调用收回，不执行`, async () => {
      const { result, body } = await oneShot(protocol, toolFrames(protocol, { title: "ok", score: 3 }), {
        tools: [SUBMIT],
        params: { toolChoice: "required" },
      });
      expect(result.state).toBe("completed");
      expect(result.terminal).toMatchObject({ type: "completed", stopReason: "tool-use" });
      expect(result.toolCalls).toEqual([{ id: expect.any(String), name: "submit_answer", input: { title: "ok", score: 3 } }]);
      // 参数不重编码成正文。
      expect(result.text).toBe("");
      const tools = body.tools as Record<string, unknown>[];
      expect(tools).toHaveLength(1);
      if (protocol === "anthropic-compatible") {
        expect(tools[0]).toMatchObject({ name: "submit_answer", input_schema: { required: ["title", "score"] } });
        expect(body.tool_choice).toEqual({ type: "any" });
      } else {
        expect(tools[0]).toMatchObject({ type: "function", function: { name: "submit_answer", parameters: { required: ["title", "score"] } } });
        expect(body.tool_choice).toBe("required");
      }
    });

    it(`${protocol}：参数对不上声明就以 TOOL_ARGUMENTS_INVALID 失败，调用照样交回`, async () => {
      const { result } = await oneShot(protocol, toolFrames(protocol, { title: "", score: 1.5 }), {
        tools: [SUBMIT],
        params: { toolChoice: "required" },
      });
      expect(result.state).toBe("failed");
      const error = (result.terminal as { error: PrologueError }).error;
      expect(error.code).toBe("TOOL_ARGUMENTS_INVALID");
      expect(error.message).toContain("$.title");
      expect(error.message).toContain("$.score");
      expect(result.toolCalls).toEqual([{ id: expect.any(String), name: "submit_answer", input: { title: "", score: 1.5 } }]);
    });

    it(`${protocol}：调了没声明的工具是 TOOL_UNKNOWN`, async () => {
      const { result } = await oneShot(protocol, toolFrames(protocol, { title: "ok", score: 1 }, "other_tool"), {
        tools: [SUBMIT],
        params: { toolChoice: "required" },
      });
      expect(result.state).toBe("failed");
      expect((result.terminal as { error: PrologueError }).error.code).toBe("TOOL_UNKNOWN");
      expect(result.toolCalls.map((call) => call.name)).toEqual(["other_tool"]);
    });

    it(`${protocol}：声明必交答案时只有散文原样保留，同时报告缺失`, async () => {
      const { result } = await oneShot(protocol, textFrames[protocol], {
        tools: [SUBMIT], params: { toolChoice: "required" },
      });
      expect(result.text).toBe("plain");
      expect(result.state).toBe("failed");
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MODEL_STRUCTURED_INVALID" } });
      expect(result.toolCalls).toHaveLength(0);
    });

    it(`${protocol}：停在输出上限、还没交答案，报截断而不是答错，散文照留`, async () => {
      const frames = textFrames[protocol].map((frame) => frame.replace('"end_turn"', '"max_tokens"').replace('"finish_reason":"stop"', '"finish_reason":"length"'));
      const { result } = await oneShot(protocol, frames, { tools: [SUBMIT], params: { toolChoice: "required" } });
      expect(result.text).toBe("plain");
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } });
      expect(result.toolCalls).toHaveLength(0);
    });

    it(`${protocol}：本地核对的结构停在输出上限，同样报截断`, async () => {
      const cut = textFrames[protocol].map((frame) => frame.replace('"text":"plain"', '"text":"{\\"title\\":\\"ok\\"}"')
        .replace('"content":"plain"', '"content":"{\\"title\\":\\"ok\\"}"').replace('"end_turn"', '"max_tokens"').replace('"finish_reason":"stop"', '"finish_reason":"length"'));
      const { result } = await oneShot(protocol, cut, { params: { structured: { mode: "local", schema: ANSWER } } });
      expect(result.text).toBe('{"title":"ok"}');
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } });
    });

    it(`${protocol}：不带工具的单次调用照旧`, async () => {
      const { result, body } = await oneShot(protocol, textFrames[protocol], {});
      expect(result.state).toBe("completed");
      expect(result.text).toBe("plain");
      expect(result.toolCalls).toEqual([]);
      expect(body.tools).toBeUndefined();
      expect(body.tool_choice).toBeUndefined();
    });
  }

  it("工具声明坏了在发出前失败，出网零次", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true } }, probe);
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    try {
      const session = await runtime.sessions.create({ ephemeral: true });
      const start = (tools: readonly ToolSpec[]): StartRunInput => ({
        protocol: "openai-compatible", endpoint: "https://model.example/v1", model: "m",
        messages: [{ role: "user", text: "hi" }], tools,
      });
      await expect(session.startRun({ ...start([]), params: { toolChoice: "required" } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      await expect(session.startRun(start([SUBMIT, SUBMIT]))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      await expect(session.startRun(start([{ ...SUBMIT, parameters: [] as unknown as ToolSpec["parameters"] }])))
        .rejects.toMatchObject({ code: "MODEL_STRUCTURED_UNSUPPORTED" });
      // 带驱动器的不是单次调用：工具不能被静默丢掉。
      await expect(sessionCommands(session).startRun(start([SUBMIT]), async () => undefined)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(probe.prepareCount ?? 0).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });
});
