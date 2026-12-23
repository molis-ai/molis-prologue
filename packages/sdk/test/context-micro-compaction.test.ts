import { describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_MICRO_COMPACTION,
  isTerminalEventType,
  microCompactObservations,
  type ModelEvent,
  type ScenarioPack,
  type ToolRunner,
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

type Rec = { kind: string; text?: string; name?: string; callId?: string; preserve?: boolean; retained?: boolean; rereadable?: boolean; role?: string; imageRef?: { kind: "resource"; id: string; revision: number } };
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

  it("改世界那一笔的回执（rereadable: false）不收；能再读的照收", () => {
    const receipt = { kind: "tool-result", name: "save", callId: "s1", text: "r".repeat(2_000), rereadable: false };
    const records: Rec[] = [{ kind: "assistant-tools", text: "" }, receipt, ...turn(1), ...turn(2), ...turn(3)];
    const out = microCompactObservations(records, { keepRecentTurns: 1, minBytes: 512 });
    expect(out[1]?.text).toBe("r".repeat(2_000));
    expect(out[3]?.text).toContain("observation compacted: read (c1)");
    const readable = microCompactObservations([{ ...receipt, rereadable: true }, ...turn(1), ...turn(2)] as Rec[], { keepRecentTurns: 1, minBytes: 512 });
    expect(readable[0]?.text).toContain("observation compacted: save (s1)");
  });

  it("默认：最近 4 轮、512 字节以下不收、步长 4 轮分批收", () => {
    expect(DEFAULT_MICRO_COMPACTION).toEqual({ keepRecentTurns: 4, minBytes: 512, stepTurns: 4 });
  });

  it("阶梯分批（stepTurns: 4）：第 1~7 轮零改写，第 8 轮一次收前 4 轮，第 9~11 轮切点冻结保前缀稳定", () => {
    const mk = (n: number): Rec[] => [{ kind: "text", role: "user", text: "go" }, ...Array.from({ length: n }, (_, i) => turn(i + 1)).flat()];
    // 6 轮、7 轮未凑满 1 个步长批次（eligible < 4）：原样返回，不破坏前缀。
    const six = mk(6);
    expect(microCompactObservations(six, DEFAULT_MICRO_COMPACTION)).toBe(six);
    const seven = mk(7);
    expect(microCompactObservations(seven, DEFAULT_MICRO_COMPACTION)).toBe(seven);
    // 8 轮（eligible = 4）：一次把前 4 轮收成标记，后 4 轮全文。
    const eight = microCompactObservations(mk(8), DEFAULT_MICRO_COMPACTION).filter((one) => one.kind === "tool-result");
    expect(eight.slice(0, 4).every((one) => one.text?.includes("observation compacted"))).toBe(true);
    expect(eight.slice(4).every((one) => one.text === "y".repeat(2_000))).toBe(true);
    // 10 轮（eligible = 6 → floor(6/4)*4 = 4）：切点仍停在 4，前 8 轮前缀字节级不变！
    const ten = microCompactObservations(mk(10), DEFAULT_MICRO_COMPACTION).filter((one) => one.kind === "tool-result");
    expect(ten.slice(0, 4).every((one) => one.text?.includes("observation compacted"))).toBe(true);
    expect(ten.slice(4).every((one) => one.text === "y".repeat(2_000))).toBe(true);
  });

  it("微压缩旧观察时同步过期并清除旧 imageRef（即使正文短于 minBytes），最近窗口保留 imageRef", () => {
    const imgRef = (n: number) => ({ kind: "resource" as const, id: `win-${n}`, revision: 1 });
    const shotTurn = (n: number): Rec[] => [
      { kind: "assistant-tools", text: "" },
      { kind: "tool-result", name: "surface-observe", callId: `s${n}`, text: "captured window", imageRef: imgRef(n) },
    ];
    const records: Rec[] = [{ kind: "text", role: "user", text: "inspect" }, ...shotTurn(1), ...shotTurn(2), ...shotTurn(3)];
    const out = microCompactObservations(records, { keepRecentTurns: 1, minBytes: 512, stepTurns: 1 });
    const results = out.filter((one) => one.kind === "tool-result");
    // 旧两轮：即使正文只有 15 字节（< 512），因携带 imageRef 仍被微压并清除 imageRef。
    expect(results[0]?.imageRef).toBeUndefined();
    expect("imageRef" in (results[0] ?? {})).toBe(false);
    expect(results[0]?.text).toContain("image expired");
    expect(results[1]?.imageRef).toBeUndefined();
    expect(results[1]?.text).toContain("image expired");
    // 最近一轮原样保留 imageRef 与原文。
    expect(results[2]?.imageRef).toEqual(imgRef(3));
    expect(results[2]?.text).toBe("captured window");
    // 原数组一字不改。
    expect(records[2]?.imageRef).toEqual(imgRef(1));
  });
});

