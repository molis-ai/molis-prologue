import { describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_ADAPTERS,
  createPrologueError,
  createRuntime,
  createSeededRandom,
  createUsageLedger,
  decideRetry,
  prepareWire,
  type ModelEvent,
  type RetryPolicy,
  type RetrySignal,
} from "../src/index.js";
import { sendModelAttempts } from "../src/model/core/index.js";
import {
  createMemoryHost,
  type MemoryHostOptions,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const POLICY: RetryPolicy = { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 20_000 };
/** 对方明说可以再来一次，但没给 `Retry-After`。 */
const SAFE: RetrySignal = { dispatched: true, retryable: true, retryAfterMs: undefined };

function decide(over: Partial<Parameters<typeof decideRetry>[0]> = {}) {
  return decideRetry({
    attempt: 1,
    policy: POLICY,
    signal: SAFE,
    random: createSeededRandom(7),
    remainingMs: 60_000,
    ...over,
  });
}

describe("限流与重试：怎么决定", () => {
  it("对方给了 `Retry-After` 就按对方的数等，不自己拍一个退避", () => {
    const told = decide({ signal: { ...SAFE, retryAfterMs: 5000 } });
    expect(told).toEqual({ kind: "retry", waitMs: 5000 });

    // 没给才用本地退避——而本地退避在这颗种子下**不是** 5000。
    const guessed = decide();
    expect(guessed.kind).toBe("retry");
    expect(guessed).not.toEqual({ kind: "retry", waitMs: 5000 });
  });

  it("退避在同一颗种子下可复现，而且一次比一次久", () => {
    const waits = [1, 2].map((attempt) => {
      const decision = decide({ attempt, random: createSeededRandom(7) });
      if (decision.kind !== "retry") {
        throw new Error("这一步本该重试");
      }
      return decision.waitMs;
    });
    // 同一颗种子、同一个 attempt，两次算出同一个数。
    const again = decide({ attempt: 1, random: createSeededRandom(7) });
    expect(again).toEqual({ kind: "retry", waitMs: waits[0] });
    // 换一颗种子就该换一个数——不然抖动是假的。
    const other = decide({ attempt: 1, random: createSeededRandom(99) });
    expect(other).not.toEqual(again);
    // 第二次等得比第一次久。
    expect(waits[1]).toBeGreaterThan(waits[0] as number);
    // 抖动只抖一半：算出来的数落在 [0.5, 1] 倍的基数之间。
    expect(waits[0]).toBeGreaterThanOrEqual(500);
    expect(waits[0]).toBeLessThanOrEqual(1000);
  });

  it("封顶之后不再往上翻", () => {
    const capped = decide({
      attempt: 9,
      policy: { maxAttempts: 20, baseDelayMs: 1000, maxDelayMs: 3000 },
    });
    expect(capped.kind).toBe("retry");
    if (capped.kind === "retry") {
      expect(capped.waitMs).toBeLessThanOrEqual(3000);
    }
  });

  it("已经派出、对方又没明说安全，就绝不自动重发", () => {
    const unknownOutcome = decide({
      signal: { dispatched: true, retryable: false, retryAfterMs: undefined },
    });
    expect(unknownOutcome.kind).toBe("stop");

    // 没派出去的可以重发——那一次一个字节都没上线。
    const neverLeft = decide({
      signal: { dispatched: false, retryable: false, retryAfterMs: undefined },
    });
    expect(neverLeft.kind).toBe("retry");
  });

  it("等不起就直接失败，不是等完再说", () => {
    const tooLong = decide({ signal: { ...SAFE, retryAfterMs: 5000 }, remainingMs: 4000 });
    expect(tooLong.kind).toBe("stop");
    if (tooLong.kind === "stop") {
      expect(tooLong.why).toContain("4000ms left");
    }
    // 刚好等完就到点，也算等不起——等完还得发，发不出去。
    expect(decide({ signal: { ...SAFE, retryAfterMs: 5000 }, remainingMs: 5000 }).kind).toBe("stop");
    expect(decide({ signal: { ...SAFE, retryAfterMs: 5000 }, remainingMs: 5001 }).kind).toBe("retry");
  });

  it("次数用完就停，并说清等过几次", () => {
    const spent = decide({ attempt: 3 });
    expect(spent).toEqual({ kind: "stop", why: "Gave up after 3 attempts." });
    expect(decide({ attempt: 2 }).kind).toBe("retry");
  });
});

it.each(["MODEL_BUDGET_EXCEEDED", "HOST_RESPONSE_INVALID"] as const)(
  "重试前的预算或读钟失败以终态返回给调用方（%s）", async code => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true, loopback: true }, script: {
      fail: { code: "MODEL_HTTP_ERROR", message: "429", status: 429 },
      failSignal: { dispatched: true, retryable: true, retryAfterMs: 0 },
    } }, probe);
    const usage = createUsageLedger(code === "MODEL_BUDGET_EXCEEDED" ? 1 : undefined);
    const start = { protocol: "openai-compatible", model: "m", endpoint: "http://127.0.0.1/chat",
      messages: [{ role: "user", text: "hi" }] } as const;
    const adapter = BUILT_IN_ADAPTERS.find(a => a.protocol === start.protocol)!;
    const events: ModelEvent[] = [];
    const sending = sendModelAttempts({
      start, primary: start, host, usage, retry: { policy: POLICY, random: createSeededRandom(7) },
      now: async () => {
        if (code === "HOST_RESPONSE_INVALID" && usage.budget.spentTokens > 0) throw createPrologueError(code, "Clock unavailable");
        return host.readClock();
      },
      emit: event => events.push(event), cancelled: () => false, subscribe: () => () => {}, setHandle() {},
      prepare: (target, emit) => ({
        wired: prepareWire(adapter, { model: target.model, messages: start.messages, params: {} }, emit), attachments: [],
      }),
    });
    await expect(sending).resolves.toMatchObject({ terminal: { type: "failed", error: { code } } });
    expect(probe.prepareCount).toBe(1);
    expect(events).toMatchObject([{ type: "usage-recorded", attempt: { failure: { status: 429 } } }]);
  },
);

