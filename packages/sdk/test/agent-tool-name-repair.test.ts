import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

function calls(...items: { id: string; name: string; input?: Record<string, unknown> }[]) {
  return { frames: [
    `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: items.map((item, index) => ({ index, id: item.id, function: { name: item.name, arguments: JSON.stringify(item.input ?? { path: "a.ts" }) } })) } }] })}\n`,
    'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n',
    'data: [DONE]\n',
  ] };
}
const wrong = () => calls({ id: "rejected-valid", name: "read" }, { id: "rejected-unknown", name: "secret_unknown_tool", input: { privateValue: "do-not-copy" } });
const answer = { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', 'data: [DONE]\n'] };
function terminal(run: Run) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event);
  }));
}
async function start(turns: { frames: string[] }[], maxTurns = 8, maxTokens?: number) {
  const probe: MemoryHostPrepareProbe = {};
  const runtime = await createRuntime({ app: { appId: "repair.test", appVersion: "1.0.0" },
    host: createMemoryHost({ script: { turns }, files: { "a.ts": "export const a = 1;\n" } }, probe),
    preset: "local-agent", network: { model: true } });
  const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
  const root = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const { run, control } = await runtime.startAgentRun({ session, rootRef: root.ref,
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "test", credentialRef: credential.ref, messages: [{ role: "user", text: "Inspect a.ts" }] },
    agent: { idempotencyKey: "repair", mode: "plan", toolNames: ["read"], budget: { maxTurns, ...(maxTokens === undefined ? {} : { maxTokens }) } },
  });
  const events: ModelEvent[] = [];
  run.subscribe(event => events.push(event));
  return { runtime, session, run, control, probe, events };
}

describe("未声明工具只给一次有界纠正机会", () => {
  it("整批零执行；既有读结果保留，纠正后沿原工具链完成；用量和回放不丢", async () => {
    const ctx = await start([calls({ id: "before", name: "read" }), wrong(), calls({ id: "corrected", name: "read" }), answer]);
    try {
      expect((await terminal(ctx.run)).type).toBe("completed");
      // 名字合法的那一条先到了就发；整批被拒后它在账上有占位，不进历史。
      expect(ctx.events.filter(e => e.type === "tool-call").map(e => e.call.id)).toEqual(["before", "rejected-valid", "corrected"]);
      const results = ctx.events.filter(e => e.type === "tool-result");
      expect(results.map(e => e.callId)).toEqual(["before", "rejected-valid", "corrected"]);
      expect(results.filter(e => e.callId !== "rejected-valid").every(e => e.text.includes("export const a = 1"))).toBe(true);
      const placeholder = results.find(e => e.callId === "rejected-valid");
      expect(placeholder?.outcome).toBe("failed");
      expect(placeholder?.errorCode).toBe("TOOL_INTERRUPTED");
      expect(placeholder?.text).not.toContain("export const a = 1");
      const repairs = ctx.events.filter(e => e.type === "model-response-repair");
      expect(repairs).toEqual([{ type: "model-response-repair", reason: "tool-not-declared" }]);
      expect(ctx.probe.prepareCount).toBe(4);
      const retryBody = ctx.probe.bodies![2]!;
      expect(retryBody).toContain("Nothing in that batch changed anything");
      expect(retryBody).toContain("export const a = 1");
      expect(retryBody).not.toContain("secret_unknown_tool");
      expect(retryBody).not.toContain("do-not-copy");
      expect(JSON.parse(retryBody).tools).toEqual(JSON.parse(ctx.probe.bodies![1]!).tools);
      const usage = ctx.events.filter(e => e.type === "usage-recorded");
      expect(usage).toHaveLength(4);
      expect(usage[1]?.receipt.input).toEqual({ source: "reported", tokens: 11 });
      expect((await ctx.session.replay(ctx.run.ref)).filter(e => e.type === "model-response-repair")).toEqual(repairs);
      expect(ctx.probe.prepareCount).toBe(4);
    } finally { await ctx.runtime.shutdown(); }
  });
  it("再次犯错失败，既不猜别名也不扩大名单，安全错误不回显原文", async () => {
    const ctx = await start([wrong(), wrong(), answer]);
    try {
      const end = await terminal(ctx.run);
      expect(end).toMatchObject({ type: "failed", error: { code: "MODEL_TOOL_NOT_DECLARED" } });
      expect(JSON.stringify(end)).not.toContain("secret_unknown_tool");
      expect(ctx.probe.prepareCount).toBe(2);
      // 两批里名字合法的那条各发过一次，但都只有占位，没有一条真正回了结果。
      expect(ctx.events.filter(e => e.type === "tool-call")).toHaveLength(2);
      expect(ctx.events.filter(e => e.type === "tool-result").every(e => e.errorCode === "TOOL_INTERRUPTED")).toBe(true);
      expect(ctx.events.filter(e => e.type === "model-response-repair")).toHaveLength(1);
    } finally { await ctx.runtime.shutdown(); }
  });
  it("最后一轮不补发", async () => {
    const ctx = await start([wrong(), answer], 1);
    try {
      expect(await terminal(ctx.run)).toMatchObject({ type: "failed", error: { code: "MODEL_TOOL_NOT_DECLARED" } });
      expect(ctx.probe.prepareCount).toBe(1);
      expect(ctx.events.some(e => e.type === "model-response-repair")).toBe(false);
    } finally { await ctx.runtime.shutdown(); }
  });
  it("失败调用已扣 token，纠正也服从剩余预算", async () => {
    const ctx = await start([wrong(), answer], 8, 14);
    try {
      expect(await terminal(ctx.run)).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
      expect(ctx.probe.prepareCount).toBe(1);
    } finally { await ctx.runtime.shutdown(); }
  });
  it("看见纠正事件时取消，不再发模型或工具", async () => {
    const ctx = await start([wrong(), answer]);
    try {
      ctx.run.subscribe(event => { if (event.type === "model-response-repair") void ctx.run.cancel(); });
      expect((await terminal(ctx.run)).type).toBe("cancelled");
      expect(ctx.probe.prepareCount).toBe(1);
      expect(ctx.events.some(e => e.type === "tool-result" && e.outcome === "returned")).toBe(false);
    } finally { await ctx.runtime.shutdown(); }
  });
  it("拒答不当工具错误纠正", async () => {
    const ctx = await start([{ frames: ['data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}\n', 'data: [DONE]\n'] }, answer]);
    try {
      expect(await terminal(ctx.run)).toMatchObject({ type: "failed", error: { code: "MODEL_REFUSED" } });
      expect(ctx.probe.prepareCount).toBe(1);
      expect(ctx.events.some(e => e.type === "model-response-repair")).toBe(false);
    } finally { await ctx.runtime.shutdown(); }
  });
});
