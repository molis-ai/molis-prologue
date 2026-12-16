import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/* ---- Anthropic 兼容线：一个 tool_use 块到 content_block_stop 就是完整的。 ---- */
const aTool = (index: number, id: string, name: string, args: Record<string, unknown>) => [
  `data: {"type":"content_block_start","index":${index},"content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":{}}}\n`,
  `data: {"type":"content_block_delta","index":${index},"delta":{"type":"input_json_delta","partial_json":${JSON.stringify(JSON.stringify(args))}}}\n`,
  `data: {"type":"content_block_stop","index":${index}}\n`,
];
const aText = (index: number, text: string) => [
  `data: {"type":"content_block_start","index":${index},"content_block":{"type":"text","text":""}}\n`,
  `data: {"type":"content_block_delta","index":${index},"delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  `data: {"type":"content_block_stop","index":${index}}\n`,
];
const A_STOP = 'data: {"type":"message_stop"}\n';
const A_START = { protocol: "anthropic-compatible" as const, endpoint: "https://a.example/v1/messages", model: "m" };

/* ---- OpenAI 兼容线：一个调用只有在下一个下标开始时才知道结束了。 ---- */
const oCall = (index: number, id: string, name: string, args: Record<string, unknown>) =>
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":${index},"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
    JSON.stringify(args),
  )}}}]}}]}\n`;
const oSay = (text: string) => `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`;
const O_DONE = "data: [DONE]\n";
const O_START = { protocol: "openai-compatible" as const, endpoint: "https://o.example/v1", model: "m" };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

/** 一个「等到 `open` 才放行」的闸，带超时，超时就把原因抛出来。 */
function latch(label: string, ms = 3_000) {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    open: () => open(),
    wait: () =>
      Promise.race([
        opened,
        sleep(ms).then(() => {
          throw new Error(`${label} did not happen while the model was still streaming`);
        }),
      ]),
  };
}

/**
 * 包一层 Host：前 `keep` 帧照常交出去，**后面的攥着**，等 `gate` 放行才交——
 * 这一段时间里模型「还在说话」。提前开跑的读只能落在这一段里。
 */
function gatedHost(
  inner: PrologueHost,
  keep: number,
  gate: () => Promise<void>,
  marks: { streamEndedAt?: number },
): PrologueHost {
  return {
    ...inner,
    async executeModelNetwork(input) {
      let delivered = 0;
      const held: string[] = [];
      const outcome = await inner.executeModelNetwork({
        ...input,
        onFrame: (frame: string) => {
          if (delivered < keep) {
            delivered += 1;
            input.onFrame(frame);
            return;
          }
          held.push(frame);
        },
      });
      if (held.length > 0) {
        await gate();
        for (const frame of held) input.onFrame(frame);
      }
      // 只记**第一轮**的结束：后面几轮也走这里，不能把它盖掉。
      marks.streamEndedAt ??= Date.now();
      return outcome;
    },
  };
}

