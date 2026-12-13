import { describe, expect, it } from "vitest";
import { createRuntime, type ContextCompactor, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SAYS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"content":"I looked at the login tests"}}]}\n',
    "data: [DONE]\n",
  ],
};

async function ready(compactor?: ContextCompactor, config: NonNullable<Parameters<typeof createRuntime>[0]["config"]> = {}): Promise<Runtime> {
  return createRuntime({
    config,
    app: APP,
    host: createMemoryHost({ script: SAYS, files: {} }),
    preset: "local-agent",
    network: { model: true },
    ...(compactor === undefined
      ? {}
      : {
          slots: {
            "context-compaction": { implementation: "test", version: "1.0.0", impl: compactor },
          },
        }),
  });
}

/** 跑一轮，好让父线上有已提交的历史。 */
async function withHistory(runtime: Runtime) {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const session = await runtime.sessions.create();
  const run = await session.startRun({
    protocol: "openai-compatible",
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef: cred.ref,
    messages: [{ role: "user", text: "check the login tests" }],
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return session;
}

describe("分支摘要真正生成", () => {
  it("装了摘要器就**生成一份有界摘要**，父线全文不在", async () => {
    let saw = 0;
    const runtime = await ready(async ({ older }) => {
      saw = older.length;
      return "the parent line looked at login tests";
    });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({ inheritance: "all", summarise: true });

    expect(saw).toBeGreaterThan(0);
    expect(receipt.summary).toBe("the parent line looked at login tests");
    // 父线全文不在摘要里。
    expect(receipt.summary).not.toContain("I looked at the login tests");
  });

  it("**没装摘要器时分叉照常，生成次数为零**", async () => {
    const runtime = await ready();
    const session = await withHistory(runtime);
    const { receipt, session: child } = await session.fork({
      inheritance: "all",
      summarise: true,
    });
    // 分叉成了，只是没有摘要——回执标明。
    expect(child).toBeDefined();
    expect(receipt.summary).toBeUndefined();
  });

  it("**生成挂了不带着半份父对话冒充摘要**", async () => {
    // 半份对话看起来像摘要，而新线会照着它干活。
    const runtime = await ready(async () => {
      throw new Error("the summariser is down");
    });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({ inheritance: "all", summarise: true });
    expect(receipt.summary).toBeUndefined();
  });

  it("不要求生成就不生成", async () => {
    let asked = 0;
    const runtime = await ready(async () => {
      asked += 1;
      return "never";
    });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({ inheritance: "all" });
    expect(asked).toBe(0);
    expect(receipt.summary).toBeUndefined();
  });

  it("调用方自己给的那段**压过引擎生成**", async () => {
    // 给了就是给了：引擎不该在人已经写好一段的时候再花一次钱。
    let asked = 0;
    const runtime = await ready(async () => {
      asked += 1;
      return "generated";
    });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({
      inheritance: "all",
      summarise: true,
      summary: "written by hand",
    });
    expect(asked).toBe(0);
    expect(receipt.summary).toBe("written by hand");
  });

  it("retains the end of both manual and generated summaries when no allowance was requested", async () => {
    const body = "🧭".repeat(35_000) + " caller constraint at the end";
    const runtime = await ready(async () => body);
    try {
      const session = await withHistory(runtime);
      for (const options of [{ summarise: true }, { summary: body }]) {
        const { receipt } = await session.fork({ inheritance: "all", ...options });
        expect(receipt.summary === body).toBe(true);
      }
    } finally { await runtime.shutdown(); }
  });

  it("discards a custom generated overrun, retaining inherited history and explicit hand-written text", async () => {
    const body = "<".repeat(300);
    const allowances: (number | undefined)[] = [];
    const runtime = await ready(async request => {
      allowances.push(request.maxSummaryBytes);
      return body;
    }, { context: { compaction: { maxSummaryBytes: 512 } } });
    try {
      const session = await withHistory(runtime);
      const fork = await session.fork({ inheritance: "all", summarise: true });
      expect(fork.receipt.summary).toBeUndefined();
      expect((await fork.session.conversation()).turns).toHaveLength(1);
      expect((await session.fork({ inheritance: "all", summary: body })).receipt.summary).toBe(body);
      expect(allowances).toEqual([512]);
    } finally { await runtime.shutdown(); }
  });

  it("uses the Session pack choice unless overridden by the App", async () => {
    for (const branchSummaryChars of [undefined, 4, Infinity]) {
      const runtime = await ready(undefined, branchSummaryChars === undefined ? {} : { session: { branchSummaryChars } });
      try {
        const session = await runtime.sessions.create({ pack: {
          id: "notes", permissions: { tools: [], network: [], paths: [] },
          memory: { scope: "session", write: "deny" }, needs: { hostCapabilities: [] },
          roster: [], planning: { plannedBy: "planner", planFirst: false }, tools: [],
          config: { session: { branchSummaryChars: 2 } },
        } });
        const { receipt } = await session.fork({ inheritance: "none", summary: "🏀a🧭b末" });
        expect(receipt.summary).toEqual(branchSummaryChars === undefined ? "🏀a" : branchSummaryChars === 4 ? "🏀a🧭b" : "🏀a🧭b末");
      } finally { await runtime.shutdown(); }
    }
  });

  it("显式声明长度时生成结果按码点截取", async () => {
    const runtime = await ready(async () => "x".repeat(50_000), { session: { branchSummaryChars: 2000 } });
    const session = await withHistory(runtime);
    const { receipt, session: child } = await session.fork({
      inheritance: "all",
      summarise: true,
    });
    expect(child).toBeDefined();
    expect(receipt.summary).toBe("x".repeat(2000));
  });

  it("显式声明长度时也适用于手写结果", async () => {
    const runtime = await ready(undefined, { session: { branchSummaryChars: 2000 } });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({ inheritance: "all", summary: "x".repeat(50_000) });
    expect(receipt.summary).toBe("x".repeat(2000));
  });

  it("excerpts 返回收成有来源的文字，不把对象当字符串", async () => {
    const runtime = await ready(async ({ older }) => {
      const first = older[0]?.text ?? "";
      return { excerpts: [{ record: 0, text: first.slice(0, Math.min(12, first.length)) }] };
    });
    const session = await withHistory(runtime);
    const { receipt } = await session.fork({ inheritance: "all", summarise: true });
    expect(receipt.summary).toBeDefined();
    expect(receipt.summary).not.toBe("[object Object]");
    expect(receipt.summary).toContain("[retained assistant]");
  });

  it("空 excerpts 不留下空摘要，分叉仍继承完整历史", async () => {
    const runtime = await ready(async () => ({ excerpts: [] }));
    const session = await withHistory(runtime);
    const { receipt, session: child } = await session.fork({
      inheritance: "all",
      summarise: true,
    });
    expect(child).toBeDefined();
    expect(receipt.summary).toBeUndefined();
    expect(receipt.inherited.length).toBeGreaterThan(0);
    const parent = await session.conversation();
    const inherited = await child.conversation();
    expect(inherited.turns).toHaveLength(parent.turns.length);
    expect(
      inherited.turns.some((turn) =>
        turn.user.some((message) => message.text.includes("check the login tests")),
      ),
    ).toBe(true);
  });

  it("父线没有历史时不生成", async () => {
    // 没东西可摘的时候调一次模型，花的是一次没有意义的钱。
    let asked = 0;
    const runtime = await ready(async () => {
      asked += 1;
      return "never";
    });
    const session = await runtime.sessions.create();
    const { receipt } = await session.fork({ inheritance: "all", summarise: true });
    expect(asked).toBe(0);
    expect(receipt.summary).toBeUndefined();
  });
});
