import { expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { buildAnthropicCompatibleBody } from "../src/model/plugin/anthropic-compatible.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const app = { appId: "prologue.cache-breakpoint", appVersion: "1.0.0" };
const answer = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
  'data: {"type":"message_stop"}\n',
];
const decode = (body: Uint8Array) => JSON.parse(new TextDecoder().decode(body)) as {
  system?: unknown;
  messages: { role: string; content: unknown }[];
};

/** 有界文字那条路：一次性会话、一条用户消息、没有系统段。 */
async function sentBody(promptCache: "off" | "best-effort" | "required", system?: string) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ script: { frames: answer } }, probe);
  const runtime = await createRuntime({ app, host, network: { model: true } });
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create({ ephemeral: true });
  const run = await session.startRun({
    protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "m", credentialRef,
    messages: [...(system === undefined ? [] : [{ role: "system" as const, text: system }]), { role: "user", text: "写一段摘要" }],
    promptCache,
  });
  const outcome = await new Promise<string>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event.type);
    });
  });
  await runtime.shutdown();
  expect(outcome).toBe("completed");
  return JSON.parse(probe.bodyText!) as { system?: unknown; messages: { role: string; content: unknown }[] };
}

it.each(["best-effort", "required"] as const)("没有系统段时 `%s` 把断点挂在用户消息上", async (mode) => {
  const body = await sentBody(mode);
  expect(body.system).toBeUndefined();
  expect(body.messages).toEqual([
    { role: "user", content: [{ type: "text", text: "写一段摘要", cache_control: { type: "ephemeral" } }] },
  ]);
});

it("`off` 档一个缓存字段都不带，正文仍是原来的字符串", async () => {
  const body = await sentBody("off");
  expect(JSON.stringify(body)).not.toContain("cache_control");
  expect(body.messages).toEqual([{ role: "user", content: "写一段摘要" }]);
});

it("有系统段时断点只在系统段上，用户消息不动", async () => {
  const body = await sentBody("best-effort", "你是编辑");
  expect(body.system).toEqual([{ type: "text", text: "你是编辑", cache_control: { type: "ephemeral" } }]);
  expect(body.messages).toEqual([{ role: "user", content: "写一段摘要" }]);
});

it("带附件时断点落在正文块上，图片块不带", () => {
  const body = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [{ role: "user", text: "看图" }],
    attachments: [{ placeholder: "@@img@@", mediaType: "image/png" }],
    cache: { useCache: true },
  }));
  expect(body.messages[0]!.content).toEqual([
    { type: "image", source: { type: "base64", media_type: "image/png", data: "@@img@@" } },
    { type: "text", text: "看图", cache_control: { type: "ephemeral" } },
  ]);
});

it("多轮时只挂最后一条用户消息，前面的不动", () => {
  const body = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [{ role: "user", text: "一" }, { role: "assistant", text: "二" }, { role: "user", text: "三" }],
    cache: { useCache: true },
  }));
  expect(body.messages).toEqual([
    { role: "user", content: "一" },
    { role: "assistant", content: "二" },
    { role: "user", content: [{ type: "text", text: "三", cache_control: { type: "ephemeral" } }] },
  ]);
});

function countCacheControls(node: unknown): Array<Record<string, unknown>> {
  const found: Array<Record<string, unknown>> = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (record.cache_control !== undefined) {
        found.push(record.cache_control as Record<string, unknown>);
      }
      for (const child of Object.values(record)) walk(child);
    }
  };
  walk(node);
  return found;
}

