import { describe, expect, it } from "vitest";
import { createAuditProjection, createRuntime, type AuditEntry, type PrologueError, type Run } from "../src/index.js";
import { isPublicErrorClean } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const CAPS = { structuredOutput: false, promptCache: false, tools: true } as const;

async function ready(host = createMemoryHost()) {
  const runtime = await createRuntime({ app: APP, host, network: { model: true }, randomSeed: 5 });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-secret-value-here") },
  });
  return { host, runtime, credentialRef: written.ref };
}

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("模型目录", () => {
  it("按精确引用解析出回执，回执改不了", async () => {
    const { runtime } = await ready();
    const entry = runtime.models.register({
      name: "minimax",
      protocol: "anthropic-compatible",
      endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
      model: "MiniMax-M3",
      purposes: ["coding"],
      capabilities: CAPS,
    });

    const resolved = runtime.models.resolve({ ref: entry.ref });
    expect(resolved.model).toBe("MiniMax-M3");
    expect(resolved.protocol).toBe("anthropic-compatible");
    expect(resolved.resolvedBy).toBe("reference");
    // 回执冻住了：拿到之后改不动。
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(() => {
      (resolved as { model: string }).model = "something-else";
    }).toThrow();
  });

  it("按用途解析：只有一个候选时成功", async () => {
    const { runtime } = await ready();
    runtime.models.register({
      name: "coder",
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "c-1",
      purposes: ["coding"],
      capabilities: CAPS,
    });
    const resolved = runtime.models.resolve({ purpose: "coding" });
    expect(resolved.model).toBe("c-1");
    expect(resolved.resolvedBy).toBe("purpose");
  });

  it("两个候选都声称同一用途时失败，不悄悄挑一个", async () => {
    const { runtime } = await ready();
    for (const model of ["a-1", "b-1"]) {
      runtime.models.register({
        name: model,
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model,
        purposes: ["coding"],
        capabilities: CAPS,
      });
    }
    const error = failure(() => runtime.models.resolve({ purpose: "coding" }));
    expect(error.code).toBe("MODEL_PURPOSE_AMBIGUOUS");
    expect(error.safeMessage).toContain("coding");
  });

  it("引用不存在、用途没人认领，都是明确失败", async () => {
    const { runtime } = await ready();
    expect(
      failure(() => runtime.models.resolve({ ref: { kind: "model", id: "nope", revision: 1 } })).code,
    ).toBe("MODEL_NOT_FOUND");
    expect(failure(() => runtime.models.resolve({ purpose: "translation" })).code).toBe("MODEL_NOT_FOUND");
  });

  it("非 https 端点登记失败（回环除外）", async () => {
    const { runtime } = await ready();
    expect(
      failure(() =>
        runtime.models.register({
          name: "insecure",
          protocol: "openai-compatible",
          endpoint: "http://api.example.com/v1",
          model: "x",
          purposes: [],
          capabilities: CAPS,
        }),
      ).code,
    ).toBe("RUNTIME_OPTIONS_INVALID");
    // 本机回环可以——本地模型服务通常没有证书。
    expect(() =>
      runtime.models.register({
        name: "local",
        protocol: "openai-compatible",
        endpoint: "http://localhost:11434/v1/chat/completions",
        model: "x",
        purposes: [],
        capabilities: CAPS,
      }),
    ).not.toThrow();
  });

  it("能力要明说，不靠品牌名猜", async () => {
    const { runtime } = await ready();
    const entry = runtime.models.register({
      name: "no-tools",
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "x",
      purposes: [],
      capabilities: { structuredOutput: false, promptCache: false, tools: false },
    });
    expect(runtime.models.resolve({ ref: entry.ref }).capabilities.tools).toBe(false);
  });
});

function terminal(run: Run): Promise<void> {
  return new Promise((resolve) => {
    const stop = run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        stop();
        resolve();
      }
    });
  });
}

