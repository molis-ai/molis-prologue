import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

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
  readonly extraction: boolean;
  readonly turns?: readonly { frames: readonly string[] }[];
}): Promise<Runtime> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: {
        turns: (options.turns ?? [says("她用 pnpm，不用 npm。")]).map((one) => ({
          frames: [...one.frames],
        })),
      },
      files: { "a.ts": "一\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    config: { memory: { extraction: options.extraction } },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "记一下" }],
    },
    agent: { idempotencyKey: `ex-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) {
        resolve();
      }
    });
  });
  return runtime;
}

describe("提炼接到了循环上", () => {
  it("**默认关,而且关着的时候候选为零**", async () => {
    const runtime = await run({ extraction: false });
    try {
      expect(runtime.memoryInbox.enabled).toBe(false);
      expect(runtime.memoryInbox.list()).toEqual([]);
      // 库里也什么都没有——**悄悄记是这一块点名要挡的事**。
      expect(runtime.memory.list({ scope: "session", owner: "s" })).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**打开之后从这一次说的话里提出候选**", async () => {
    const runtime = await run({ extraction: true });
    try {
      const candidates = runtime.memoryInbox.list();
      expect(candidates).toHaveLength(1);
      expect(candidates[0]?.text).toContain("pnpm");
      // 出处说得出这句话从哪来。
      expect(candidates[0]?.origin).toMatch(/^run /);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**候选不是记忆**：人不点头就没进库", async () => {
    /*
     * 这一条是这一册的全部意义：提炼只提候选，**唯一写入口在接受
     * 那一步**。
     */
    const runtime = await run({ extraction: true });
    try {
      const one = runtime.memoryInbox.list()[0];
      expect(runtime.memory.list({ scope: "session", owner: "s1" })).toEqual([]);
      const entry = await runtime.memoryInbox.accept(one!.ref, "s1");
      expect(entry.text).toContain("pnpm");
      // 接受之后才在库里，而且**归到接受那一刻说的那个人名下**。
      expect(runtime.memory.list({ scope: "session", owner: "s1" })).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**丢弃的候选从来没进去过**", async () => {
    const runtime = await run({ extraction: true });
    try {
      const one = runtime.memoryInbox.list()[0];
      runtime.memoryInbox.discard(one!.ref);
      expect(runtime.memoryInbox.list()).toEqual([]);
      expect(runtime.memory.list({ scope: "session", owner: "s1" })).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**中间那些工具往返不提**", async () => {
    /*
     * 提的是收工那一刻说的话。中间那些轮次多半是工具往返，从里面
     * 提出来的东西是过程不是结论。
     */
    const runtime = await run({
      extraction: true,
      turns: [READS, says("看完了，她用 pnpm。")],
    });
    try {
      const candidates = runtime.memoryInbox.list();
      expect(candidates).toHaveLength(1);
      expect(candidates[0]?.text).toContain("看完了");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**空话不成候选**", async () => {
    /*
     * 写入口本来就不收空正文，所以一条空候选的下场是：人点了接受，
     * 然后当场失败。在提炼那一侧挡住，那一下点击就不会白费。
     */
    const runtime = await run({ extraction: true });
    try {
      expect(
        runtime.memoryInbox.propose({ text: "   ", origin: "x", suggestedScope: "session" }),
      ).toBeUndefined();
      expect(runtime.memoryInbox.list()).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**关着的时候循环连叫都不叫**", async () => {
    /*
     * 「关着时调用次数为零」不是「叫了但它什么都没做」。装配根在关着
     * 的时候**连这个字段都不给**——所以那是结构上的零，不是运行期一
     * 个布尔值管着的零。
     */
    for (const extraction of [false, true]) {
      const runtime = await createRuntime({
        app: APP,
        host: createMemoryHost({
          script: { turns: [says("说了一句")] },
          files: {},
        } as never),
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        config: { memory: { extraction } },
      });
      try {
        let asked = 0;
        const real = runtime.memoryInbox.propose.bind(runtime.memoryInbox);
        (runtime.memoryInbox as { propose: typeof real }).propose = (one) => {
          asked += 1;
          return real(one);
        };
        const grant = await runtime.workspace.authorize({ path: "/project" });
        const cred = await runtime.credentials.write({
          label: "k",
          secret: { plaintext: new TextEncoder().encode("sk-x") },
        });
        const { run: started } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: grant.ref,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://api.example.com/v1/chat/completions",
            model: "m",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "说点什么" }],
          },
          agent: { idempotencyKey: `z-${extraction}`, mode: "build" },
        });
        await new Promise<void>((resolve) => {
          started.subscribe((event) => {
            if (["completed", "failed", "cancelled"].includes(event.type)) {
              resolve();
            }
          });
        });
        expect(asked, `extraction=${extraction}`).toBe(extraction ? 1 : 0);
      } finally {
        await runtime.shutdown();
      }
    }
  }, 60_000);

  it("**同一句话不重复提**", async () => {
    // 去重是这一册写着的。
    const runtime = await run({ extraction: true });
    try {
      const before = runtime.memoryInbox.list().length;
      runtime.memoryInbox.propose({
        text: "她用 pnpm，不用 npm。",
        origin: "又说了一遍",
        suggestedScope: "session",
      });
      expect(runtime.memoryInbox.list()).toHaveLength(before);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
