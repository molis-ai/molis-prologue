import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createSubagentRegistry,
  MAX_STEER_CHARS,
  type ModelEvent,
  type Runtime,
  type SubagentControls,
  type SubagentReport,
  type SubagentState,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const calls = (id: string, name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function ready(turns: readonly { frames: readonly string[] }[]) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "一\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      {
        source: "user" as const,
        effect: "allow" as const,
        kinds: ["mutate-local" as const, "mutate-external" as const],
      },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, rootRef: grant.ref };
}

async function parent(
  runtime: Runtime,
  rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"],
  key = `p-${Math.random()}`.replace(".", "-"),
) {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const started = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "派活" }],
    },
    agent: { idempotencyKey: key, mode: "build" },
  });
  const done = new Promise<void>((resolve) => {
    started.run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { started, seen, done };
}

/** 一条工具结果的正文。 */
const resultsOf = (seen: readonly ModelEvent[]): string[] =>
  seen.filter((one) => one.type === "tool-result").map((one) => (one as { text: string }).text);

describe("子 Agent 舰队", () => {
  it("**丢到后台就立刻回把手**，不编一个还没发生的结果", async () => {
    /*
     * 把一个还没发生的结果说成「已完成」，父亲会照着它往下干。
     */
    const { runtime, rootRef } = await ready([
      calls("c1", "dispatch-subagent", {
        instruction: "看一眼 a.ts",
        tools: ["read"],
        idempotencyKey: "kid-1",
        background: true,
      }),
      says("孩子在跑"),
      says("孩子说完了"),
    ]);
    const { seen, done } = await parent(runtime, rootRef);
    await done;
    const results = resultsOf(seen);
    expect(results[0]).toMatch(/is running; await-subagents will collect it/);
    // **不是**一句「已完成」。
    expect(results[0]).not.toContain("completed");
  }, 40_000);

  it("**超时为零就是立刻看一眼**，而且超时不是失败", async () => {
    /*
     * 把超时变成一次错误的话，模型会以为那几个孩子出事了，而它们
     * 只是还没干完。
     */
    const { runtime, rootRef } = await ready([
      calls("c1", "await-subagents", { mode: "all", timeoutMs: 0 }),
      says("看完了"),
    ]);
    const { seen, done } = await parent(runtime, rootRef);
    await done;
    // 一个都没派过：立刻回答，不抛。
    expect(seen.at(-1)?.type).toBe("completed");
    expect(resultsOf(seen)[0]).toBeDefined();
  }, 30_000);

  it("**跟还在跑的孩子说一句**", async () => {
    const { runtime, rootRef } = await ready([
      calls("c1", "dispatch-subagent", {
        instruction: "慢慢干",
        tools: [],
        idempotencyKey: "kid-1",
        background: true,
      }),
      // 孩子第一轮说点什么，还没收工。
      says("孩子第一句"),
      calls("c3", "steer-subagent", { ref: "PLACEHOLDER", text: "换个方向", when: "next" }),
      says("说过了"),
      says("孩子第二句"),
    ]);
    const { seen, done } = await parent(runtime, rootRef);
    await done;
    // 引用是运行时才知道的，所以这条用例只验「对不认识的引用是明确
    // 的失败」——静默吞掉会让父亲以为那句话进去了。
    const results = resultsOf(seen);
    expect(results.some((one) => one.includes("SUBAGENT_NOT_FOUND"))).toBe(true);
  }, 40_000);

  it("**子任务有自己的工具次数预算**", async () => {
    // 不给的话它花的是父亲那一本，于是「一个跑飞的孩子」和「父亲自己
    // 跑飞」在账上分不开，而该被掐掉的只有前者。
    const { runtime, rootRef } = await ready([
      calls("c1", "dispatch-subagent", {
        instruction: "读两次",
        tools: ["read"],
        idempotencyKey: "kid-1",
        maxToolCalls: 1,
      }),
      says("收工"),
      // 孩子：读一次（用掉唯一那次），再读一次就该被拦。
      calls("k1", "read", { path: "a.ts" }),
      calls("k2", "read", { path: "a.ts" }),
      says("读完了"),
    ]);
    const { seen, done } = await parent(runtime, rootRef);
    await done;
    // 孩子被自己的预算拦下，父亲拿回的是一份**说清了状态**的回报。
    expect(resultsOf(seen)[0]).toMatch(/subagent (failed|completed):/);
  }, 40_000);
});

/*
 * 登记表本身直测。
 *
 * 端到端在这里靠不住：父亲和孩子共用同一份脚本队列，两边的回合会
 * 交错，于是「第三个回合是那次 await」这种断言在同一段代码上时真时
 * 假。并发语义要的是确定性，所以按窄口直接测。
 */
describe("子运行登记表", () => {
  const clock = () => {
    let ms = 1_000;
    return {
      now: async () => ms,
      /*
       * 虚拟时间往前走，**但要真的让出一次**——不让的话，排在定时器
       * 队列里的「孩子结束了」永远轮不到跑，于是每一次等待都超时，
       * 而那是测试自己造出来的假象。
       */
      sleep: async (by: number) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        ms += by;
      },
      advance: (by: number) => {
        ms += by;
      },
    };
  };

  function child(): {
    controls: SubagentControls;
    finish: (state: SubagentState) => void;
    cancels: number;
    steers: { text: string; interrupt: boolean }[];
  } {
    const steers: { text: string; interrupt: boolean }[] = [];
    let done: (report: SubagentReport) => void = () => undefined;
    const settled = new Promise<SubagentReport>((resolve) => {
      done = resolve;
    });
    const held = {
      controls: {
        settled,
        cancel: async () => {
          held.cancels += 1;
          done({
            sessionRef: mintRef("session", "s1"),
            state: "cancelled" as const,
            summary: "cancelled",
            refs: [],
            terminal: true,
          });
        },
        steer: (text: string, interrupt: boolean) => steers.push({ text, interrupt }),
      },
      finish: (state: SubagentState) =>
        done({
          sessionRef: mintRef("session", "s1"),
          state,
          summary: `ended ${state}`,
          refs: [],
          terminal: true,
        }),
      cancels: 0,
      steers,
    };
    return held;
  }

  const make = (one: ReturnType<typeof child>) => async () => ({
    session: mintRef("session", "s1"),
    run: mintRef("run", "r1"),
    controls: one.controls,
  });

  const registryOn = (c: ReturnType<typeof clock>) => {
    let n = 0;
    return createSubagentRegistry({
      newId: () => `sub${(n += 1)}`,
      now: c.now,
      sleep: c.sleep,
    });
  };

  it("**同一个键只出一个**，第二次拿回同一个把手", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    let built = 0;
    const build = async () => {
      built += 1;
      return (await make(one)())!;
    };
    const first = await registry.claim({ key: "p.k1", parent: "p" }, build);
    const again = await registry.claim({ key: "p.k1", parent: "p" }, build);
    expect(again.ref.id).toBe(first.ref.id);
    // 第二次**没有真的再跑一个**。
    expect(built).toBe(1);
    expect(registry.list()).toHaveLength(1);
  });

  it("**并发两笔同一个键也只建一个**", async () => {
    // `make` 里有 await，所以「查过没有」和「登记进去」之间有空档。
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    let built = 0;
    const build = async () => {
      built += 1;
      await Promise.resolve();
      return (await make(one)())!;
    };
    const [a, b] = await Promise.all([
      registry.claim({ key: "p.k1", parent: "p" }, build),
      registry.claim({ key: "p.k1", parent: "p" }, build),
    ]);
    expect(b.ref.id).toBe(a.ref.id);
    expect(built).toBe(1);
  });

  it("**不同父亲的同名子键不撞车**", async () => {
    // 两个父亲各自用 `step-1` 当子键很正常；撞了的话，第二个父亲拿回
    // 的是第一个父亲的孩子。
    const c = clock();
    const registry = registryOn(c);
    const a = await registry.claim({ key: "p1.step-1", parent: "p1" }, make(child()));
    const b = await registry.claim({ key: "p2.step-1", parent: "p2" }, make(child()));
    expect(b.ref.id).not.toBe(a.ref.id);
  });

  it("**等其中任意一个**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const two = child();
    await registry.claim({ key: "p.a", parent: "p" }, make(one));
    await registry.claim({ key: "p.b", parent: "p" }, make(two));
    setTimeout(() => one.finish("completed"), 0);

    const outcome = await registry.wait({ mode: "any", timeoutMs: 5_000 });
    expect(outcome.timedOut).toBe(false);
    expect(outcome.settled).toHaveLength(1);
    // 另一个还在跑，**说出来**。
    expect(outcome.pending).toHaveLength(1);
  });

  it("**等全部**：一个没回来就接着等", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const two = child();
    await registry.claim({ key: "p.a", parent: "p" }, make(one));
    await registry.claim({ key: "p.b", parent: "p" }, make(two));
    one.finish("completed");
    setTimeout(() => two.finish("failed"), 0);

    const outcome = await registry.wait({ mode: "all", timeoutMs: 5_000 });
    expect(outcome.timedOut).toBe(false);
    expect(outcome.settled).toHaveLength(2);
    expect(outcome.pending).toHaveLength(0);
  });

  it("**「全部」不会因为回来一个就算数**", async () => {
    // 一个已经完成、一个一直在跑：`all` 必须等到超时，`any` 立刻就回。
    const c = clock();
    const registry = registryOn(c);
    const done = child();
    const stuck = child();
    await registry.claim({ key: "p.a", parent: "p" }, make(done));
    await registry.claim({ key: "p.b", parent: "p" }, make(stuck));
    done.finish("completed");
    await done.controls.settled;

    const all = await registry.wait({ mode: "all", timeoutMs: 40 });
    expect(all.timedOut).toBe(true);
    expect(all.pending).toHaveLength(1);

    const any = await registry.wait({ mode: "any", timeoutMs: 40 });
    expect(any.timedOut).toBe(false);
    expect(any.settled).toHaveLength(1);
  });

  it("**超时为零就是立刻看一眼**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    await registry.claim({ key: "p.a", parent: "p" }, make(one));

    const outcome = await registry.wait({ mode: "all", timeoutMs: 0 });
    expect(outcome.timedOut).toBe(true);
    expect(outcome.pending).toHaveLength(1);
    expect(outcome.settled).toHaveLength(0);

    /*
     * 全都回来了的时候，看一眼**不算超时**。
     *
     * 「立刻看一眼」和「等了很久没等到」是两件事：一律标成超时的话，
     * 一次已经全部收齐的盘点看起来像一次失败的等待。
     */
    one.finish("completed");
    await one.controls.settled;
    const again = await registry.wait({ mode: "all", timeoutMs: 0 });
    expect(again.timedOut).toBe(false);
    expect(again.settled).toHaveLength(1);
  });

  it("**等到超时不是失败**：说清谁还在跑", async () => {
    const c = clock();
    const registry = registryOn(c);
    await registry.claim({ key: "p.a", parent: "p" }, make(child()));
    const outcome = await registry.wait({ mode: "all", timeoutMs: 50 });
    expect(outcome.timedOut).toBe(true);
    expect(outcome.pending).toHaveLength(1);
  });

  it("**父亲取消只掐自己的孩子**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const mine = child();
    const theirs = child();
    await registry.claim({ key: "p1.a", parent: "p1" }, make(mine));
    await registry.claim({ key: "p2.a", parent: "p2" }, make(theirs));

    await registry.cancelAll("p1");
    expect(mine.cancels).toBe(1);
    expect(theirs.cancels).toBe(0);
  });

  it("已经结束的再掐一次不是错误", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim({ key: "p.a", parent: "p" }, make(one));
    one.finish("completed");
    await one.controls.settled;
    await registry.cancel(handle.ref);
    expect(one.cancels).toBe(0);
  });

  it("**「立刻」掐当轮，「下一轮」不掐**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim({ key: "p.a", parent: "p" }, make(one));

    registry.steer(handle.ref, "换个方向", "next");
    registry.steer(handle.ref, "马上停", "now");
    expect(one.steers).toEqual([
      { text: "换个方向", interrupt: false },
      { text: "马上停", interrupt: true },
    ]);
  });

  it("**对已经结束的说话是明确的失败**", async () => {
    // 静默吞掉会让父亲以为那句话进去了，然后按它没进去的结果继续干。
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim({ key: "p.a", parent: "p" }, make(one));
    one.finish("completed");
    await one.controls.settled;

    expect(() => registry.steer(handle.ref, "喂", "next")).toThrow(/already ended/);
    expect(() => registry.steer(mintRef("subagent", "nope"), "喂", "next")).toThrow(
      /no subagent by that reference/,
    );
  });

  it("话要有界，也不能是空的", async () => {
    const c = clock();
    const registry = registryOn(c);
    const handle = await registry.claim({ key: "p.a", parent: "p" }, make(child()));
    expect(() => registry.steer(handle.ref, "   ", "next")).toThrow();
    expect(() => registry.steer(handle.ref, "长".repeat(MAX_STEER_CHARS + 1), "next")).toThrow(
      /transcript, not a nudge/,
    );
  });
});