it("有系统段且多轮对话（messages.length >= 2）时，挂静态 system + 对话尾滚动断点，总数 <= 4 且默认 ephemeral 无 ttl", () => {
  const turn2 = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [],
    transcript: [
      { kind: "text", role: "system", text: "静态系统规则" },
      { kind: "text", role: "user", text: "任务" },
      { kind: "assistant-tools", text: "", calls: [{ id: "c1", name: "read", input: { path: "a.ts" } }] },
      { kind: "tool-result", callId: "c1", name: "read", text: "file-a" },
    ],
    cache: { useCache: true },
  }));
  expect(turn2.system).toEqual([{ type: "text", text: "静态系统规则", cache_control: { type: "ephemeral" } }]);
  const turn2Controls = countCacheControls(turn2);
  expect(turn2Controls).toHaveLength(2);
  expect(turn2Controls.every((c) => c.type === "ephemeral" && !("ttl" in c))).toBe(true);
  expect(turn2.messages[2]?.content).toEqual([
    { type: "tool_result", tool_use_id: "c1", content: "file-a", cache_control: { type: "ephemeral" } },
  ]);

  const longTranscript = [
    { kind: "text" as const, role: "system" as const, text: "静态系统规则" },
    { kind: "text" as const, role: "user" as const, text: "任务" },
    ...Array.from({ length: 8 }, (_, idx) => [
      { kind: "assistant-tools" as const, text: "", calls: [{ id: `c${idx}`, name: "read", input: { path: `${idx}.ts` } }] },
      { kind: "tool-result" as const, callId: `c${idx}`, name: "read", text: `file-${idx}` },
    ]).flat(),
  ];
  const turn9 = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [],
    transcript: longTranscript,
    cache: { useCache: true },
  }));
  const turn9Controls = countCacheControls(turn9);
  expect(turn9Controls.length).toBeLessThanOrEqual(4);
  expect(turn9Controls).toHaveLength(3);
  expect(turn9Controls.every((c) => c.type === "ephemeral" && !("ttl" in c))).toBe(true);
  // 倒数第二条和最后一条 user(tool_result) 消息各带一个滚动断点，更早的轮次不带。
  expect(countCacheControls(turn9.messages.at(-1))).toHaveLength(1);
  expect(countCacheControls(turn9.messages.at(-3))).toHaveLength(1);
  expect(countCacheControls(turn9.messages.slice(0, -3))).toHaveLength(0);
});

it("纯图片无正文的用户消息不发空 text 块（Anthropic/OpenAI 一致），且 Anthropic 缓存断点直接落在图片块上", () => {
  const antNoCache = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [{ role: "user", text: "" }],
    attachments: [{ placeholder: "@@img@@", mediaType: "image/png" }],
  }));
  expect(antNoCache.messages[0]!.content).toEqual([
    { type: "image", source: { type: "base64", media_type: "image/png", data: "@@img@@" } },
  ]);

  const antCached = decode(buildAnthropicCompatibleBody({
    model: "m",
    messages: [{ role: "user", text: "" }],
    attachments: [{ placeholder: "@@img@@", mediaType: "image/png" }],
    cache: { useCache: true },
  }));
  expect(antCached.messages[0]!.content).toEqual([
    { type: "image", source: { type: "base64", media_type: "image/png", data: "@@img@@" }, cache_control: { type: "ephemeral" } },
  ]);

  const oai = decode(buildOpenAICompatibleBody({
    model: "m",
    messages: [{ role: "user", text: "" }],
    attachments: [{ placeholder: "@@img@@", mediaType: "image/png" }],
  }));
  expect(oai.messages[0]!.content).toEqual([
    { type: "image_url", image_url: { url: "data:image/png;base64,@@img@@" } },
  ]);
});

it("缓存打开时工具表尾项挂一个断点，总数仍不超过四个；关着时一个都不挂", () => {
  const tools = [
    { name: "read", description: "read", parameters: { type: "object", properties: {} } },
    { name: "write", description: "write", parameters: { type: "object", properties: {} } },
  ];
  const transcript = [
    { kind: "text" as const, role: "system" as const, text: "sys" },
    { kind: "text" as const, role: "user" as const, text: "u1" },
    { kind: "text" as const, role: "assistant" as const, text: "a1" },
    { kind: "text" as const, role: "user" as const, text: "u2" },
    { kind: "text" as const, role: "assistant" as const, text: "a2" },
    { kind: "text" as const, role: "user" as const, text: "u3" },
  ];
  const on = JSON.parse(new TextDecoder().decode(buildAnthropicCompatibleBody({
    model: "m", messages: [], transcript, tools, cache: { useCache: true },
  }))) as { tools: Record<string, unknown>[] };
  expect(on.tools[0]).not.toHaveProperty("cache_control");
  expect(on.tools[1]).toMatchObject({ name: "write", cache_control: { type: "ephemeral" } });
  expect(JSON.stringify(on).split("cache_control").length - 1).toBe(4);
  const off = new TextDecoder().decode(buildAnthropicCompatibleBody({ model: "m", messages: [], transcript, tools }));
  expect(off).not.toContain("cache_control");
});

it("没给 maxOutputTokens 时 Anthropic 线发 max_tokens 4096（取小，不让小上限的模型 400）", () => {
  const body = JSON.parse(new TextDecoder().decode(buildAnthropicCompatibleBody({
    model: "m", messages: [{ role: "user", text: "hi" }],
  }))) as { max_tokens: number };
  expect(body.max_tokens).toBe(4096);
});
