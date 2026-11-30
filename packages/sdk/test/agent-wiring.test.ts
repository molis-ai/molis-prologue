import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PolicyRule, type Run, type ToolRunner } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 让模型先要一次工具，再给答案。 */
const TOOL_THEN_ANSWER = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
  ],
};

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

async function agentRun(options: {
  readonly agent: Parameters<Awaited<ReturnType<typeof createRuntime>>["startAgentRun"]>[0]["agent"];
  readonly runTool?: ToolRunner;
  readonly rules?: readonly PolicyRule[];
}) {
  const host = createMemoryHost({ script: TOOL_THEN_ANSWER, files: { "a.ts": "export const a = 1;\n" } });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.rules === undefined ? {} : { rules: options.rules }),
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const started = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: written.ref,
      messages: [{ role: "user", text: "read a.ts" }],
    },
    agent: options.agent,
    ...(options.runTool === undefined ? {} : { runTool: options.runTool }),
  });
  return { host, runtime, ...started };
}

describe("接线：开始输入真的约束了循环", () => {
  it("工具名单之外的调用为零——执行器一次没被叫到", async () => {
    let calls = 0;
    const { run } = await agentRun({
      // 模型会要 read，但名单里只有 list。
      agent: { idempotencyKey: "k", mode: "plan", toolNames: ["list"] },
      runTool: async () => {
        calls += 1;
        return "should not run";
      },
    });
    await terminal(run);
    expect(calls).toBe(0);
  });

  it("名单里有就正常跑，观察回灌后续跑不插假用户消息", async () => {
    let calls = 0;
    const { run } = await agentRun({
      agent: { idempotencyKey: "k", mode: "plan", toolNames: ["read"] },
      runTool: async () => {
        calls += 1;
        return "export const a = 1;";
      },
    });
    const end = await terminal(run);
    expect(calls).toBe(1);
    expect(end.type).toBe("completed");
  });

  it("轮次预算用的是开始输入给的数", async () => {
    const { run } = await agentRun({
      // 一轮就到顶：模型要了工具但没有第二轮可跑。
      agent: { idempotencyKey: "k", mode: "plan", budget: { maxTurns: 1 } },
      runTool: async () => "observed",
    });
    const end = await terminal(run);
    expect(end.type).toBe("failed");
  });
});

describe("接线：执行器是插件缝", () => {
  it("App 换掉执行器之后，工具由 App 的实现回答", async () => {
    const { run } = await agentRun({
      agent: { idempotencyKey: "k", mode: "plan" },
      runTool: async ({ registration }) => `answered by the app for ${registration.name}`,
    });
    let observed = "";
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        observed = event.text;
      }
    });
    await terminal(run);
    expect(observed).toContain("answered by the app");
  });

  it("换掉执行器换不掉过门——显式拒绝照样挡住写入", async () => {
    let calls = 0;
    const host = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":"{\\"path\\":\\"a.ts\\",\\"text\\":\\"x\\"}"}}]}}]}\n',
              "data: [DONE]\n",
            ],
          },
          { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "deny", match: { what: "tool", name: "write" } }],
    });
    const written = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "write it" }],
      },
      agent: { idempotencyKey: "k", mode: "build" },
      // App 自己的执行器，直接就想写。
      runTool: async () => {
        calls += 1;
        return "wrote it";
      },
    });
    let observed = "";
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        observed = event.text;
      }
    });
    await terminal(run);
    // 换了执行器，门仍在调用器这一层按工具名过 → 那条拒绝挡住 → App 的执行器一次没被叫到。
    expect(calls).toBe(0);
    expect(observed).toContain("EFFECT_NOT_AUTHORIZED");
  });
});

describe("接线：控制真的能停住循环", () => {
  it("停止之后循环在下一个模型边界收尾", async () => {
    const { run, control } = await agentRun({
      agent: { idempotencyKey: "k", mode: "plan" },
      runTool: async () => {
        // 观察回灌之后就叫停：下一轮边界应该停住。
        control.stop("stopped");
        return "observed";
      },
    });
    const end = await terminal(run);
    expect(end.type).toBe("cancelled");
    expect(control.state).toBe("stopped");
  });

  it("转向排队到下一轮，不改当轮冻住的配方", async () => {
    const { run, control } = await agentRun({
      agent: { idempotencyKey: "k", mode: "plan" },
      runTool: async () => {
        control.steer({ text: "use the other file" });
        return "observed";
      },
    });
    const before = control.frozen.fingerprint;
    await terminal(run);
    expect(control.frozen.fingerprint).toBe(before);
    // 已经被下一轮消费掉了。
    expect(control.takeSteer()).toBeUndefined();
  });
});