async function agentRun(
  options: MemoryHostOptions,
  retry: Partial<RetryPolicy> = {},
  extra: { cancelAfterMs?: number } = {},
) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      files: { "a.ts": "export const a = 1;\n" },
      ...options,
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    randomSeed: 5,
    defaults: { retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 4, ...retry } },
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
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "hi" }],
    },
    agent: { idempotencyKey: `retry-${Math.random()}`, mode: "plan" },
  });
  if (extra.cancelAfterMs !== undefined) {
    setTimeout(() => void run.cancel(), extra.cancelAfterMs);
  }
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { seen, probe, host };
}

const ANSWER = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Answer"}}\n',
  'data: {"type":"message_stop"}\n',
];

/** 通过 Agent 的真实入口验证循环把策略和目标交给共用的 Model 派发逻辑。 */
describe("限流与重试：Agent 循环这条路", () => {
  it("限流一次，退避完第二次成功", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(1);
    // 真的准备了两次出网——不是第一次就悄悄成功了。
    expect(probe.prepareCount).toBe(2);
  });

  it("要等时先说在等、因为什么、什么时候再试，App 才能倒数而不是看一轮停在原地", async () => {
    const { seen, host } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429", status: 429 },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 40 },
      },
    });
    const waits = seen.filter((one) => one.type === "retry-waiting");
    expect(waits).toHaveLength(1);
    const wait = waits[0] as Extract<ModelEvent, { type: "retry-waiting" }>;
    expect(wait).toMatchObject({ model: "m", attempt: 1, waitMs: 40, reason: "rate-limited", status: 429 });
    // 重试时刻在 Runtime 的墙钟上：等的那一刻加上要等的时长（测试里这口钟不自己走）。
    expect(wait.retryAtMs).toBe(host.clock.read().wallTimeMs + 40);
    // 先说在等，再来第二次的正文。
    expect(seen.indexOf(wait)).toBeLessThan(seen.findIndex((one) => one.type === "text-delta"));
    expect(seen.at(-1)?.type).toBe("completed");
  });

  it("没派出就挂的那次也说在等，原因是没发出去；不重试的失败不说", async () => {
    const notSent = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_NETWORK_FAILED", message: "offline" },
        failTimes: 1,
        failSignal: { dispatched: false },
      },
    });
    const wait = notSent.seen.find((one) => one.type === "retry-waiting");
    expect(wait).toMatchObject({ reason: "not-sent", attempt: 1 });
    expect(wait && "status" in wait).toBe(false);

    const unavailable = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503", status: 503 },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
    });
    expect(unavailable.seen.find((one) => one.type === "retry-waiting")).toMatchObject({ reason: "unavailable", status: 503 });

    const refused = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "500", status: 500 },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: false },
      },
    });
    expect(refused.seen.some((one) => one.type === "retry-waiting")).toBe(false);
  });

  it("次数用完时，每一次真要等的都说过，最后一次不再说", async () => {
    const { seen } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429", status: 429 },
        failTimes: 99,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
    });
    expect(seen.filter((one) => one.type === "retry-waiting").map((one) => (one as { attempt: number }).attempt)).toEqual([1, 2]);
    expect(seen.at(-1)?.type).toBe("failed");
  });

  it("对方没说安全就不补发，一次失败就是一次失败", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "500" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: false },
      },
    });
    expect(seen.at(-1)?.type).toBe("failed");
    // 只发了一次，也没有把第二次的正文当成这一次的回答。
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(0);
  });

  it("次数用完之后停下来，不无限重试", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429" },
        failTimes: 99,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
    });
    expect(seen.at(-1)?.type).toBe("failed");
    // 一共三次，不是三十次。
    expect(probe.prepareCount).toBe(3);
  });

  it("没回答就断了（unanswered）：默认一共两次就停，失败留给人手动重试", async () => {
    const { seen, probe } = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_NETWORK_FAILED", message: "dropped" },
          failTimes: 99,
          failSignal: { dispatched: true, retryable: true, unanswered: true },
        },
      },
      { maxAttempts: 5 },
    );
    expect(seen.at(-1)?.type).toBe("failed");
    expect(probe.prepareCount).toBe(2);
  });

  it("没回答就断了：补发一次成功就接着跑；上限可配（maxUnansweredAttempts）", async () => {
    const recovered = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_NETWORK_FAILED", message: "dropped" },
          failTimes: 1,
          failSignal: { dispatched: true, retryable: true, unanswered: true },
        },
      },
      { maxAttempts: 5 },
    );
    expect(recovered.seen.at(-1)?.type).toBe("completed");
    expect(recovered.probe.prepareCount).toBe(2);
    const wider = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_NETWORK_FAILED", message: "dropped" },
          failTimes: 99,
          failSignal: { dispatched: true, retryable: true, unanswered: true },
        },
      },
      { maxAttempts: 5, maxUnansweredAttempts: 4 },
    );
    expect(wider.seen.at(-1)?.type).toBe("failed");
    expect(wider.probe.prepareCount).toBe(4);
  });

  it("小上限不越过 maxAttempts；收到过字节的照样一次都不补发", async () => {
    expect(decide({ attempt: 1, signal: { ...SAFE, unanswered: true }, policy: { ...POLICY, maxAttempts: 1 } }).kind).toBe("stop");
    expect(decide({ attempt: 1, signal: { ...SAFE, unanswered: true } }).kind).toBe("retry");
    expect(decide({ attempt: 2, signal: { ...SAFE, unanswered: true } })).toEqual({ kind: "stop", why: "Gave up after 2 attempts." });
    const { seen, probe } = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_NETWORK_FAILED", message: "the stream died" },
          failTimes: 1,
          failAfterFrames: 1,
          failSignal: { dispatched: true, retryable: true, unanswered: true },
        },
      },
      { maxAttempts: 5 },
    );
    expect(seen.at(-1)?.type).toBe("failed");
    expect(probe.prepareCount).toBe(1);
  });

  it("流到一半断了就不补发，不把两次的正文拼成一个回答", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_NETWORK_FAILED", message: "the stream died" },
        failTimes: 1,
        failAfterFrames: 1,
        // 就算对方说「可以再发一次」，收到过字节这件事本身就否掉重发。
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
    });
    expect(seen.at(-1)?.type).toBe("failed");
    expect(probe.prepareCount).toBe(1);
    // 那半截正文没有被接上第二次的正文。
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(1);
  });

  it("等待中取消，就不再发那一次", async () => {
    const { seen, probe } = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_HTTP_ERROR", message: "429" },
          failTimes: 1,
          failSignal: { dispatched: true, retryable: true, retryAfterMs: 300 },
        },
      },
      { maxAttempts: 5 },
      { cancelAfterMs: 20 },
    );
    expect(seen.at(-1)?.type).toBe("cancelled");
    // 等完不等于要发。
    expect(probe.prepareCount).toBe(1);
  });

  it("退避不轮询：一张按对方时长定的表，取消一到立刻醒（不等满 Retry-After）", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      const started = Date.now();
      const { seen, probe } = await agentRun(
        {
          script: {
            frames: ANSWER,
            fail: { code: "MODEL_HTTP_ERROR", message: "429" },
            failTimes: 1,
            failSignal: { dispatched: true, retryable: true, retryAfterMs: 31_337 },
          },
        },
        { maxAttempts: 5 },
        { cancelAfterMs: 50 },
      );
      expect(seen.some((one) => one.type === "retry-waiting")).toBe(true);
      expect(seen.at(-1)?.type).toBe("cancelled");
      expect(probe.prepareCount).toBe(1);
      // 三十多秒的退避被取消当场打断。
      expect(Date.now() - started).toBeLessThan(5_000);
      // 等待是一张按对方时长（31.337 秒）定的表，不是一串 20ms 的回头看。
      expect(timers.mock.calls.some((call) => call[1] === 31_337)).toBe(true);
    } finally {
      timers.mockRestore();
    }
  });

  it("等不起就不等：截止时间比退避还短时直接失败", async () => {
    const { seen, probe } = await agentRun(
      {
        script: {
          frames: ANSWER,
          fail: { code: "MODEL_HTTP_ERROR", message: "429" },
          failTimes: 1,
          // 对方说等 200 秒，而这次调用的默认墙钟预算只有 180 秒。
          failSignal: { dispatched: true, retryable: true, retryAfterMs: 200_000 },
        },
      },
      { maxAttempts: 5 },
    );
    expect(seen.at(-1)?.type).toBe("failed");
    // 等不起就**一次都不补发**，而不是等完 200 秒再发现来不及。
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(0);
  });
});

/**
 * 三个 Host 都要在**说不清楚的时候**落到「不许重发」那一边。
 * 一个说不清楚的回答被读成允许重发，就是把一次收费的调用变成两次。
 */
describe("限流与重试：Host 说不清楚时的那一边", () => {
  it("内存 Host 不认得这次调用时，报「已经派出、不可重试」", async () => {
    const host = createMemoryHost();
    const inspected = await host.inspectModelNetwork({ id: "never-issued" });
    expect(inspected.status).toBe("failed");
    expect(inspected.dispatched).toBe(true);
    expect(inspected.retryable).toBe(false);
    expect(inspected.retryAfterMs).toBeUndefined();
  });

  it("Host 说不清楚时，决策就是不重发", () => {
    const decision = decideRetry({
      attempt: 1,
      policy: POLICY,
      signal: { dispatched: true, retryable: false, retryAfterMs: undefined },
      random: createSeededRandom(7),
      remainingMs: 60_000,
    });
    expect(decision.kind).toBe("stop");
  });
});
