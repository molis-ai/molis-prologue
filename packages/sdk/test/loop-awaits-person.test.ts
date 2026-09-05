import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 模型先要一次写入，再给答案。写入要过门，所以第一轮会停在等人上。 */
const WRITE_THEN_ANSWER = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":"{\\"path\\":\\"a.ts\\",\\"text\\":\\"next\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
  ],
};

async function running() {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { script: WRITE_THEN_ANSWER, files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    // 写入要问人。工具的目标是 `tool` 类——不是路径。
    rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const awaiting = new Promise<Extract<ModelEvent, { type: "awaiting-approval" }>>((resolve) => {
    void runtime
      .startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "hi" }],
        },
        agent: { idempotencyKey: `await-${Math.random()}`, mode: "build" },
      })
      .then(({ run }) => {
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "awaiting-approval") {
            resolve(event);
          }
        });
      });
  });
  return { runtime, probe, seen, awaiting };
}

function terminal(seen: readonly ModelEvent[]): ModelEvent | undefined {
  return seen.find(
    (one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled",
  );
}

/** 让事件队列跑几圈，好证明「它就是不往下走」。 */
async function settleQueue() {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
}

describe("循环真的停在等人上", () => {
  it("人没点之前不往下发模型，也不把询问当成工具失败", async () => {
    const { probe, seen, awaiting } = await running();
    const event = await awaiting;
    expect(event.type).toBe("awaiting-approval");
    expect(event.why.length).toBeGreaterThan(0);

    await settleQueue();
    // **第一轮之后一个模型调用都没有。** 停住了才叫停住。
    expect(probe.prepareCount).toBe(1);
    // 也没有终态——它在等，不是失败了。
    expect(terminal(seen)).toBeUndefined();
    // 更没有把询问喂成一条「工具挂了」的结果。
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(0);
  });

  it("人点允许之后，从下一个模型边界接着走", async () => {
    const { runtime, probe, seen, awaiting } = await running();
    const event = await awaiting;

    const now = await runtime.readClock();
    const outcome = runtime.effects.pendings.answer(
      event.pendingRef,
      { kind: "effect-approval", answer: "allow" },
      now,
    );
    runtime.effects.settle(event.effectRef, outcome.authorized);

    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (terminal(seen) !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    expect(terminal(seen)?.type).toBe("completed");
    // 工具真的跑了，结果进了历史，然后才有第二轮。
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(1);
    expect(probe.prepareCount).toBe(2);
  });

  it("人点拒绝之后不执行，模型收到的是一句实话", async () => {
    const { runtime, probe, seen, awaiting } = await running();
    const event = await awaiting;

    const now = await runtime.readClock();
    const outcome = runtime.effects.pendings.answer(
      event.pendingRef,
      { kind: "effect-approval", answer: "deny" },
      now,
    );
    expect(outcome.authorized).toBe(false);
    runtime.effects.settle(event.effectRef, outcome.authorized);

    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (terminal(seen) !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    // 拒绝之后循环接着走——模型该知道这件事没做成。
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.text).toContain("EFFECT_NOT_AUTHORIZED");
    expect(probe.prepareCount).toBe(2);
  });

  it("点「稍后」不等于放行：还是停在一笔打开的等待上", async () => {
    const { runtime, probe, seen, awaiting } = await running();
    const event = await awaiting;

    const now = await runtime.readClock();
    const outcome = runtime.effects.pendings.answer(
      event.pendingRef,
      { kind: "effect-approval", answer: "later" },
      now,
    );
    // 稍后只新开一笔仍打开的等待，动作不授权。
    expect(outcome.authorized).toBe(false);
    expect(outcome.reopened?.state).toBe("open");

    await settleQueue();
    // **没人点按钮不等于批准了。** 一次都没执行，也没往下发模型。
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(0);
  });
});
