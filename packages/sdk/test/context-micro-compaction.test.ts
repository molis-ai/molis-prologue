import { describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_MICRO_COMPACTION,
  isTerminalEventType,
  microCompactObservations,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const BIG = `${"x".repeat(1_000)}\n`;
const says = (text: string) => ({
  frames: [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});
const readCall = (id: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

type Rec = { kind: string; text?: string; name?: string; callId?: string; preserve?: boolean; retained?: boolean; role?: string };
const turn = (n: number, size = 2_000): Rec[] => [
  { kind: "assistant-tools", text: "" },
  { kind: "tool-result", name: "read", callId: `c${n}`, text: "y".repeat(size) },
];

describe("microCompactObservations（纯函数）", () => {
  it("最近 N 轮全文，更早的大观察收成标记；标记里没有原文", () => {
    const records: Rec[] = [{ kind: "text", role: "user", text: "go" }, ...turn(1), ...turn(2), ...turn(3), ...turn(4), ...turn(5), ...turn(6)];
    const out = microCompactObservations(records, { keepRecentTurns: 4, minBytes: 512 });
    const results = out.filter((one) => one.kind === "tool-result");
    expect(results.slice(0, 2).every((one) => one.text?.startsWith("[observation compacted: read (c"))).toBe(true);
    expect(results.slice(2).every((one) => one.text === "y".repeat(2_000))).toBe(true);
    expect(results[0]?.text).toContain("c1");
    expect(results[0]?.text).toContain("KB");
    expect(results[0]?.text).not.toContain("yyyy");
    // 原数组一字不改。
    expect(records[2]?.text).toBe("y".repeat(2_000));
    expect(out[0]).toBe(records[0]);
  });

  it("轮数还不够、或都是小观察：原样返回同一份", () => {
    const few: Rec[] = [...turn(1), ...turn(2)];
    expect(microCompactObservations(few, { keepRecentTurns: 4, minBytes: 512 })).toBe(few);
    const small: Rec[] = [...turn(1, 100), ...turn(2, 100), ...turn(3, 100)];
    expect(microCompactObservations(small, { keepRecentTurns: 1, minBytes: 512 })).toBe(small);
  });

  it("preserve / retained 的记录不碰；人的话和助手的话不碰", () => {
    const records: Rec[] = [
      { kind: "tool-result", name: "read", callId: "kept", text: "z".repeat(2_000), preserve: true },
      { kind: "text", role: "user", text: "u".repeat(2_000) },
      ...turn(1),
      ...turn(2),
    ];
    const out = microCompactObservations(records, { keepRecentTurns: 1, minBytes: 512 });
    expect(out[0]?.text).toBe("z".repeat(2_000));
    expect(out[1]?.text).toBe("u".repeat(2_000));
    expect(out[3]?.text).toContain("observation compacted");
    expect(out[5]?.text).toBe("y".repeat(2_000));
  });

  it("默认：最近 4 轮、512 字节以下不收", () => {
    expect(DEFAULT_MICRO_COMPACTION).toEqual({ keepRecentTurns: 4, minBytes: 512 });
  });
});

async function runReads(count: number, config?: { keepRecentTurns?: number; minBytes?: number }) {
  const probe: MemoryHostPrepareProbe = {};
  const turns = [...Array.from({ length: count }, (_, i) => readCall(`c${i + 1}`)), says("done")];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: turns.map((one) => ({ frames: [...one.frames] })) }, files: { "a.ts": BIG } }, probe),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(config === undefined ? {} : { config: { context: { microCompaction: config } } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "read it many times" }],
    },
    agent: { idempotencyKey: `micro-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  const end = await new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  return { runtime, seen, end, bodies: probe.bodies ?? [] };
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("每轮发出前的微压缩（经 Agent 循环）", () => {
  it("读六次：最后一次请求里前两次是标记、后四次全文；事件账六条全文都在", async () => {
    const { runtime, seen, end, bodies } = await runReads(6);
    expect(end.type).toBe("completed");
    const last = bodies.at(-1) ?? "";
    expect(count(last, "observation compacted: read")).toBe(2);
    expect(count(last, "xxxxxxxxxx")).toBeGreaterThanOrEqual(4);
    // 第五次请求（已有 4 轮观察）还什么都不收。
    expect(count(bodies[4] ?? "", "observation compacted")).toBe(0);
    // 事件账：六条工具结果原样。
    const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results).toHaveLength(6);
    expect(results.every((one) => one.text.includes("xxxxxxxxxx") && !one.text.includes("compacted"))).toBe(true);
    await runtime.shutdown();
  });

  it("App 配 keepRecentTurns: 1：只有最近一次全文", async () => {
    const { runtime, end, bodies } = await runReads(4, { keepRecentTurns: 1 });
    expect(end.type).toBe("completed");
    expect(count(bodies.at(-1) ?? "", "observation compacted: read")).toBe(3);
    await runtime.shutdown();
  });

  it("minBytes 抬高到观察之上：什么都不收", async () => {
    const { runtime, end, bodies } = await runReads(6, { minBytes: 100_000 });
    expect(end.type).toBe("completed");
    expect(count(bodies.at(-1) ?? "", "observation compacted")).toBe(0);
    await runtime.shutdown();
  });
});
