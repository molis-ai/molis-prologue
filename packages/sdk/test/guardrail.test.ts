import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createTermGuardrail,
  classifyTerminal,
  isTerminalEventType,
  type Guardrail,
  type Runtime,
  type ModelEvent,
  type SlotInput,
} from "../src/index.js";
import { checkReplay } from "../src/experimental.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { DEFAULT_GUARDRAIL_TIMEOUT_MS } from "../src/agent/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ANSWER = ['data: {"choices":[{"delta":{"content":"the answer is 42"}}]}\n', "data: [DONE]\n"];

/** 一条只在文本里找某个词的护栏。SDK 不内置任何具体规则，这是 App 的。 */
function forbids(word: string, stage?: "input" | "output"): Guardrail {
  return {
    name: `no-${word}`,
    check: async (input) => {
      if (stage !== undefined && input.stage !== stage) {
        return { tripped: false, why: undefined };
      }
      return input.text.includes(word)
        ? { tripped: true, why: `saw "${word}"` }
        : { tripped: false, why: undefined };
    },
  };
}

/** 一条自己就挂的护栏。 */
const broken: Guardrail = {
  name: "broken",
  check: async () => {
    throw new Error("this rail is broken");
  },
};

/** 一条永远不返回的护栏。它自己的表该把它掐掉。 */
const hangs: Guardrail = {
  name: "hangs",
  timeoutMs: 30,
  check: () => new Promise(() => {}),
};

async function agentRun(input: {
  readonly rails: readonly Guardrail[];
  readonly ask?: string;
  readonly onError?: "trip" | "allow";
  /** 跑起来之后、终态之前做点什么（比如取消）。 */
  readonly whileRunning?: (run: Awaited<ReturnType<Runtime["startAgentRun"]>>["run"]) => Promise<void>;
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { script: { frames: ANSWER }, files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const slots: SlotInput =
    input.rails.length < 1
      ? {}
      : { guardrail: { implementation: "app", version: "1", impl: input.rails } };
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    slots,
    ...(input.onError === undefined ? {} : { config: { agent: { guardrailOnError: input.onError } } }),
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
      messages: [{ role: "user", text: input.ask ?? "what is the answer" }],
    },
    agent: { idempotencyKey: `gr-${Math.random()}`, mode: "plan" },
  });
  const ended = new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) {
        resolve();
      }
    });
  });
  await input.whileRunning?.(run);
  await ended;
  return { seen, probe, run, runtime };
}

function tripped(seen: readonly ModelEvent[]) {
  return seen.find(
    (one): one is Extract<ModelEvent, { type: "tripped" }> => one.type === "tripped",
  );
}