describe("审计投影", () => {
  it("能按一次 Run 拿到脱敏时间线", async () => {
    const { runtime, credentialRef } = await ready();
    const seen: AuditEntry[] = [];
    const projection = createAuditProjection({ record: (entry) => seen.push(entry) });
    projection.start();

    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef,
      messages: [{ role: "user", text: "hi" }],
    });
    run.subscribe((event) => projection.observe(event));
    await terminal(run);

    expect(seen[0]?.kind).toBe("run-started");
    expect(seen.some((entry) => entry.kind === "text")).toBe(true);
    expect(seen.at(-1)?.kind).toBe("run-completed");
    // 序号是投影给的，连续且不重复。
    expect(seen.map((entry) => entry.seq)).toEqual(seen.map((_, index) => index + 1));
    // 时间线里不抄模型正文。
    expect(JSON.stringify(seen)).not.toContain("Hello");
  });

  it("指标挂了不影响写入是否发生", async () => {
    const { runtime, credentialRef } = await ready();
    // 这个 sink 每次都炸。
    const projection = createAuditProjection({
      record: () => {
        throw new Error("sink is down");
      },
    });
    projection.start();

    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef,
      messages: [{ role: "user", text: "hi" }],
    });
    run.subscribe((event) => projection.observe(event));
    await terminal(run);

    // 投影全程在抛，Run 照样跑到完成。
    expect(run.state).toBe("completed");
    // 自己那份时间线仍然攒下来了——只是送不出去。
    expect(projection.entries.at(-1)?.kind).toBe("run-completed");
  });

  it("失败的 Run 记下稳定机器码，不含密钥", async () => {
    const host = createMemoryHost({
      script: { fail: { code: "MODEL_HTTP_ERROR", message: "The provider rejected the request (401)." } },
    });
    const { runtime, credentialRef } = await ready(host);
    const projection = createAuditProjection({ record: () => {} });

    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef,
      messages: [{ role: "user", text: "hi" }],
    });
    run.subscribe((event) => projection.observe(event));
    await terminal(run);

    const failed = projection.entries.find((entry) => entry.kind === "run-failed");
    expect(failed?.code).toBe("MODEL_HTTP_ERROR");
    expect(JSON.stringify(projection.entries)).not.toContain("sk-secret-value-here");
  });

  it("不认识的事件种类标成 unknown，不当成成功", async () => {
    const projection = createAuditProjection({ record: () => {} });
    projection.observe({ type: "something-new" } as never);
    const entry = projection.entries.at(-1);
    expect(entry?.kind).toBe("unknown");
    expect(entry?.detail).toContain("something-new");
  });

  it("**现代 Run 事件各有归类,不再落成 unknown,而且不抄正文**", () => {
    const seen: AuditEntry[] = [];
    const projection = createAuditProjection({ record: (entry) => seen.push(entry) });
    const ref = <K extends string>(kind: K, id: string) => ({ kind, id, revision: 1 }) as never;
    const events = [
      { type: "awaiting-approval", effectRef: ref("effect", "e1"), pendingRef: ref("pending", "p1"), why: "写 /Users/alice/.env" },
      { type: "awaiting-input", pendingRef: ref("pending", "p2"), kind: "text", why: "你想要哪个？" },
      { type: "pending-settled", pendingRef: ref("pending", "p2") },
      { type: "agent-control", state: "paused" },
      { type: "subagent-ended", ref: ref("subagent", "s1"), state: "failed", session: ref("session", "c"), run: ref("run", "r"), parentSession: ref("session", "p"), parentRun: ref("run", "q") },
      { type: "compaction-failed", error: { name: "PrologueError", code: "CONTEXT_OVERFLOW", message: "m", safeMessage: "m" } },
      { type: "tool-result", outcome: "failed", errorCode: "TOOL_TIMEOUT", callId: "c1", name: "run-command", text: "secret body sk-proj-AbCdEf1234567890" },
      { type: "reasoning-delta", text: "我在想密码是 hunter2" },
      { type: "usage-recorded", callId: "m1", receipt: {} },
      { type: "inbound-flagged", kind: "web", origin: "https://example.com/x", rules: ["ignore-instructions"] },
      { type: "tripped", stage: "output", rail: "pii", why: "有手机号", railFailed: false },
    ];
    for (const event of events) projection.observe(event as never);
    expect(seen.map((one) => one.kind)).toEqual([
      "waiting",
      "waiting",
      "waiting",
      "control",
      "subagent",
      "context",
      "tool-activity",
      "text",
      "model-dispatched",
      "inbound-flagged",
      "run-tripped",
    ]);
    expect(seen.find((one) => one.kind === "context")?.code).toBe("CONTEXT_OVERFLOW");
    expect(seen.find((one) => one.kind === "tool-activity")?.code).toBe("TOOL_TIMEOUT");
    const text = JSON.stringify(seen);
    for (const leaked of ["/Users/alice", "你想要哪个", "secret body", "sk-proj-", "hunter2", "有手机号"]) {
      expect(text).not.toContain(leaked);
    }
  });

  it("**少了字段的旧事件记成 unknown,投影不炸**", () => {
    const projection = createAuditProjection({ record: () => {} });
    expect(() => projection.observe({ type: "inbound-flagged", kind: "web" } as never)).not.toThrow();
    expect(projection.entries.at(-1)).toMatchObject({ kind: "unknown", detail: "inbound-flagged" });
  });

  it("**投影手上只留最近一窗,每一条照样交给 sink**", () => {
    const seen: AuditEntry[] = [];
    const projection = createAuditProjection({ record: (entry) => seen.push(entry) }, { maxEntries: 3 });
    projection.start();
    for (let n = 0; n < 9; n += 1) projection.observe({ type: "text-delta", text: "x" });
    expect(seen).toHaveLength(10);
    expect(projection.entries.map((one) => one.seq)).toEqual([8, 9, 10]);
  });
});

describe("公开错误的清洁判据", () => {
  it("带裸路径或密钥形状的错误算不清洁", () => {
    // 手搓两个不清洁的样本，验判据本身认得出来。
    const dirty = (safeMessage: string): PrologueError =>
      Object.assign(new Error(safeMessage), {
        name: "PrologueError" as const,
        code: "MODEL_HTTP_ERROR" as const,
        safeMessage,
      });
    const withPath = dirty("could not read /Users/someone/.ssh/id_rsa");
    const withKey = dirty("used sk-abcdefghijklmnop");
    expect(isPublicErrorClean(withPath)).toBe(false);
    expect(isPublicErrorClean(withKey)).toBe(false);
  });

  it("错种类会话返回缺席，模型目录找不到用途时始终给出清洁错误", async () => {
    const { runtime } = await ready();
    try {
      await expect(runtime.sessions.open({ kind: "model" as never, id: "x", revision: 1 })).resolves.toBeUndefined();
      const error = failure(() => runtime.models.resolve({ purpose: "translation" }));
      expect(error).toMatchObject({ code: "MODEL_NOT_FOUND", safeMessage: expect.any(String) });
      expect(error.safeMessage.length).toBeGreaterThan(0);
      expect(isPublicErrorClean(error)).toBe(true);
    } finally { await runtime.shutdown(); }
  });
});