async function runReads(count: number, config?: { keepRecentTurns?: number; minBytes?: number; stepTurns?: number },
  perRun?: { keepRecentTurns?: number; minBytes?: number; stepTurns?: number }) {
  const probe: MemoryHostPrepareProbe = {};
  const turns = [...Array.from({ length: count }, (_, i) => readCall(`c${i + 1}`)), says("done")];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: turns.map((one) => ({ frames: [...one.frames] })) }, files: { "a.ts": BIG } }, probe),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    config: {
      agent: { maxTurns: Math.max(12, count + 2) },
      ...(config === undefined ? {} : { context: { microCompaction: config } }),
    },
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
    ...(perRun === undefined ? {} : { context: { microCompaction: perRun } }),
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

const callTool = (id: string, name: string, args: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(args)}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

/** 先改一次（App 的 save，放行规则直接跑），再读五次，最后回答。 */
async function saveThenReads() {
  const probe: MemoryHostPrepareProbe = {};
  const receipt = `saved record r-42 at version 7. Outcome is final; do not call save again for this request.\n${"p".repeat(1_500)}`;
  const saves: string[] = [];
  const save: ToolRunner = async (call) => { saves.push(JSON.stringify(call.args)); return receipt; };
  const pack: ScenarioPack = { id: "app-records", needs: { hostCapabilities: [] },
    permissions: { tools: ["save"], network: [], paths: [] }, memory: { scope: "session", write: "deny" },
    roster: [{ role: "assistant", skills: [], writes: true }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    };
    const registration = { name: "save", description: "save a record",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
      effectKind: "external_send" as const, timeoutMs: 5000 } as const;
  const turns = [callTool("s1", "save", JSON.stringify({ id: "r-42" })), ...Array.from({ length: 7 }, (_, i) => readCall(`c${i + 1}`)), says("done")];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: turns.map((one) => ({ frames: [...one.frames] })) }, files: { "a.ts": BIG } }, probe),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    config: { agent: { maxTurns: 12 } },
    rules: [{ source: "runtime", effect: "allow", match: { what: "tool", name: "save" } }],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create({ pack, tools: [{ registration, run: save }] }),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "save it, then read many times" }],
    },
    agent: { idempotencyKey: `micro-save-${Math.random()}`.replace(".", "-"), mode: "build", toolNames: ["save", "read"] },
  });
  const end = await new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  return { runtime, seen, end, bodies: probe.bodies ?? [], saves, receipt };
}

