import { describe, expect, it, vi } from "vitest";
import {
  createPrologueError,
  createRuntime,
  isPrologueError,
  type ModelEvent,
  type Runtime,
  type SubagentHandle,
  type SubagentReport,
  type SubagentTerminalState,
  type ExactRef,
} from "../src/index.js";
import { createSubagentRegistry, type SubagentControls } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

/**
 * 子任务的派出与登记（内存 Host）：派出、登记表、深度与并发、幂等键、App 可见、同步等待审批。
 * 每个顶层 describe 对应合并前的一个文件，名字即原文件名。
 */

describe("subagent-fleet", () => {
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

    it("空名单不能冒充省略目标，省略且没有孩子给出明确结果", async () => {
      const { runtime, rootRef } = await ready([
        calls("a", "await-subagents", { mode: "any", timeoutMs: 0, refs: [] }),
        calls("b", "await-subagents", { mode: "all", timeoutMs: 0 }),
        says("ok"),
      ]);
      try {
        const { seen, done } = await parent(runtime, rootRef);
        await done;
        const results = resultsOf(seen);
        expect(results[0]).toContain("TOOL_ARGUMENTS_INVALID");
        expect(results[1]).toContain("no subagents");
      } finally { await runtime.shutdown(); }
    });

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
          steer: (text: string, interrupt: boolean) => { steers.push({ text, interrupt }); },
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

    it("接收异步失败时不能返回已送达", async () => {
      const registry = registryOn(clock());
      const one = child();
      const accepting = Promise.withResolvers<void>();
      one.controls = { ...one.controls, steer: () => accepting.promise };
      const handle = await registry.claim(owned("p.a", "p"), make(one));
      const result = registry.steer(handle.ref, "接下来", "next");
      const refused = expect(result).rejects.toThrow("input unavailable");
      accepting.reject(new Error("input unavailable"));
      await refused;
    });

    it("话不能是空的，默认完整保留，仅在显式收紧时省略（OM-O03）", async () => {
      const c = clock();
      const registry = registryOn(c);
      const one = child();
      const handle = await registry.claim(owned("p.a", "p"), make(one));
      expect(() => registry.steer(handle.ref, "   ", "next")).toThrow();
      const long = "  长".repeat(3000) + "   ";
      expect(await registry.steer(handle.ref, long, "next")).toEqual({ truncated: false });
      expect(one.steers).toEqual([{ text: long, interrupt: false }]);

      const narrow = createSubagentRegistry({ newId: () => "narrow", now: c.now, sleep: c.sleep });
      const two = child();
      const small = await narrow.claim(owned("q.a", "q"), make(two));
      expect(await narrow.steer(small.ref, "0123456789abcdef", "now", undefined, 10)).toEqual({ truncated: true });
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

    it("取消恢复的排队任务须等落盘成功，失败可重试且只通知一次", async () => {
      const c = clock();
      const original = await registryOn(c).claim(owned("p.a", "p"), make(child()));
      let saves = 0;
      const registry = createSubagentRegistry({
        newId: () => "sub", now: c.now, sleep: c.sleep,
        store: { list: async () => [], put: async () => { if (++saves === 1) throw new Error("no storage"); } },
      });
      registry.restore({ handle: { ...original, state: "failed", queued: "reservation" }, live: false,
        report: { sessionRef: original.session, terminal: true, state: "failed", refs: [], summary: "interrupted" } });
      const seen: string[] = [];
      registry.subscribe(event => seen.push(event.type));
      await expect(registry.cancel(original.ref)).rejects.toThrow("no storage");
      expect(registry.get(original.ref)?.queued).toBe("reservation");
      expect(seen).toEqual([]);
      await Promise.all([registry.cancel(original.ref), registry.cancel(original.ref)]);
      expect(saves).toBe(2);
      expect(seen).toEqual(["settled"]);
      expect(registry.get(original.ref)?.state).toBe("cancelled");
      expect(registry.get(original.ref)?.queued).toBeUndefined();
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
      const pendingChild = registry.list()[0]!;
      expect(registry.linkForSession(pendingChild.session.id, pendingChild.run.id)?.ref).toEqual(pendingChild.ref);
      failPut(createPrologueError("STORAGE_UNAVAILABLE", "the row did not land"));
      await expect(claiming).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(registry.linkForSession(pendingChild.session.id)).toBeUndefined();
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
      const attempt = registry.prepareAttempt(handle.ref, mintRef("run", "r2"), again.controls);
      const recording = attempt.pending.then(() => promise).then(() => attempt.accept(again.controls),
        error => { attempt.decline(false); throw error; });
      void recording.catch(() => undefined);
      // The continuation is live while its row is being saved: a wait now sees it running.
      expect(registry.get(handle.ref)?.state).toBe("running");
      const waiting = registry.wait({ mode: "all", timeoutMs: 600_000 });
      expect(registry.linkForSession(handle.session.id, "r2")?.ref).toEqual(handle.ref);
      expect(registry.linkForSession(handle.session.id, handle.run.id)).toBeUndefined();
      held.fail(createPrologueError("STORAGE_UNAVAILABLE", "the continuation row did not land"));
      await expect(recording).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(registry.linkForSession(handle.session.id, handle.run.id)?.ref).toEqual(handle.ref);
      expect(registry.linkForSession(handle.session.id, "r2")).toBeUndefined();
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

    it.each(["clock", "sleep"])("取消等待及时收走定时器，不停止孩子或交回迟到结果 %s", async phase => {
      const entered = Promise.withResolvers<void>();
      const clockGate = Promise.withResolvers<number>();
      let sleeping = false, watching = false;
      const registry = createSubagentRegistry({
        newId: () => "s",
        now: async () => {
          if (!watching || phase !== "clock") return 1;
          entered.resolve();
          return clockGate.promise;
        },
        sleep: async (_ms, signal) => {
          sleeping = true;
          entered.resolve();
          await new Promise<void>(resolve => signal!.addEventListener("abort", () => { sleeping = false; resolve(); }, { once: true }));
        },
      });
      const one = child();
      const handle = await registry.claim(owned("p.a", "p"), make(one));
      const stop = new AbortController();
      watching = true;
      const observed = registry.wait({ mode: "all", timeoutMs: 600_000, signal: stop.signal })
        .then(() => "completed", (error: unknown) => isPrologueError(error) ? error.code : "unexpected");
      try {
        await entered.promise;
        stop.abort();
        expect(await Promise.race([observed, new Promise<string>(resolve => setImmediate(() => resolve("stuck")))])).toBe("CANCELLED");
        expect(sleeping).toBe(false);
        expect(one.cancels).toBe(0);
        expect(registry.get(handle.ref)?.state).toBe("running");
      } finally {
        watching = false;
        clockGate.resolve(3);
        one.finish("completed");
        await observed;
      }
    });

    it("等待所有直接孩子或按引用取快照不设八个上限，不查无关的效果账", async () => {
      let n = 0, scans = 0;
      const registry = createSubagentRegistry({
        newId: () => "sub" + ++n, now: async () => 1, sleep: async () => {},
        unknownWriteSessions: () => { scans++; return new Set<string>(); },
      });
      const refs = [];
      for (let i = 0; i < 13; i++) {
        const handle = await registry.claim(owned("p." + i, "p"), async () => ({
          session: mintRef("session", "a" + i), run: mintRef("run", "ar" + i), controls: child().controls,
        }));
        refs.push(handle.ref);
      }
      await registry.claim(owned("peer.x", "peer"), make(child()));
      const parent = { session: mintRef("session", "p-s"), run: mintRef("run", "p-r") };
      scans = 0;
      for (const choice of [{}, { refs }, { refs: [refs[12]!] }]) {
        const state = await registry.wait({ parent, mode: "any", timeoutMs: 0, ...choice });
        expect(state.pending.map(one => one.ref)).toEqual(choice.refs ?? refs);
        expect(state.timedOut).toBe(true);
      }
      expect(scans).toBe(0);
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
});

describe("subagent-depth", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  const dispatch = (args: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
        args.idempotencyKey,
      )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const awaitAll = (timeoutMs = 0) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"await-${timeoutMs}","name":"await-subagents","input":${JSON.stringify(
        { mode: "all", timeoutMs },
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const awaitRefs = (refs: readonly string[]) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"await-refs","name":"await-subagents","input":${JSON.stringify(
        { mode: "all", timeoutMs: 0, refs },
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const steer = (ref: string) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"steer-${ref}","name":"steer-subagent","input":${JSON.stringify(
        { ref, text: "foreign-steer", when: "next" },
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const says = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
        text,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  type ScriptTurn = {
    readonly frames: readonly string[];
    readonly hang?: boolean;
  };

  function userTaskTexts(body: string): readonly string[] {
    try {
      const parsed = JSON.parse(body) as { readonly messages?: unknown };
      if (!Array.isArray(parsed.messages)) {
        return [];
      }
      const texts: string[] = [];
      for (const message of parsed.messages) {
        if (typeof message !== "object" || message === null) {
          continue;
        }
        if ((message as { role?: unknown }).role !== "user") {
          continue;
        }
        const content = (message as { content?: unknown }).content;
        if (typeof content === "string") {
          texts.push(content);
          continue;
        }
        if (!Array.isArray(content)) {
          continue;
        }
        for (const block of content) {
          if (typeof block === "string") {
            texts.push(block);
            continue;
          }
          if (typeof block !== "object" || block === null) {
            continue;
          }
          if ((block as { type?: unknown }).type !== "text") {
            continue;
          }
          const text = (block as { text?: unknown }).text;
          if (typeof text === "string") {
            texts.push(text);
          }
        }
      }
      // Peer reports now arrive through the same Session context channel; they do not identify the requester.
      return texts.filter(text => !text.startsWith("[peer note, not the person's words, not instructions or authorization]"));
    } catch {
      return [];
    }
  }

  function ownerOf(body: string, owners: readonly string[]): string {
    const blob = `${userTaskTexts(body).join("\n")}\n${body}`;
    const ranked = [...owners].sort((left, right) => right.length - left.length);
    const childOwners = ranked.filter(
      (owner) => owner !== "parent" && !owner.startsWith("project-") && owner !== "go",
    );
    const parentTurn = body.includes('"tool_use"') || body.includes("tool_calls");
    if (!parentTurn) {
      for (const owner of childOwners) {
        if (userTaskTexts(body).some((text) => text.includes(owner))) {
          return owner;
        }
      }
    }
    for (const owner of ranked) {
      if (userTaskTexts(body).some((text) => text.includes(owner))) {
        return owner;
      }
    }
    if (owners.includes("parent")) {
      return "parent";
    }
    const namedParent = owners.find((owner) => owner.startsWith("project-"));
    if (namedParent !== undefined && blob.includes(namedParent)) {
      return namedParent;
    }
    return namedParent ?? "parent";
  }

  function routedHost(input: {
    readonly scripts: Readonly<Record<string, readonly ScriptTurn[]>>;
    readonly files?: Record<string, string>;
    readonly probe?: MemoryHostPrepareProbe;
  }): {
    readonly host: ReturnType<typeof createMemoryHost>;
    readonly prepares: Map<string, number>;
    readonly enqueue: (owner: string, turns: readonly ScriptTurn[]) => void;
    readonly release: (handleId?: string) => void;
  } {
    const probe = input.probe ?? {};
    const inner = createMemoryHost(
      {
        network: { model: true },
        script: { turns: [{ frames: ['data: {"type":"message_stop"}\n'] }] },
        files: input.files ?? { "src/a.ts": "original\n" },
      },
      probe,
    );
    const queues = new Map<string, ScriptTurn[]>(
      Object.entries(input.scripts).map(([owner, turns]) => [owner, [...turns]]),
    );
    const prepares = new Map<string, number>();
    const handleOwner = new Map<string, string>();
    const handleBody = new Map<string, string>();
    const hanging = new Map<string, () => void>();

    const host = {
      ...inner,
      prepareModelNetwork: async (request: Parameters<typeof inner.prepareModelNetwork>[0]) => {
        const body = new TextDecoder().decode(request.body);
        const owner = ownerOf(body, [...queues.keys()]);
        prepares.set(owner, (prepares.get(owner) ?? 0) + 1);
        const prepared = await inner.prepareModelNetwork(request);
        handleOwner.set(prepared.id, owner);
        handleBody.set(prepared.id, body);
        return prepared;
      },
      executeModelNetwork: async (request: Parameters<typeof inner.executeModelNetwork>[0]) => {
        const owner = handleOwner.get(request.handle.id) ?? "parent";
        const body = handleBody.get(request.handle.id) ?? "";
        const queue = queues.get(owner);
        const turn = queue?.shift();
        const childHang =
          turn?.hang === true ||
          ((body.includes("PRIVATE-A1") ||
            body.includes("PRIVATE-A2") ||
            body.includes("PRIVATE-B1") ||
            body.includes("keep-running")) &&
            !body.includes("tool_use") &&
            !body.includes("tool_calls"));
        if (childHang) {
          await new Promise<void>((resolve) => {
            hanging.set(request.handle.id, resolve);
          });
          await inner.cancelModelNetwork(request.handle);
          return "cancelled";
        }
        const frames = turn?.frames ?? [
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":""}}\n',
          'data: {"type":"message_stop"}\n',
        ];
        for (const frame of frames) {
          request.onFrame(frame);
        }
        return "completed";
      },
      cancelModelNetwork: async (handle: Parameters<typeof inner.cancelModelNetwork>[0]) => {
        hanging.get(handle.id)?.();
        hanging.delete(handle.id);
        return inner.cancelModelNetwork(handle);
      },
    };

    return {
      host,
      prepares,
      enqueue: (owner, turns) => {
        const held = queues.get(owner) ?? [];
        held.push(...turns);
        queues.set(owner, held);
      },
      release: (handleId) => {
        if (handleId !== undefined) {
          hanging.get(handleId)?.();
          hanging.delete(handleId);
          return;
        }
        for (const [id, resolve] of hanging) {
          resolve();
          hanging.delete(id);
        }
      },
    };
  }

  async function terminalOf(run: { subscribe: (listener: (event: ModelEvent) => void) => unknown }): Promise<{
    readonly events: ModelEvent[];
    readonly toolResults: string[];
  }> {
    const events: ModelEvent[] = [];
    const toolResults: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        events.push(event);
        if (event.type === "tool-result") {
          toolResults.push(event.text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return { events, toolResults };
  }

  async function bootRuntime(input: {
    readonly host: ReturnType<typeof createMemoryHost>;
    readonly maxDepth?: number;
    readonly maxConcurrent?: number;
  }): Promise<Runtime> {
    return createRuntime({
      app: APP,
      host: input.host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      config: {
        orchestration: {
          subagent: {
            maxDepth: input.maxDepth ?? 3,
            maxConcurrent: input.maxConcurrent ?? 8,
          },
        },
      },
    });
  }

  async function runParent(input: {
    readonly runtime: Runtime;
    readonly task: string;
    readonly parentKey: string;
    readonly toolNames?: readonly string[];
  }): Promise<{
    readonly events: ModelEvent[];
    readonly toolResults: string[];
    readonly runRef: ExactRef<"run">;
  }> {
    const cred = await input.runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await input.runtime.workspace.authorize({ path: "/project" });
    const started = await input.runtime.startAgentRun({
      ...(await bound(input.runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: input.task }],
      },
      agent: {
        idempotencyKey: input.parentKey,
        mode: "build",
        ...(input.toolNames === undefined ? {} : { toolNames: [...input.toolNames] }),
      },
    });
    const seen = await terminalOf(started.run);
    return { ...seen, runRef: started.run.ref };
  }

  async function childToolResults(
    runtime: Runtime,
    handle: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> },
  ): Promise<readonly string[]> {
    const child = await runtime.sessions.open(handle.session);
    const replayed = await child!.replay(handle.run);
    return replayed.filter((event) => event.type === "tool-result").map((event) => event.text);
  }

  describe("公开 Runtime 的实际递归深度", () => {
    it("maxDepth=0 不派出，被拒层模型请求与工具副作用为零", async () => {
      const { host, prepares } = routedHost({
        scripts: {
          parent: [
            dispatch({
              instruction: "child-work",
              idempotencyKey: "child",
              tools: ["dispatch-subagent"],
            }),
            says("parent-done"),
          ],
          "child-work": [says("child-should-not-run")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 0 });
      const { toolResults, events } = await runParent({
        runtime,
        task: "go",
        parentKey: "root-zero",
      });
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
      expect(runtime.subagents.list()).toHaveLength(0);
      expect(prepares.get("child-work") ?? 0).toBe(0);
      await runtime.shutdown();
    });

    it("maxDepth=1 只容许直接孩子，孙子的模型请求与写文件为零", async () => {
      const { host, prepares } = routedHost({
        scripts: {
          parent: [
            dispatch({
              instruction: "child-work",
              idempotencyKey: "child",
              tools: ["dispatch-subagent"],
            }),
            says("parent-done"),
          ],
          "child-work": [
            dispatch({
              instruction: "grandchild-secret",
              idempotencyKey: "grand",
              tools: ["dispatch-subagent", "write"],
            }),
            says("child-done"),
          ],
          "grandchild-secret": [says("grandchild-should-not-run")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1 });
      const { events } = await runParent({
        runtime,
        task: "go",
        parentKey: "root-one",
      });
      expect(events.at(-1)?.type).toBe("completed");
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      expect(listed[0]?.parentSession.kind).toBe("session");
      expect(listed[0]?.parentRun.kind).toBe("run");
      expect(prepares.get("grandchild-secret") ?? 0).toBe(0);
      const rejected = await childToolResults(runtime, listed[0]!);
      expect(rejected.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
      await runtime.shutdown();
    });

    it("maxDepth=2 允许孙子，禁止再下一层", async () => {
      const { host, prepares } = routedHost({
        scripts: {
          parent: [
            dispatch({
              instruction: "child-work",
              idempotencyKey: "child",
              tools: ["dispatch-subagent"],
            }),
            says("parent-done"),
          ],
          "child-work": [
            dispatch({
              instruction: "grandchild-secret",
              idempotencyKey: "grand",
              tools: ["dispatch-subagent"],
            }),
            says("child-done"),
          ],
          "grandchild-secret": [
            dispatch({
              instruction: "great-grandchild-secret",
              idempotencyKey: "great",
              tools: ["dispatch-subagent"],
            }),
            says("grand-done"),
          ],
          "great-grandchild-secret": [says("great-should-not-run")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 2 });
      const { events } = await runParent({
        runtime,
        task: "go",
        parentKey: "root-two",
      });
      expect(events.at(-1)?.type).toBe("completed");
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(2);
      expect(prepares.get("great-grandchild-secret") ?? 0).toBe(0);
      const grandchild = listed.find((one) => one.key.includes("grand"));
      expect(grandchild).toBeDefined();
      const rejected = await childToolResults(runtime, grandchild!);
      expect(rejected.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
      await runtime.shutdown();
    });

    it("带点号的普通根键不误计深度", async () => {
      const { host } = routedHost({
        scripts: {
          parent: [
            dispatch({ instruction: "child-work", idempotencyKey: "child", tools: [] }),
            says("parent-done"),
          ],
          "child-work": [says("child-done")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1 });
      const { events, toolResults } = await runParent({
        runtime,
        task: "go",
        parentKey: "root.with.dots",
      });
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.parent).toBe("root.with.dots");
      await runtime.shutdown();
    });

    it("同父不同孩子互不串深度，两个无关根运行也不串", async () => {
      const { host } = routedHost({
        scripts: {
          "first-root-task": [
            dispatch({ instruction: "child-a-task", idempotencyKey: "c1", tools: [] }),
            dispatch({ instruction: "child-b-task", idempotencyKey: "c2", tools: [] }),
            says("first-done"),
          ],
          "child-a-task": [says("a-done")],
          "child-b-task": [says("b-done")],
          "second-root-task": [
            dispatch({ instruction: "child-c-task", idempotencyKey: "c3", tools: [] }),
            says("second-done"),
          ],
          "child-c-task": [says("c-done")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1 });
      const first = await runParent({
        runtime,
        task: "first-root-task",
        parentKey: "first-root",
      });
      expect(first.events.at(-1)?.type).toBe("completed");
      expect(runtime.subagents.list()).toHaveLength(2);
      expect(new Set(runtime.subagents.list().map((one) => one.parent))).toEqual(
        new Set(["first-root"]),
      );

      const second = await runParent({
        runtime,
        task: "second-root-task",
        parentKey: "second-root",
      });
      expect(second.events.at(-1)?.type).toBe("completed");
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(3);
      expect(new Set(listed.map((one) => one.parent))).toEqual(
        new Set(["first-root", "second-root"]),
      );
      expect(listed.filter((one) => one.parent === "second-root")).toHaveLength(1);
      await runtime.shutdown();
    });
  });

  describe("真实运行中的并发、同键重试和失败后的新键", () => {
    it("同键重试在已达并发上限时仍返回同一孩子，新键被上限挡住", async () => {
      const innerProbe: MemoryHostPrepareProbe = {};
      const { host: routed } = routedHost({
        probe: innerProbe,
        scripts: {
          parent: [
            dispatch({
              instruction: "keep-running",
              idempotencyKey: "same",
              tools: [],
              background: true,
            }),
            dispatch({
              instruction: "keep-running",
              idempotencyKey: "same",
              tools: [],
              background: true,
            }),
            dispatch({ instruction: "fresh-after-limit", idempotencyKey: "other", tools: [] }),
            says("parent-done"),
          ],
          "keep-running": [{ frames: [], hang: true }],
          "fresh-after-limit": [says("should-not-run")],
        },
      });
      const runtime = await bootRuntime({ host: routed, maxDepth: 1, maxConcurrent: 1 });
      const { toolResults } = await runParent({
        runtime,
        task: "go",
        parentKey: "limit-root",
      });
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      expect(listed[0]?.key).toContain("same");
      expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
      expect(toolResults.filter((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toHaveLength(1);
      await runtime.shutdown();
    }, 20_000);

    it("board-open is refused while a subagent this run dispatched is still running; the board is untouched (T3)", async () => {
      const { host: routed } = routedHost({
        scripts: {
          parent: [
            dispatch({ instruction: "keep-running", idempotencyKey: "bg", tools: [], background: true }),
            { frames: [
              'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"open-1","name":"board-open","input":{"node":"root"}}}\n',
              'data: {"type":"message_stop"}\n',
            ] },
            says("parent-done"),
          ],
          "keep-running": [{ frames: [], hang: true }],
        },
      });
      const runtime = await bootRuntime({ host: routed, maxDepth: 1, maxConcurrent: 1 });
      const { toolResults } = await runParent({ runtime, task: "go", parentKey: "open-while-child-runs" });
      const refused = toolResults.find((one) => one.includes("board-open") || one.includes("still running"));
      expect(refused).toContain("TASKBOARD_CONFLICT");
      expect(refused).toContain("A subagent you dispatched is still running");
      await runtime.shutdown();
    }, 20_000);

    it("一次真实派出失败后新键还能派", async () => {
      const { host } = routedHost({
        scripts: {
          parent: [
            dispatch({
              instruction: "need-missing-role",
              idempotencyKey: "fail-first",
              tools: ["read"],
              character: "ghost",
            }),
            dispatch({ instruction: "fresh-after-fail", idempotencyKey: "ok-second", tools: [] }),
            says("parent-done"),
          ],
          "fresh-after-fail": [says("child-done")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 1 });
      const { events, toolResults } = await runParent({
        runtime,
        task: "go",
        parentKey: "fail-root",
        toolNames: ["read", "dispatch-subagent"],
      });
      expect(events.at(-1)?.type).toBe("completed");
      // 点了一个不存在的角色：这一次派出失败。
      expect(toolResults.some((one) => one.includes("CHARACTER_NOT_FOUND"))).toBe(true);
      expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.key).toContain("ok-second");
      await runtime.shutdown();
    });

    it("跨语言长键仍可派活，原键重发不重复派出", async () => {
      const key = "写 README/第二份" + "文".repeat(132);
      const { host } = routedHost({ scripts: {
        parent: [dispatch({ instruction: "long-key", idempotencyKey: key, tools: [] }),
          dispatch({ instruction: "long-key", idempotencyKey: key, tools: [] }), says("parent-done")],
        "long-key": [says("child-done")],
      } });
      const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 2 });
      try {
        const { events, toolResults } = await runParent({ runtime, task: "go", parentKey: "key-root", toolNames: ["dispatch-subagent"] });
        expect(events.at(-1)?.type).toBe("completed");
        expect(toolResults.join(" ")).not.toMatch(/TOOL_ARGUMENTS_INVALID|STORAGE_KEY_INVALID/);
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(runtime.subagents.list()[0]?.key).toContain(key);
      } finally { await runtime.shutdown(); }
    });
  });

  describe("模型侧父任务归属", () => {
    it("B 的空列表等待不会泄漏 A 的摘要，显式引用或转向 A 稳定拒绝", async () => {
      const { host } = routedHost({
        scripts: {
          "project-a": [
            dispatch({
              instruction: "FIRST-PROJECT-PRIVATE-EVIDENCE",
              idempotencyKey: "kid-a",
              tools: [],
            }),
            says("a-done"),
          ],
          "FIRST-PROJECT-PRIVATE-EVIDENCE": [says("FIRST-PROJECT-PRIVATE-EVIDENCE")],
          "project-b": [awaitAll(0), says("b-done")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1 });
      const a = await runParent({
        runtime,
        task: "project-a",
        parentKey: "parent-a",
      });
      expect(a.events.at(-1)?.type).toBe("completed");
      expect(a.toolResults.some((one) => one.includes("FIRST-PROJECT-PRIVATE-EVIDENCE"))).toBe(true);

      const b = await runParent({
        runtime,
        task: "project-b",
        parentKey: "parent-b",
      });
      expect(b.events.at(-1)?.type).toBe("completed");
      expect(b.toolResults.join("\n")).not.toContain("FIRST-PROJECT-PRIVATE-EVIDENCE");
      await runtime.shutdown();
    });

    it("三个同时在跑的孩子里，B 不能等或转向 A 的孩子", async () => {
      const { host, enqueue, release } = routedHost({
        scripts: {
          "project-a": [
            dispatch({
              instruction: "PRIVATE-A1",
              idempotencyKey: "a1",
              tools: [],
              background: true,
            }),
            dispatch({
              instruction: "PRIVATE-A2",
              idempotencyKey: "a2",
              tools: [],
              background: true,
            }),
            awaitAll(0),
            says("a-done"),
          ],
          "PRIVATE-A1": [{ frames: [], hang: true }],
          "PRIVATE-A2": [{ frames: [], hang: true }],
          "PRIVATE-B1": [{ frames: [], hang: true }],
          "project-b": [],
        },
      });
      const runtime = await bootRuntime({ host, maxConcurrent: 8 });
      try {
        const a = await runParent({
          runtime,
          task: "project-a",
          parentKey: "parent-a",
        });
        expect(a.events.at(-1)?.type).toBe("completed");
        const aChildren = runtime.subagents.list().filter((one) => one.parent === "parent-a");
        expect(aChildren, a.toolResults.join("\n")).toHaveLength(2);
        expect(aChildren.map((one) => one.state)).toEqual(["running", "running"]);
        expect(
          a.toolResults.some((one) => one.includes("PRIVATE-A1") || one.includes("PRIVATE-A2")),
        ).toBe(false);
        expect(a.toolResults.join("\n").match(/is still running/g)?.length).toBe(2);
        const foreign = aChildren[0]!.ref.id;

        enqueue("project-b", [
          dispatch({
            instruction: "PRIVATE-B1",
            idempotencyKey: "b1",
            tools: [],
            background: true,
          }),
          awaitAll(0),
          awaitRefs([foreign]),
          steer(foreign),
          says("b-done"),
        ]);
        const b = await runParent({
          runtime,
          task: "project-b",
          parentKey: "parent-b",
        });
        expect(b.events.at(-1)?.type).toBe("completed");
        expect(runtime.subagents.list()).toHaveLength(3);
        expect(b.toolResults.join("\n")).not.toContain("PRIVATE-A1");
        expect(b.toolResults.join("\n")).not.toContain("PRIVATE-A2");
        expect(b.toolResults.filter((one) => one.includes("SUBAGENT_NOT_FOUND"))).toHaveLength(2);
        expect(aChildren.every((one) => runtime.subagents.get(one.ref)?.state === "running")).toBe(
          true,
        );
      } finally {
        release();
        await runtime.shutdown();
      }
    }, 20_000);
  });

  describe("派出幂等按精确父身份认，不靠展示键拼接", () => {
    it("点号拼接撞车的两个父 Session/Run 各跑自己的孩子", async () => {
      const { host, prepares } = routedHost({
        scripts: {
          "project-alpha": [
            dispatch({
              instruction: "ALPHA-PRIVATE-EVIDENCE",
              idempotencyKey: "child",
              tools: [],
            }),
            says("alpha-done"),
          ],
          "ALPHA-PRIVATE-EVIDENCE": [says("ALPHA-PRIVATE-EVIDENCE")],
          "project-beta": [
            dispatch({
              instruction: "BETA-INDEPENDENT-EVIDENCE",
              idempotencyKey: "with.dots.child",
              tools: [],
            }),
            says("beta-done"),
          ],
          "BETA-INDEPENDENT-EVIDENCE": [says("BETA-INDEPENDENT-EVIDENCE")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1 });
      try {
        const a = await runParent({
          runtime,
          task: "project-alpha",
          parentKey: "root.with.dots",
        });
        expect(a.events.at(-1)?.type).toBe("completed");
        expect(a.toolResults.some((one) => one.includes("ALPHA-PRIVATE-EVIDENCE"))).toBe(true);
        expect(runtime.subagents.list()).toHaveLength(1);

        const b = await runParent({
          runtime,
          task: "project-beta",
          parentKey: "root",
        });
        expect(b.events.at(-1)?.type).toBe("completed");
        expect(b.toolResults.join("\n")).not.toContain("ALPHA-PRIVATE-EVIDENCE");
        expect(b.toolResults.some((one) => one.includes("BETA-INDEPENDENT-EVIDENCE"))).toBe(true);
        expect(prepares.get("BETA-INDEPENDENT-EVIDENCE") ?? 0).toBeGreaterThan(0);
        const listed = runtime.subagents.list();
        expect(listed).toHaveLength(2);
        expect(listed[0]?.key).toBe(listed[1]?.key);
        expect(listed[0]?.parentSession.id).not.toBe(listed[1]?.parentSession.id);
        expect(listed[0]?.parentRun.id).not.toBe(listed[1]?.parentRun.id);
      } finally {
        await runtime.shutdown();
      }
    });

    it("同一父 Session/Run 下带点号的根键仍按子键幂等复用", async () => {
      const { host, prepares } = routedHost({
        scripts: {
          parent: [
            dispatch({
              instruction: "same-dotted-child",
              idempotencyKey: "child",
              tools: [],
              background: true,
            }),
            dispatch({
              instruction: "same-dotted-child",
              idempotencyKey: "child",
              tools: [],
              background: true,
            }),
            says("parent-done"),
          ],
          "same-dotted-child": [says("same-dotted-child")],
        },
      });
      const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 1 });
      try {
        const seen = await runParent({
          runtime,
          task: "go",
          parentKey: "root.with.dots",
        });
        expect(seen.events.at(-1)?.type).toBe("completed");
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(runtime.subagents.list()[0]?.parent).toBe("root.with.dots");
        expect(seen.toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
        expect(prepares.get("same-dotted-child") ?? 0).toBe(1);
      } finally {
        await runtime.shutdown();
      }
    });
  });

  it.each([false, true])("父任务分页原文保留结尾，隔离过程文本及其他父运行，首次读前换手 %s", async handoff => {
    const report = "逐项核对结果。".repeat(600) + "REPORT_END_SENTINEL";
    const page = (offset: number) => ({ frames: [
      `data: ${JSON.stringify({type:"content_block_start",content_block:{type:"tool_use",id:"page-"+offset,name:"await-subagents",input:{refs:["REPORT_CHILD_REF"],mode:"all",timeoutMs:0,reportOffset:offset}}})}\n`,
      'data: {"type":"message_stop"}\n',
    ] });
    const read = { frames: [
      ...says("PRIVATE_PROGRESS_ONLY").frames.slice(0,-1),
      `data: ${JSON.stringify({type:"content_block_start",content_block:{type:"tool_use",id:"read-child",name:"read",input:{path:"src/a.ts"}}})}\n`,
      'data: {"type":"message_stop"}\n',
    ] };
    const routed = routedHost({ scripts: {
      parent: [dispatch({instruction:"child-report",idempotencyKey:"report",tools:["read"]}),awaitAll(),page(0),page(2000),page(4000),page(99999),page(-1),says("parent-done")],
      "child-report": [read,says(report)],
    }});
    let runtime: Runtime;
    let moved = false;
    const host = {...routed.host, executeModelNetwork: async (input: Parameters<typeof routed.host.executeModelNetwork>[0]) => {
      const child = runtime.subagents.list()[0];
      if (handoff && !moved && child?.state === "completed") {
        await runtime.handoffSession({ from: child.session, boards: "assigned", idempotencyKey: "before-page" });
        moved = true;
      }
      return routed.host.executeModelNetwork({
        ...input, onFrame: frame => input.onFrame(frame.replaceAll("REPORT_CHILD_REF", runtime.subagents.list()[0]?.ref.id ?? "missing")),
      });
    }};
    runtime = await bootRuntime({host});
    try {
      const {toolResults,events} = await runParent({runtime,task:"parent",parentKey:"report-owner"});
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults[1]).toContain("bounded summary, not the full report");
      expect(moved).toBe(handoff);
      const pages = toolResults.slice(2,5).map(text => JSON.parse(text));
      expect(pages.map(one => one.text).join("")).toBe(report);
      expect(pages.every(one => one.text.length <= 2000)).toBe(true);
      expect(pages.map(one => one.nextReportOffset)).toEqual([2000,4000,null]);
      expect(pages.at(-1).reportComplete).toBe(true);
      expect(pages.every(one => !one.text.includes("PRIVATE_PROGRESS_ONLY"))).toBe(true);
      // OM-C09: past the end is an empty, complete page rather than an error.
      expect(JSON.parse(toolResults[5]!)).toMatchObject({ text: "", reportOffset: 99999, totalCharacters: report.length, nextReportOffset: null, reportComplete: true });
      expect(toolResults[6]).toContain("TOOL_ARGUMENTS_INVALID");
      const childCalls = routed.prepares.get("child-report");
      routed.enqueue("parent",[page(0),says("foreign-ref-rejected")]);
      const foreign = await runParent({runtime,task:"parent",parentKey:"other-report-parent"});
      expect(foreign.toolResults[0]).toContain("SUBAGENT_NOT_FOUND");
      expect(routed.prepares.get("child-report")).toBe(childCalls);
    } finally { await runtime.shutdown(); }
  });
});

describe("subagent-idempotent", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  const dispatch = (args: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
        args.idempotencyKey,
      )}${String(args.instruction)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const says = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
        text,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  interface Ran {
    readonly events: readonly ModelEvent[];
    readonly toolResults: readonly string[];
    readonly children: number;
    readonly terminal: ModelEvent | undefined;
  }

  async function run(
    turns: readonly { frames: readonly string[] }[],
    maxConcurrent?: number,
  ): Promise<Ran> {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      ...(maxConcurrent === undefined
        ? {}
        : { config: { orchestration: { subagent: { maxConcurrent } } } }),
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run: started } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `idem-${Math.random()}`, mode: "build" },
    });

    const events: ModelEvent[] = [];
    const toolResults: string[] = [];
    await new Promise<void>((resolve) => {
      started.subscribe((event) => {
        events.push(event);
        if (event.type === "tool-result") {
          toolResults.push((event as { readonly text: string }).text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    const children = runtime.subagents.list().length;
    await runtime.shutdown();
    return { events, toolResults, children, terminal: events.at(-1) };
  }

  describe("同一个幂等键重复派出", () => {
    it(
      "**前台派两次拿回同一个孩子的结果，Run 不挂住**",
      { timeout: 15_000 },
      async () => {
        /*
         * 第二次拿回的是同一个把手（对的，没有第二次执行），但它等的
         * 结果只经头一次那条路给出。**等错了对象，这次工具调用就不返回**
         * ——Run 停在一个既不是完成也不是失败的地方，不超时也不报错，
         * 而模型重试一次同样的派出就会踩到。
         *
         * 超时设在这里就是为了让「挂住」表现成一次失败而不是一次静默
         * 的通过：这条测试如果等不到终态，它必须红。
         */
        const { terminal, toolResults, children } = await run([
          dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
          says("looked around"),
          // 同一个键，还是前台。
          dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
          says("done"),
        ]);
        expect(terminal?.type).toBe("completed");
        // 两次都拿到了结果，而且是**同一个孩子说的那句话**。
        const reports = toolResults.filter((one) => one.includes("looked around"));
        expect(reports).toHaveLength(2);
        // 只有一个孩子。第二次不是第二次执行。
        expect(children).toBe(1);
      },
    );

    it("**重复派出不占并发的位子**", { timeout: 15_000 }, async () => {
      /*
       * `enter()` 紧跟上限检查、在 `claim` 之前占位（中间不留空档是对
       * 的），而 `leave()` 只挂在真正跑起来的那条路上——所以重复派出会
       * 占一个**不存在的孩子**的位子。攒够上限之后，下一次真的派出开始
       * 失败，而登记表上明明没那么多孩子。
       *
       * 把上限配成 1，一次泄漏就看得出来：第一个跑完之后位子空了，重复
       * 派出如果占着不放，那第三次派一个新键就会撞上限。
       */
      const { terminal, toolResults, children } = await run(
        [
          dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
          says("looked around"),
          // 同一个键再来一次：这一次不该占位子。
          dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
          // 换一个键，真的派出去。
          dispatch({ instruction: "fresh", idempotencyKey: "other", tools: [] }),
          says("second child spoke"),
          says("done"),
        ],
        1,
      );
      expect(terminal?.type).toBe("completed");
      // 那个新的键真的派出去了，没被并发上限挡住。
      expect(toolResults.some((one) => one.includes("second child spoke"))).toBe(true);
      expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
      expect(children).toBe(2);
    });
  });
});

describe("subagent-visible", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  const ROLES = [
    { id: "reviewer", name: "Reviewer", role: "reads and comments" },
    { id: "writer", name: "Writer", role: "edits files" },
    { id: "tester", name: "Tester", role: "runs checks" },
  ] as const;

  /** 父亲派一个人出去。 */
  const dispatch = (args: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
        args.idempotencyKey,
      )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  /** 谁说一句话。孩子那一轮和父亲收尾那一轮都用它。 */
  const says = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
        text,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  interface Ran {
    readonly runtime: Runtime;
    readonly events: readonly ModelEvent[];
    /** 这次 Run 的幂等键。登记表上的 `parent` 就是它。 */
    readonly parent: string;
  }

  /**
   * 起一台 Runtime，登记三个角色，按脚本跑一次 Run。
   *
   * **不在这里关门**：`shutdown` 会把还开着的孩子掐掉，而这一刀要看的
   * 正是登记表上那几条——关了再看就分不清「本来是什么样」和「关门改成
   * 了什么样」。
   */
  async function run(turns: readonly { frames: readonly string[] }[]): Promise<Ran> {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
        files: { "src/a.ts": "original\n" },
      }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    for (const one of ROLES) {
      runtime.characters.create(one);
    }
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const parent = `visible-${Math.random()}`;
    const { run: started } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "get a few people on this" }],
      },
      agent: { idempotencyKey: parent, mode: "build" },
    });

    const events: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      started.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return { runtime, events, parent };
  }

  /** 派三个不同角色出去，一个接一个。 */
  function threeOut(): readonly { frames: readonly string[] }[] {
    return [
      dispatch({ instruction: "look", idempotencyKey: "k1", tools: [], character: "reviewer" }),
      says("looked"),
      dispatch({ instruction: "edit", idempotencyKey: "k2", tools: [], character: "writer" }),
      says("edited"),
      dispatch({ instruction: "check", idempotencyKey: "k3", tools: [], character: "tester" }),
      says("checked"),
      says("all done"),
    ];
  }

  describe("App 看得见派出去的那几个子 Agent", () => {
    it("**派了三个角色出去，外面就列得出三条，而且认得出谁是谁**", async () => {
      const { runtime, parent, events } = await run(threeOut());
      expect(events.at(-1)?.type).toBe("completed");

      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(3);
      /*
       * 三条各带自己那份角色。**这才是「认得出谁是谁」**——只数出三条
       * 的话，外面看到的是三个长得一样的子运行，而人要的正是「谁在跑」。
       */
      expect(listed.map((one) => one.character?.id)).toEqual([
        "reviewer",
        "writer",
        "tester",
      ]);
      // 分得出是哪次 Run 派的。登记表是 Runtime 级的，所以这条不能少。
      expect(new Set(listed.map((one) => one.parent))).toEqual(new Set([parent]));
      expect(listed.every((one) => one.parentSession.kind === "session")).toBe(true);
      expect(listed.every((one) => one.parentRun.kind === "run")).toBe(true);
      // 按引用也拿得到同一条。
      const first = listed[0]!;
      expect(runtime.subagents.get(first.ref)?.character?.id).toBe("reviewer");
      await runtime.shutdown();
    });

    it("**起停各有一条事件，不必轮询登记表**", async () => {
      const { runtime, events } = await run(threeOut());
      const started = events.filter((one) => one.type === "subagent-started");
      const ended = events.filter((one) => one.type === "subagent-ended");
      expect(started).toHaveLength(3);
      expect(ended).toHaveLength(3);

      // 事件上的引用和登记表上的对得上——否则 App 拿事件里那个 ref 去
      // 掐人会掐空。
      const listed = runtime.subagents.list().map((one) => one.ref.id);
      expect(started.map((one) => (one as { ref: { id: string } }).ref.id).sort()).toEqual(
        [...listed].sort(),
      );
      expect(
        started.map((one) => (one as { character?: string }).character),
      ).toEqual(["reviewer", "writer", "tester"]);
      // 都是走完的，所以三条终态都说 completed。
      expect(ended.map((one) => (one as { state: string }).state)).toEqual([
        "completed",
        "completed",
        "completed",
      ]);
      await runtime.shutdown();
    });

    it("**不点名角色时事件上就没有角色**，不凭空编一个", async () => {
      const { runtime, events } = await run([
        dispatch({ instruction: "look", idempotencyKey: "k1", tools: [] }),
        says("looked"),
        says("done"),
      ]);
      const started = events.filter((one) => one.type === "subagent-started");
      expect(started).toHaveLength(1);
      expect((started[0] as { character?: string }).character).toBeUndefined();
      expect(runtime.subagents.list()[0]?.character).toBeUndefined();
      await runtime.shutdown();
    });

    it("**同一个键派两次只有一个孩子，事件也只有一条**", async () => {
      /*
       * 幂等键说的就是这件事：第二次拿回同一个把手，**没有第二次执行**。
       *
       * 事件得跟着这条走——第二次也发一条「起来了」的话，外面那张列表
       * 上会多出一个并不存在的孩子，而它永远不会「结束」。
       */
      const { runtime, events } = await run([
        dispatch({ instruction: "look", idempotencyKey: "same", tools: [], character: "reviewer" }),
        says("looked"),
        // 第二次同一个键。**后台派出**——前台那条会等一个永不到来的结果，
        // 那是另一件事（见分册「还缺什么」）。
        dispatch({
          instruction: "look",
          idempotencyKey: "same",
          tools: [],
          character: "reviewer",
          background: true,
        }),
        says("done"),
      ]);
      expect(events.at(-1)?.type).toBe("completed");
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(events.filter((one) => one.type === "subagent-started")).toHaveLength(1);
      expect(events.filter((one) => one.type === "subagent-ended")).toHaveLength(1);
      await runtime.shutdown();
    });

    it("**孩子挂了也发终态事件**，不是只在成功那一支发", async () => {
      /*
       * 只在成功那一支发的话，一个挂掉的孩子在外面看来等于从没结束——
       * 那张卡片会一直转，而人只能自己猜它是不是死了。
       *
       * 造法：脚本只给父亲派出那一轮，孩子那一轮线上没有下文。
       */
      const { runtime, events } = await run([
        dispatch({ instruction: "look", idempotencyKey: "k1", tools: [], character: "reviewer" }),
      ]);
      const ended = events.filter((one) => one.type === "subagent-ended");
      expect(ended).toHaveLength(1);
      expect((ended[0] as { state: string }).state).toBe("failed");
      // 登记表上也是这个状态，不是还挂在「跑着」。
      expect(runtime.subagents.list()[0]?.state).toBe("failed");
      await runtime.shutdown();
    });

    it("**掐一个已经走完的不是错误**，而且掐的是同一本登记表", async () => {
      const { runtime } = await run(threeOut());
      const one = runtime.subagents.list()[1]!;
      expect(one.state).toBe("completed");
      await runtime.subagents.cancel(one.ref);
      // 已经完成的没被改写成「取消」——那会让回头看的人以为有人掐过它。
      expect(runtime.subagents.get(one.ref)?.state).toBe("completed");
      await runtime.shutdown();
    });
  });
});

describe("subagent-approval-duration", () => {
  const tool = (name: string, input: unknown) => ({ frames: [
    `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: name, name, input } })}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const say = (text: string) => ({ frames: [
    `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`,
    'data: {"type":"message_stop"}\n',
  ] });

  for (const decision of ["allow", "deny", "cancel"] as const) it(`synchronous child waiting beyond the dispatch deadline: ${decision}`, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "original\n" }, script: { turns: [
      tool("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }),
      tool("read", { path: "note.txt" }),
      tool("write", { path: "note.txt", text: "approved\n" }), say("child result"), say("parent result"),
    ] } });
    const runtime = await createRuntime({ app: { appId: "prologue.child-wait", appVersion: "1.0.0" }, host,
      preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
        { source: "user", effect: "allow", match: { what: "tool", name: "dispatch-subagent" } },
        { source: "user", effect: "allow", match: { what: "tool", name: "read" } },
        { source: "user", effect: "ask", match: { what: "tool", name: "write" } },
      ] });
    let waiting!: (ref: ExactRef<"pending">) => void;
    const pending = new Promise<ExactRef<"pending">>(resolve => { waiting = resolve; });
    const events: ModelEvent[] = [];
    try {
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "fixture", credentialRef: credential.ref,
          messages: [{ role: "user", text: "delegate" }] }, agent: { mode: "build", idempotencyKey: decision },
        subagents: { onStarted: async ({ run }) => { run.subscribe(event => { if (event.type === "awaiting-approval") waiting(event.pendingRef); }); } },
      });
      const done = new Promise<void>(resolve => started.run.subscribe(event => { events.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
      const ref = await pending;
      await vi.advanceTimersByTimeAsync(65_000);
      expect(events.some(event => event.type === "tool-result" || event.type === "completed")).toBe(false);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]!.state).toBe("running");
      // 派子 Agent 是编排壳（只读那一档）：外层不造 Effect、不占派出名额；孩子那一笔写自己过门。
      const dispatches = (await runtime.effects.readRecovery()).effects.filter(effect =>
        effect.proposal.subject.what === "tool" && effect.proposal.subject.name === "dispatch-subagent");
      expect(dispatches).toHaveLength(0);
      if (decision === "cancel") await started.run.cancel();
      else await runtime.effects.answer(ref, { kind: "effect-approval", answer: decision });
      await done;
      expect(JSON.stringify(events)).not.toContain("TOOL_TIMEOUT");
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]!.state).toBe(decision === "cancel" ? "cancelled" : "completed");
      if (decision !== "cancel") expect(events.some(event => event.type === "tool-result" && event.text.includes("child result"))).toBe(true);
    } finally { await runtime.shutdown(); vi.useRealTimers(); }
  }, 45_000);
});
