import { describe, expect, it } from "vitest";
import { readReportedUsage, createRuntime, createUsageLedger, prepareWire, type ModelEvent, type ProtocolAdapter } from "../src/index.js";
import { MAX_USAGE_ENTRIES } from "../src/model/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

describe("读对方报的用量", () => {
  it("OpenAI 兼容线：缓存命中在 `prompt_tokens_details`", () => {
    const held = readReportedUsage({
      prompt_tokens: 100,
      completion_tokens: 20,
      prompt_tokens_details: { cached_tokens: 80 },
    });
    expect(held?.input).toEqual({ source: "reported", tokens: 100 });
    expect(held?.output).toEqual({ source: "reported", tokens: 20 });
    // **单独字段**，不摊进输入——摊进去「这次省了多少」就算不出来了。
    expect(held?.cacheRead).toEqual({ source: "reported", tokens: 80 });
  });

  it("Anthropic 兼容线：两个缓存字段各归各的", () => {
    const held = readReportedUsage({
      input_tokens: 50,
      output_tokens: 10,
      cache_read_input_tokens: 40,
      cache_creation_input_tokens: 5,
    });
    expect(held?.input).toEqual({ source: "reported", tokens: 50 });
    expect(held?.cacheRead).toEqual({ source: "reported", tokens: 40 });
    expect(held?.cacheWrite).toEqual({ source: "reported", tokens: 5 });
  });

  it("**没报缓存就是未知，不是零**", () => {
    // 报成零等于说「这次一个缓存都没命中」，而实际上我们根本不知道。
    const held = readReportedUsage({ prompt_tokens: 10, completion_tokens: 2 });
    expect(held?.cacheRead).toEqual({ source: "unknown", tokens: undefined });
    expect(held?.cacheWrite).toEqual({ source: "unknown", tokens: undefined });
  });

  it("整个没报就是没有——不编一份", () => {
    expect(readReportedUsage(undefined)).toBeUndefined();
    expect(readReportedUsage({})).toBeUndefined();
    expect(readReportedUsage({ something_else: 1 })).toBeUndefined();
  });

  it("认不出的数不猜", () => {
    const held = readReportedUsage({ prompt_tokens: "lots", completion_tokens: 3 });
    expect(held?.input).toEqual({ source: "unknown", tokens: undefined });
    expect(held?.output).toEqual({ source: "reported", tokens: 3 });
  });

  it("费用折算不出来就是未知——价目表不在这里", () => {
    expect(readReportedUsage({ prompt_tokens: 1, completion_tokens: 1 })?.cost.source).toBe(
      "unknown",
    );
  });

  it("显式 promptIncludesCache 覆盖字段名嗅探，且 prepareWire 将 adapter 声明传播到 usage 事件", () => {
    // OpenAI Responses API 风格载荷（input_tokens），由 adapter 显式声明 promptIncludesCache: true。
    const responsesStyle = readReportedUsage(
      { input_tokens: 120, output_tokens: 15, cache_read_input_tokens: 100 },
      { promptIncludesCache: true },
    );
    expect(responsesStyle?.promptIncludesCache).toBe(true);
    expect(responsesStyle?.input).toEqual({ source: "reported", tokens: 120 });
    expect(responsesStyle?.cacheRead).toEqual({ source: "reported", tokens: 100 });

    // prompt_tokens 载荷由 adapter 显式声明 promptIncludesCache: false（按 UsageReceipt 合同省略即 false，不再把 cacheRead 当作已计入 input）。
    const nonInclusive = readReportedUsage(
      { prompt_tokens: 50, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } },
      { promptIncludesCache: false },
    );
    expect(nonInclusive?.promptIncludesCache).toBeUndefined();
    const ledger = createUsageLedger();
    ledger.record(nonInclusive!, 1);
    expect(ledger.budget.spentTokens).toBe(100);

    // 自定义 ProtocolAdapter 声明 promptIncludesCache: true：prepareWire 自动补齐缺失该标记的 usage 事件。
    const customAdapter: ProtocolAdapter = {
      protocol: "openai-responses-custom",
      authScheme: "bearer",
      supports: [],
      supportsPromptCache: true,
      promptIncludesCache: true,
      extraHeaders: () => ({}),
      buildBody: () => new TextEncoder().encode("{}"),
      createParser: (onEvent) => ({
        push: () => {
          onEvent({
            type: "usage",
            receipt: {
              input: { source: "reported", tokens: 100 },
              output: { source: "reported", tokens: 10 },
              cacheRead: { source: "reported", tokens: 80 },
              cacheWrite: { source: "unknown", tokens: undefined },
              cost: { source: "unknown", amount: undefined, currency: undefined },
            },
          });
        },
        finish: () => { onEvent({ type: "completed", stopReason: "end" }); },
        fail: (error) => { onEvent({ type: "failed", error }); },
      }),
    };
    const seen: ModelEvent[] = [];
    const wire = prepareWire(customAdapter, { model: "m", messages: [{ role: "user", text: "hi" }], params: {} }, (e) => seen.push(e));
    wire.parser.push("frame");
    wire.parser.finish("completed");
    const usage = seen.find((e): e is Extract<ModelEvent, { type: "usage" }> => e.type === "usage");
    expect(usage?.receipt.promptIncludesCache).toBe(true);
  });
});

