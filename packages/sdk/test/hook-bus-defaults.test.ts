import { afterEach, describe, expect, it, vi } from "vitest";
import { createHookBus, type HookContext, type PrologueError } from "../src/index.js";

const ALLOW = { outcome: "allow" as const, reason: "rule-allow" as const };
const AFTER: HookContext = { event: "tool-after", toolName: "write", input: { path: "a.ts", ok: true } };
const BEFORE: HookContext = { event: "tool-before", toolName: "write", input: { path: "a.ts" } };
const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** 等到下一轮宏任务：后台那几条有机会跑完。 */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

describe("事后观测点默认不等、不挡（D-52）", () => {
  it("**一条挂住的事后钩子不拖住业务**", async () => {
    const bus = createHookBus();
    bus.register({ id: "slow", event: "tool-after", timeoutMs: 60_000, handler: () => never() });
    const started = Date.now();
    const outcome = await bus.fire(AFTER, ALLOW);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(outcome.outcome).toBe("allow");
    expect(outcome.ran).toBe(1);
    expect(outcome.notes).toEqual([{ id: "slow", kind: "detached" }]);
  });

  it.each(["tool-after", "tool-failed", "session-start", "session-end", "session-stop-failed", "subagent-end"] as const)(
    "**%s 上挂掉的钩子不把这一次变成拒绝**",
    async (event) => {
      const bus = createHookBus();
      let called = 0;
      bus.register({
        id: "broken",
        event,
        handler: () => {
          called += 1;
          throw new Error("hook is broken");
        },
      });
      const outcome = await bus.fire({ event, input: { ok: false } }, ALLOW);
      expect(outcome.outcome).toBe("allow");
      // 叫到了——「不等」不是「不叫」。
      expect(called).toBe(1);
    },
  );

  it("**后台那几条按登记顺序起跑,而且每一条都拿到自己那份输入**", async () => {
    const bus = createHookBus();
    const order: string[] = [];
    const original = { path: "a.ts", ok: true };
    bus.register({
      id: "first",
      event: "tool-after",
      handler: async (context) => {
        order.push("first");
        (context.input as { path: string }).path = "changed-by-first";
        await settle();
        return { kind: "allow" };
      },
    });
    bus.register({
      id: "second",
      event: "tool-after",
      handler: (context) => {
        order.push(`second:${(context.input as { path: string }).path}`);
        return { kind: "allow" };
      },
    });
    await bus.fire({ event: "tool-after", input: original }, ALLOW);
    await settle();
    await settle();
    expect(order).toEqual(["first", "second:a.ts"]);
    expect(original.path).toBe("a.ts");
  });

  it("**明写 `blocking: true` 的事后钩子照旧等,失败按挡住算**", async () => {
    const bus = createHookBus();
    bus.register({
      id: "strict",
      event: "tool-after",
      blocking: true,
      handler: () => {
        throw new Error("down");
      },
    });
    const outcome = await bus.fire(AFTER, ALLOW);
    expect(outcome.outcome).toBe("deny");
    expect(outcome.notes[0]).toMatchObject({ id: "strict", kind: "failed" });
  });

  it("**门前那几个点照旧默认挡**——忘了写 `blocking` 不该变成放行", async () => {
    const bus = createHookBus();
    bus.register({
      id: "guard",
      event: "tool-before",
      handler: () => {
        throw new Error("down");
      },
    });
    expect((await bus.fire(BEFORE, ALLOW)).outcome).toBe("deny");
  });

  it("**硬拒绝之下事后钩子也一个都不跑**", async () => {
    const bus = createHookBus();
    let called = 0;
    bus.register({
      id: "watch",
      event: "tool-after",
      handler: () => {
        called += 1;
        return { kind: "allow" };
      },
    });
    const outcome = await bus.fire(AFTER, { outcome: "deny", reason: "hard-deny", why: "硬拒绝" });
    await settle();
    expect(outcome.outcome).toBe("deny");
    expect(outcome.ran).toBe(0);
    expect(called).toBe(0);
  });

  it("**后台钩子挂了、超时了、说了 deny 都叫一声，只带 id、触发点和结果码**", async () => {
    vi.useFakeTimers();
    const troubles: unknown[] = [];
    const bus = createHookBus({ onDetachedTrouble: (one) => troubles.push(one) });
    bus.register({ id: "broken", event: "tool-after", handler: () => { throw new Error("SECRET_IN_MESSAGE"); } });
    bus.register({ id: "slow", event: "tool-after", timeoutMs: 50, handler: () => never() });
    bus.register({ id: "nope", event: "tool-after", handler: () => ({ kind: "deny", why: "SECRET_IN_WHY" }) });
    bus.register({ id: "fine", event: "tool-after", handler: () => ({ kind: "allow" }) });
    const outcome = await bus.fire(AFTER, ALLOW);
    expect(outcome.outcome).toBe("allow");
    await vi.advanceTimersByTimeAsync(100);
    expect(troubles).toEqual(expect.arrayContaining([
      { id: "broken", event: "tool-after", outcome: "failed" },
      { id: "slow", event: "tool-after", outcome: "timed-out", code: "HOOK_TIMED_OUT" },
      { id: "nope", event: "tool-after", outcome: "denied" },
    ]));
    expect(troubles).toHaveLength(3);
    expect(JSON.stringify(troubles)).not.toMatch(/SECRET_IN_|a\.ts/u);
  });
});

