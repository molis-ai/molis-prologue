import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/** 一轮里模型要两个工具。取消发生在第一个跑的时候。 */
const TWO_TOOLS = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}},{"index":1,"id":"c2","function":{"name":"read","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
  ],
};

/**
 * **工具做到一半被取消，剩下那些也要有话说。**
 *
 * 不给占位的话，续跑会对着一个悬空的工具请求说话——模型那边留着
 * 「我调了 read」而历史里没有任何回应，它分不出「没做」和「做了
 * 没回话」。
 */
describe("中断的工具结果占位", () => {
  it("取消之后，没跑的那些各有一条标明打断的占位", async () => {
    const host = createMemoryHost({
      script: TWO_TOOLS,
      files: { "a.ts": "export const a = 1;\n", "b.ts": "export const b = 2;\n" },
    });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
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
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `int-${Math.random()}`, mode: "plan" },
    });
    // 第一条工具结果一到就取消——第二个还没跑。
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "tool-result" && event.callId === "c1") {
          void run.cancel();
        }
        if (event.type === "cancelled" || event.type === "completed" || event.type === "failed") {
          resolve();
        }
      });
    });

    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    // **两个请求，两条回应。** 一个真跑了，一个标着被打断。
    expect(results.map((one) => one.callId)).toEqual(["c1", "c2"]);
    expect(results[0]?.text).toContain("export const a = 1");
    expect(results[1]?.text).toContain("TOOL_INTERRUPTED");
    // 第二条读不改世界，流里一收完整就提前开跑了：占位照实说它开跑过、结果丢了，
    // 而不是「什么都没跑」——两种说法都保证世界没变。
    expect(results[1]?.text).toMatch(/Nothing ran|Nothing changed/);
    expect(seen.at(-1)?.type).toBe("cancelled");
  });

  it("没取消时一条占位都没有", async () => {
    const host = createMemoryHost({
      script: TWO_TOOLS,
      files: { "a.ts": "export const a = 1;\n", "b.ts": "export const b = 2;\n" },
    });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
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
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `ok-${Math.random()}`, mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(results).toHaveLength(2);
    expect(results.some((one) => one.text.includes("TOOL_INTERRUPTED"))).toBe(false);
  });
});
