import { describe, expect, it } from "vitest";
import {
  createCircuitBreaker,
  createRuntime,
  DEFAULT_BREAKER_LIMITS,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const LIMITS = { maxConsecutiveErrors: 3, maxRepeatedCalls: 3, maxRepeatedText: 3 };

describe("三个计数器", () => {
  it("同一工具同一输入连续到上限就停", () => {
    const breaker = createCircuitBreaker(LIMITS);
    for (let n = 0; n < 3; n += 1) {
      breaker.noteToolCall({ name: "read", args: '{"path":"a"}', ok: false });
    }
    const hit = breaker.tripped();
    expect(hit?.reason).toBe("repeated-calls");
    // 说得出连续多少次——不然人不知道它到底转了几圈。
    expect(hit?.count).toBe(3);
  });

  it("换了参数就不算打转", () => {
    // 换参数是在试别的路。
    const breaker = createCircuitBreaker(LIMITS);
    for (const path of ["a", "b", "c", "d", "e"]) {
      breaker.noteToolCall({ name: "read", args: `{"path":"${path}"}`, ok: false });
    }
    expect(breaker.tripped()?.reason).not.toBe("repeated-calls");
  });

  it("连续出错到上限就停", () => {
    const breaker = createCircuitBreaker(LIMITS);
    for (let n = 0; n < 3; n += 1) {
      breaker.noteError();
    }
    expect(breaker.tripped()?.reason).toBe("repeated-errors");
  });

  it("同一片文本连续重复到上限就停", () => {
    const breaker = createCircuitBreaker(LIMITS);
    for (let n = 0; n < 3; n += 1) {
      breaker.noteText("I will now read the file.");
    }
    expect(breaker.tripped()?.reason).toBe("repeated-text");
  });

  it("空文本不算重复", () => {
    // 一轮什么也没说是**空回合**那一档的事，两条规则各管各的。
    const breaker = createCircuitBreaker(LIMITS);
    for (let n = 0; n < 10; n += 1) {
      breaker.noteText("   ");
    }
    expect(breaker.tripped()).toBeUndefined();
  });

  it("偶尔失败一两次不触发", () => {
    const breaker = createCircuitBreaker(DEFAULT_BREAKER_LIMITS);
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    expect(breaker.tripped()).toBeUndefined();
  });
});

describe("有进展就清零", () => {
  it("成功一次工具调用，错误和重复都归零", () => {
    // 不清的话，一次跑到一半修好了的会话会在几轮之后莫名其妙地熔断，
    // 而那时一切都在正常工作。
    const breaker = createCircuitBreaker(LIMITS);
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    breaker.noteToolCall({ name: "read", args: "{}", ok: true });
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    breaker.noteToolCall({ name: "read", args: "{}", ok: false });
    expect(breaker.tripped()).toBeUndefined();
  });

  it("产出新内容也清零错误", () => {
    const breaker = createCircuitBreaker(LIMITS);
    breaker.noteError();
    breaker.noteError();
    breaker.noteText("something new");
    breaker.noteError();
    breaker.noteError();
    expect(breaker.tripped()).toBeUndefined();
  });

  it("人给新指示，**三个一起清零**", () => {
    const breaker = createCircuitBreaker(LIMITS);
    for (let n = 0; n < 3; n += 1) {
      breaker.noteToolCall({ name: "read", args: "{}", ok: false });
      breaker.noteText("same");
    }
    expect(breaker.tripped()).toBeDefined();
    breaker.noteNewInstruction();
    // 会话留着，接着跑。
    expect(breaker.tripped()).toBeUndefined();
  });
});

// ── 跑起来之后 ───────────────────────────────────────────────────────

/** 模型每一轮都用同样的参数调同样的工具，而那个文件不存在。 */
const SPINS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"missing.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

describe("循环里的熔断", () => {
  it("原地打转到上限就停，终态**和失败区分得开**", async () => {
    const notices: { outcome: string }[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: SPINS, files: {} }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { agent: { breaker: LIMITS }, delivery: { notify: "always" } },
      onRunSettled: (one) => {
        notices.push(one);
      },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read it" }],
      },
      agent: { idempotencyKey: `cb-${Math.random()}`.replace(".", "-"), mode: "plan", budget: { maxTurns: 20 } },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (
          event.type === "circuit-tripped" ||
          event.type === "completed" ||
          event.type === "failed" ||
          event.type === "cancelled"
        ) {
          resolve();
        }
      });
    });

    const tripped = seen.find(
      (one): one is Extract<ModelEvent, { type: "circuit-tripped" }> =>
        one.type === "circuit-tripped",
    );
    expect(tripped).toBeDefined();
    expect(tripped?.reason).toBe("repeated-calls");
    // 真失败是某件事出错了，熔断是「没有任何新东西发生」。混成
    // `failed` 的话，人查了半天也找不到那个不存在的错误。
    expect(seen.some((one) => one.type === "failed")).toBe(false);
    expect(seen.some((one) => one.type === "completed")).toBe(false);
    // 会话留着——控制面是「停了」，不是「失败了」。Run 是独立熔断终态。
    expect(control.state).toBe("stopped");
    expect(run.state).toBe("circuit-tripped");
    expect((await runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(notices).toHaveLength(1);
    expect(notices[0]?.outcome).toBe("tripped");
    await runtime.shutdown();
  }, 15000);
});