describe("循环里用报的那份", () => {
  it("对方报了就**按报的记，不按估的**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"content":"hi"}}],"usage":{"prompt_tokens":7,"completion_tokens":3,"prompt_tokens_details":{"cached_tokens":5}}}\n',
            "data: [DONE]\n",
          ],
        },
        files: {},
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
      agent: { idempotencyKey: `use-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    const usage = seen.filter(
      (one): one is Extract<ModelEvent, { type: "usage" }> => one.type === "usage",
    );
    expect(usage).toHaveLength(1);
    expect(usage[0]?.receipt.cacheRead.tokens).toBe(5);
    // 账上记的是报的那 7，不是按请求体字节估出来的数。
    expect(runtime.usage.spentTokens).toBe(10);
  }, 20_000);

  it("对方没报就按估的记，**而且标着 `estimated`**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          frames: ['data: {"choices":[{"index":0,"delta":{"content":"hi"}}]}\n', "data: [DONE]\n"],
        },
        files: {},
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
      agent: { idempotencyKey: `est-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    expect(seen.some((one) => one.type === "usage")).toBe(false);
    // 估的照样记，只是来源不同——两者在账上分得开。
    expect(runtime.usage.spentTokens).toBeGreaterThan(0);
  }, 20_000);
});

describe("用量明细查询", () => {
  it("**明细有界**，最老的先被挤掉", async () => {
    // 它不是账本：记着一份越滚越大的明细，迟早把内存吃光。
    const { createUsageLedger } = await import("../src/index.js");
    const ledger = createUsageLedger();
    const one = {
      input: { source: "reported" as const, tokens: 1 },
      output: { source: "reported" as const, tokens: 1 },
      cacheRead: { source: "unknown" as const, tokens: undefined },
      cacheWrite: { source: "unknown" as const, tokens: undefined },
      cost: { source: "unknown" as const, amount: undefined, currency: undefined },
    };
    for (let n = 0; n < MAX_USAGE_ENTRIES + 50; n += 1) {
      ledger.record(one, n + 1);
    }
    const held = ledger.entries();
    expect(held).toHaveLength(MAX_USAGE_ENTRIES);
    // 挤掉的是最老的：留下来的是最近那一批。
    expect(held[0]?.atMs).toBe(51);
    // 而累计的那个数一条都没少——**明细有界不等于账不准**。
    expect(ledger.budget.spentTokens).toBe((MAX_USAGE_ENTRIES + 50) * 2);
  });


  it("按时间查得出明细，**带着来源**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}],"usage":{"prompt_tokens":7,"completion_tokens":1}}\n',
                "data: [DONE]\n",
              ],
            },
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"content":"ok"}}],"usage":{"prompt_tokens":9,"completion_tokens":2}}\n',
                "data: [DONE]\n",
              ],
            },
          ],
        },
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
      agent: { idempotencyKey: `det-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    // 两轮各记一条，各带各的时间。
    const all = runtime.usageEntries();
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.every((one) => one.atMs > 0)).toBe(true);
    expect(all[0]?.receipt.input.source).toBe("reported");

    // 按时间筛得出来。
    const cutoff = all[all.length - 1]?.atMs ?? 0;
    expect(runtime.usageEntries({ sinceMs: cutoff }).length).toBeLessThanOrEqual(all.length);
    expect(runtime.usageEntries({ sinceMs: cutoff + 10_000 })).toEqual([]);
  }, 20_000);
});

describe("usage tariffs", () => {
  const target = { protocol: "openai-compatible", model: "mine", endpoint: "https://example.org/proxy/path?param=hidden" };
  const usd = { currency: "USD", input: 1, output: 2 };
  const prompt = readReportedUsage({ prompt_tokens: 50, completion_tokens: 10 })!;
  it("prices only the necessary counts and stores a stable value", () => {
    const ledger = createUsageLedger(undefined, (identity) => {
      expect(identity).toEqual({ protocol: target.protocol, model: "mine", origin: "https://example.org" });
      return usd;
    });
    const before = { ...prompt, input: { ...prompt.input } };
    ledger.record(before, 2, target);
    before.input.tokens = 0;
    const entry = ledger.entries()[0]!;
    expect(entry.receipt.cost).toEqual({ amount: 70 / 1_000_000, currency: "USD", source: "estimated" });
    expect(entry.receipt.input.tokens).toBe(50);
    expect(Reflect.set(entry.receipt.cost, "amount", 9)).toBe(false);
    expect(Reflect.set(entry, "atMs", 0)).toBe(false);
    expect(ledger.entries({ sinceMs: 1 })[0]?.receipt.cost.amount).toBe(70 / 1_000_000);
    expect(ledger.budget.spentTokens).toBe(60);
  });

  it("calculates decimal rates without accumulated drift, including scientific notation", () => {
    const usage = readReportedUsage({ prompt_tokens: 7, completion_tokens: 1 })!;
    const ledger = createUsageLedger(undefined, () => ({ ...usd, input: 0.1, output: 0.2 }));
    ledger.record(usage, 10, target);
    expect(ledger.entries()[0]?.receipt.cost.amount).toBe(0.0000009);
    const tiny = createUsageLedger(undefined, () => ({ ...usd, input: 1e-8, output: 2e-8 }));
    tiny.record(usage, 11, target);
    expect(tiny.entries()[0]?.receipt.cost.amount).toBe(9e-14);
  });

  it("keeps missing, invalid and conflicting pricing unknown and accepts a declared zero price", () => {
    for (const price of [() => undefined, () => { throw Error("private app detail"); },
      () => ({ ...usd, input: -1 }), () => ({ ...usd, cacheWrite: 3 }),
      () => ({ ...usd, cacheRead: 0.1 }), () => ({ ...usd, currency: "" }), () => ({ ...usd, output: Infinity })]) {
      const ledger = createUsageLedger(undefined, price);
      ledger.record(prompt, 10, target);
      expect(ledger.entries()[0]?.receipt.cost).toEqual({ source: "unknown", amount: undefined, currency: undefined });
      expect(ledger.budget.spentTokens).toBe(60);
    }
    const invalid = readReportedUsage({ prompt_tokens: 3, completion_tokens: 1, prompt_tokens_details: { cached_tokens: 9 } })!;
    const ledger = createUsageLedger(undefined, () => usd);
    ledger.record(invalid, 11, target);
    expect(ledger.entries()[0]?.receipt.cost.source).toBe("unknown");
    const free = createUsageLedger(undefined, () => ({ ...usd, input: 0, output: 0 }));
    free.record(prompt, 12, target);
    expect(free.entries()[0]?.receipt.cost).toEqual({ source: "estimated", currency: "USD", amount: 0 });
  });
});

it("a reported currency cannot carry a URL, path or unbounded text into a charge", () => {
  for (const currency of ["https://service.invalid/sensitive", "/private/documents", "X".repeat(2000), "sk-" + "a".repeat(28), "name\u0000suffix"]) {
    const receipt = readReportedUsage({ total_tokens: 5, cost: { currency, amount: 7 } });
    expect(receipt?.cost.source).toBe("unknown");
  }
  expect(readReportedUsage({ cost: { amount: 3, currency: "EUR" } })?.cost.amount).toBe(3);
});

it.each(["usd", "credits", "unit-per-job.v2", "API_CREDITS"])("keeps reported billing unit %s intact", currency => {
  const receipt = readReportedUsage({ total_tokens: 5, cost: { currency, amount: 7 } });
  expect(receipt?.cost).toEqual({ source: "reported", currency, amount: 7 });
});

it("an unavailable price function leaves a usable unpriced ledger", () => {
  const ledger = createUsageLedger(50, 4 as never);
  const raw = readReportedUsage({ input_tokens: 2, output_tokens: 1 })!;
  ledger.record(raw, 100, { protocol: "p", model: "m", endpoint: "https://model.example" });
  expect(ledger.entries()[0]?.receipt.cost.source).toBe("unknown");
  expect(ledger.budget.spentTokens).toBe(3);
});
