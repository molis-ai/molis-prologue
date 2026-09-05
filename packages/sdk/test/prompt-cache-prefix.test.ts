import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ModelTarget } from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostOptions,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ANSWER = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
  'data: {"type":"message_stop"}\n',
];

/** 让模型先要一次工具，再给答案——这样一次运行里有**两轮**。 */
const TOOL_THEN_ANSWER = {
  turns: [
    {
      frames: [
        'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"read"}}\n',
        'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n',
        'data: {"type":"content_block_stop"}\n',
        'data: {"type":"message_stop"}\n',
      ],
    },
    { frames: ANSWER },
  ],
};

async function agentRun(input: {
  readonly script: MemoryHostOptions["script"];
  readonly promptCache: "off" | "best-effort" | "required";
  readonly fallback?: readonly ModelTarget[];
  /** 允许发几次。默认 1 = 不重试。 */
  readonly maxAttempts?: number;
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { ...(input.script === undefined ? {} : { script: input.script }), files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    randomSeed: 5,
    defaults: { retry: { maxAttempts: input.maxAttempts ?? 1, baseDelayMs: 1, maxDelayMs: 2 } },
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
      // **缓存只有 anthropic 兼容线有可开的字段**，所以这一册走那条。
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "hi" }],
      promptCache: input.promptCache,
      ...(input.fallback === undefined
        ? {}
        : { fallback: input.fallback.map((one) => ({ ...one, credentialRef: cred.ref })) }),
    },
    agent: { idempotencyKey: `pc-${Math.random()}`, mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { seen, probe };
}

const SECOND: ModelTarget = {
  protocol: "anthropic-compatible",
  endpoint: "https://api.other.com/v1/messages",
  model: "backup",
};

/**
 * 前缀指纹里必须有**目标身份**。
 *
 * 对方那边的缓存前缀是一家一份的。只按内容算指纹的话，切到一个从没
 * 见过这段前缀的 Provider 时指纹完全相同——`required` 档该失败而不
 * 失败，`best-effort` 档则是照价收费而调用方以为省了。
 */
describe("换目标就让本地前缀失效", () => {
  it("`required` 档下换备选目标必须失败，不是照样带缓存字段发出去", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      promptCache: "required",
      fallback: [SECOND],
    });
    expect(seen.at(-1)?.type).toBe("failed");
    const failure = seen.at(-1);
    expect(failure?.type === "failed" && failure.error.code).toBe(
      "MODEL_PROMPT_CACHE_UNAVAILABLE",
    );
    // **第二个目标一个字节都没发出去。**
    expect(probe.prepareCount).toBe(1);
  });

  it("同一个目标重发不算前缀变了", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
      promptCache: "required",
      maxAttempts: 3,
    });
    // 重试算的是同一个指纹，所以 `required` 不该在这里炸。
    expect(seen.at(-1)?.type).toBe("completed");
    // 真的发了两次——第二次是同一个目标的重发，指纹一样所以缓存还算数。
    expect(probe.prepareCount).toBe(2);
  });

  it("换了目标之后 `best-effort` 档说明里要标着前缀已经失效", async () => {
    const { seen } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      promptCache: "best-effort",
      fallback: [SECOND],
    });
    // 不失败，但换过去了——不让调用方以为省了钱。
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(1);
  });
});

/**
 * 前缀指纹**不能拿 transcript 的条数当**。
 *
 * 压缩之后条数可能一样而内容已经换了一份，而对方那边的缓存前缀是按
 * 内容算的。
 */
describe("前缀长了就让本地缓存失效", () => {
  it("`required` 档下第二轮必须失败——前缀已经不是第一轮那份", async () => {
    const { seen, probe } = await agentRun({
      script: TOOL_THEN_ANSWER,
      promptCache: "required",
    });
    expect(seen.at(-1)?.type).toBe("failed");
    const failure = seen.at(-1);
    expect(failure?.type === "failed" && failure.error.code).toBe(
      "MODEL_PROMPT_CACHE_UNAVAILABLE",
    );
    // 第一轮发出去了，第二轮在发出前就失败。
    expect(probe.prepareCount).toBe(1);
  });

  it("`off` 档下多轮照常走完，缓存这回事根本不参与", async () => {
    const { seen, probe } = await agentRun({ script: TOOL_THEN_ANSWER, promptCache: "off" });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);
  });
});