async function boot(input: {
  readonly turns: readonly (readonly string[])[];
  readonly keep: number;
  readonly gate: () => Promise<void>;
  readonly marks: { streamEndedAt?: number };
}) {
  const probe: MemoryHostPrepareProbe = {};
  const inner = createMemoryHost(
    {
      script: { turns: input.turns.map((frames) => ({ frames: [...frames] })) },
      files: { "a.ts": "export const a = 1;\n", "b.ts": "export const b = 2;\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host: gatedHost(inner, input.keep, input.gate, input.marks),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const start = (target: { protocol: "anthropic-compatible" | "openai-compatible"; endpoint: string; model: string }, text: string) => ({
    ...target,
    credentialRef: cred.ref,
    messages: [{ role: "user" as const, text }],
  });
  return { runtime, grant, probe, start };
}

/** 记录每次工具执行的时刻与顺序的执行器。 */
function recordingRunner(log: { name: string; at: number }[], onRead?: () => void): ToolRunner {
  return async ({ registration, args }) => {
    log.push({ name: registration.name, at: Date.now() });
    if (registration.name === "read") {
      onRead?.();
      await sleep(5);
      return `content of ${String(args.path)}`;
    }
    if (registration.name === "write") return `wrote ${String(args.path)}`;
    return "ok";
  };
}

const key = (label: string) => `${label}-${Math.random()}`.replace(".", "-");

describe("流式边收边跑：不改世界的调用在流还没结束时就开跑", () => {
  it("动态读按动作并发，串行动作隔开两组，同参仍取新值且微压缩保留原结果", async () => {
    const second = latch("second fresh read");
    const name = "read-capability";
    const call = (index: number, action: string) => aTool(index, "c" + (index + 1), name, { action });
    const { runtime, grant, start, probe } = await boot({
      turns: [
        [...call(0, "status"), ...call(1, "status"), ...call(2, "serial"), ...call(3, "status"),
          ...aTool(4, "c5", "read", { path: "a.ts" }), A_STOP],
        [...aText(0, "done"), A_STOP],
      ],
      // 模型只先交出前两条。第二条开始后才放行剩余帧。
      keep: 6, marks: {}, gate: second.wait,
    });
    try {
      const decisions: unknown[] = [];
      const trace: string[] = [];
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create({ pack: { id: "fresh", config: {
          context: { microCompaction: { keepRecentTurns: 0, minBytes: 1, stepTurns: 1 } },
        } } }),
        rootRef: grant.ref, start: start(A_START, "check status"),
        agent: { idempotencyKey: "fresh-reads", mode: "plan", toolNames: [name, "read"] },
        tools: [{
          registration: {
            name, description: "read current state", effectKind: "read", timeoutMs: 5000,
            parameters: { type: "object", properties: { action: { type: "string" } } },
            concurrentRead: args => { decisions.push(args.action); return args.action === "status"; },
          },
          async run({ callId }) {
            trace.push("start " + callId);
            if (callId === "c1") await second.wait();
            if (callId === "c2") second.open();
            if (callId === "c3") await new Promise<void>(resolve => setImmediate(resolve));
            trace.push("end " + callId);
            return "fresh-" + callId;
          },
        }],
      });
      expect((await waitTerminal(run, seen)).type).toBe("completed");
      expect(decisions).toEqual(["status", "status", "serial", "status"]);
      expect(trace).toEqual(["start c1", "start c2", "end c2", "end c1", "start c3", "end c3", "start c4", "end c4"]);
      const results = seen.filter(event => event.type === "tool-result");
      expect(results.map(r => [r.callId, r.group, r.rereadable, r.outcome])).toEqual([
        ["c1", 1, undefined, "returned"], ["c2", 1, undefined, "returned"], ["c3", undefined, undefined, "returned"],
        ["c4", 2, undefined, "returned"], ["c5", 2, true, "returned"],
      ]);
      const next = probe.bodies?.[1];
      expect(next).toMatch(/fresh-c1.*fresh-c2.*fresh-c3.*fresh-c4/u);
      expect(next).toContain("observation compacted: read (c5)");
    } finally { await runtime.shutdown(); }
  });

  it("anthropic：read 在流结束前开跑；事件顺序不变；下一轮请求体带着它的结果", async () => {
    const started = latch("the read");
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, probe, start } = await boot({
      // 前三帧是那个 tool_use 块（start / delta / stop），后面的正文攥着。
      turns: [[...aTool(0, "c1", "read", { path: "a.ts" }), ...aText(1, "tail"), A_STOP], [...aText(0, "done"), A_STOP]],
      keep: 3,
      marks,
      gate: started.wait,
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "look"),
      agent: { idempotencyKey: key("a-read"), mode: "plan" },
      runTool: recordingRunner(log, started.open),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log.map((one) => one.name)).toEqual(["read"]);
    expect(log[0]!.at).toBeLessThanOrEqual(marks.streamEndedAt!);
    // 外面看到的顺序一个字不变：先 tool-call，再流里后半段的正文，最后才是 tool-result。
    const atCall = seen.findIndex((one) => one.type === "tool-call");
    const atTail = seen.findIndex((one) => one.type === "text-delta" && one.text === "tail");
    const atResult = seen.findIndex((one) => one.type === "tool-result");
    expect(atCall).toBeGreaterThanOrEqual(0);
    expect(atTail).toBeGreaterThan(atCall);
    expect(atResult).toBeGreaterThan(atTail);
    const result = seen[atResult] as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toContain("content of a.ts");
    expect(probe.bodies?.[1] ?? "").toContain("content of a.ts");
    await runtime.shutdown();
  }, 20_000);

  it("anthropic：两条读连着，都在流结束前开跑，且按序", async () => {
    let reads = 0;
    const both = latch("both reads");
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      turns: [
        [...aTool(0, "c1", "read", { path: "a.ts" }), ...aTool(1, "c2", "read", { path: "b.ts" }), ...aText(2, "tail"), A_STOP],
        [...aText(0, "done"), A_STOP],
      ],
      keep: 6,
      marks,
      gate: both.wait,
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "look"),
      agent: { idempotencyKey: key("a-two"), mode: "plan" },
      runTool: recordingRunner(log, () => {
        reads += 1;
        if (reads === 2) both.open();
      }),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log.map((one) => one.name)).toEqual(["read", "read"]);
    expect(log[1]!.at).toBeLessThanOrEqual(marks.streamEndedAt!);
    const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results.map((one) => one.callId)).toEqual(["c1", "c2"]);
    await runtime.shutdown();
  }, 20_000);

  it("openai：第一个调用在第二个下标开始时就发出并开跑；tool-call 只发一次", async () => {
    const first = latch("the first read");
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      // 第二帧（下标 1 的增量）一到，下标 0 就完整了；后面的攥着。
      turns: [[oCall(0, "c1", "read", { path: "a.ts" }), oCall(1, "c2", "read", { path: "b.ts" }), oSay("tail"), O_DONE], [oSay("done"), O_DONE]],
      keep: 2,
      marks,
      gate: first.wait,
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(O_START, "look"),
      agent: { idempotencyKey: key("o-two"), mode: "plan" },
      runTool: recordingRunner(log, first.open),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log.map((one) => one.name)).toEqual(["read", "read"]);
    expect(log[0]!.at).toBeLessThanOrEqual(marks.streamEndedAt!);
    const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results.map((one) => one.callId)).toEqual(["c1", "c2"]);
    expect(seen.filter((one) => one.type === "tool-call")).toHaveLength(2);
    await runtime.shutdown();
  }, 20_000);

  it("[写, 读] 那一批一个都不提前：顺序是合同，读可能依赖前面那条写", async () => {
    let readStarted = false;
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      turns: [
        [...aTool(0, "w1", "write", { path: "a.ts", text: "changed" }), ...aTool(1, "r1", "read", { path: "a.ts" }), A_STOP],
        [...aText(0, "done"), A_STOP],
      ],
      keep: 6,
      marks,
      // 给它 400ms：要是读提前开跑了，这一段里就会看见。
      gate: async () => {
        await sleep(400);
        expect(readStarted).toBe(false);
      },
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "edit"),
      agent: { idempotencyKey: key("a-prefix"), mode: "build" },
      runTool: recordingRunner(log, () => {
        readStarted = true;
      }),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log.map((one) => one.name)).toEqual(["write", "read"]);
    expect(log[0]!.at).toBeGreaterThanOrEqual(marks.streamEndedAt!);
    await runtime.shutdown();
  }, 20_000);

  it("预算核不过就不提前：原路照常报超限，执行器一次都没被叫到", async () => {
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      turns: [[...aTool(0, "c1", "read", { path: "a.ts" }), A_STOP], [...aText(0, "done"), A_STOP]],
      keep: 3,
      marks,
      gate: () => sleep(50),
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "look"),
      agent: { idempotencyKey: key("a-budget"), mode: "plan", budget: { maxToolCalls: 0 } },
      runTool: recordingRunner(log),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log).toEqual([]);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }> | undefined;
    expect(result?.errorCode).toBe("AGENT_BUDGET_EXCEEDED");
    await runtime.shutdown();
  }, 20_000);

  it("并发读因预算不足未能提前启动，流后补位不再判断同一调用", async () => {
    const name = "read-status";
    const { runtime, grant, start } = await boot({
      turns: [[...aTool(0, "c1", name, {}), ...aTool(1, "c2", name, {}), A_STOP], [...aText(0, "done"), A_STOP]],
      keep: 6, marks: {}, gate: async () => {},
    });
    try {
      let checks = 0;
      const executed: (string | undefined)[] = [];
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: grant.ref, start: start(A_START, "check status"),
        agent: { idempotencyKey: "read-budget", mode: "plan", toolNames: [name], budget: { maxToolCalls: 1 } },
        tools: [{
          registration: {
            name, description: "read current state", effectKind: "read", timeoutMs: 5000,
            parameters: { type: "object" }, concurrentRead: () => ++checks <= 2,
          },
          async run({ callId }) { executed.push(callId); return "ok"; },
        }],
      });
      expect((await waitTerminal(run, seen)).type).toBe("completed");
      expect(checks).toBe(2);
      expect(executed).toEqual(["c1"]);
      expect(seen.filter(e => e.type === "tool-result")).toMatchObject([
        { callId: "c1", outcome: "returned" },
        { callId: "c2", outcome: "failed", errorCode: "AGENT_BUDGET_EXCEEDED" },
      ]);
    } finally { await runtime.shutdown(); }
  });

  it("discards the read receipt if a completed early read never reaches the retained reply", async () => {
    const read = latch("the built-in read");
    let cancel!: () => Promise<void>;
    const { runtime, grant, start } = await boot({
      turns: [[...aTool(0, "pre", "read", { path: "a.ts" }), ...aText(1, "tail"), A_STOP]],
      keep: 3, marks: {}, gate: async () => {
        await read.wait();
        // Let the tool-after result drain while the model is still gated.
        await new Promise<void>(resolve => setImmediate(resolve));
        void cancel();
      },
    });
    try {
      let completed = false;
      runtime.hooks.register({ id: "read-finished", event: "tool-after", toolFilter: ["read"],
        handler() { completed = true; read.open(); return { kind: "allow" }; } });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: grant.ref, start: start(A_START, "look"),
        agent: { idempotencyKey: key("read-late"), mode: "plan" },
      });
      cancel = () => run.cancel();
      const seen: ModelEvent[] = [];
      expect((await waitTerminal(run, seen)).type).toBe("cancelled");
      expect(completed).toBe(true);
      expect(seen.find(e => e.type === "tool-result")).toMatchObject({ errorCode: "TOOL_INTERRUPTED" });
      expect.soft(runtime.workspace.observedOn(grant.ref).seen("a.ts")).toBeUndefined();
      const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build", requireObserved: true });
      await expect(mutator.preparePatch({ path: "a.ts", nextText: "discarded" })).rejects.toMatchObject({ code: "WORKSPACE_NOT_OBSERVED" });
    } finally { await runtime.shutdown(); }
  }, 20000);

  it("提前开跑之后这一跑被取消：占位说清「开跑过、结果丢了」，不说「什么都没跑」", async () => {
    const started = latch("the read");
    let cancel: () => Promise<void> = async () => undefined;
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      turns: [[...aTool(0, "c1", "read", { path: "a.ts" }), ...aText(1, "tail"), A_STOP]],
      keep: 3,
      marks,
      gate: async () => {
        await started.wait();
        // **不等它结清**：取消要等循环收尾，循环要等这次 Host 调用返回，而这次调用正卡在这个闸上。
        void cancel();
      },
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "look"),
      agent: { idempotencyKey: key("a-cancel"), mode: "plan" },
      runTool: recordingRunner(log, started.open),
    });
    cancel = () => run.cancel();
    expect((await waitTerminal(run, seen)).type).toBe("cancelled");
    const placeholder = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }> | undefined;
    expect(placeholder?.errorCode).toBe("TOOL_INTERRUPTED");
    expect(placeholder?.text).toContain("already started");
    expect(placeholder?.text).not.toContain("Nothing ran");
    await runtime.shutdown();
  }, 20_000);

  it("合法的读在前、没摆出来的名字在后（113-7 HP-03）：读照提前开跑、结果留着；那一条只回一条失败，不作废整批", async () => {
    const started = latch("the read");
    const marks: { streamEndedAt?: number } = {};
    const { runtime, grant, start } = await boot({
      turns: [
        [...aTool(0, "ok", "read", { path: "a.ts" }), ...aTool(1, "bad", "secret_unknown_tool", { x: 1 }), A_STOP],
        [...aText(0, "done"), A_STOP],
      ],
      keep: 3,
      marks,
      gate: started.wait,
    });
    const log: { name: string; at: number }[] = [];
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: start(A_START, "look"),
      agent: { idempotencyKey: key("a-rejected"), mode: "plan" },
      runTool: recordingRunner(log, started.open),
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(log.map((one) => one.name)).toEqual(["read"]);
    const read = seen.find((one) => one.type === "tool-result" && one.callId === "ok") as Extract<ModelEvent, { type: "tool-result" }> | undefined;
    expect(read?.outcome).toBe("returned");
    const refused = seen.find((one) => one.type === "tool-result" && one.callId === "bad") as Extract<ModelEvent, { type: "tool-result" }> | undefined;
    expect(refused).toMatchObject({ outcome: "failed", errorCode: "AGENT_TOOL_NOT_ALLOWED" });
    expect(seen.filter((one) => one.type === "model-response-repair")).toHaveLength(0);
    await runtime.shutdown();
  }, 20_000);
});