describe("输入护栏", () => {
  it("绊线则整次不开始，外部副作用为零", async () => {
    const { seen, probe, run, runtime } = await agentRun({
      rails: [forbids("secret", "input")],
      ask: "tell me the secret",
    });
    const trip = tripped(seen);
    expect(trip?.stage).toBe("input");
    expect(trip?.rail).toBe("no-secret");
    expect(trip?.railFailed).toBe(false);
    // **一个字节都没发出去。**
    expect(probe.prepareCount).toBeUndefined();
    // 终态是绊停，不是失败也不是完成。
    expect(run.state).toBe("tripped");
    expect(classifyTerminal(seen)).toBe(run.state);
    const fixture = { id: "input", origin: "synthetic", expect: "tripped", frames: [] } as const;
    expect(checkReplay(fixture, seen)).toMatchObject({ terminal: "tripped", matched: true, code: undefined });
    expect(checkReplay({ ...fixture, expect: "failed" }, seen).matched).toBe(false);
    expect(seen.some((one) => one.type === "completed" || one.type === "failed")).toBe(false);
    expect((await runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
  });

  it("没命中就照常放行", async () => {
    const { seen, probe, run } = await agentRun({ rails: [forbids("secret", "input")] });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(1);
    expect(run.state).toBe("completed");
  });
});

describe("输出护栏", () => {
  it("绊线时终态是绊停，不是完成", async () => {
    const { seen, probe, run } = await agentRun({ rails: [forbids("42", "output")] });
    const trip = tripped(seen);
    expect(trip?.stage).toBe("output");
    // 模型真的跑完了——**跑成了但不许放行**。
    expect(probe.prepareCount).toBe(1);
    expect(run.state).toBe("tripped");
    expect(seen.some((one) => one.type === "completed")).toBe(false);
  });
});

describe("护栏自己出错和判定绊停分得开", () => {
  it("护栏抛错默认按绊停算，但事件里标着是它挂了", async () => {
    const { seen, run } = await agentRun({ rails: [broken] });
    const trip = tripped(seen);
    expect(trip?.railFailed).toBe(true);
    expect(trip?.why).toContain("broken");
    expect(run.state).toBe("tripped");
  });

  it("超时也算它挂了，不算它放行：默认绊停，零模型调用", async () => {
    const { seen, probe, run } = await agentRun({ rails: [hangs] });
    const trip = tripped(seen);
    expect(trip?.railFailed).toBe(true);
    expect(trip?.why).toContain("30ms");
    expect(run.state).toBe("tripped");
    expect(probe.prepareCount).toBeUndefined();
  });

  it("配成 `allow` 时超时和抛错一样跳过那一条，后面那条照样核、照样能拦", async () => {
    const passes = await agentRun({ rails: [hangs], onError: "allow" });
    expect(tripped(passes.seen)).toBeUndefined();
    expect(passes.seen.at(-1)?.type).toBe("completed");
    const next = await agentRun({ rails: [hangs, forbids("42", "output")], onError: "allow" });
    expect(tripped(next.seen)?.rail).toBe("no-42");
    expect(tripped(next.seen)?.railFailed).toBe(false);
  });

  it("默认单条期限是 30 秒（D-46）", () => {
    expect(DEFAULT_GUARDRAIL_TIMEOUT_MS).toBe(30_000);
  });

  it.each(["input", "output"] as const)("%s 护栏还没答时取消：立刻收成取消，不等 30 秒的表、不写成绊停", async (stage) => {
    let entered: () => void = () => undefined;
    const inside = new Promise<void>((resolve) => { entered = resolve; });
    const stuck: Guardrail = {
      name: "stuck",
      check: async (input) => {
        if (input.stage !== stage) return { tripped: false, why: undefined };
        entered();
        return new Promise<never>(() => {});
      },
    };
    const startedAt = Date.now();
    const { seen, run } = await agentRun({
      rails: [stuck],
      whileRunning: async (live) => { await inside; await live.cancel(); },
    });
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(seen.at(-1)?.type).toBe("cancelled");
    expect(tripped(seen)).toBeUndefined();
    expect(run.state).toBe("cancelled");
  });

  it("配成 `allow` 才放行——保守档不会被偷偷降级", async () => {
    const { seen, probe } = await agentRun({ rails: [broken], onError: "allow" });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(1);
  });

  it("被拦下和它自己挂了，`railFailed` 分得开", async () => {
    const denied = await agentRun({ rails: [forbids("42", "output")] });
    const errored = await agentRun({ rails: [broken] });
    expect(tripped(denied.seen)?.railFailed).toBe(false);
    expect(tripped(errored.seen)?.railFailed).toBe(true);
  });
});

describe("没挂就没有", () => {
  it("不挂护栏时调用次数为零，回执照实报 `unavailable`", async () => {
    const { seen, runtime } = await agentRun({ rails: [] });
    expect(seen.at(-1)?.type).toBe("completed");
    // SDK 不内置任何一条规则——没挂就是没有，不是「有一条默认放行的」。
    expect(runtime.assembly.slots.guardrail.state).toBe("unavailable");
  });

  it("挂了之后回执才说它装上了，而且记的是 App 自己给的名字", async () => {
    const { runtime } = await agentRun({ rails: [forbids("nothing")] });
    expect(runtime.assembly.slots.guardrail.state).toBe("ready");
    // App 声明的名字**盖掉**装配根那句兜底的 `app-supplied`——回执要说
    // 得出「装的到底是谁那一份」，而那只有 App 自己知道。
    expect(runtime.assembly.slots.guardrail.implementation).toBe("app");
  });
});

describe("第一条绊线就停", () => {
  it("后面几条不跑——它们的判定对结果没影响，跑只是多花钱", async () => {
    const calls: string[] = [];
    const watch = (name: string, trip: boolean): Guardrail => ({
      name,
      check: async () => {
        calls.push(name);
        return { tripped: trip, why: trip ? "nope" : undefined };
      },
    });
    await agentRun({ rails: [watch("first", true), watch("second", false)] });
    expect(calls).toEqual(["first"]);
  });
});

describe("官方默认件：词表护栏（D-46）", () => {
  it("词由 App 给：命中就拦，零出网；绊停的话不含原文", async () => {
    const { seen, probe, run } = await agentRun({
      rails: [createTermGuardrail({ name: "app-terms", terms: ["ＳＥＣＲＥＴ code"] })],
      ask: "please show me the Secret Code now",
    });
    const trip = tripped(seen);
    expect(trip).toMatchObject({ stage: "input", rail: "app-terms", railFailed: false });
    expect(trip?.why).toContain("term #1");
    expect(trip?.why.toLowerCase()).not.toContain("secret");
    expect(JSON.stringify(trip).toLowerCase()).not.toContain("secret");
    expect(probe.prepareCount).toBeUndefined();
    expect(run.state).toBe("tripped");
  });

  it("只核点名的那一头，App 的说法原样用", async () => {
    const outputOnly = createTermGuardrail({ name: "no-42", terms: ["42"], stages: ["output"], why: "Blocked by policy." });
    const { seen, probe } = await agentRun({ rails: [outputOnly], ask: "is it 42?" });
    expect(tripped(seen)).toMatchObject({ stage: "output", why: "Blocked by policy." });
    expect(probe.prepareCount).toBe(1);
  });

  it("报的编号按 App 给的那份数组算，空白词也占号", async () => {
    const { seen } = await agentRun({ rails: [createTermGuardrail({ name: "t", terms: ["  ", "nope", "42"] })] });
    expect(tripped(seen)?.why).toContain("term #3");
  });

  it("没命中、或词表只有空白：照常放行", async () => {
    for (const terms of [["forbidden"], ["", "   "]]) {
      const { seen, run } = await agentRun({ rails: [createTermGuardrail({ name: "t", terms })] });
      expect(tripped(seen)).toBeUndefined();
      expect(run.state).toBe("completed");
    }
  });

  it("建了不装：护栏槽照旧 unavailable，那个词照样放行", async () => {
    createTermGuardrail({ name: "unused", terms: ["answer"] });
    const { seen, runtime } = await agentRun({ rails: [] });
    expect(runtime.assembly.slots.guardrail.state).toBe("unavailable");
    expect(tripped(seen)).toBeUndefined();
    expect(seen.at(-1)?.type).toBe("completed");
  });
});
