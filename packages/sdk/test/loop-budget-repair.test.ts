import { describe, expect, it } from "vitest";
import { createRunBudget } from "./support/owners.js";
import {
  
  liftToolCalls,
  repairArguments,
  createRuntime,
  type ModelEvent,
  type PrologueError,
  type UsageReceipt,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const at = (ms: number) => ({ monotonicMs: ms, wallTimeMs: 1_700_000_000_000 + ms });
const counted = (tokens: number): UsageReceipt => ({
  input: { source: "reported", tokens },
  output: { source: "reported", tokens: 0 },
  cacheRead: { source: "reported", tokens: 0 },
  cacheWrite: { source: "reported", tokens: 0 },
  cost: { source: "unknown", amount: undefined, currency: undefined },
});
const priced = (amount: number, currency: string): UsageReceipt => ({
  ...counted(0),
  cost: { source: "reported", amount, currency },
});

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

describe("这一跑的工具次数上限", () => {
  it("**轮次拦不住并排发出去的那十几次**", () => {
    /*
     * 一轮里可以并排发十几个工具调用，而那十几次都是真副作用。
     * 子 Agent 尤其需要这一条：它自己的次数不该由父亲的轮次上限
     * 间接决定。
     */
    const budget = createRunBudget({ limits: { maxTurns: 99, maxToolCalls: 2 }, startedAt: at(0) });
    budget.turnStarted();
    budget.toolCallStarted();
    budget.toolCallStarted();
    expect(failure(() => budget.toolCallStarted()).code).toBe("AGENT_BUDGET_EXCEEDED");
    // **先判再记**：被拦下的那一次不进账，否则给人看的数字比真派出去的多一次。
    expect(budget.spent.toolCalls).toBe(2);
  });

  it("不设上限就不拦", () => {
    const budget = createRunBudget({ limits: { maxTurns: 99 }, startedAt: at(0) });
    for (let i = 0; i < 50; i += 1) {
      budget.toolCallStarted();
    }
    expect(budget.spent.toolCalls).toBe(50);
  });
});

describe("这一跑的四个上限", () => {
  it("轮次、token、费用、墙钟各拦各的", () => {
    // 少一个就有一种跑法漏出去。
    const turns = createRunBudget({ limits: { maxTurns: 1 }, startedAt: at(0) });
    turns.turnStarted();
    turns.assertCanDispatch(at(0));
    turns.turnStarted();
    expect(failure(() => turns.assertCanDispatch(at(0))).code).toBe("AGENT_BUDGET_EXCEEDED");

    const tokens = createRunBudget({ limits: { maxTurns: 99, maxTokens: 10 }, startedAt: at(0) });
    tokens.record(counted(10));
    expect(failure(() => tokens.assertCanDispatch(at(0))).code).toBe("AGENT_BUDGET_EXCEEDED");

    const cost = createRunBudget({
      limits: { maxTurns: 99, maxCost: { amount: 1, currency: "USD" } },
      startedAt: at(0),
    });
    cost.record(priced(1, "USD"));
    expect(failure(() => cost.assertCanDispatch(at(0))).code).toBe("AGENT_BUDGET_EXCEEDED");

    // 墙钟是唯一拦得住「一次调用挂住不动」的——那时轮次和 token
    // 一个都不会涨。
    const clock = createRunBudget({
      limits: { maxTurns: 99, maxWallClockMs: 1000 },
      startedAt: at(0),
    });
    clock.assertCanDispatch(at(999));
    expect(failure(() => clock.assertCanDispatch(at(1000))).code).toBe("AGENT_BUDGET_EXCEEDED");
  });

  it("未知用量不当白用", () => {
    const budget = createRunBudget({ limits: { maxTurns: 99, maxTokens: 100 }, startedAt: at(0) });
    budget.record({ ...counted(0), input: { source: "unknown", tokens: undefined } });
    // 不补零：记下「这次不知道花了多少」。
    expect(budget.spent.unknownCalls).toBe(1);
    expect(budget.spent.tokens).toBe(0);
    // 到了上限之后，错误里说得出还有几次是不知道的。
    budget.record(counted(100));
    expect(failure(() => budget.assertCanDispatch(at(0))).message).toContain("unknown size");
  });

  it("币种对不上时，费用上限直接停", () => {
    // 把美元和人民币加成一个数，得到的是一个看起来精确、实际没有
    // 意义的数字——而预算正是按它拦人的。
    const budget = createRunBudget({
      limits: { maxTurns: 99, maxCost: { amount: 100, currency: "USD" } },
      startedAt: at(0),
    });
    budget.record(priced(1, "USD"));
    budget.record(priced(1, "CNY"));
    expect(budget.spent.cost).toBeUndefined();
    expect(failure(() => budget.assertCanDispatch(at(0))).message).toContain("mixed currencies");
  });

  it("花的币种和上限的币种不一样也停", () => {
    const budget = createRunBudget({
      limits: { maxTurns: 99, maxCost: { amount: 100, currency: "USD" } },
      startedAt: at(0),
    });
    budget.record(priced(1, "CNY"));
    expect(failure(() => budget.assertCanDispatch(at(0))).message).toContain("CNY");
  });

  it("没设上限就不拦", () => {
    const budget = createRunBudget({ limits: { maxTurns: 99 }, startedAt: at(0) });
    budget.record(counted(1_000_000));
    budget.assertCanDispatch(at(10 ** 9));
  });

  it("RunBudget 计入 cacheRead/cacheWrite（Anthropic），且对 promptIncludesCache（OpenAI）不重复计 cacheRead", () => {
    const ant = createRunBudget({ limits: { maxTurns: 99, maxTokens: 100 }, startedAt: at(0) });
    ant.record({
      ...counted(10),
      output: { source: "reported", tokens: 5 },
      cacheRead: { source: "reported", tokens: 70 },
      cacheWrite: { source: "reported", tokens: 20 },
    });
    expect(ant.spent.tokens).toBe(105);
    expect(failure(() => ant.assertCanDispatch(at(0))).code).toBe("AGENT_BUDGET_EXCEEDED");

    const oai = createRunBudget({ limits: { maxTurns: 99, maxTokens: 100 }, startedAt: at(0) });
    oai.record({
      ...counted(80),
      output: { source: "reported", tokens: 10 },
      cacheRead: { source: "reported", tokens: 60 },
      promptIncludesCache: true,
    });
    expect(oai.spent.tokens).toBe(90);
    expect(() => oai.assertCanDispatch(at(0))).not.toThrow();
  });
});

describe("参数先修再解析", () => {
  it("围栏、尾随逗号、被再包一层字符串，都修得动", () => {
    expect(repairArguments('```json\n{"path":"a.ts"}\n```')).toEqual({ path: "a.ts" });
    expect(repairArguments('{"path":"a.ts",}')).toEqual({ path: "a.ts" });
    expect(repairArguments('"{\\"path\\":\\"a.ts\\"}"')).toEqual({ path: "a.ts" });
    expect(repairArguments('{"text":"keep,} and ,]","lines":[1,2,],}')).toEqual({ text: "keep,} and ,]", lines: [1, 2] });
    expect(repairArguments("  ")).toEqual({});
  });

  it("修不动就说修不动，不编一个空对象", () => {
    // 空对象和「解析不出来」是两件事：前者是模型没给参数。
    expect(repairArguments("not json at all")).toBeUndefined();
    expect(repairArguments("[1,2,3]")).toBeUndefined();
  });

  it("**不猜字段**", () => {
    // 补一个模型没写的参数，等于替它做决定。
    expect(repairArguments("{}")).toEqual({});
  });

  it("只拆一层字符串包装", () => {
    // 无限拆下去就成了一个能被喂任意深度的循环。
    expect(repairArguments(JSON.stringify(JSON.stringify('{"a":1}')))).toBeUndefined();
  });
});

describe("明文工具调用提升", () => {
  const known = ["read", "search"];
  const ids = () => {
    let n = 0;
    return () => `lift-${(n += 1)}`;
  };

  it("XML 形状提得出来", () => {
    const calls = liftToolCalls("<read><path>a.ts</path></read>", known, ids());
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("read");
    expect(calls[0]?.input).toEqual({ path: "a.ts" });
  });

  it("JSON 正文形状提得出来，嵌套参数也不切错", () => {
    const calls = liftToolCalls(
      'Let me look: {"tool":"search","arguments":{"query":"x","opts":{"deep":true}}}',
      known,
      ids(),
    );
    expect(calls[0]?.name).toBe("search");
    expect(calls[0]?.input).toEqual({ query: "x", opts: { deep: true } });
  });

  it("字符串里的括号不算分界", () => {
    const calls = liftToolCalls('{"tool":"read","arguments":{"path":"a}b.ts"}}', known, ids());
    expect(calls[0]?.input).toEqual({ path: "a}b.ts" });
  });

  it("**只认已知工具名**", () => {
    // 少了这一条，一篇讲 XML 的回答会被当成一串工具调用。
    expect(liftToolCalls("<deploy><to>prod</to></deploy>", known, ids())).toHaveLength(0);
    expect(liftToolCalls('{"tool":"deploy","arguments":{}}', known, ids())).toHaveLength(0);
  });

  it("普通回答不提升", () => {
    expect(liftToolCalls("I read the file and it looks fine.", known, ids())).toHaveLength(0);
    expect(liftToolCalls("Use <div> tags in your markup.", known, ids())).toHaveLength(0);
  });

  it("同一段里几次调用都提得出来", () => {
    const calls = liftToolCalls(
      "<read><path>a.ts</path></read> then <read><path>b.ts</path></read>",
      known,
      ids(),
    );
    expect(calls.map((one) => one.input["path"])).toEqual(["a.ts", "b.ts"]);
    // 每次一个自己的 id——重号会让两条结果对不上号。
    expect(new Set(calls.map((one) => one.id)).size).toBe(2);
  });
});

// ── 循环里的行为 ─────────────────────────────────────────────────────

async function runWith(turns: readonly { frames: readonly string[] }[], budget?: {
  readonly maxTurns?: number;
  readonly maxWallClockMs?: number;
}, reply?: { maxResamples?: number; maxContinuations?: number }) {
  const runtime = await createRuntime({
    app: APP,
    ...(reply && { config: { agent: { reply } } }),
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
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: {
      idempotencyKey: `loop-${Math.random()}`.replace(".", "-"),
      mode: "plan",
      ...(budget === undefined ? {} : { budget }),
    },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return seen;
}

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const EMPTY = { frames: ["data: [DONE]\n"] };

describe("空回合重采样", () => {
  it("一个字没说就再来一次，而且**不扣轮次**", async () => {
    // 扣它等于让一次网络抖动吃掉用户的预算。
    const seen = await runWith([EMPTY, says("the answer")], { maxTurns: 1 });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(
      seen.filter((one) => one.type === "text-delta").map((one) => (one as { text: string }).text).join(""),
    ).toBe("the answer");
  });

  it("重采样有上界——「不扣轮次」不能成为不会停的循环", async () => {
    // **每一轮都空**（同一份帧反复发），所以少了上界这里就永远停不下来。
    // 用列举turns 的写法验不出来：脚本发完了会自己抛，看起来也「停住了」。
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { frames: ["data: [DONE]\n"] }, files: {} }),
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
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `bound-${Date.now()}`, mode: "plan", budget: { maxTurns: 1 } },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } });
    expect(seen.filter(one => one.type === "usage-recorded")).toHaveLength(3);
    await runtime.shutdown();
  }, 8000);

  it("续写后连续空结束也不把已有半段记为完成", async () => {
    const cut = { frames: ['data: {"choices":[{"index":0,"delta":{"content":"第一段，"},"finish_reason":"length"}]}\n', "data: [DONE]\n"] };
    const events = await runWith([cut, EMPTY, EMPTY, EMPTY], { maxTurns: 1 });
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } });
    expect(events.filter(one => one.type === "text-delta").map(one => one.text).join("")).toBe("第一段，");
    expect(events.filter(one => one.type === "usage-recorded")).toHaveLength(4);
  });

  it.each([0, 4])("应用选择空回复额外尝试次数 %i", async maxResamples => {
    const events = await runWith([EMPTY, EMPTY, EMPTY, EMPTY, says("done")], { maxTurns: 1 }, { maxResamples });
    expect(events.at(-1)?.type).toBe(maxResamples ? "completed" : "failed");
    expect(events.filter(one => one.type === "usage-recorded")).toHaveLength(maxResamples + 1);
  });

  it("说了话就不重采样", async () => {
    const seen = await runWith([says("done"), says("should not be reached")], { maxTurns: 1 });
    expect(
      seen.filter((one) => one.type === "text-delta").map((one) => (one as { text: string }).text).join(""),
    ).toBe("done");
  });
});

describe("明文工具调用在循环里被提升", () => {
  it("写成 XML 的调用照样跑得起来", async () => {
    // 直接当完成的话，一次本来能干的活变成一句谁也用不上的话。
    const seen = await runWith([says("<read><path>a.ts</path></read>"), says("found it")]);
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.name).toBe("read");
    expect(results[0]?.text).toContain("export const a = 1");
  });

  it("普通回答不会被当成调用", async () => {
    const seen = await runWith([says("I looked at <div> tags and they are fine.")]);
    expect(seen.some((one) => one.type === "tool-result")).toBe(false);
    expect(seen.at(-1)?.type).toBe("completed");
  });
});

describe("墙钟在循环里生效", () => {
  it("墙钟为零时，一轮也不发", async () => {
    const seen = await runWith([says("never sent")], { maxWallClockMs: 0 });
    const failed = seen.find(
      (one): one is Extract<ModelEvent, { type: "failed" }> => one.type === "failed",
    );
    expect(failed?.error.code).toBe("AGENT_BUDGET_EXCEEDED");
    // **出网次数为零**：一个字也没吐出来。
    expect(seen.some((one) => one.type === "text-delta")).toBe(false);
  });
});
