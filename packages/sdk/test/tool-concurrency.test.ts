import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  resolveModuleConfig,
  type ModelEvent,
  type ModuleConfig,
  type Run,
  type ToolRunner,
} from "../src/index.js";
import { clipHeadTail } from "../src/tool/core/head-tail.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

/**
 * 同一轮里可并发的读调用同时飞（113-7 `T-04` / `D-63`），观察头 + 尾截断（`T-05`）。
 *
 * 结果与顺序一字不变、写从不并排飞、预算 / 取消 / 对账照旧，变的只有等待时间。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FILES = { "a.ts": "a\n", "b.ts": "b\n", "c.ts": "c\n", "d.ts": "d\n", "e.ts": "e\n", "f.ts": "f\n" };

/** 一条 OpenAI 兼容回复里带一批工具调用。 */
function batch(calls: readonly { id: string; name: string; args: Record<string, unknown> }[]) {
  const entries = calls.map((call, index) => ({ index, id: call.id, function: { name: call.name, arguments: JSON.stringify(call.args) } }));
  return { frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: entries } }] })}\n`, "data: [DONE]\n"] };
}
const says = (text: string) => ({ frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`, "data: [DONE]\n"] });
const read = (id: string, path: string) => ({ id, name: "read", args: { path } });
const write = (id: string, path: string) => ({ id, name: "write", args: { path, text: "changed\n" } });

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type ToolResult = Extract<ModelEvent, { type: "tool-result" }>;

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

/** 记下每条调用什么时候开始、什么时候结束，以及最多同时有几条在飞。 */
function tracker(delays: Readonly<Record<string, number>> = {}, onStart?: (path: string) => Promise<void> | void) {
  const trace: string[] = [];
  let active = 0;
  const peak = { value: 0 };
  const runner: ToolRunner = async ({ registration, args }) => {
    const path = String(args.path);
    trace.push(`start ${registration.name} ${path}`);
    active += 1;
    peak.value = Math.max(peak.value, active);
    await onStart?.(path);
    await sleep(delays[path] ?? 1);
    active -= 1;
    trace.push(`end ${registration.name} ${path}`);
    if (registration.effectKind === "read") return `content of ${path}`;
    return `wrote ${path}`;
  };
  return { trace, peak, runner };
}

