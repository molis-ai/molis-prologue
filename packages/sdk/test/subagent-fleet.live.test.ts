import { describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, createSubagentRegistry, isPrologueError, type ModelEvent, type Runtime, type SubagentControls, type SubagentHandle, type SubagentReport, type SubagentTerminalState } from "../src/index.js";
import { MAX_STEER_CHARS } from "../src/orchestration/api/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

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
        kinds: ["local_write" as const, "exec" as const, "external_send" as const],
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
    ...(await bound(runtime)),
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
    expect(results[0]).toMatch(/is running; its result will come back on its own/);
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
    finish: (state: SubagentTerminalState) => void;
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
      finish: (state: SubagentTerminalState) =>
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

  const owned = (key: string, parent: string) => ({
    key,
    parent,
    parentSession: mintRef("session", `${parent}-s`),
    parentRun: mintRef("run", `${parent}-r`),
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
    const first = await registry.claim(owned("p.k1", "p"), build);
    const again = await registry.claim(owned("p.k1", "p"), build);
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
      registry.claim(owned("p.k1", "p"), build),
      registry.claim(owned("p.k1", "p"), build),
    ]);
    expect(b.ref.id).toBe(a.ref.id);
    expect(built).toBe(1);
  });

  it("**不同父亲的同名子键不撞车**", async () => {
    // 两个父亲各自用 `step-1` 当子键很正常；撞了的话，第二个父亲拿回
    // 的是第一个父亲的孩子。
    const c = clock();
    const registry = registryOn(c);
    const a = await registry.claim(owned("p1.step-1", "p1"), make(child()));
    const b = await registry.claim(owned("p2.step-1", "p2"), make(child()));
    expect(b.ref.id).not.toBe(a.ref.id);
  });

  it("展示键点号拼接不能跨父 Session/Run 复用", async () => {
    const c = clock();
    const registry = registryOn(c);
    const alpha = child();
    const beta = child();
    const parentA = {
      key: "root.with.dots.child",
      parent: "root.with.dots",
      parentSession: mintRef("session", "alpha-s"),
      parentRun: mintRef("run", "alpha-r"),
      childKey: "child",
    };
    const parentB = {
      key: "root.with.dots.child",
      parent: "root",
      parentSession: mintRef("session", "beta-s"),
      parentRun: mintRef("run", "beta-r"),
      childKey: "with.dots.child",
    };
    const a = await registry.claim(parentA, make(alpha));
    expect(
      registry.known({
        key: "child",
        parentSession: parentA.parentSession,
        parentRun: parentA.parentRun,
      }),
    ).toBe(true);
    expect(
      registry.known({
        key: "with.dots.child",
        parentSession: parentB.parentSession,
        parentRun: parentB.parentRun,
      }),
    ).toBe(false);
    const b = await registry.claim(parentB, make(beta));
    expect(b.ref.id).not.toBe(a.ref.id);
    expect(registry.list()).toHaveLength(2);
    expect(a.key).toBe("root.with.dots.child");
    expect(b.key).toBe("root.with.dots.child");
    const again = await registry.claim(parentA, make(child()));
    expect(again.ref.id).toBe(a.ref.id);
  });

  it("展示键撞车的两个父亲并发 claim 各建一个", async () => {
    const c = clock();
    const registry = registryOn(c);
    let builtA = 0;
    let builtB = 0;
    const [a, b] = await Promise.all([
      registry.claim(
        {
          key: "root.with.dots.child",
          parent: "root.with.dots",
          parentSession: mintRef("session", "alpha-s"),
          parentRun: mintRef("run", "alpha-r"),
          childKey: "child",
        },
        async () => {
          builtA += 1;
          await Promise.resolve();
          return (await make(child())())!;
        },
      ),
      registry.claim(
        {
          key: "root.with.dots.child",
          parent: "root",
          parentSession: mintRef("session", "beta-s"),
          parentRun: mintRef("run", "beta-r"),
          childKey: "with.dots.child",
        },
        async () => {
          builtB += 1;
          await Promise.resolve();
          return (await make(child())())!;
        },
      ),
    ]);
    expect(a.ref.id).not.toBe(b.ref.id);
    expect(builtA).toBe(1);
    expect(builtB).toBe(1);
  });

  it("恢复两条展示键相同的关系仍按父身份分开", async () => {
    const c = clock();
    const registry = registryOn(c);
    const alpha: SubagentHandle = {
      ref: mintRef("subagent", "sub-alpha"),
      key: "root.with.dots.child",
      parent: "root.with.dots",
      parentSession: mintRef("session", "alpha-s"),
      parentRun: mintRef("run", "alpha-r"),
      session: mintRef("session", "alpha-child-s"),
      run: mintRef("run", "alpha-child-r"),
      state: "completed",
      startedAtMs: 1,
    };
    const beta: SubagentHandle = {
      ...alpha,
      ref: mintRef("subagent", "sub-beta"),
      parent: "root",
      parentSession: mintRef("session", "beta-s"),
      parentRun: mintRef("run", "beta-r"),
      session: mintRef("session", "beta-child-s"),
      run: mintRef("run", "beta-child-r"),
    };
    registry.restore({
      handle: alpha,
      report: {
        sessionRef: alpha.session,
        state: "completed",
        summary: "ALPHA-PRIVATE-EVIDENCE",
        refs: [],
        terminal: true,
      },
    });
    registry.restore({ handle: beta });
    expect(registry.list()).toHaveLength(2);
    expect(
      registry.known({
        key: "child",
        parentSession: alpha.parentSession,
        parentRun: alpha.parentRun,
      }),
    ).toBe(true);
    expect(
      registry.known({
        key: "with.dots.child",
        parentSession: beta.parentSession,
        parentRun: beta.parentRun,
      }),
    ).toBe(true);
    const reused = await registry.claim(
      {
        key: "root.with.dots.child",
        parent: "root",
        parentSession: beta.parentSession,
        parentRun: beta.parentRun,
        childKey: "with.dots.child",
      },
      make(child()),
    );
    expect(reused.ref.id).toBe(beta.ref.id);
    expect(reused.ref.id).not.toBe(alpha.ref.id);
  });

  it("**等其中任意一个**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const two = child();
    await registry.claim(owned("p.a", "p"), make(one));
    await registry.claim(owned("p.b", "p"), make(two));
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
    await registry.claim(owned("p.a", "p"), make(one));
    await registry.claim(owned("p.b", "p"), make(two));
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
    await registry.claim(owned("p.a", "p"), make(done));
    await registry.claim(owned("p.b", "p"), make(stuck));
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
    await registry.claim(owned("p.a", "p"), make(one));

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
    await registry.claim(owned("p.a", "p"), make(child()));
    const outcome = await registry.wait({ mode: "all", timeoutMs: 50 });
    expect(outcome.timedOut).toBe(true);
    expect(outcome.pending).toHaveLength(1);
  });

  it("**父亲取消只掐自己的孩子**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const mine = child();
    const theirs = child();
    await registry.claim(owned("p1.a", "p1"), make(mine));
    await registry.claim(owned("p2.a", "p2"), make(theirs));

    await registry.cancelAll({
      session: mintRef("session", "p1-s"),
      run: mintRef("run", "p1-r"),
    });
    expect(mine.cancels).toBe(1);
    expect(theirs.cancels).toBe(0);
  });

  it("cancelAll 按精确父 Session/Run 认孩子，不靠幂等键文本", async () => {
    const c = clock();
    const registry = registryOn(c);
    const mine = child();
    const sameKey = child();
    await registry.claim(owned("p1.a", "p1"), make(mine));
    await registry.claim(
      {
        key: "p1.b",
        parent: "p1",
        parentSession: mintRef("session", "p1-s"),
        parentRun: mintRef("run", "other-r"),
      },
      make(sameKey),
    );
    await registry.cancelAll({
      session: mintRef("session", "p1-s"),
      run: mintRef("run", "p1-r"),
    });
    expect(mine.cancels).toBe(1);
    expect(sameKey.cancels).toBe(0);
  });

  it("**按引用掐一个在跑的，它真的停了**", async () => {
    /*
     * `runtime.subagents.cancel` 就是这一条的公开入口。**不传下去的
     * 话，外面显示已取消，而那个子进程还在改文件、还在花钱。**
     *
     * 端到端造不出「一个还在跑的孩子」——内存 Host 的脚本一给就跑完，
     * 而它的 `hang` 是整台的（父亲也会挂）。所以这条落在窄口。
     */
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim(owned("p.a", "p"), make(one));
    expect(registry.get(handle.ref)?.state).toBe("running");

    await registry.cancel(handle.ref);
    expect(one.cancels).toBe(1);
    // 登记表上也认了这件事，不是还挂在「跑着」。
    expect(registry.get(handle.ref)?.state).toBe("cancelled");
  });

  it("已经结束的再掐一次不是错误", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim(owned("p.a", "p"), make(one));
    one.finish("completed");
    await one.controls.settled;
    await registry.cancel(handle.ref);
    expect(one.cancels).toBe(0);
  });

  it("**「立刻」掐当轮，「下一轮」不掐**", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim(owned("p.a", "p"), make(one));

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
    const handle = await registry.claim(owned("p.a", "p"), make(one));
    one.finish("completed");
    await one.controls.settled;

    expect(() => registry.steer(handle.ref, "喂", "next")).toThrow(/already ended/);
    expect(() => registry.steer(mintRef("subagent", "nope"), "喂", "next")).toThrow(
      /no subagent by that reference/,
    );
  });

  it("话不能是空的；超长截断后照样送到，不整条拒（OM-O03），长度可配", async () => {
    const c = clock();
    const registry = registryOn(c);
    const one = child();
    const handle = await registry.claim(owned("p.a", "p"), make(one));
    expect(() => registry.steer(handle.ref, "   ", "next")).toThrow();
    registry.steer(handle.ref, "长".repeat(MAX_STEER_CHARS + 1), "next");
    expect(one.steers).toHaveLength(1);
    expect(one.steers[0]?.text).toHaveLength(MAX_STEER_CHARS);
    expect(one.steers[0]?.text.endsWith("…")).toBe(true);

    const narrow = createSubagentRegistry({ newId: () => "narrow", now: c.now, sleep: c.sleep, maxSteerChars: 10 });
    const two = child();
    const small = await narrow.claim(owned("q.a", "q"), make(two));
    narrow.steer(small.ref, "0123456789abcdef", "now");
    expect(two.steers).toEqual([{ text: "012345678…", interrupt: true }]);
  });

  it("只读的孩子同根共享，会写的独占（OM-O03）", async () => {
    const c = clock();
    const registry = registryOn(c);
    const workspace = { id: "shared", rootRef: mintRef("authorized-root", "root-1") };
    const reading = { network: { model: true, web: false }, mode: "plan", sandbox: "read-only" };
    const writing = { network: { model: true, web: false }, mode: "build", sandbox: "workspace-write" };
    const at = (key: string, envelope: typeof reading) => ({ ...owned(key, key), workspace, envelope });
    const madeBy = (id: string, one: ReturnType<typeof child>) => async () => ({ session: mintRef("session", id), run: mintRef("run", id), controls: one.controls });

    const firstReader = child();
    await registry.claim(at("r1", reading), madeBy("r1", firstReader));
    await registry.claim(at("r2", reading), madeBy("r2", child()));
    let wrote = 0;
    await expect(registry.claim(at("w1", writing), async () => { wrote += 1; return madeBy("w1", child())(); }))
      .rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
    expect(wrote).toBe(0);

    const other = registryOn(c);
    await other.claim(at("w2", writing), madeBy("w2", child()));
    await expect(other.claim(at("r3", reading), async () => { wrote += 1; return madeBy("r3", child())(); }))
      .rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
    expect(wrote).toBe(0);
  });

  it("等待由登记表自己的事件叫醒，不按时间片轮询；返回后超时的那一觉收掉（OM-O03）", async () => {
    const c = clock();
    const sleeps: { ms: number; aborted: () => boolean }[] = [];
    let n = 0;
    const registry = createSubagentRegistry({
      newId: () => `sub${(n += 1)}`,
      now: c.now,
      // A real wait would hang until the deadline; only an event can end it early.
      sleep: (ms, signal) => {
        sleeps.push({ ms, aborted: () => signal?.aborted === true });
        return new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
      },
    });
    const one = child();
    await registry.claim(owned("p.a", "p"), make(one));
    const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
    setTimeout(() => one.finish("completed"), 0);
    const outcome = await waiting;
    expect(outcome).toMatchObject({ timedOut: false, pending: [] });
    expect(outcome.settled).toHaveLength(1);
    expect(sleeps.map((one) => one.ms)).toEqual([600_000]);
    expect(sleeps[0]?.aborted()).toBe(true);
  });

  it("派出落盘失败撤回那一条、没有公开事件：正在等的人照样被叫醒，不白等到超时", async () => {
    const c = clock();
    let failPut: (error: unknown) => void = () => undefined;
    const putting = new Promise<never>((_resolve, reject) => { failPut = reject; });
    void putting.catch(() => undefined);
    const registry = createSubagentRegistry({
      newId: () => "sub-failing",
      now: c.now,
      // Only an abort ends this sleep: without a wake the wait would hang until the test times out.
      sleep: (_ms, signal) => new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true })),
      store: { put: () => putting, list: async () => [] },
    });
    const one = child();
    const claiming = registry.claim({ ...owned("p.a", "p"), durable: true }, make(one));
    void claiming.catch(() => undefined);
    // The row is in the registry and its save is in flight before anyone waits.
    for (let turn = 0; turn < 20 && registry.list().length === 0; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(registry.list()).toHaveLength(1);
    const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
    failPut(createPrologueError("STORAGE_UNAVAILABLE", "the row did not land"));
    await expect(claiming).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(await waiting).toMatchObject({ timedOut: false, settled: [], pending: [] });
    expect(registry.list()).toEqual([]);
  });

  it("续跑落盘失败、回滚到续跑之前：正在等的人被叫醒，拿到原来那份回报，不白等到超时", async () => {
    const c = clock();
    let held: { promise: Promise<unknown>; fail: (error: unknown) => void } | undefined;
    const registry = createSubagentRegistry({
      newId: () => "sub-continued",
      now: c.now,
      sleep: (_ms, signal) => new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true })),
      store: { put: () => held?.promise ?? Promise.resolve(), list: async () => [] },
    });
    const first = child();
    const handle = await registry.claim({ ...owned("p.a", "p"), durable: true }, make(first));
    first.finish("completed");
    expect(await registry.wait({ mode: "all", timeoutMs: 600_000 })).toMatchObject({ settled: [{ report: { state: "completed" } }] });

    let fail: (error: unknown) => void = () => undefined;
    const promise = new Promise((_resolve, reject) => { fail = reject; });
    void promise.catch(() => undefined);
    held = { promise, fail };
    const again = child();
    const recording = registry.recordAttempt(handle.ref, mintRef("run", "r2"), again.controls);
    void recording.catch(() => undefined);
    // The continuation is live while its row is being saved: a wait now sees it running.
    expect(registry.get(handle.ref)?.state).toBe("running");
    const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
    held.fail(createPrologueError("STORAGE_UNAVAILABLE", "the continuation row did not land"));
    await expect(recording).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(await waiting).toMatchObject({ timedOut: false, pending: [], settled: [{ report: { state: "completed" } }] });
  });

  it("sleep 同步抛错：wait 照实抛出，下一次 wait 照常", async () => {
    const c = clock();
    let broken = true;
    const registry = createSubagentRegistry({
      newId: () => "sub-sync",
      now: c.now,
      sleep: (_ms, signal) => {
        if (broken) throw createPrologueError("STORAGE_UNAVAILABLE", "no timer today");
        return new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
      },
    });
    const one = child();
    await registry.claim(owned("p.a", "p"), make(one));
    await expect(registry.wait({ mode: "all", timeoutMs: 600_000 })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    broken = false;
    const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
    setTimeout(() => one.finish("completed"), 0);
    expect(await waiting).toMatchObject({ timedOut: false, pending: [] });
  });

  it("中止时 reject 的 sleep：等待照常返回，那一觉的拒绝有人接；中止之前就 reject 的照实从 wait 抛出", async () => {
    const c = clock();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    try {
      let n = 0;
      const registry = createSubagentRegistry({
        newId: () => `sub${(n += 1)}`,
        now: c.now,
        sleep: (_ms, signal) => new Promise<void>((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("sleep aborted")), { once: true })),
      });
      const one = child();
      await registry.claim(owned("p.a", "p"), make(one));
      const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
      setTimeout(() => one.finish("completed"), 0);
      expect(await waiting).toMatchObject({ timedOut: false, pending: [] });
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);

      const broken = createSubagentRegistry({
        newId: () => "broken",
        now: c.now,
        sleep: () => Promise.reject(createPrologueError("STORAGE_UNAVAILABLE", "the timer is gone")),
      });
      await broken.claim(owned("p.b", "p"), make(child()));
      await expect(broken.wait({ mode: "all", timeoutMs: 600_000 })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("省略 refs 的 wait 只等这个父 Run 的直接孩子", async () => {
    const c = clock();
    const registry = registryOn(c);
    const mine = child();
    const theirs = child();
    await registry.claim(owned("p1.a", "p1"), make(mine));
    await registry.claim(owned("p2.a", "p2"), make(theirs));
    theirs.finish("completed");
    await theirs.controls.settled;

    const outcome = await registry.wait({
      mode: "all",
      timeoutMs: 0,
      parent: { session: mintRef("session", "p1-s"), run: mintRef("run", "p1-r") },
    });
    expect(outcome.pending).toHaveLength(1);
    expect(outcome.pending[0]?.parent).toBe("p1");
    expect(outcome.settled).toHaveLength(0);
    expect(outcome.settled.some((one) => one.report.summary.includes("ended completed"))).toBe(
      false,
    );
  });

  it("显式等待或转向别人的孩子整次 SUBAGENT_NOT_FOUND，不读摘要", async () => {
    const c = clock();
    const registry = registryOn(c);
    const mine = child();
    const theirs = child();
    const own = await registry.claim(owned("p1.a", "p1"), make(mine));
    const foreign = await registry.claim(owned("p2.a", "p2"), make(theirs));
    theirs.finish("completed");
    await theirs.controls.settled;
    const parent = { session: mintRef("session", "p1-s"), run: mintRef("run", "p1-r") };

    await expect(
      registry.wait({ mode: "all", timeoutMs: 0, refs: [foreign.ref], parent }),
    ).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
    await expect(
      registry.wait({ mode: "all", timeoutMs: 0, refs: [own.ref, foreign.ref], parent }),
    ).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
    expect(() => registry.steer(foreign.ref, "换个方向", "next", parent)).toThrow(
      /no subagent by that reference/,
    );
    expect(theirs.steers).toHaveLength(0);
  });

  it("wait 遇到需对账的孩子给出明确失败，不谎报全部成功", async () => {
    const c = clock();
    const registry = registryOn(c);
    const restored: SubagentHandle = {
      ref: mintRef("subagent", "sub-unknown"),
      key: "p.unknown",
      parent: "p",
      parentSession: mintRef("session", "p-s"),
      parentRun: mintRef("run", "p-r"),
      session: mintRef("session", "c-s"),
      run: mintRef("run", "c-r"),
      state: "reconcile-required",
      startedAtMs: 1,
    };
    registry.restore({ handle: restored, live: false });
    try {
      await registry.wait({ mode: "all", timeoutMs: 0 });
      throw new Error("wait should not treat reconcile-required as all done");
    } catch (error) {
      expect(isPrologueError(error)).toBe(true);
      if (isPrologueError(error)) {
        expect(error.code).toBe("SUBAGENT_NOT_RUNNING");
      }
    }
  });

  it("恢复的已知终态再取消是空操作；未知终态才 SUBAGENT_NOT_RUNNING", async () => {
    const c = clock();
    const registry = registryOn(c);
    const done: SubagentHandle = {
      ref: mintRef("subagent", "sub-done"),
      key: "p.done",
      parent: "p",
      parentSession: mintRef("session", "p-s"),
      parentRun: mintRef("run", "p-r"),
      session: mintRef("session", "c-s"),
      run: mintRef("run", "c-r"),
      state: "completed",
      startedAtMs: 1,
    };
    const unknown: SubagentHandle = {
      ...done,
      ref: mintRef("subagent", "sub-unknown"),
      key: "p.unknown",
      session: mintRef("session", "unknown-child-session"),
      run: mintRef("run", "unknown-child-run"),
      state: "reconcile-required",
    };
    registry.restore({
      handle: done,
      report: {
        sessionRef: done.session,
        state: "completed",
        summary: "already done",
        refs: [],
        terminal: true,
      },
      live: false,
    });
    registry.restore({ handle: unknown, live: false });
    await registry.cancel(done.ref);
    expect(registry.get(done.ref)?.state).toBe("completed");
    try {
      await registry.cancel(unknown.ref);
      throw new Error("unknown recovered cancel should fail");
    } catch (error) {
      expect(isPrologueError(error)).toBe(true);
      if (isPrologueError(error)) {
        expect(error.code).toBe("SUBAGENT_NOT_RUNNING");
      }
    }
    expect(() => registry.steer(done.ref, "喂", "next")).toThrow(/no live control|already ended/);
  });
});
