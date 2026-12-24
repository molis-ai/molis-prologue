import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ADAPTERS,
  createRuntime,
  prepareWire,
  type ModelEvent,
  type ModelTarget,
  type Run,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const THINK_A = "first-think-fragment";
const THINK_B = "second-think-fragment";
const THINKING = `${THINK_A}${THINK_B}`;
const SIG_A = "sig-frag-AAA";
const SIG_B = "sig-frag-BBB";
const SIGNATURE = `${SIG_A}${SIG_B}`;
const ASSISTANT_TEXT = "I will read the file now.";
const REDACTED = "redacted-thinking-payload";
const FILE_BODY = "export const a = 1;\n";
const PRIMARY = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.anthropic.com/v1/messages",
  model: "primary-m",
};
const OTHER_ANTHROPIC: ModelTarget = {
  protocol: "anthropic-compatible",
  endpoint: "https://other.example/v1/messages",
  model: "other-m",
};

function sse(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n`;
}

function doneFrames(text: string): string[] {
  return [
    sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
    sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }),
    sse({ type: "content_block_stop", index: 0 }),
    sse({ type: "message_stop" }),
  ];
}

function nativeToolFrames(input: {
  readonly thinkingParts?: readonly string[];
  readonly signatureParts?: readonly string[];
  readonly text?: string;
  readonly redacted?: string;
  readonly tools: readonly {
    readonly id: string;
    readonly name: string;
    readonly args: Record<string, unknown>;
  }[];
  readonly malformedJson?: string;
  readonly omitSignature?: boolean;
  readonly unknownBlock?: boolean;
  readonly stopReason?: string;
}): string[] {
  const frames: string[] = [];
  let index = 0;
  if (input.redacted !== undefined) {
    frames.push(
      sse({
        type: "content_block_start",
        index,
        content_block: { type: "redacted_thinking", data: input.redacted },
      }),
    );
    frames.push(sse({ type: "content_block_stop", index }));
    index += 1;
  }
  if (input.unknownBlock === true) {
    frames.push(
      sse({
        type: "content_block_start",
        index,
        content_block: { type: "server_tool_use", id: "s1", name: "web_search" },
      }),
    );
    frames.push(sse({ type: "content_block_stop", index }));
    index += 1;
  }
  const thinkingParts = input.thinkingParts ?? [];
  if (thinkingParts.length > 0 || input.omitSignature === true) {
    frames.push(
      sse({
        type: "content_block_start",
        index,
        content_block: { type: "thinking", thinking: "", signature: "" },
      }),
    );
    for (const part of thinkingParts) {
      frames.push(
        sse({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: part } }),
      );
    }
    if (input.omitSignature !== true) {
      for (const part of input.signatureParts ?? []) {
        frames.push(
          sse({
            type: "content_block_delta",
            index,
            delta: { type: "signature_delta", signature: part },
          }),
        );
      }
    }
    frames.push(sse({ type: "content_block_stop", index }));
    index += 1;
  }
  if (input.text !== undefined) {
    frames.push(
      sse({ type: "content_block_start", index, content_block: { type: "text", text: "" } }),
    );
    frames.push(
      sse({ type: "content_block_delta", index, delta: { type: "text_delta", text: input.text } }),
    );
    frames.push(sse({ type: "content_block_stop", index }));
    index += 1;
  }
  for (const tool of input.tools) {
    frames.push(
      sse({
        type: "content_block_start",
        index,
        content_block: { type: "tool_use", id: tool.id, name: tool.name, input: {} },
      }),
    );
    frames.push(
      sse({
        type: "content_block_delta",
        index,
        delta: {
          type: "input_json_delta",
          partial_json: input.malformedJson ?? JSON.stringify(tool.args),
        },
      }),
    );
    frames.push(sse({ type: "content_block_stop", index }));
    index += 1;
  }
  frames.push(
    sse({
      type: "message_delta",
      delta: { stop_reason: input.stopReason ?? "tool_use" },
    }),
  );
  frames.push(sse({ type: "message_stop" }));
  return frames;
}

function assistantBlocks(body: string | undefined): Record<string, unknown>[] {
  if (body === undefined) {
    return [];
  }
  const parsed = JSON.parse(body) as { messages?: { role?: unknown; content?: unknown }[] };
  const out: Record<string, unknown>[] = [];
  for (const message of parsed.messages ?? []) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) {
      continue;
    }
    for (const block of message.content) {
      if (typeof block === "object" && block !== null) {
        out.push(block as Record<string, unknown>);
      }
    }
  }
  return out;
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

async function boot(input: {
  readonly maxContinuations?: number;
  readonly probe: MemoryHostPrepareProbe;
  readonly turns: readonly { frames: readonly string[] }[];
  readonly files?: Readonly<Record<string, string>>;
  readonly failOnExecute?: number;
  readonly fallback?: readonly ModelTarget[];
  readonly params?: { readonly thinking?: "adaptive" | "disabled" };
  readonly windowTokens?: number;
  readonly compactAboveTokens?: number;
  readonly compactor?: (older: readonly { readonly text: string }[]) => string;
  readonly hang?: boolean;
}) {
  let host = createMemoryHost(
    {
      script: {
        turns: input.turns.map((one) => ({ frames: [...one.frames] })),
        ...(input.hang === true ? { hang: true } : {}),
      },
      files: input.files ?? { "a.ts": FILE_BODY },
    },
    input.probe,
  );
  let reads = 0;
  const wanted = new Set(Object.keys(input.files ?? { "a.ts": FILE_BODY }));
  const readFile = host.readFile.bind(host);
  host = {
    ...host,
    async readFile(request) {
      const result = await readFile(request);
      const key = typeof request.path === "string" ? request.path.replace(/^\.\//, "") : "";
      if (wanted.has(key) || [...wanted].some((name) => key.endsWith(`/${name}`))) {
        reads += 1;
      }
      return result;
    },
  };
  if (input.failOnExecute !== undefined) {
    let executes = 0;
    const overflowed = new Set<string>();
    const execute = host.executeModelNetwork.bind(host);
    const inspect = host.inspectModelNetwork.bind(host);
    const failAt = input.failOnExecute;
    host = {
      ...host,
      async executeModelNetwork(request) {
        executes += 1;
        if (executes === failAt) {
          overflowed.add(request.handle.id);
          const error = new Error("503") as Error & { code: string };
          error.code = "MODEL_HTTP_ERROR";
          throw error;
        }
        return execute(request);
      },
      async inspectModelNetwork(handle) {
        if (overflowed.has(handle.id)) {
          return { status: "failed", dispatched: true, retryable: true, retryAfterMs: undefined };
        }
        return inspect(handle);
      },
    };
  }
  const olderTexts: string[][] = [];
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(input.maxContinuations !== undefined && { config: { agent: { reply: { maxContinuations: input.maxContinuations } } } }),
    randomSeed: 5,
    defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      ...PRIMARY,
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "Read a.ts then finish." }],
      ...(input.params === undefined ? {} : { params: input.params }),
      // 备选在另一个来源：开始时那把钥匙不会自己送过去（C-02），App 给每个备选点名它的钥匙。
      ...(input.fallback === undefined ? {} : { fallback: input.fallback.map((one) => ({ ...one, credentialRef: one.credentialRef ?? cred.ref })) }),
    },
    agent: { idempotencyKey: `native-${Math.random()}`.replace(".", "-"), mode: "plan", budget: { maxTurns: 12 } },
    ...(input.windowTokens === undefined && input.compactAboveTokens === undefined
      ? {}
      : {
          context: {
            ...(input.windowTokens === undefined ? {} : { windowTokens: input.windowTokens }),
            ...(input.compactAboveTokens === undefined
              ? {}
              : { compactAboveTokens: input.compactAboveTokens }),
          },
        }),
    ...(input.compactor === undefined
      ? {}
      : {
          compactor: async ({ older }: { older: readonly { readonly text: string }[] }) => {
            olderTexts.push(older.map((row) => row.text));
            return input.compactor?.(older) ?? "summary";
          },
        }),
  });
  return {
    runtime,
    session,
    run,
    seen,
    reads: () => reads,
    olderTexts,
    wait: () => waitTerminal(run, seen),
  };
}

describe("同 Run 原生响应续接", () => {
  it("分帧 thinking/signature 与原文顺序在下一请求完整保留，工具只执行一次", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const expectedTool = { id: "t1", name: "read", args: { path: "a.ts" } };
    const started = await boot({
      probe,
      params: { thinking: "adaptive" },
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A, THINK_B],
            signatureParts: [SIG_A, SIG_B],
            text: ASSISTANT_TEXT,
            redacted: REDACTED,
            tools: [expectedTool],
          }),
        },
        { frames: doneFrames("done") },
      ],
    });
    expect((await started.wait()).type).toBe("completed");
    expect(started.reads()).toBe(1);
    expect(started.seen.filter((one) => one.type === "tool-call")).toHaveLength(1);
    expect(started.seen.filter((one) => one.type === "reasoning-delta").map((one) => (one as { text: string }).text).join("")).toBe(
      THINKING,
    );
    expect(
      started.seen
        .filter((one) => one.type === "text-delta")
        .map((one) => (one as { text: string }).text)
        .join(""),
    ).toBe(`${ASSISTANT_TEXT}done`);
    expect(started.seen.some((one) => one.type === "unknown")).toBe(false);

    const second = probe.bodies?.[1];
    expect(second).toEqual(expect.any(String));
    const blocks = assistantBlocks(second);
    expect(blocks).toEqual([
      { type: "redacted_thinking", data: REDACTED },
      { type: "thinking", thinking: THINKING, signature: SIGNATURE },
      { type: "text", text: ASSISTANT_TEXT },
      { type: "tool_use", id: expectedTool.id, name: expectedTool.name, input: expectedTool.args },
    ]);
    const encoder = new TextEncoder();
    expect(encoder.encode(second ?? "").byteLength).toBeGreaterThanOrEqual(
      encoder.encode(THINKING).byteLength + encoder.encode(SIGNATURE).byteLength,
    );
    const conversation = await started.session.conversation();
    expect(JSON.stringify(conversation)).not.toContain(SIGNATURE);
    expect(JSON.stringify(conversation)).not.toContain(REDACTED);
    await started.runtime.shutdown();
  });

  it("并行工具保持原块顺序和真实结果", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({
      probe,
      files: { "a.ts": FILE_BODY, "b.ts": "export const b = 2;\n" },
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A],
            signatureParts: [SIG_A],
            text: ASSISTANT_TEXT,
            tools: [
              { id: "r1", name: "read", args: { path: "a.ts" } },
              { id: "r2", name: "read", args: { path: "b.ts" } },
            ],
          }),
        },
        { frames: doneFrames("done") },
      ],
    });
    expect((await started.wait()).type).toBe("completed");
    expect(started.reads()).toBe(2);
    const tools = assistantBlocks(probe.bodies?.[1]).filter((block) => block.type === "tool_use");
    expect(tools.map((block) => block.id)).toEqual(["r1", "r2"]);
    expect(tools.map((block) => (block.input as { path?: string }).path)).toEqual(["a.ts", "b.ts"]);
    expect(probe.bodies?.[1]).toContain("export const a = 1;");
    expect(probe.bodies?.[1]).toContain("export const b = 2;");
    await started.runtime.shutdown();
  });

  it("缺签名、未知块走便携事实，坏工具 JSON 不执行，均不重放原生块", async () => {
    const cases = [
      {
        label: "no-signature",
        frames: nativeToolFrames({
          thinkingParts: [THINK_A],
          omitSignature: true,
          text: ASSISTANT_TEXT,
          tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
        }),
      },
      {
        label: "bad-json",
        frames: nativeToolFrames({
          thinkingParts: [THINK_A],
          signatureParts: [SIG_A],
          text: ASSISTANT_TEXT,
          tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
          malformedJson: "{not-json",
        }),
      },
      {
        label: "unknown-block",
        frames: nativeToolFrames({
          thinkingParts: [THINK_A],
          signatureParts: [SIG_A],
          text: ASSISTANT_TEXT,
          tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
          unknownBlock: true,
        }),
      },
    ] as const;
    for (const one of cases) {
      const probe: MemoryHostPrepareProbe = {};
      const started = await boot({
        probe,
        turns: [{ frames: one.frames }, { frames: doneFrames("done") }],
      });
      if (one.label === "bad-json") {
        expect(await started.wait()).toMatchObject({ type: "failed", error: { code: "MODEL_RESPONSE_INVALID" } });
        expect(started.reads()).toBe(0);
        expect(probe.bodies).toHaveLength(1);
        await started.runtime.shutdown();
        continue;
      }
      expect((await started.wait()).type, one.label).toBe("completed");
      const blocks = assistantBlocks(probe.bodies?.[1]);
      expect(
        blocks.some((block) => block.type === "thinking"),
        one.label,
      ).toBe(false);
      expect(
        blocks.some((block) => block.type === "redacted_thinking"),
        one.label,
      ).toBe(false);
      expect(JSON.stringify(blocks), one.label).not.toContain(SIG_A);
      expect(
        blocks.some((block) => block.type === "tool_use" && block.id === "t1"),
        one.label,
      ).toBe(true);
      await started.runtime.shutdown();
    }
  });

  it("缺 block stop、缺 message_stop、行级坏 JSON、错 signature index：下一请求不带原生块，工具仍执行一次", async () => {
    const complete = nativeToolFrames({
      thinkingParts: [THINK_A, THINK_B],
      signatureParts: [SIG_A, SIG_B],
      text: ASSISTANT_TEXT,
      tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
    });
    const cases = [
      {
        label: "no-block-stop",
        frames: complete.filter((frame) => !frame.includes('"content_block_stop"')),
      },
      {
        label: "no-message-stop",
        frames: complete.filter((frame) => !frame.includes('"message_stop"')),
      },
      {
        label: "bad-json-line",
        frames: complete.flatMap((frame) =>
          frame.includes("signature_delta") && frame.includes(SIG_A)
            ? (["data: {not-json\n", frame] as const)
            : [frame],
        ),
      },
      {
        label: "signature-index-8",
        frames: complete.map((frame) =>
          frame.includes("signature_delta") && frame.includes(SIG_A)
            ? frame.replace(/"index":\d+/, '"index":8')
            : frame,
        ),
      },
    ] as const;
    for (const one of cases) {
      const probe: MemoryHostPrepareProbe = {};
      const started = await boot({
        probe,
        turns: [{ frames: one.frames }, { frames: doneFrames("done") }],
      });
      expect((await started.wait()).type, one.label).toBe("completed");
      expect(started.reads(), one.label).toBe(1);
      const second = probe.bodies?.[1] ?? "";
      expect(
        assistantBlocks(second).some((block) => block.type === "thinking"),
        one.label,
      ).toBe(false);
      expect(second, one.label).not.toContain(SIGNATURE);
      expect(second, one.label).not.toContain(SIG_A);
      expect(
        assistantBlocks(second).some((block) => block.type === "tool_use" && block.id === "t1"),
        one.label,
      ).toBe(true);
      await started.runtime.shutdown();
    }
  });

  it("max-tokens 不把半截原生块当成可续接完整响应", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({
      probe,
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A],
            signatureParts: [SIG_A],
            text: ASSISTANT_TEXT,
            tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
            stopReason: "max_tokens",
          }),
        },
        { frames: doneFrames("done") },
      ],
    });
    await started.wait();
    const second = probe.bodies?.[1] ?? probe.bodies?.[0] ?? "";
    expect(assistantBlocks(second).some((block) => block.type === "thinking")).toBe(false);
    expect(second).not.toContain(SIGNATURE);
    await started.runtime.shutdown();
  });

  it("换目标发送便携事实，不把旧思考当新目标原生内容", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({
      probe,
      failOnExecute: 2,
      fallback: [OTHER_ANTHROPIC],
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A],
            signatureParts: [SIG_A, SIG_B],
            text: ASSISTANT_TEXT,
            tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
          }),
        },
        { frames: doneFrames("backup-done") },
        { frames: doneFrames("backup-done") },
      ],
    });
    expect((await started.wait()).type).toBe("completed");
    expect(started.seen.some((one) => one.type === "fallback")).toBe(true);
    const fallbackBody = [...(probe.bodies ?? [])].reverse().find((body) => body.includes("other-m"));
    expect(fallbackBody).toEqual(expect.any(String));
    expect(assistantBlocks(fallbackBody).some((block) => block.type === "thinking")).toBe(false);
    expect(fallbackBody).not.toContain(SIGNATURE);
    expect(fallbackBody).toContain(ASSISTANT_TEXT);
    expect(fallbackBody).toContain("tool_use");
    await started.runtime.shutdown();
  });

  it("取消的流得不到可重放原生块", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({
      probe,
      hang: true,
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A],
            signatureParts: [SIG_A],
            text: ASSISTANT_TEXT,
            tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
          }),
        },
      ],
    });
    await started.run.cancel();
    expect((await started.wait()).type).toBe("cancelled");
    expect(started.reads()).toBe(0);
    expect((probe.bodies ?? []).some((body) => body.includes(SIGNATURE))).toBe(false);
    await started.runtime.shutdown();
  });

  it("原生签名计入实际请求体上限，不在 text/tools 之外偷塞", async () => {
    const huge = "S".repeat(4 * 1024 * 1024);
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({
      probe,
      turns: [
        {
          frames: nativeToolFrames({
            thinkingParts: [THINK_A],
            signatureParts: [huge],
            text: ASSISTANT_TEXT,
            tools: [{ id: "t1", name: "read", args: { path: "a.ts" } }],
          }),
        },
        { frames: doneFrames("should-not-send") },
      ],
    });
    const terminal = await started.wait();
    expect(terminal.type).toBe("failed");
    expect(terminal.type === "failed" && terminal.error.code).toBe("CONTEXT_BUDGET_EXCEEDED");
    expect(probe.prepareCount).toBe(1);
    expect(probe.bodies ?? []).toHaveLength(1);
    await started.runtime.shutdown();
  });

  it("压缩按完整工具批次切：旧原生块随摘要移除，最近未压缩批次的调用仍保留，签过名的思考因前面换过而拿掉", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const summary = "Keep recent native tool facts.";
    const sig = (batch: number) => `sig-batch-${batch}-UNIQUE`;
    const think = (batch: number) => `think-batch-${batch}`;
    const files = Object.fromEntries(
      ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts"].map((name) => [name, `body-${name}\n`]),
    );
    const started = await boot({
      probe,
      files,
      compactAboveTokens: 1,
      compactor: (older) => {
        expect(older.some((row) => row.text.includes("sig-batch-"))).toBe(false);
        return summary;
      },
      turns: [1, 2, 3, 4, 5].map((batch) => ({
        frames: nativeToolFrames({
          thinkingParts: [think(batch)],
          signatureParts: [sig(batch)],
          text: `read-${batch}`,
          tools: [
            {
              id: `r-${batch}`,
              name: "read",
              args: { path: `${String.fromCharCode(96 + batch)}.ts` },
            },
          ],
        }),
      })).concat([{ frames: doneFrames("done") }]),
    });
    expect((await started.wait()).type).toBe("completed");
    const final = probe.bodies?.at(-1) ?? "";
    expect(final).toContain(summary);
    expect(final).not.toContain(sig(1));
    // 签名签的是它前面的每一个字：摘要换掉了前面，还带着它就是一次 400。
    expect(final).not.toContain(sig(5));
    expect(assistantBlocks(final).map((block) => block.type)).toEqual(["text", "tool_use"]);
    expect(started.olderTexts.length).toBeGreaterThan(0);
    await started.runtime.shutdown();
  });
});

describe("回答被输出上限截断时接着写", () => {
  const cut = (text: string) => nativeToolFrames({ text, tools: [], stopReason: "max_tokens" });
  const end = (text: string) => nativeToolFrames({ text, tools: [], stopReason: "end_turn" });
  const thoughtOut = () => nativeToolFrames({ thinkingParts: [THINK_A], signatureParts: [SIG_A], tools: [], stopReason: "max_tokens" });
  const written = (seen: readonly ModelEvent[]) =>
    seen.filter((one) => one.type === "text-delta").map((one) => (one as { text: string }).text).join("");
  const code = (event: ModelEvent) => (event as { error?: { code?: string } }).error?.code;

  it("截下来的那段留在历史里，续写到写完为止，几段连成一条完整回答", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({ probe, turns: [{ frames: cut("第一段，") }, { frames: cut("第二段，") }, { frames: end("写完了。") }] });
    expect((await started.wait()).type).toBe("completed");
    expect(written(started.seen)).toBe("第一段，第二段，写完了。");
    const [, second, third] = probe.bodies ?? [];
    expect(second).toContain("第一段，");
    expect(second).toContain("cut off at the output limit");
    expect(third).toContain("第一段，");
    expect(third).toContain("第二段，");
    expect(started.seen.filter((one) => one.type === "model-response-repair" && one.reason === "output-truncated")).toHaveLength(2);
    await started.runtime.shutdown();
  });

  it("续写到上界还在被截断：如实失败，不把半截当成完成", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({ probe, turns: Array.from({ length: 9 }, (_, index) => ({ frames: cut(`第${index + 1}段，`) })) });
    const terminal = await started.wait();
    expect(terminal.type).toBe("failed");
    expect(code(terminal)).toBe("MODEL_OUTPUT_TRUNCATED");
    expect(probe.bodies).toHaveLength(9);
    await started.runtime.shutdown();
  });

  it.each([0, 10, Infinity])("应用选择有效续写次数 %s，允许超过原来的八次", async maxContinuations => {
    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({ maxContinuations, probe, turns: [
      ...Array.from({ length: 10 }, (_, index) => ({ frames: cut(String(index)) })), { frames: end("done") },
    ] });
    try {
      const terminal = await started.wait();
      if (maxContinuations === 0) expect(code(terminal)).toBe("MODEL_OUTPUT_TRUNCATED");
      else expect(terminal.type).toBe("completed");
      expect(probe.bodies).toHaveLength(maxContinuations ? 11 : 1);
      expect(written(started.seen)).toBe(maxContinuations ? "0123456789done" : "0");
    } finally { await started.runtime.shutdown(); }
  });

  it("思考用完上限、还没写正文：让它少想一点再答；一直如此就失败，不交空回答", async () => {
    const recovered: MemoryHostPrepareProbe = {};
    const once = await boot({ probe: recovered, params: { thinking: "adaptive" }, turns: [{ frames: thoughtOut() }, { frames: end("答案。") }] });
    expect((await once.wait()).type).toBe("completed");
    expect(written(once.seen)).toBe("答案。");
    expect(recovered.bodies?.[1]).toContain("Keep your reasoning shorter");
    await once.runtime.shutdown();

    const probe: MemoryHostPrepareProbe = {};
    const started = await boot({ probe, params: { thinking: "adaptive" }, turns: [{ frames: thoughtOut() }, { frames: thoughtOut() }, { frames: thoughtOut() }] });
    const terminal = await started.wait();
    expect(terminal.type).toBe("failed");
    expect(code(terminal)).toBe("MODEL_OUTPUT_TRUNCATED");
    await started.runtime.shutdown();
  });
});
