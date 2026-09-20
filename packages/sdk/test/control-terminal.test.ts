import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type AgentControl,
  type ModelEvent,
  type Run,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const READ_A = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};
const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"nope.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

async function start(turns: readonly { frames: readonly string[] }[]) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "export const a = 1;\n" },
    }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run, control } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `ctl-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
  return { run, control, seen };
}

function settled(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) {
        resolve(event);
      }
    });
  });
}

describe("终态写回控制面", () => {
  it("跑完之后控制面也是完成，不再停在 `running`", async () => {
    // 不写回来的话，照 `control.state` 画的界面永远显示「还在跑」。
    const { run, control, seen } = await start([says("done")]);
    expect(control.state).toBe("running");
    await settled(run, seen);
    expect(control.state).toBe("completed");
  });

  it("失败之后控制面是失败", async () => {
    // 工具读一个不存在的文件：这一跑照常完成（工具失败不是跑失败），
    // 所以用一个跑不出第二轮的脚本来逼出失败。
    const { run, control, seen } = await start([READS]);
    const end = await settled(run, seen);
    expect(control.state).toBe(end.type === "completed" ? "completed" : "failed");
  });

  it("**模型还在吐字时点停止，这次不能写成成功**", async () => {
    const { run, control, seen } = await start([says("half a sentence"), says("more")]);
    control.stop("stopped");
    await settled(run, seen);
    // 后面那句 `completed` 不许把它改写回成功。
    expect(control.state).toBe("stopped");
  });

  it("已经是终态就不改写", async () => {
    const { run, control, seen } = await start([says("done")]);
    await settled(run, seen);
    expect(control.state).toBe("completed");
    // 再点停止也没用——终态不能重开，也不能改成另一种终态。
    control.stop("cancelled");
    expect(control.state).toBe("completed");
  });
});

describe("后续输入排队，不覆盖", () => {
  it("连说两句，下一轮两句都带上", async () => {
    // 那两句往往是一件事的两半：「换个方向」＋「顺便看下那个文件」。
    // 一轮只取一条的话，它们会被拆到两轮，中间还夹着模型对第一句的反应。
    const { run, control, seen } = await start([READ_A, says("done")]);
    // 在**第一轮的工具结果回来时**排队：这样第二轮开始时它们已经在队里，
    // 不靠「谁先跑完」这种时序碰运气。
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        control.steer({ text: "first thing" });
        control.steer({ text: "second thing" });
      }
    });
    await settled(run, seen);
    // 两条都被消费掉了，一条也没被后来的那条吃掉。
    expect(control.queuedSteers).toBe(0);
  });

  it("取一条就少一条", async () => {
    const { control, run, seen } = await start([says("x")]);
    control.pause();
    await Promise.all([control.steer({ text: "a" }), control.steer({ text: "b" })]);
    expect(control.takeSteer()).toBe("a");
    expect(control.takeSteer()).toBe("b");
    expect(control.takeSteer()).toBeUndefined();
    control.resume();
    await settled(run, seen);
  });

  it("空话不算转向", async () => {
    const { control } = await start([says("x")]);
    expect(() => control.steer({ text: "   " })).toThrow();
    expect(control.queuedSteers).toBe(0);
  });

  it("打断和暂停是两件事", async () => {
    const { control } = await start([says("x")]);
    control.steer({ text: "stop that", interrupt: true });
    // 打断：当轮的话不要了，**这一跑接着走**。
    expect(control.shouldInterrupt()).toBe(true);
    expect(control.shouldHaltAtBoundary()).toBe(false);
    control.clearInterrupt();
    expect(control.shouldInterrupt()).toBe(false);
  });

  it("不打断的转向不打断", async () => {
    const { control } = await start([says("x")]);
    control.steer({ text: "when you get a chance" });
    expect(control.shouldInterrupt()).toBe(false);
  });
});

describe("能不能再试一次", () => {
  it("结果未知时不能", async () => {
    const { control } = await start([says("x")]);
    expect(control.canRetry).toBe(true);
    control.markReconcileRequired();
    // 「再点一次」可能重复一件已经发生的事。
    expect(control.canRetry).toBe(false);
    expect(() => control.assertRetryable()).toThrow();
  });

  it("对账态盖过别的终态——**已经落成终态的也盖**", async () => {
    // 一次已经取消的跑，事后发现有一笔派出去了结果不明：它仍然要
    // 对账。「不知道有没有发生」比「已取消」更要紧，所以这一档是
    // 唯一能改写终态的。
    const { control } = await start([says("x")]);
    control.stop("cancelled");
    expect(control.state).toBe("cancelled");
    control.markReconcileRequired();
    expect(control.state).toBe("reconcile-required");
    // 而普通终态照旧盖不动它。
    control.settle("completed");
    expect(control.state).toBe("reconcile-required");
  });
});
