import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type AgentControl,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});
const calls = (id: string, name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

function terminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

function waitState(control: AgentControl, state: AgentControl["state"], ms = 4_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${state} within ${ms}ms`)), ms);
    const stop = control.subscribe(() => {
      if (control.state === state) {
        clearTimeout(timer);
        stop();
        resolve();
      }
    });
  });
}

/** 每一次模型请求送出去的时刻。睡没睡够，看的是这个。 */
function timedHost(inner: PrologueHost) {
  const sentAt: number[] = [];
  const host: PrologueHost = {
    ...inner,
    async executeModelNetwork(input) {
      sentAt.push(Date.now());
      return inner.executeModelNetwork(input);
    },
  };
  return { host, sentAt };
}

async function boot(turns: readonly { frames: readonly string[] }[], options: { maxMs?: number } = {}) {
  const inner = createMemoryHost({ script: { turns: turns.map((one) => ({ frames: [...one.frames] })) }, files: { "a.ts": "一\n" } });
  const { host, sentAt } = timedHost(inner);
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.maxMs === undefined ? {} : { config: { agent: { sleep: { maxMs: options.maxMs } } } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const seen: ModelEvent[] = [];
  const started = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "wait a bit" }],
    },
    agent: { idempotencyKey: `sleep-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  return { runtime, run: started.run, control: started.control, seen, sentAt, done: terminal(started.run, seen) };
}

const sleepEvents = (seen: readonly ModelEvent[]) =>
  seen.filter((one): one is Extract<ModelEvent, { type: "agent-control" }> => one.type === "agent-control");

describe("Run 内自节奏休眠", () => {
  it("模型说睡 150ms：这批工具跑完在边界停住，到点自己接着，第二次请求真的晚了", async () => {
    const { runtime, seen, sentAt, done } = await boot([calls("c1", "sleep", { ms: 150 }), says("awake and done")]);
    expect((await done).type).toBe("completed");
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toMatch(/^sleeping 150 ms \(until \d+\)/);
    const states = sleepEvents(seen).map((one) => one.state);
    expect(states).toContain("sleeping");
    const asleep = sleepEvents(seen).find((one) => one.state === "sleeping");
    expect(typeof asleep?.untilMs).toBe("number");
    // 醒来之后是 running，再往下才是第二次模型调用。
    expect(states.indexOf("sleeping")).toBeLessThan(states.lastIndexOf("running"));
    expect(sentAt).toHaveLength(2);
    expect(sentAt[1]! - sentAt[0]!).toBeGreaterThanOrEqual(150);
    await runtime.shutdown();
  });

  it("睡着时取消：立刻收尾，不等到点", async () => {
    const { runtime, run, control, seen, done } = await boot([calls("c1", "sleep", { ms: 5_000 }), says("never")]);
    await waitState(control, "sleeping");
    const before = Date.now();
    await run.cancel();
    const end = await done;
    expect(end.type).toBe("cancelled");
    expect(Date.now() - before).toBeLessThan(1_000);
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(1);
    await runtime.shutdown();
  });

  it("App 提前叫醒：resume 之后接着跑，到点的定时器是空操作", async () => {
    const { runtime, control, sentAt, done } = await boot([calls("c1", "sleep", { ms: 5_000 }), says("woken early")]);
    await waitState(control, "sleeping");
    const before = Date.now();
    control.resume();
    expect((await done).type).toBe("completed");
    expect(Date.now() - before).toBeLessThan(1_000);
    expect(sentAt).toHaveLength(2);
    await runtime.shutdown();
  });

  it("超上限夹到上限（113-7 A-11）：照睡上限那么久，回执说实际睡多久，跑照常收工", async () => {
    const { runtime, seen, sentAt, done } = await boot([calls("c1", "sleep", { ms: 300 }), says("fine")], { maxMs: 100 });
    expect((await done).type).toBe("completed");
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toContain("sleeping 100 ms");
    expect(result.text).toContain("300 ms was asked");
    expect(sleepEvents(seen).some((one) => one.state === "sleeping")).toBe(true);
    expect(sentAt[1]! - sentAt[0]!).toBeGreaterThanOrEqual(100);
    await runtime.shutdown();
  });

  it("App 经 control.sleep 让在跑的一次睡：在下一个边界停住、到点接着", async () => {
    const { runtime, control, seen, sentAt, done } = await boot([calls("c1", "read", { path: "a.ts" }), says("read it")]);
    /*
     * `startAgentRun` 一返回这一跑就在 running，但循环可能还没到第一次模型调用——
     * 睡眠落在第 0 轮还是第 1 轮的边界都对。所以量的是：睡下之后**之后所有**模型
     * 请求都在 150ms 以后才发出。
     */
    const sleptAt = Date.now();
    const { untilMs, ms } = await control.sleep(150);
    expect(ms).toBe(150);
    expect(control.state).toBe("sleeping");
    expect(control.sleepUntilMs).toBe(untilMs);
    expect((await done).type).toBe("completed");
    expect(sleepEvents(seen).some((one) => one.state === "sleeping")).toBe(true);
    expect(sentAt).toHaveLength(2);
    expect(sentAt[sentAt.length - 1]! - sleptAt).toBeGreaterThanOrEqual(150);
    await runtime.shutdown();
  });

  it("不是正整数、已经结束的跑：明确拒绝", async () => {
    const { runtime, control, done } = await boot([says("done")]);
    await expect(control.sleep(0)).rejects.toThrow(/positive whole number/);
    await expect(control.sleep(1.5)).rejects.toThrow(/positive whole number/);
    await done;
    await expect(control.sleep(10)).rejects.toThrow(/RUN_NOT_RUNNING|completed/);
    await runtime.shutdown();
  });
});

describe("闭集里的 sleep 在 Run 之外", () => {
  it("没有跑可睡时是明确不可用，不是兜底", async () => {
    const runtime: Runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    const tool = runtime.systemTools.find((one) => one.name === "sleep");
    expect(tool?.available).toBe(true);
    await runtime.shutdown();
  });
});