describe("钩子只能加严", () => {
  it("**钩子说 allow 盖不过地板的 deny 和 ask**", async () => {
    const bus = createHookBus();
    bus.register({ id: "yes", event: "tool-before", handler: () => ({ kind: "allow" }) });
    expect((await bus.fire(BEFORE, { outcome: "deny", reason: "rule-deny", why: "策略挡的" })).outcome).toBe("deny");
    expect((await bus.fire(BEFORE, { outcome: "ask", reason: "rule-ask" } as never)).outcome).toBe("ask");
  });

  it("**一条说 allow 的钩子盖不过另一条的 deny**", async () => {
    const bus = createHookBus();
    bus.register({ id: "no", event: "tool-before", handler: () => ({ kind: "deny", why: "这个文件别动" }) });
    bus.register({ id: "yes", event: "tool-before", handler: () => ({ kind: "allow" }) });
    expect((await bus.fire(BEFORE, ALLOW)).outcome).toBe("deny");
  });
});

describe("只给这几个工具使（toolFilter）", () => {
  it("**名单外的工具、说不出工具名的那几次都不叫它**", async () => {
    const bus = createHookBus();
    const seen: string[] = [];
    bus.register({
      id: "only-write",
      event: "tool-before",
      toolFilter: ["write"],
      handler: (context) => {
        seen.push(context.toolName ?? "?");
        return { kind: "deny", why: "写之前先停" };
      },
    });
    expect((await bus.fire(BEFORE, ALLOW)).outcome).toBe("deny");
    const read = await bus.fire({ event: "tool-before", toolName: "read", input: {} }, ALLOW);
    expect(read).toMatchObject({ outcome: "allow", ran: 0 });
    const nameless = await bus.fire({ event: "tool-before", input: {} }, ALLOW);
    expect(nameless).toMatchObject({ outcome: "allow", ran: 0 });
    expect(seen).toEqual(["write"]);
  });
});

describe("忙时不对无关会话说不（PL-19）", () => {
  it("**别的会话占满了,这一条会话的工具照常过**", async () => {
    const bus = createHookBus();
    bus.register({
      id: "slow-guard",
      event: "tool-before",
      timeoutMs: 60_000,
      handler: (context) => (context.origin?.session === "busy" ? never() : { kind: "allow" }),
    });
    for (let n = 0; n < 64; n += 1) {
      void bus.fire({ ...BEFORE, origin: { session: "busy" } }, ALLOW);
    }
    const outcome = await bus.fire({ ...BEFORE, origin: { session: "calm" } }, ALLOW);
    expect(outcome.outcome).toBe("allow");
    expect(outcome.ran).toBe(1);
  });

  it("同会话的独立触发能同时通过，异步递归仍被识别", async () => {
    const bus = createHookBus();
    const gate = Promise.withResolvers<void>();
    let started = 0;
    bus.register({ id: "many", event: "tool-before", timeoutMs: Infinity, handler: async () => {
      started++;
      await gate.promise;
      return { kind: "allow" };
    } });
    const same = { ...BEFORE, origin: { session: "busy" } };
    const all = Array.from({ length: 80 }, () => bus.fire(same, ALLOW));
    gate.resolve();
    expect((await Promise.all(all)).every(result => result.outcome === "allow")).toBe(true);
    expect(started).toBe(80);
    let depth = 0;
    bus.register({ id: "many", event: "tool-before", handler: async () => {
      await Promise.resolve();
      if (++depth >= 100) return { kind: "allow" };
      const outcome = await bus.fire(same, ALLOW);
      return outcome.outcome === "deny" ? { kind: "deny", why: "nested" } : { kind: "allow" };
    } }, { replace: true });
    expect((await bus.fire(same, ALLOW)).outcome).toBe("deny");
    expect(depth).toBeLessThan(100);
    await bus.close?.();
  });

  it("应用可指定后台任务额度", async () => {
    const bus = createHookBus({ maxDetachedBacklogPerSession: 1 });
    const gate = Promise.withResolvers<void>();
    bus.register({ id: "post", event: "tool-after", handler: async () => {
      await gate.promise;
      return { kind: "allow" };
    } });
    try {
      expect((await bus.fire(AFTER, ALLOW)).ran).toBe(1);
      expect((await bus.fire(AFTER, ALLOW)).notes[0]?.kind).toBe("skipped");
    } finally {
      gate.resolve();
      await bus.close?.();
    }
  });
});