async function agent(input: {
  readonly turns: readonly ReturnType<typeof batch>[];
  readonly runTool: ToolRunner;
  readonly config?: ModuleConfig;
  readonly packConfig?: { tool: { maxTimeoutMs: number; quickTimeoutMs: number } };
  readonly maxToolCalls?: number;
  readonly onEvent?: (event: ModelEvent, run: Run) => void;
}) {
  const probe: MemoryHostPrepareProbe = {};
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) }, files: FILES }, probe),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    ...(input.config === undefined ? {} : { config: input.config }),
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(input.packConfig ? { pack: { id: "timed", config: input.packConfig } } : {}),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "look around" }],
    },
    agent: {
      idempotencyKey: `conc-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(input.maxToolCalls === undefined ? {} : { budget: { maxToolCalls: input.maxToolCalls } }),
    },
    runTool: input.runTool,
  });
  const seen: ModelEvent[] = [];
  if (input.onEvent !== undefined) run.subscribe((event) => input.onEvent!(event, run));
  const terminal = await waitTerminal(run, seen);
  const results = seen.filter((one): one is ToolResult => one.type === "tool-result");
  return { runtime, probe, seen, terminal, results };
}

/** 事件里和工具有关的那几样，原样（不删字段）比较。 */
function toolEvents(seen: readonly ModelEvent[]): readonly unknown[] {
  return seen.filter((one) => one.type === "tool-call" || one.type === "tool-result");
}

describe("Agent 循环：读抛 EFFECT_RECONCILE_REQUIRED 不停跑（R4-06，底线 #3）", () => {
  it("读的那一条回失败、原码照给模型，同一批后面的写照跑，这一跑照常跑完", async () => {
    const runTool: ToolRunner = async ({ registration, args }) => {
      if (registration.effectKind === "read" && args.path === "a.ts") {
        const error = new Error("read result unknown") as Error & { code: string };
        error.code = "EFFECT_RECONCILE_REQUIRED";
        throw error;
      }
      return registration.effectKind === "read" ? `content of ${String(args.path)}` : `wrote ${String(args.path)}`;
    };
    const f = await agent({ turns: [batch([read("c1", "a.ts"), write("c2", "b.ts")]), says("done")], runTool });
    try {
      expect(f.terminal.type).toBe("completed");
      expect(f.results.map((one) => [one.callId, one.outcome, one.errorCode])).toEqual([
        ["c1", "failed", "EFFECT_RECONCILE_REQUIRED"],
        ["c2", "returned", undefined],
      ]);
      expect(f.runtime.effects.openEffects()).toEqual([]);
    } finally {
      await f.runtime.shutdown();
    }
  });
});

describe("Agent 循环：只读且幂等的调用同时飞，结果按原序交回", () => {
  it("乱序完成仍按模型给的顺序发事件、写历史；四条同飞，标同一个并发段", async () => {
    // Wait for all four runners, then release their actual results in reverse order.
    const paths = ["a.ts", "b.ts", "c.ts", "d.ts"];
    const gates = paths.map(() => Promise.withResolvers<void>());
    let arrivals = 0;
    const t = tracker({}, path => {
      if (++arrivals === paths.length) gates.at(-1)!.resolve();
      return gates[paths.indexOf(path)]!.promise;
    });
    const f = await agent({
      turns: [batch([read("c1", "a.ts"), read("c2", "b.ts"), read("c3", "c.ts"), read("c4", "d.ts")]), says("done")],
      runTool: async call => {
        const value = await t.runner(call);
        gates[paths.indexOf(String(call.args.path)) - 1]?.resolve();
        return value;
      },
    });
    expect(f.terminal.type).toBe("completed");
    expect(t.peak.value).toBe(4);
    // 完成的先后是反的……
    expect(t.trace.filter((one) => one.startsWith("end"))).toEqual(["end read d.ts", "end read c.ts", "end read b.ts", "end read a.ts"]);
    // ……交回的顺序不变。
    expect(f.results.map((one) => [one.callId, one.text, one.group])).toEqual([
      ["c1", "content of a.ts", 1], ["c2", "content of b.ts", 1], ["c3", "content of c.ts", 1], ["c4", "content of d.ts", 1],
    ]);
    const next = f.probe.bodies?.[1] ?? "";
    const order = ["content of a.ts", "content of b.ts", "content of c.ts", "content of d.ts"].map((one) => next.indexOf(one));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    await f.runtime.shutdown();
  }, 20_000);

  it("读 / 写 / 读：写是屏障——等前面的读都交回才开，独自跑完后面的读才开", async () => {
    const t = tracker({ "a.ts": 20, "b.ts": 10 });
    const f = await agent({
      turns: [batch([read("r1", "a.ts"), read("r2", "b.ts"), write("w1", "a.ts"), read("r3", "c.ts"), read("r4", "d.ts")]), says("done")],
      runTool: t.runner,
    });
    expect(f.terminal.type).toBe("completed");
    const at = (mark: string) => t.trace.indexOf(mark);
    expect(at("start write a.ts")).toBeGreaterThan(at("end read a.ts"));
    expect(at("start write a.ts")).toBeGreaterThan(at("end read b.ts"));
    expect(at("start read c.ts")).toBeGreaterThan(at("end write a.ts"));
    expect(at("start read d.ts")).toBeGreaterThan(at("end write a.ts"));
    expect(f.results.map((one) => [one.callId, one.outcome, one.group])).toEqual([
      ["r1", "returned", 1], ["r2", "returned", 1], ["w1", "returned", undefined], ["r3", "returned", 2], ["r4", "returned", 2],
    ]);
    await f.runtime.shutdown();
  }, 20_000);

  it("池宽可配：`config.tool.maxParallel: 2` 时同时最多两条", async () => {
    const t = tracker({ "a.ts": 10, "b.ts": 10, "c.ts": 10, "d.ts": 10, "e.ts": 10 });
    const f = await agent({
      turns: [batch(["a", "b", "c", "d", "e"].map((one, index) => read(`c${String(index + 1)}`, `${one}.ts`))), says("done")],
      runTool: t.runner,
      config: { tool: { maxParallel: 2 } },
    });
    expect(f.terminal.type).toBe("completed");
    expect(t.peak.value).toBe(2);
    expect(f.results.map((one) => one.callId)).toEqual(["c1", "c2", "c3", "c4", "c5"]);
    await f.runtime.shutdown();
  }, 20_000);

  it("池宽 1 与逐个等待逐字相同：执行一条接一条，工具事件不带并发段；默认池宽只多出 `group`", async () => {
    const turns = () => [batch([read("c1", "a.ts"), read("c2", "b.ts"), write("w1", "c.ts"), read("c3", "d.ts")]), says("done")];
    const one = tracker();
    const serial = await agent({ turns: turns(), runTool: one.runner, config: { tool: { maxParallel: 1 } } });
    expect(serial.terminal.type).toBe("completed");
    expect(one.trace).toEqual([
      "start read a.ts", "end read a.ts", "start read b.ts", "end read b.ts",
      "start write c.ts", "end write c.ts", "start read d.ts", "end read d.ts",
    ]);
    const call = (id: string, name: string, path: string, extra: Record<string, unknown> = {}) =>
      ({ type: "tool-call", call: { id, name, input: { path, ...extra } } });
    const result = (callId: string, name: string, text: string) => ({ type: "tool-result", callId, name, text,
      outcome: "returned", ...(name === "read" && { rereadable: true }) });
    const expected = [
      call("c1", "read", "a.ts"), call("c2", "read", "b.ts"), call("w1", "write", "c.ts", { text: "changed\n" }), call("c3", "read", "d.ts"),
      result("c1", "read", "content of a.ts"), result("c2", "read", "content of b.ts"),
      result("w1", "write", "wrote c.ts"), result("c3", "read", "content of d.ts"),
    ];
    expect(toolEvents(serial.seen)).toEqual(expected);
    await serial.runtime.shutdown();

    const pooled = await agent({ turns: turns(), runTool: tracker().runner });
    const stripped = toolEvents(pooled.seen).map((event) => {
      const { group: _group, ...rest } = event as ToolResult;
      return rest;
    });
    expect(stripped).toEqual(expected);
    expect(pooled.results.map((one) => one.group)).toEqual([1, 1, undefined, undefined]);
    await pooled.runtime.shutdown();
  }, 20_000);

  it("池宽写坏了按 1：配置解析夹到 1，装配时记一条开发期诊断", async () => {
    expect(resolveModuleConfig({ tool: { maxParallel: 0 } }).tool.maxParallel).toBe(1);
    expect(resolveModuleConfig({ tool: { maxParallel: Number.NaN } }).tool.maxParallel).toBe(1);
    expect(resolveModuleConfig({ tool: { maxParallel: 2.7 } }).tool.maxParallel).toBe(2);
    expect(resolveModuleConfig().tool.maxParallel).toBe(4);
    const t = tracker({ "a.ts": 5, "b.ts": 5 });
    const f = await agent({ turns: [batch([read("c1", "a.ts"), read("c2", "b.ts")]), says("done")], runTool: t.runner, config: { tool: { maxParallel: -3 } } });
    expect(f.terminal.type).toBe("completed");
    expect(t.peak.value).toBe(1);
    expect(f.runtime.ledgerFailures.some((one) => one.kind === "tool-timeout-clamped" && one.detail?.includes("config.tool.maxParallel"))).toBe(true);
    await f.runtime.shutdown();
  }, 20_000);

  it("maxToolCalls 遇上同飞的读：按原序计次，超出的那几条执行器一次都没叫到，各回超限", async () => {
    const t = tracker({ "a.ts": 10, "b.ts": 10, "c.ts": 10, "d.ts": 10 });
    const f = await agent({
      turns: [batch([read("c1", "a.ts"), read("c2", "b.ts"), read("c3", "c.ts"), read("c4", "d.ts")]), says("done")],
      runTool: t.runner,
      maxToolCalls: 2,
    });
    expect(f.terminal.type).toBe("completed");
    expect(t.trace.filter((one) => one.startsWith("start"))).toEqual(["start read a.ts", "start read b.ts"]);
    expect(f.results.map((one) => [one.callId, one.outcome, one.errorCode])).toEqual([
      ["c1", "returned", undefined], ["c2", "returned", undefined],
      ["c3", "failed", "AGENT_BUDGET_EXCEEDED"], ["c4", "failed", "AGENT_BUDGET_EXCEEDED"],
    ]);
    await f.runtime.shutdown();
  }, 20_000);

  it("批中取消：不再开新的；在飞的读结果丢掉并说明，没开的说「什么都没跑」", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = 0;
    let cancelled = false;
    const t = tracker({}, async () => {
      started += 1;
      await gate;
    });
    const f = await agent({
      turns: [batch(["a", "b", "c", "d", "e", "f"].map((one, index) => read(`c${String(index + 1)}`, `${one}.ts`)))],
      runTool: t.runner,
      config: { tool: { maxParallel: 2 } },
      onEvent: (event, run) => {
        if (event.type === "tool-call" && event.call.id === "c6" && !cancelled) {
          cancelled = true;
          void (async () => {
            while (started < 2) await sleep(2);
            await run.cancel();
          })();
          void (async () => {
            while (started < 2) await sleep(2);
            await sleep(20);
            release();
          })();
        }
      },
    });
    expect(f.terminal.type).toBe("cancelled");
    expect(started).toBe(2);
    // 两条在飞的读（池宽 2）开跑过、结果丢了；其余四条一条都没开。
    expect(f.results.map((one) => [one.callId, one.errorCode])).toEqual(
      ["c1", "c2", "c3", "c4", "c5", "c6"].map((id) => [id, "TOOL_INTERRUPTED"]),
    );
    expect(f.results.slice(0, 2).every((one) => one.text.includes("already started") && one.text.includes("discarded"))).toBe(true);
    expect(f.results.slice(2).every((one) => one.text.includes("Nothing ran"))).toBe(true);
    await f.runtime.shutdown();
  }, 20_000);

  it("批中结果未知的写：前面同飞的读照常交回，写之后的读一条都不开，这一跑停在对账", async () => {
    const names: string[] = [];
    const runner: ToolRunner = async ({ registration, args }) => {
      names.push(`${registration.name} ${String(args.path)}`);
      if (registration.name === "write") {
        const error = new Error("receipt lost") as Error & { code: string };
        error.code = "EFFECT_RECONCILE_REQUIRED";
        throw error;
      }
      return `content of ${String(args.path)}`;
    };
    const f = await agent({
      turns: [batch([read("r1", "a.ts"), read("r2", "b.ts"), write("w1", "c.ts"), read("r3", "d.ts")]), says("never")],
      runTool: runner,
    });
    expect(f.terminal.type).toBe("failed");
    expect((f.terminal as Extract<ModelEvent, { type: "failed" }>).error.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(names).toEqual(["read a.ts", "read b.ts", "write c.ts"]);
    expect(f.results.map((one) => [one.callId, one.outcome, one.errorCode])).toEqual([
      ["r1", "returned", undefined], ["r2", "returned", undefined],
      ["w1", "failed", "EFFECT_RECONCILE_REQUIRED"], ["r3", "failed", "TOOL_INTERRUPTED"],
    ]);
    expect(f.probe.prepareCount).toBe(1);
    await f.runtime.shutdown();
  }, 20_000);
});

it.each([undefined, 4900])("applies session quick timeout to system reads, preserving App precedence (%s)", async appQuick => {
  const deadlines: number[] = [];
  await agent({
    turns: [batch([read("quick", "a.ts")]), says("done")],
    ...(appQuick ? { config: { tool: { quickTimeoutMs: appQuick } } } : {}),
    packConfig: { tool: { maxTimeoutMs: 9000, quickTimeoutMs: 3200 } },
    runTool: async ({ registration }) => { deadlines.push(registration.timeoutMs); return "ok"; },
  });
  expect(deadlines).toEqual([appQuick ?? 3200]);
});

describe("invokeAll：同一套并发规则，一条失败不连坐", () => {
  async function ready(rules: "allow" | "ask" = "allow") {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: FILES }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: rules, match: { what: "tool" } }],
    });
    runtime.tools.register({ name: "peek", description: "reads", parameters: { type: "object", properties: { path: { type: "string" } } }, effectKind: "read", idempotent: true, timeoutMs: 1000 });
    runtime.tools.register({ name: "poke", description: "writes", parameters: { type: "object", properties: { path: { type: "string" } } }, effectKind: "local_write", timeoutMs: 1000 });
    return runtime;
  }

  it("同参并发读各自执行，按参数串行的读和声明并发的写仍独占", async () => {
    const runtime = await ready();
    try {
      const spec = { description: "read current state", parameters: { type: "object" }, timeoutMs: 1000 };
      runtime.tools.register({ ...spec, name: "fresh", effectKind: "read", concurrentRead: true });
      runtime.tools.register({ ...spec, name: "lookup", effectKind: "read", concurrentRead: args => args.action === "status" });
      runtime.tools.register({ ...spec, name: "update", effectKind: "local_write", concurrentRead: true });
      const call = (callId: string, name: string, action = "status") => ({ name, callId, args: { action } });
      const second = Promise.withResolvers<void>();
      const fourth = Promise.withResolvers<void>();
      const trace: string[] = [];
      const observed = await runtime.createToolInvoker().invokeAll({
        requests: [
          call("a", "fresh"), call("b", "fresh"), call("serial", "lookup", "detail"),
          call("c", "lookup"), call("d", "lookup"), call("write", "update"), call("again", "fresh"),
        ],
        async run({ callId }) {
          trace.push("start " + callId);
          if (callId === "a") await second.promise;
          if (callId === "b") second.resolve();
          if (callId === "c") await fourth.promise;
          if (callId === "d") fourth.resolve();
          if (callId === "serial" || callId === "write") await new Promise<void>(resolve => setImmediate(resolve));
          trace.push("end " + callId);
          return "result " + callId;
        },
        recheck: () => true, now: await runtime.readClock(),
      });
      expect(trace).toEqual([
        "start a", "start b", "end b", "end a", "start serial", "end serial",
        "start c", "start d", "end d", "end c", "start write", "end write", "start again", "end again",
      ]);
      expect(observed.map(o => o.text)).toEqual([
        "result a", "result b", "result serial", "result c", "result d", "result write", "result again",
      ]);
    } finally { await runtime.shutdown(); }
  });

  it.each(["false", "throw"])("幂等读默认仍并发，按次判断为 %s 的调用独占", async decision => {
    const runtime = await ready();
    try {
      const checked: Readonly<Record<string, unknown>>[] = [];
      runtime.tools.register({ ...runtime.tools.get("peek")!, name: "select", concurrentRead: args => {
        checked.push(args);
        if (decision === "throw") throw Error("unknown action");
        return args.path !== "alone";
      } });
      const trace: string[] = [];
      const observations = await runtime.createToolInvoker().invokeAll({
        requests: ["first", "second", "alone", "last"].map(path => ({
          name: path === "alone" ? "select" : "peek", args: { path, undeclared: true },
        })),
        async run({ args }) {
          trace.push("start " + String(args.path));
          await new Promise<void>(resolve => setImmediate(resolve));
          trace.push("end " + String(args.path));
          return String(args.path);
        },
        recheck: () => true, now: await runtime.readClock(),
      });
      expect(checked).toEqual([{ path: "alone" }]);
      expect(trace).toEqual(["start first", "start second", "end first", "end second", "start alone", "end alone", "start last", "end last"]);
      expect(observations.map(o => o.text)).toEqual(["first", "second", "alone", "last"]);
    } finally { await runtime.shutdown(); }
  });

  it("并发判断修改顶层和嵌套参数时，钩子与执行器仍收到原值", async () => {
    const runtime = await ready();
    try {
      const seen: unknown[] = [];
      runtime.tools.register({
        ...runtime.tools.get("peek")!, name: "inspect",
        parameters: { type: "object", properties: { path: { type: "string" }, opts: { type: "object" } } },
        concurrentRead(args) {
          Object.assign(args, { path: "changed" });
          (args.opts as { x: number }).x = 99;
          seen.push(["predicate", args]);
          return true;
        },
      });
      runtime.hooks.register({ id: "inspect-args", event: "tool-before", handler({ input }) {
        seen.push(["hook", input]);
        return { kind: "allow" };
      } });
      const [result] = await runtime.createToolInvoker().invokeAll({
        requests: [{ name: "inspect", args: { path: "original", opts: { x: 1 } } }],
        async run({ args }) { seen.push(["executor", args]); return "done"; },
        recheck: () => true, now: await runtime.readClock(),
      });
      expect(seen).toEqual([
        ["predicate", { path: "changed", opts: { x: 99 } }],
        ["hook", { path: "original", opts: { x: 1 } }],
        ["executor", { path: "original", opts: { x: 1 } }],
      ]);
      expect(result?.text).toBe("done");
    } finally { await runtime.shutdown(); }
  });

  it("takes the batch, names and nested arguments once before the first barrier", async () => {
    const runtime = await ready();
    try {
      const requests = [{ name: "poke", args: { path: "first" } }, { name: "peek", args: { path: "second" } }];
      const trace: string[] = [];
      let started!: () => void, proceed!: () => void;
      const entered = new Promise<void>(resolve => { started = resolve; });
      const release = new Promise<void>(resolve => { proceed = resolve; });
      const pending = runtime.createToolInvoker().invokeAll({
        requests, now: await runtime.readClock(), recheck: () => true,
        run: async ({ registration, args }) => {
          trace.push(registration.name + " " + String(args.path));
          if (args.path === "first") { started(); await release; }
          return "ok";
        },
      });
      await entered;
      requests[1]!.name = "poke";
      requests[1]!.args.path = "changed";
      proceed();
      await pending;
      expect(trace).toEqual(["poke first", "peek second"]);
    } finally { await runtime.shutdown(); }
  });

  it("isolates a request with uncopyable arguments within its batch", async () => {
    const runtime = await ready();
    try {
      const t = tracker();
      const observations = await runtime.createToolInvoker().invokeAll({
        requests: [{ name: "poke", args: { path: () => "bad" } }, { name: "peek", args: { path: "good" } }],
        now: await runtime.readClock(), recheck: () => true, run: t.runner,
      });
      expect(observations[0]?.text).toContain("TOOL_ARGUMENTS_INVALID");
      expect(observations[1]?.text).toEqual("content of good");
      expect(t.trace).toEqual(["start peek good", "end peek good"]);
    } finally { await runtime.shutdown(); }
  });

  it("九条读超过池宽也全部跑完：最多四条同飞，乱序完成仍按请求顺序交回", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    expect(invoker.maxParallel).toBe(4);
    const t = tracker(Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`${String(index)}.ts`, 30 - index * 3])));
    const requests = Array.from({ length: 9 }, (_, index) => ({ name: "peek", args: { path: `${String(index)}.ts` } }));
    const observed = await invoker.invokeAll({ requests, run: t.runner, recheck: () => true, now: await runtime.readClock() });
    expect(t.peak.value).toBe(4);
    expect(observed.map((one) => one.text)).toEqual(requests.map((one) => `content of ${one.args.path}`));
    await runtime.shutdown();
  });

  it("一笔写结果未知之后不再开新的写（零调用，回「需要对账」）；普通失败之后下一笔写照常", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const ran: string[] = [];
    const run: ToolRunner = async ({ registration, args }) => {
      ran.push(`${registration.name} ${String(args.path)}`);
      if (args.path === "lost.ts") {
        const error = new Error("receipt lost") as Error & { code: string };
        error.code = "EFFECT_RECONCILE_REQUIRED";
        throw error;
      }
      if (args.path === "bad.ts") throw new Error("plain failure");
      return registration.effectKind === "read" ? `content of ${String(args.path)}` : `wrote ${String(args.path)}`;
    };
    const now = await runtime.readClock();
    const plain = await invoker.invokeAll({
      requests: [{ name: "poke", args: { path: "bad.ts" } }, { name: "poke", args: { path: "next.ts" } }],
      run, recheck: () => true, now,
    });
    expect(plain.map((one) => one.text)).toEqual([expect.stringContaining("plain failure"), "wrote next.ts"]);
    ran.length = 0;
    const unknown = await invoker.invokeAll({
      requests: [
        { name: "poke", args: { path: "lost.ts" } },
        { name: "poke", args: { path: "after.ts" } },
        { name: "peek", args: { path: "a.ts" } },
        { name: "poke", args: { path: "later.ts" } },
      ],
      run, recheck: () => true, now,
    });
    // 写都没再开；只读且幂等的不改世界，照常。
    expect(ran).toEqual(["poke lost.ts", "peek a.ts"]);
    expect(unknown[0]!.text).toContain("EFFECT_RECONCILE_REQUIRED");
    const held = "TOOL_INTERRUPTED: this run stopped because an earlier action needs reconciliation. Nothing ran.";
    expect(unknown.map((one) => one.text)).toEqual([unknown[0]!.text, held, "content of a.ts", held]);
    await runtime.shutdown();
  });

  it("读抛 EFFECT_RECONCILE_REQUIRED 不算结果未知：后面的写照常开（R4-06，底线 #3：读不进对账）", async () => {
    const runtime = await ready();
    runtime.tools.register({ name: "look", description: "reads once", parameters: { type: "object", properties: { path: { type: "string" } } }, effectKind: "read", timeoutMs: 1000 });
    const invoker = runtime.createToolInvoker();
    const ran: string[] = [];
    const run: ToolRunner = async ({ registration, args }) => {
      ran.push(`${registration.name} ${String(args.path)}`);
      if (args.path === "lost.ts") {
        const error = new Error("read result unknown") as Error & { code: string };
        error.code = "EFFECT_RECONCILE_REQUIRED";
        throw error;
      }
      return registration.effectKind === "read" ? `content of ${String(args.path)}` : `wrote ${String(args.path)}`;
    };
    const observed = await invoker.invokeAll({
      requests: [
        { name: "peek", args: { path: "lost.ts" } },
        { name: "poke", args: { path: "after.ts" } },
        { name: "look", args: { path: "lost.ts" } },
        { name: "poke", args: { path: "later.ts" } },
      ],
      run, recheck: () => true, now: await runtime.readClock(),
    });
    expect(ran).toEqual(["peek lost.ts", "poke after.ts", "look lost.ts", "poke later.ts"]);
    expect(observed.map((one) => one.text)).toEqual([
      expect.stringContaining("EFFECT_RECONCILE_REQUIRED"), "wrote after.ts", expect.stringContaining("EFFECT_RECONCILE_REQUIRED"), "wrote later.ts",
    ]);
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.shutdown();
  });

  it("透传 `onAwaiting` 与 `signal`：写落到等人上就停下来报给调用方；取消之后后面的不再开", async () => {
    const runtime = await ready("ask");
    const invoker = runtime.createToolInvoker();
    const controller = new AbortController();
    const waiting: string[] = [];
    const t = tracker();
    const observed = await invoker.invokeAll({
      requests: [{ name: "peek", args: { path: "a.ts" } }, { name: "poke", args: { path: "b.ts" } }, { name: "peek", args: { path: "c.ts" } }],
      run: t.runner,
      recheck: () => true,
      now: await runtime.readClock(),
      signal: controller.signal,
      onAwaiting: (effect) => {
        waiting.push(effect.proposal.summary);
        controller.abort();
      },
    });
    expect(waiting).toHaveLength(1);
    expect(t.trace.filter((one) => one.startsWith("start"))).toEqual(["start peek a.ts"]);
    expect(observed[0]!.text).toBe("content of a.ts");
    expect(observed[1]!.text).not.toContain("wrote");
    expect(observed[2]!.text).toContain("Nothing ran");
    await runtime.shutdown();
  });
});

describe("改这一跑自己状态的只读工具不并排飞", () => {
  it("同一轮两次 update-todo 一个接一个、按原序", async () => {
    const t = tracker({ "first": 15, "second": 1 });
    // 工具只认登记里有的参数：拿列表里那一项的文字当这一次的名字。
    const runner: ToolRunner = (input) => t.runner({ ...input, args: { path: (input.args.items as { text: string }[])[0]!.text } });
    const f = await agent({
      turns: [batch([
        { id: "t1", name: "update-todo", args: { items: [{ text: "first" }] } },
        { id: "t2", name: "update-todo", args: { items: [{ text: "second" }] } },
      ]), says("done")],
      runTool: runner,
    });
    expect(f.terminal.type).toBe("completed");
    expect(t.peak.value).toBe(1);
    expect(t.trace).toEqual(["start update-todo first", "end update-todo first", "start update-todo second", "end update-todo second"]);
    expect(f.results.map((one) => [one.callId, one.group])).toEqual([["t1", undefined], ["t2", undefined]]);
    await f.runtime.shutdown();
  }, 20_000);
});

describe("观察头 + 尾截断", () => {
  it("按 UTF-8 字的边界切，不出乱码；省略那一行说清省了多少", () => {
    const text = "一二三四五六七八九十"; // 30 字节
    const clip = clipHeadTail(text, { maxLines: 10, maxUnits: 10, unit: "bytes" })!;
    // 开头的一半（5 字节）只放得下一个字，剩下的 2 字节让给结尾，结尾放得下两个字。
    expect(clip.head).toBe("一");
    expect(clip.tail).toBe("九十");
    expect(clip.omission).toBe("…(0 lines, 21 bytes omitted)…");
    // 一半的额度放不下一个四字节的字：取整后没用完的让给另一头，结尾露出一个字。
    const wide = clipHeadTail("😀😀😀😀😀", { maxLines: 10, maxUnits: 6, unit: "bytes" })!;
    expect(wide.head).toBe("");
    expect(wide.tail).toBe("😀");
    expect(wide.omission).toBe("…(0 lines, 16 bytes omitted)…");
    const emoji = "😀😀😀😀😀";
    const chars = clipHeadTail(emoji, { maxLines: 10, maxUnits: 5, unit: "chars" })!;
    expect(`${chars.head}${chars.tail}`).not.toMatch(/[\uD800-\uDFFF](?![\uDC00-\uDFFF])/u);
    expect(chars.head).toBe("😀");
    expect(chars.tail).toBe("😀");
    expect(clipHeadTail("short", { maxLines: 10, maxUnits: 100, unit: "bytes" })).toBeUndefined();
  });

  it("按行：开头一半、结尾一半，中间说省了几行", () => {
    const text = Array.from({ length: 10 }, (_, index) => `L${String(index + 1)}`).join("\n");
    const clip = clipHeadTail(text, { maxLines: 4, maxUnits: 1000, unit: "bytes" })!;
    expect(clip.head).toBe("L1\nL2");
    expect(clip.tail).toBe("L9\nL10");
    expect(clip.omission).toBe(`…(6 lines, ${String("\nL3\nL4\nL5\nL6\nL7\nL8\n".length)} bytes omitted)…`);
  });

  it("一条读的观察超长：事件标 `truncated`，模型下一轮看得见结尾，全文在资源里", async () => {
    const body = Array.from({ length: 500 }, (_, index) => `第 ${String(index + 1)} 行`).join("\n");
    const f = await agent({
      turns: [batch([read("c1", "a.ts")]), says("done")],
      runTool: async () => body,
    });
    expect(f.terminal.type).toBe("completed");
    const result = f.results[0]!;
    expect(result.truncated).toBe(true);
    expect(result.resourceRef).toBeDefined();
    expect(result.text).toMatch(/^第 1 行\n/);
    expect(result.text).toContain("第 100 行\n…(300 lines,");
    expect(result.text).toMatch(/\n第 500 行\n…\(truncated; full output is in resource [^)]+\)$/);
    expect(result.text).not.toContain("�");
    expect(f.probe.bodies?.[1] ?? "").toContain("第 500 行");
    const full = f.runtime.resources.read(result.resourceRef!, 0);
    expect(new TextDecoder().decode(full.bytes)).toBe(body);
    await f.runtime.shutdown();
  }, 20_000);
});
