import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ModelTarget } from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostOptions,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
/**
 * 两种方言都放：备选目标走的是另一条协议线，只给一种方言的话它
 * **一个字也解析不出来**，那一轮就是空的——于是测到的不再是「换了
 * 目标」，而是「空回合被重采样」，两件事混在一起。
 *
 * 各自的解析器只认自己那一份，另一份原样落到 `unknown` 里。
 */
const ANSWER = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Answer"}}\n',
  'data: {"choices":[{"index":0,"delta":{"content":"Answer"}}]}\n',
  'data: {"type":"message_stop"}\n',
  "data: [DONE]\n",
];

/**
 * **必须走 `startAgentRun`**：不带 `rootRef` 走的是单次调用那条路，
 * 备选链不在那条路上，测了也证明不了循环这一侧接对了。
 */
async function agentRun(
  script: MemoryHostOptions["script"],
  fallback?: readonly ModelTarget[],
  /** 主目标的凭证是坏的：准备阶段就发不出去。 */
  brokenPrimaryCredential = false,
) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { ...(script === undefined ? {} : { script }), files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    randomSeed: 5,
    // 退避调小，好让测试跑得完；重试与备选是两件事，这里测的是后者。
    defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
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
      model: "primary",
      credentialRef: brokenPrimaryCredential ? { ...cred.ref, id: "gone" } : cred.ref,
      messages: [{ role: "user", text: "hi" }],
      ...(fallback === undefined
        ? {}
        : // 备选自带钥匙：不给的话它会沿用主目标那把，而那把正是坏的。
          { fallback: fallback.map((one) => ({ ...one, credentialRef: cred.ref })) }),
    },
    agent: { idempotencyKey: `fb-${Math.random()}`, mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { seen, probe, spent: () => runtime.usage.spentTokens };
}

const SECOND: ModelTarget = {
  protocol: "openai-compatible",
  endpoint: "https://api.example.com/v1/chat/completions",
  model: "backup",
};

describe("备选链", () => {
  it("默认关：没配备选时，主目标失败就是这次失败，一次也不往下走", async () => {
    const { seen, probe } = await agentRun({
      frames: ANSWER,
      fail: { code: "MODEL_HTTP_ERROR", message: "503" },
      failTimes: 1,
      failSignal: { dispatched: true, retryable: true },
    });
    expect(seen.at(-1)?.type).toBe("failed");
    // **备选调用次数为零。**
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(0);
  });

  it("主目标失败就换下一个，而且换得出来看得见", async () => {
    const { seen, probe } = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      [SECOND],
    );
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);

    // 换了目标必须看得见——不是一条看不出来源的回答。
    const switched = seen.filter((one) => one.type === "fallback");
    expect(switched).toHaveLength(1);
    expect(switched[0]).toMatchObject({ from: "primary", to: "backup" });
  });

  it("换目标是新的一次调用：新请求体、两条用量，不是同一次的续跑", async () => {
    const switched = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      [SECOND],
    );
    expect(switched.seen.at(-1)?.type).toBe("completed");
    // 第二次发的是 **backup 的请求体**，不是把主目标那条重发一遍。
    expect(switched.probe.bodyText).toContain('"backup"');
    expect(switched.probe.bodyText).not.toContain('"primary"');

    // 派出去的两次**各记一笔**：换了目标之后的账比只发一次的多。
    // 合成一条的话，这两个数会一样。
    const straight = await agentRun({ frames: ANSWER }, [SECOND]);
    // 两条账加起来约等于一条的两倍。只记一条的话这个比值到不了 1.5。
    expect(switched.spent()).toBeGreaterThan(straight.spent() * 1.5);
  });

  it("跨协议也能换：备选走另一条协议线", async () => {
    const { probe } = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      [SECOND],
    );
    // 换了协议线：认证头从 `x-api-key` 换成了 bearer。
    expect(probe.authScheme).toBe("bearer");
    // 也真的发去了备选那个地址，不是拿新请求体打主目标。
    expect(probe.endpoint).toBe(SECOND.endpoint);
  });

  it("已经开始吐字之后不换：不把两个模型的正文拼成一条回答", async () => {
    const { seen, probe } = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_NETWORK_FAILED", message: "the stream died" },
        failTimes: 1,
        failAfterFrames: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      [SECOND],
    );
    expect(seen.at(-1)?.type).toBe("failed");
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(0);
    // 那半截正文没有被接上第二个模型的正文。
    expect(seen.filter((one) => one.type === "text-delta")).toHaveLength(1);
  });

  it("已经派出、对方又没明说安全，就不换目标", async () => {
    const { seen, probe } = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "500" },
        failTimes: 1,
        // 结果未知：那一次可能已经跑完并计了费。换目标 = 一份请求
        // 收两次钱、两个答案。
        failSignal: { dispatched: true, retryable: false },
      },
      [SECOND],
    );
    expect(seen.at(-1)?.type).toBe("failed");
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(0);
  });

  it("链走完还不行就是失败，不回落到「随便找一个能用的」", async () => {
    const { seen, probe } = await agentRun(
      {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 99,
        failSignal: { dispatched: true, retryable: true },
      },
      [SECOND, { ...SECOND, model: "third" }],
    );
    expect(seen.at(-1)?.type).toBe("failed");
    // 三个目标各试一次，然后停。
    expect(probe.prepareCount).toBe(3);
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(2);
  });

  it("主目标连发都发不出去时也换：那一次确定没派出", async () => {
    const { seen, probe } = await agentRun(
      { frames: ANSWER },
      [SECOND],
      true,
    );
    // 主目标的凭证不在了——准备阶段就挂，一个字节都没上线。
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(1);
    expect(probe.endpoint).toBe(SECOND.endpoint);
  });

  it("主目标成功时备选一次都不用", async () => {
    const { seen, probe } = await agentRun({ frames: ANSWER }, [SECOND]);
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(0);
  });
});
