import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isContextOverflow,
  shouldCompact,
  createConservativeCounter,
  type ContextCompactor,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

async function run(options: {
  readonly turns: readonly { frames: readonly string[] }[];
  readonly compactor?: ContextCompactor;
  readonly aboveTokens?: number;
  readonly script?: unknown;
  /** 开局就给一长串消息，好让「有旧段可压」这件事成立。 */
  readonly messages?: readonly { readonly role: "user"; readonly text: string }[];
  /** 看最后一次真的送上线的请求体长什么样。 */
  readonly probe?: MemoryHostPrepareProbe;
}) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(
      {
        script: (options.script ?? {
          turns: options.turns.map((one) => ({ frames: [...one.frames] })),
        }) as never,
        files: { "a.ts": "export const a = 1;\n" },
      },
      options.probe,
    ),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.aboveTokens === undefined
      ? {}
      : { config: { context: { compactAboveTokens: options.aboveTokens } } }),
    ...(options.compactor === undefined
      ? {}
      : {
          slots: {
            "context-compaction": {
              implementation: "test",
              version: "1.0.0",
              impl: options.compactor,
            },
          },
        }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: options.messages ?? [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `cp-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return seen;
}

describe("超预算就先压一次", () => {
  it("装了摘要器，压过之后**发一条事件**", async () => {
    // 一次压缩在外面完全不可见的话，模型的回答会突然变得像换了个人。
    let asked = 0;
    const compactor: ContextCompactor = async ({ older }) => {
      asked += 1;
      return `we discussed ${older.length} things`;
    };
    const seen = await run({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("done")],
      compactor,
      // 阈值压到很低，好让它一定触发。
      aboveTokens: 1,
    });
    expect(asked).toBeGreaterThan(0);
    const compacted = seen.filter(
      (one): one is Extract<ModelEvent, { type: "compacted" }> => one.type === "compacted",
    );
    expect(compacted.length).toBeGreaterThan(0);
    expect(compacted[0]?.replaced).toBeGreaterThan(0);
  }, 20_000);

  it("**没装摘要器就压不了**，不是悄悄丢一半历史", async () => {
    const seen = await run({
      turns: [READS, READS, READS, says("done")],
      aboveTokens: 1,
    });
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    // 照常跑完——压不了不等于跑不了。
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("**系统那一条永远留着**", async () => {
    // 它说的是这一轮的档位和工具名单。压掉它，模型就会在不知道自己
    // 少了什么的情况下继续干活。
    const probe: MemoryHostPrepareProbe = {};
    await run({
      turns: [says("a"), says("b")],
      compactor: async () => "the earlier part",
      aboveTokens: 1,
      messages: Array.from({ length: 12 }, (_, n) => ({
        role: "user" as const,
        text: `earlier turn ${n}`,
      })),
      probe,
    });
    // 压过之后送上线的那一份里，系统提示还在。
    expect(probe.bodyText).toContain("You inspect a local project");
    // 而被收起来的那些原文不在了。
    expect(probe.bodyText).not.toContain("earlier turn 0");
    expect(probe.bodyText).toContain("the earlier part");
  }, 20_000);

  it("没超阈值就不压", async () => {
    let asked = 0;
    const seen = await run({
      turns: [says("short")],
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(0);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
  }, 20_000);

  it("**事件账不删**：压过之后先前的工具结果事件还在", async () => {
    // 压的是下一次请求的前缀，不是历史。
    const seen = await run({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("done")],
      compactor: async () => "summary",
      aboveTokens: 1,
    });
    const before = seen.findIndex((one) => one.type === "compacted");
    expect(before).toBeGreaterThan(0);
    // 压缩之前发出的工具结果一条没少。
    expect(seen.slice(0, before).some((one) => one.type === "tool-result")).toBe(true);
  }, 20_000);
});

describe("溢出后压一次再试同一轮", () => {
  it("对方报窗口装不下：**压一次，从同一个触发点续**", async () => {
    // 第一次调用报溢出，压完之后第二次成功——而且**不扣轮次**：
    // 那一轮什么也没产出。
    let asked = 0;
    const seen = await run({
      turns: [],
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"content":"recovered"}}]}\n',
          "data: [DONE]\n",
        ],
        fail: { code: "MODEL_HTTP_ERROR", message: "maximum context length is 8192 tokens" },
        failTimes: 1,
        // **已派出、不可重试**：重发不安全，所以重试那一档不接手，
        // 溢出这一档才轮得上。`dispatched: false` 的失败是可以直接重发
        // 的，那时重试先把它解决了，压缩根本不该插手。
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "the earlier part, summarised";
      },
      aboveTokens: 10_000_000,
      // 开局就有旧段可压。只有两条消息的对话，压缩救不了溢出——
      // 那时压不了就是压不了。
      messages: Array.from({ length: 12 }, (_, n) => ({
        role: "user" as const,
        text: `earlier turn ${n}`,
      })),
    });
    expect(asked).toBe(1);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    // 续上之后跑完了。
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("**同一个触发点上压完还溢出就不再压**", async () => {
    // 不用另设开关：压一次之后前缀就是「系统那条 + 摘要 + 最近几条」，
    // 正好是「没有旧段可压」的形状，循环自己就停了。
    let asked = 0;
    const seen = await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "maximum context length is 8192 tokens" },
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "summary";
      },
      aboveTokens: 10_000_000,
      // 开局足够长，**压完之后仍然有旧段可压**——不然「只试一轮」
      // 和「压不动了」在结果上分不开。
      messages: Array.from({ length: 40 }, (_, n) => ({
        role: "user" as const,
        text: `earlier turn ${n}`,
      })),
    });
    expect(asked).toBe(1);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 20_000);

  it("**没装摘要器时，溢出就是一次明确的失败**——不是假装压过了", async () => {
    // 假装压过了会让循环以为「续得上」，于是回到同一个触发点再发
    // 一次，而请求体一个字都没变。
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "maximum context length is 8192 tokens" },
        failSignal: { dispatched: true, retryable: false },
      },
      messages: Array.from({ length: 40 }, (_, n) => ({
        role: "user" as const,
        text: `earlier turn ${n}`,
      })),
      probe,
    });
    expect(seen.at(-1)?.type).toBe("failed");
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    // **而且没有多发一次。** 假装压过了会让循环回到同一个触发点再发
    // 一次，而请求体一个字都没变——白花一次钱。
    expect(probe.prepareCount).toBe(1);
  }, 20_000);

  it("**没有旧段可压时，溢出就是一次明确的失败**", async () => {
    // 只有两条消息的对话，压缩救不了溢出——那时压不了就是压不了，
    // 不是把仅有的那两条也收进摘要。
    let asked = 0;
    const seen = await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "maximum context length is 8192 tokens" },
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(0);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 20_000);

  it("**普通失败不触发压缩**", async () => {
    let asked = 0;
    await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "503 upstream unavailable" },
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    // 一次网络抖动不该让历史被压掉一半。
    expect(asked).toBe(0);
  }, 20_000);
});

describe("溢出判据", () => {
  it("只认明确说了窗口装不下的那几种", () => {
    // 把一切失败都当溢出，一次网络抖动会让历史被压掉一半，而压掉的
    // 那一半在模型看见的那份里再也回不来。
    expect(isContextOverflow({ code: "MODEL_CONTEXT_OVERFLOW" })).toBe(true);
    expect(isContextOverflow({ message: "This model's maximum context length is 8192 tokens" })).toBe(
      true,
    );
    expect(isContextOverflow({ code: "MODEL_HTTP_ERROR", message: "503 upstream" })).toBe(false);
    expect(isContextOverflow({ message: "connection reset" })).toBe(false);
  });

  it("判压不压按估出来的 token 数", () => {
    const counter = createConservativeCounter();
    expect(shouldCompact({ text: "x".repeat(4000), counter, aboveTokens: 100 })).toBe(true);
    expect(shouldCompact({ text: "short", counter, aboveTokens: 100 })).toBe(false);
  });
});