describe("每轮发出前的微压缩（经 Agent 循环）", () => {
  it("读八次（默认阶梯 stepTurns=4）：前七次零改写保前缀，第八次后前四次批收、后四次全文；事件账八条全文都在", async () => {
    const { runtime, seen, end, bodies } = await runReads(8);
    expect(end.type).toBe("completed");
    const last = bodies.at(-1) ?? "";
    expect(count(last, "observation compacted: read")).toBe(4);
    expect(count(last, "xxxxxxxxxx")).toBeGreaterThanOrEqual(4);
    // 第七次请求（已有 6 轮观察，未满一批步长）还什么都不收。
    expect(count(bodies[6] ?? "", "observation compacted")).toBe(0);
    // 事件账：八条工具结果原样。
    const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results).toHaveLength(8);
    expect(results.every((one) => one.text.includes("xxxxxxxxxx") && !one.text.includes("compacted"))).toBe(true);
    await runtime.shutdown();
  });

  it("改了一次再读七次：最后一次请求里那笔修改的回执全文还在，旧的读批收成标记；修改只发生一次", async () => {
    const { runtime, end, bodies, saves, receipt } = await saveThenReads();
    expect(end.type).toBe("completed");
    expect(saves).toHaveLength(1);
    const last = bodies.at(-1) ?? "";
    expect(last).toContain("saved record r-42 at version 7");
    expect(last).toContain("do not call save again");
    expect(count(last, "p".repeat(1_500))).toBe(1);
    expect(last).not.toContain("observation compacted: save");
    // 前 4 轮里的 1 笔 save（rereadable: false）保留，其余 3 笔旧读批收成标记。
    expect(count(last, "observation compacted: read")).toBe(3);
    expect(receipt.length).toBeGreaterThan(512);
    await runtime.shutdown();
  });

  it("App 配 keepRecentTurns: 1, stepTurns: 1：逐轮滚动，只有最近一次全文", async () => {
    const { runtime, end, bodies } = await runReads(4, { keepRecentTurns: 1, stepTurns: 1 });
    expect(end.type).toBe("completed");
    expect(count(bodies.at(-1) ?? "", "observation compacted: read")).toBe(3);
    await runtime.shutdown();
  });

  it("单次 Run 自己说了算：盖过 Runtime 配置，没写的项沿用配置", async () => {
    const kept = await runReads(8, { keepRecentTurns: 1, stepTurns: 1 }, { minBytes: 100_000 });
    expect(kept.end.type).toBe("completed");
    expect(count(kept.bodies.at(-1) ?? "", "observation compacted")).toBe(0);
    await kept.runtime.shutdown();
    // Only `keepRecentTurns` is the run's; `stepTurns: 1` still comes from the Runtime.
    const partial = await runReads(4, { stepTurns: 1 }, { keepRecentTurns: 2 });
    expect(count(partial.bodies.at(-1) ?? "", "observation compacted: read")).toBe(2);
    await partial.runtime.shutdown();
  });

  it("单次 Run 给了非法值：开跑前拒绝，一次模型请求也不发", async () => {
    await expect(runReads(1, undefined, { minBytes: -1 })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
  });

  it("minBytes 抬高到观察之上：什么都不收", async () => {
    const { runtime, end, bodies } = await runReads(8, { minBytes: 100_000 });
    expect(end.type).toBe("completed");
    expect(count(bodies.at(-1) ?? "", "observation compacted")).toBe(0);
    await runtime.shutdown();
  });

  it("非有限数值（NaN / Infinity）不会把最近轮次全部抹掉，且 createRuntime 拒绝非法 microCompaction 配置", async () => {
    const records: Rec[] = [{ kind: "text", role: "user", text: "go" }, ...turn(1), ...turn(2), ...turn(3), ...turn(4)];
    for (const bad of [
      { keepRecentTurns: 2, minBytes: 512, stepTurns: Number.NaN },
      { keepRecentTurns: 2, minBytes: 512, stepTurns: Number.POSITIVE_INFINITY },
      { keepRecentTurns: Number.NaN, minBytes: 512, stepTurns: 1 },
      { keepRecentTurns: 2, minBytes: Number.NaN, stepTurns: 1 },
    ]) {
      const results = microCompactObservations(records, bad).filter((one) => one.kind === "tool-result");
      // 无论传入 NaN 还是 Infinity，最近两轮绝不被误压！
      expect(results.slice(-2).every((one) => one.text === "y".repeat(2_000))).toBe(true);
    }

    for (const invalid of [
      { stepTurns: 0 },
      { stepTurns: -2 },
      { stepTurns: Number.NaN },
      { stepTurns: Number.POSITIVE_INFINITY },
      { keepRecentTurns: -1 },
      { keepRecentTurns: 1.5 },
      { minBytes: -10 },
    ]) {
      let code: string | undefined;
      try {
        await createRuntime({
          app: APP,
          host: createMemoryHost({}),
          config: { context: { microCompaction: invalid } },
        });
      } catch (error) {
        code = (error as { code?: string }).code;
      }
      expect(code).toBe("RUNTIME_OPTIONS_INVALID");
    }
  });
});