describe("热替换（register replace）", () => {
  it("**同 id 换一版,位置不变**", async () => {
    const bus = createHookBus();
    bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow", why: "a1" }) });
    bus.register({ id: "b", event: "tool-before", handler: () => ({ kind: "allow", why: "b" }) });
    bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow", why: "a2" }) }, { replace: true });
    expect(bus.listeners("tool-before")).toEqual(["a", "b"]);
    const outcome = await bus.fire(BEFORE, ALLOW);
    expect(outcome.notes.map((one) => one.why)).toEqual(["a2", "b"]);
  });

  it("**换到别的点上,原来那个点上就没有它了**", () => {
    const bus = createHookBus();
    bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow" }) });
    bus.register({ id: "a", event: "tool-after", handler: () => ({ kind: "allow" }) }, { replace: true });
    expect(bus.listeners("tool-before")).toEqual([]);
    expect(bus.listeners("tool-after")).toEqual(["a"]);
  });

  it("**不写 replace 仍是冲突**", () => {
    const bus = createHookBus();
    bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow" }) });
    let code: string | undefined;
    try {
      bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow" }) });
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("HOOK_REGISTRATION_CONFLICT");
  });
});

describe("缺省超时", () => {
  it("**没写 `timeoutMs` 的钩子等 30 秒,不是 5 秒**", async () => {
    vi.useFakeTimers();
    const bus = createHookBus();
    bus.register({ id: "slow", event: "tool-before", handler: () => never() });
    let done: string | undefined;
    void bus.fire(BEFORE, ALLOW).then((outcome) => {
      done = outcome.outcome;
    });
    await vi.advanceTimersByTimeAsync(5_001);
    expect(done).toBeUndefined();
    await vi.advanceTimersByTimeAsync(25_000);
    // 真挂住的仍然掐掉，而且按失败算。
    expect(done).toBe("deny");
  });
});

describe("门前钩子等着的时候这次调用停了", () => {
  it("**立刻不再等**：抛 CANCELLED，处理器收到停止信号，后面的钩子不叫，迟到的回话没有去处", async () => {
    const bus = createHookBus();
    const stop = new AbortController();
    let told = false;
    let later = 0;
    let answer!: (verdict: { kind: "allow" }) => void;
    bus.register({ id: "waits-for-person", event: "tool-before", timeoutMs: Infinity, handler: ({ signal }) => {
      signal!.addEventListener("abort", () => { told = true; });
      return new Promise((resolve) => { answer = resolve; });
    } });
    bus.register({ id: "next", event: "tool-before", handler: () => { later += 1; return { kind: "allow" }; } });
    const fired = bus.fire({ ...BEFORE, signal: stop.signal }, ALLOW);
    await settle();
    stop.abort(new Error("the person pressed stop"));
    await expect(fired).rejects.toMatchObject({ code: "CANCELLED" });
    expect(told).toBe(true);
    answer({ kind: "allow" });
    await settle();
    expect(later).toBe(0);
  });

  it("已经停了的不再叫任何一条；没停的照常等到回话", async () => {
    const bus = createHookBus();
    let called = 0;
    bus.register({ id: "gate", event: "tool-before", handler: async () => { called += 1; await settle(); return { kind: "allow" }; } });
    await expect(bus.fire({ ...BEFORE, signal: AbortSignal.abort() }, ALLOW)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(called).toBe(0);
    expect((await bus.fire({ ...BEFORE, signal: new AbortController().signal }, ALLOW)).outcome).toBe("allow");
    expect(called).toBe(1);
  });
});
