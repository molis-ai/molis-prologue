import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import {
  createLocalQueue,
  type StoredTask,
  type TaskRowStore,
  type QueueDeps,
  type RunQueue as LocalQueue,
} from "../src/orchestration/core/index.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type PrologueError,
  type QueuedTask,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { armBoundedTimeout } from "../src/kernel/core/index.js";

/** 一次 `setTimeout` 能等的最长时长（2^31 - 1 ms）。 */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SESSION = { kind: "session" as const, id: "s-1", revision: 1 };
const WORK = { kind: "nightly-check", payload: { scope: "orders" } };

/** 一本落在内存里的账，**但按行存**——重启读回来走的是同一条路。 */
function rows(): TaskRowStore & { readonly seen: Map<string, StoredTask> } {
  const seen = new Map<string, StoredTask>();
  return {
    seen,
    async put({ id, value, beforeCommit, signal }) {
      const current = await beforeCommit?.(); current?.(); signal?.throwIfAborted();
      seen.set(id, value);
    },
    async get(_scope, id) { const value = seen.get(id); return value ? { value, shape: 1 } : undefined; },
    async list() {
      return [...seen.values()].map((value) => ({ value }));
    },
  };
}

interface Bench {
  queue: LocalQueue;
  ran: QueuedTask[];
  armed: { delayMs: number; fire: () => void }[];
  clock: { wallTimeMs: number };
}

function bench(over: Partial<{
  detached: boolean;
  now: QueueDeps["now"];
  runner: QueueDeps["runner"];
  store: TaskRowStore;
}> = {}): Bench {
  const ran: QueuedTask[] = [];
  const armed: { delayMs: number; fire: () => void }[] = [];
  const clock = { wallTimeMs: 1_700_000_000_000 };
  let ids = 0;
  const deps: QueueDeps = {
    newId: () => `q-${(ids += 1)}`,
    now: over.now ?? (async () => clock.wallTimeMs),
    detached: () => over.detached ?? false,
    runner:
      over.runner ??
      (async (task) => {
        ran.push(task);
      }),
    arm: (delayMs, fire) => {
      armed.push({ delayMs, fire });
      return () => undefined;
    },
    ...(over.store === undefined ? {} : { store: over.store }),
  };
  return { queue: createLocalQueue(deps), ran, armed, clock };
}

const NOW = 1_700_000_000_000;
/** 远到真定时器不会在用例跑完之前醒。 */
const FAR = NOW + 3_600_000;
const ask = (over: Partial<{ key: string; dueAtMs: number; maxAttempts: number }> = {}) => ({
  key: over.key ?? "nightly",
  sessionRef: SESSION,
  work: WORK,
  dueAtMs: over.dueAtMs ?? NOW + 1_000,
  ...(over.maxAttempts === undefined ? {} : { maxAttempts: over.maxAttempts }),
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 一次「结果未知」的失败。 */
const uncertain = (): Error & { code: string } => {
  const error = new Error("the run may or may not have landed") as Error & { code: string };
  error.code = "EFFECT_RECONCILE_REQUIRED";
  return error;
};

describe("入队：精确要跑什么、何时、幂等键", () => {
  it("**排上了就在,带着要跑什么和什么时候**", async () => {
    const { queue } = bench();
    const one = await queue.enqueue(ask());
    expect(one.state).toBe("queued");
    expect(one.work).toEqual(WORK);
    expect(one.dueAtMs).toBe(NOW + 1_000);
    expect(one.runs).toBe(0);
  });

  it("**同一个幂等键排两次是同一条**", async () => {
    const { queue } = bench();
    const one = await queue.enqueue(ask());
    const again = await queue.enqueue(ask({ dueAtMs: NOW + 9_999 }));
    expect(again.ref.id).toBe(one.ref.id);
    expect(queue.list()).toHaveLength(1);
    // 后来那次连时间都不改：**同一条就是同一条**。
    expect(again.dueAtMs).toBe(NOW + 1_000);
  });

  it("**不同的键是不同的条**", async () => {
    const { queue } = bench();
    await queue.enqueue(ask({ key: "a" }));
    await queue.enqueue(ask({ key: "b" }));
    expect(queue.list()).toHaveLength(2);
  });

  it("**没说要跑什么就排不上**", async () => {
    const { queue } = bench();
    const error = await failure(() =>
      queue.enqueue({ key: "x", sessionRef: SESSION, work: { kind: "", payload: {} }, dueAtMs: NOW }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("等到点：没到点不跑", () => {
  it("**没到点,执行次数为零**", async () => {
    const { queue, ran } = bench();
    await queue.enqueue(ask());
    expect((await queue.tick(NOW + 999)).runs).toBe(0);
    expect(ran).toHaveLength(0);
  });

  it("**到点就开一次,回执上记着**", async () => {
    const { queue, ran } = bench();
    const one = await queue.enqueue(ask());
    const receipt = await queue.tick(NOW + 1_000);
    expect(receipt).toEqual({ runs: 1, done: 1 });
    expect(ran.map((task) => task.key)).toEqual(["nightly"]);
    expect(queue.get(one.ref)?.state).toBe("done");
    expect(queue.get(one.ref)?.runs).toBe(1);
  });

  it("**跑完就不再跑**——一条任务只跑一次", async () => {
    const { queue, ran } = bench();
    await queue.enqueue(ask());
    await queue.tick(NOW + 1_000);
    await queue.tick(NOW + 5_000);
    expect(ran).toHaveLength(1);
  });

  it("**执行器拿到的是原样的那份载荷**", async () => {
    const { queue, ran } = bench();
    await queue.enqueue(ask());
    await queue.tick(NOW + 1_000);
    expect(ran[0]?.work).toEqual(WORK);
    expect(ran[0]?.sessionRef).toEqual(SESSION);
  });
});

describe("有限次失败重试：只在明确失败时", () => {
  it("**明确失败就再来,但有上限**", async () => {
    let tries = 0;
    const { queue } = bench({
      runner: async () => {
        tries += 1;
        return { outcome: "retry" };
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 3 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.state).toBe("queued");
    await queue.tick(NOW + 2_000);
    expect(queue.get(one.ref)?.state).toBe("queued");
    await queue.tick(NOW + 6_000);
    // 第三次之后不再排。**有限次**，不是一直重试到天荒地老。
    expect(queue.get(one.ref)?.state).toBe("failed");
    await queue.tick(NOW + 100_000);
    expect(tries).toBe(3);
  });

  it("**失败后指数退避**：1s → 4s → 16s，不在同一刻立刻重试", async () => {
    let tries = 0;
    const { queue, armed } = bench({
      runner: async () => {
        tries += 1;
        return { outcome: "retry" };
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 4 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 2_000);
    expect(armed[armed.length - 1]?.delayMs).toBe(1_000);
    // 没到退避点，这一轮不开。
    await queue.tick(NOW + 1_999);
    expect(tries).toBe(1);
    await queue.tick(NOW + 2_000);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 6_000);
    expect(armed[armed.length - 1]?.delayMs).toBe(4_000);
    await queue.tick(NOW + 6_000);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 22_000);
    expect(armed[armed.length - 1]?.delayMs).toBe(16_000);
    expect(tries).toBe(3);
  });

  it("**退避可由装配方换**，封顶不越界", async () => {
    const ran: QueuedTask[] = [];
    const armed: { delayMs: number }[] = [];
    const queue = createLocalQueue({
      newId: () => "q-1",
      now: async () => NOW,
      detached: () => false,
      runner: async (task) => { ran.push(task); return { outcome: "retry" }; },
      arm: (delayMs) => { armed.push({ delayMs }); return () => undefined; },
      retry: { firstDelayMs: 10, factor: 10, maxDelayMs: 500 },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 5 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 1_010);
    await queue.tick(NOW + 1_010);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 1_110);
    await queue.tick(NOW + 1_110);
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 1_610);
  });

  it("**失败那条的退避定时器立刻挂上**，不等同一轮里慢的那几条", async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    const { queue, armed } = bench({
      runner: async (task) => {
        if (task.key === "slow") await slow;
        else return { outcome: "retry" };
      },
    });
    await queue.enqueue(ask({ key: "slow", dueAtMs: NOW + 1_000 }));
    const failing = await queue.enqueue(ask({ key: "failing", dueAtMs: NOW + 1_000 }));
    const ticking = queue.tick(NOW + 1_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queue.get(failing.ref)?.state).toBe("queued");
    expect(armed[armed.length - 1]?.delayMs).toBe(1_000);
    release();
    await ticking;
  });

  it("**退避参数不成数就回默认**，读钟失败也不卡在 running", async () => {
    let clockBroken = false;
    const queue = createLocalQueue({
      newId: () => "q-1",
      now: async () => {
        if (clockBroken) throw new Error("clock unavailable");
        return NOW;
      },
      detached: () => false,
      runner: async () => { clockBroken = true; return { outcome: "retry" }; },
      arm: () => () => undefined,
      retry: { firstDelayMs: Number.NaN, factor: -2, maxDelayMs: Number.POSITIVE_INFINITY },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 3 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.state).toBe("queued");
    expect(queue.get(one.ref)?.dueAtMs).toBe(NOW + 2_000);
  });

  it("**等外部条件的那条不堵队头**：后面到点的照样跑完，定时器照样重挂", async () => {
    let release!: () => void;
    const external = new Promise<void>((resolve) => { release = resolve; });
    const done: string[] = [];
    const { queue, armed } = bench({
      runner: async (task) => {
        if (task.key === "waits-on-backend") await external;
        done.push(task.key);
      },
    });
    await queue.enqueue(ask({ key: "waits-on-backend", dueAtMs: NOW + 1_000 }));
    await queue.enqueue(ask({ key: "quick", dueAtMs: NOW + 1_000 }));
    await queue.enqueue(ask({ key: "later", dueAtMs: NOW + 3_000 }));
    const first = queue.tick(NOW + 1_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // 慢的那条还挂着，同一轮的另一条已经跑完，下一条的定时器也已经挂上。
    expect(done).toEqual(["quick"]);
    expect(armed[armed.length - 1]?.delayMs).toBe(2_000);
    // 下一轮到点不用等慢的那条。
    await queue.tick(NOW + 3_000);
    expect(done).toEqual(["quick", "later"]);
    release();
    expect(await first).toEqual({ runs: 2, done: 2 });
    expect(done).toEqual(["quick", "later", "waits-on-backend"]);
  });

  it("**上一次为什么没成说得出来**", async () => {
    const { queue } = bench({
      runner: async () => {
        throw new Error("the backend was down");
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 1 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.lastFailure).toBe("QUEUE_RUNNER_FAILED");
    expect(JSON.stringify(queue.get(one.ref))).not.toContain("backend was down");
  });

  it("**结果未知的那一笔永远不自动再派**", async () => {
    let tries = 0;
    const { queue } = bench({
      runner: async () => {
        tries += 1;
        throw uncertain();
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 5 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.state).toBe("reconcile-required");
    for (const when of [2_000, 3_000, 100_000]) {
      await queue.tick(NOW + when);
    }
    // **一次。** 重试一次可能就是做了第二遍。
    expect(tries).toBe(1);
  });

  it("**未知不是失败**——它得一直看得见", async () => {
    const { queue } = bench({
      runner: async () => {
        throw uncertain();
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 1 }));
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)?.state).not.toBe("failed");
    expect(queue.get(one.ref)?.state).toBe("reconcile-required");
  });

  it("**一条炸了不饿死后面那条**", async () => {
    const done: string[] = [];
    const { queue } = bench({
      runner: async (task) => {
        if (task.key === "bad") {
          throw new Error("boom");
        }
        done.push(task.key);
      },
    });
    await queue.enqueue(ask({ key: "bad" }));
    await queue.enqueue(ask({ key: "good" }));
    await queue.tick(NOW + 1_000);
    expect(done).toEqual(["good"]);
  });
});

describe("取消：没触发则执行次数为零", () => {
  it("**取消掉排着的,一次都没跑过**", async () => {
    const { queue, ran } = bench();
    const one = await queue.enqueue(ask());
    const cancelled = await queue.cancel(one.ref);
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.runs).toBe(0);
    await queue.tick(NOW + 10_000);
    expect(ran).toHaveLength(0);
    expect(queue.get(one.ref)?.runs).toBe(0);
  });

  it("**正在跑的取消真的叫停那一次执行**：信号触发，停下后记 cancelled，不再重试", async () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    let tries = 0;
    const { queue } = bench({
      runner: (_task, signal) => {
        tries += 1;
        started();
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
        });
      },
    });
    const one = await queue.enqueue(ask({ maxAttempts: 5 }));
    const ticking = queue.tick(NOW + 1_000);
    await running;
    // 叫停的那一刻它还在跑：这一行不先改成取消，一次可能已经改了外面的执行不被写成「没发生」。
    expect((await queue.cancel(one.ref)).state).toBe("running");
    await ticking;
    expect(queue.get(one.ref)).toMatchObject({ state: "cancelled", runs: 1 });
    for (const when of [10_000, 100_000, 10_000_000]) await queue.tick(NOW + when);
    expect(tries).toBe(1);
    // 重复取消无副作用。
    expect((await queue.cancel(one.ref)).state).toBe("cancelled");
  });

  it("**叫停时它已经派出、结果说不准**：照旧进对账，不算取消", async () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    const { queue } = bench({
      runner: (_task, signal) => {
        started();
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(uncertain()), { once: true });
        });
      },
    });
    const one = await queue.enqueue(ask());
    const ticking = queue.tick(NOW + 1_000);
    await running;
    await queue.cancel(one.ref);
    await ticking;
    expect(queue.get(one.ref)?.state).toBe("reconcile-required");
  });

  it("**叫停了它照样跑完**：记 done，跑过的那一次不抹掉", async () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    let finish!: () => void;
    const { queue } = bench({
      runner: () => {
        started();
        return new Promise<void>((resolve) => { finish = resolve; });
      },
    });
    const one = await queue.enqueue(ask());
    const ticking = queue.tick(NOW + 1_000);
    await running;
    await queue.cancel(one.ref);
    finish();
    await ticking;
    expect(queue.get(one.ref)).toMatchObject({ state: "done", runs: 1 });
  });

  it("**跑完之后取消也不把那一次抹掉**", async () => {
    const { queue } = bench();
    const one = await queue.enqueue(ask());
    await queue.tick(NOW + 1_000);
    const after = await queue.cancel(one.ref);
    // 已经跑过了：状态不变成 `cancelled`，跑过的次数也还在。
    expect(after.state).toBe("done");
    expect(after.runs).toBe(1);
  });

  it("**取消一条不动另一条**", async () => {
    const { queue, ran } = bench();
    const one = await queue.enqueue(ask({ key: "a" }));
    await queue.enqueue(ask({ key: "b" }));
    await queue.cancel(one.ref);
    await queue.tick(NOW + 1_000);
    expect(ran.map((task) => task.key)).toEqual(["b"]);
  });
});

describe("对账出口：人裁定再排一次或作罢，从不自动再派", () => {
  const stuck = async (over: Partial<{ runner: (task: QueuedTask, signal: AbortSignal) => Promise<void> }> = {}) => {
    let tries = 0;
    const b = bench({
      runner: async (task, signal) => {
        tries += 1;
        if (tries === 1) throw uncertain();
        await over.runner?.(task, signal);
      },
    });
    const one = await b.queue.enqueue(ask({ maxAttempts: 1 }));
    await b.queue.tick(NOW + 1_000);
    expect(b.queue.get(one.ref)?.state).toBe("reconcile-required");
    return { ...b, one, tries: () => tries };
  };

  it.each([NaN, Infinity, -Infinity])("人工重排时钟 %s 不能污染已有闹钟，待对账仍可恢复", async bad => {
    const { queue, one, armed, clock, tries } = await stuck();
    const other = await queue.enqueue(ask({ key: "other", dueAtMs: NOW + 500 }));
    clock.wallTimeMs = bad;
    await expect(queue.resolveReconcile(one.ref, "retry")).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(queue.get(one.ref)?.state).toBe("reconcile-required");
    expect(armed.at(-1)?.delayMs).toBe(500);
    await expect(queue.tick(bad)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(tries()).toBe(1);
    clock.wallTimeMs = NOW + 500;
    await queue.tick(clock.wallTimeMs);
    expect(queue.get(other.ref)?.state).toBe("done");
    expect(await queue.resolveReconcile(one.ref, "retry")).toMatchObject({ state: "queued", dueAtMs: NOW + 500 });
  });

  it("首次发布与恢复拒绝非有限时钟，不挂无限或立即唤醒的闹钟", async () => {
    const disk = rows();
    const first = bench({ store: disk, now: async () => -Infinity });
    await expect(first.queue.enqueue(ask())).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(first.armed).toHaveLength(0);
    const again = bench({ store: disk, now: async () => NaN });
    await expect(again.queue.hydrate()).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(again.armed).toHaveLength(0);
    const recovered = bench({ store: disk });
    await recovered.queue.hydrate();
    expect(recovered.armed.at(-1)?.delayMs).toBe(1_000);
  });

  it("**retry：人选了才再排一次**，立刻到点、照常过执行器", async () => {
    const { queue, one, tries, armed, clock } = await stuck();
    clock.wallTimeMs = NOW + 5_000;
    const again = await queue.resolveReconcile(one.ref, "retry");
    expect(again).toMatchObject({ state: "queued", dueAtMs: NOW + 5_000 });
    expect(armed.at(-1)?.delayMs).toBe(0);
    await queue.tick(NOW + 5_000);
    expect([queue.get(one.ref)?.state, tries()]).toEqual(["done", 2]);
  });

  it("**cancel：作罢，之后一次都不再跑**；再作罢一次原样回", async () => {
    const { queue, one, tries } = await stuck();
    expect((await queue.resolveReconcile(one.ref, "cancel")).state).toBe("cancelled");
    await queue.tick(NOW + 10_000_000);
    expect(tries()).toBe(1);
    expect((await queue.resolveReconcile(one.ref, "cancel")).state).toBe("cancelled");
  });

  it("**只收待对账的那一条**：别的状态说清楚它现在是什么，不动它", async () => {
    const { queue, ran } = bench();
    const one = await queue.enqueue(ask());
    const refused = await failure(() => queue.resolveReconcile(one.ref, "cancel"));
    expect([refused.code, refused.message]).toEqual(["RUNTIME_OPTIONS_INVALID", expect.stringContaining("queued")]);
    // No attempt has even run. This cannot be a replay of a genuine reconciliation.
    await expect(queue.resolveReconcile(one.ref, "retry")).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(queue.get(one.ref)).toMatchObject({ state: "queued", runs: 0, attempts: 0, dueAtMs: one.dueAtMs });
    await queue.tick(NOW + 1_000);
    expect((await failure(() => queue.resolveReconcile(one.ref, "retry"))).code).toBe("RUNTIME_OPTIONS_INVALID");
    expect((await failure(() => queue.resolveReconcile(one.ref, "cancel"))).code).toBe("RUNTIME_OPTIONS_INVALID");
    expect([queue.get(one.ref)?.state, ran]).toEqual(["done", [expect.objectContaining({ key: "nightly" })]]);
  });

  it("**重启读回来的待对账那一条也有出口**，裁定落盘", async () => {
    const disk = rows();
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    const first = bench({ store: disk, runner: () => { started(); return new Promise(() => undefined); } });
    const one = await first.queue.enqueue(ask());
    void first.queue.tick(NOW + 1_000);
    await running;
    const second = bench({ store: disk });
    await second.queue.hydrate();
    expect(second.queue.find("nightly")?.state).toBe("reconcile-required");
    await second.queue.resolveReconcile(one.ref, "retry");
    expect(disk.seen.get(one.ref.id)?.state).toBe("queued");
    await second.queue.tick(NOW + 10_000_000);
    expect(second.ran).toHaveLength(1);
    expect(disk.seen.get(one.ref.id)?.state).toBe("done");
  });
});

describe("并发与竞态：叫停、裁定、落盘失败都不被吞", () => {
  /** A queue whose next clock read can be held, to land other calls while that one is waiting on it. */
  const gated = (runner: QueueDeps["runner"], store?: TaskRowStore) => {
    let ids = 0, hold: Promise<void> | undefined, entered: (() => void) | undefined;
    const queue = createLocalQueue({
      newId: () => `g-${String((ids += 1))}`, detached: () => false, runner, arm: () => () => undefined,
      now: async () => { const held = hold; if (held !== undefined) { hold = undefined; entered?.(); await held; } return NOW; },
      ...(store === undefined ? {} : { store }),
    });
    const gate = () => {
      let release!: () => void;
      const reached = new Promise<void>((resolve) => { entered = resolve; });
      hold = new Promise<void>((resolve) => { release = resolve; });
      return { reached, release };
    };
    return { queue, gate };
  };

  it("**明确失败、正在读钟排退避时叫停**：记 cancelled，不再跑", async () => {
    let tries = 0;
    const { queue, gate } = gated(async () => { tries += 1; return { outcome: "retry" }; });
    const one = await queue.enqueue(ask({ maxAttempts: 5 }));
    // The next clock read is the one the failure makes to place its retry: hold it there.
    const held = gate();
    const ticking = queue.tick(NOW + 1_000);
    await held.reached;
    expect((await queue.cancel(one.ref)).state).toBe("running");
    held.release();
    await ticking;
    expect(queue.get(one.ref)?.state).toBe("cancelled");
    await queue.tick(NOW + 10_000_000);
    expect(tries).toBe(1);
  });

  const stuckGated = async () => {
    let tries = 0;
    const b = gated(async () => { tries += 1; if (tries === 1) throw uncertain(); });
    const one = await b.queue.enqueue(ask({ maxAttempts: 1 }));
    await b.queue.tick(NOW + 1_000);
    expect(b.queue.get(one.ref)?.state).toBe("reconcile-required");
    return { ...b, one, tries: () => tries };
  };

  it("**同时作罢与再排：先到的那个算数**，后到的说清楚现在是什么，不覆盖", async () => {
    const { queue, one, tries } = await stuckGated();
    const [cancelled, retried] = await Promise.allSettled([queue.resolveReconcile(one.ref, "cancel"), queue.resolveReconcile(one.ref, "retry")]);
    expect(cancelled).toMatchObject({ status: "fulfilled", value: { state: "cancelled" } });
    expect(retried).toMatchObject({ status: "rejected", reason: { code: "RUNTIME_OPTIONS_INVALID" } });
    await queue.tick(NOW + 10_000_000);
    expect([queue.get(one.ref)?.state, tries()]).toEqual(["cancelled", 1]);
  });

  it("**两次再排是一次**；被 tick 取走之后再作罢不覆盖它，次数从头算", async () => {
    const { queue, one, tries } = await stuckGated();
    const both = await Promise.all([queue.resolveReconcile(one.ref, "retry"), queue.resolveReconcile(one.ref, "retry")]);
    expect(both.map((task) => task.state)).toEqual(["queued", "queued"]);
    expect(queue.get(one.ref)).toMatchObject({ attempts: 0, lastFailure: undefined, maxAttempts: 1 });
    await queue.tick(NOW + 1_000);
    expect([queue.get(one.ref)?.state, tries()]).toEqual(["done", 2]);
    await expect(queue.resolveReconcile(one.ref, "cancel")).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(queue.get(one.ref)?.state).toBe("done");
  });

  it("**裁定写不下去**：仍是待对账，裁定照实失败；**开跑写不下去**：不卡在 running，执行器零次，叫停有效", async () => {
    const disk = rows();
    let failPuts = false;
    const flaky: TaskRowStore = { ...disk, put: async (row) => { if (failPuts) throw new Error("disk full"); await disk.put(row); } };
    let tries = 0;
    const { queue } = gated(async () => { tries += 1; if (tries === 1) throw uncertain(); }, flaky);
    const one = await queue.enqueue(ask({ maxAttempts: 2 }));
    await queue.tick(NOW + 1_000);
    failPuts = true;
    await expect(queue.resolveReconcile(one.ref, "retry")).rejects.toThrow("disk full");
    expect(queue.get(one.ref)?.state).toBe("reconcile-required");
    failPuts = false;
    await queue.resolveReconcile(one.ref, "retry");
    failPuts = true;
    await queue.tick(NOW + 1_000).catch(() => undefined);
    expect(queue.get(one.ref)).toMatchObject({ state: "queued", runs: 1, attempts: 1, lastFailure: "QUEUE_START_NOT_SAVED" });
    expect(tries).toBe(1);
    failPuts = false;
    expect((await queue.cancel(one.ref)).state).toBe("cancelled");
  });

  it("**陈旧的再排不跨过一整跑**：等钟的那段时间里它又跑过一次、又进了对账，这个再排原样回", async () => {
    let tries = 0;
    const { queue, gate } = gated(async () => { tries += 1; throw uncertain(); });
    const one = await queue.enqueue(ask({ maxAttempts: 1 }));
    await queue.tick(NOW + 1_000);
    const held = gate();
    const stale = queue.resolveReconcile(one.ref, "retry");
    await held.reached;
    await queue.resolveReconcile(one.ref, "retry");
    await queue.tick(NOW + 1_000);
    expect(queue.get(one.ref)).toMatchObject({ state: "reconcile-required", runs: 2 });
    held.release();
    expect((await stale).state).toBe("reconcile-required");
    await queue.tick(NOW + 10_000_000);
    expect([queue.get(one.ref)?.state, tries]).toEqual(["reconcile-required", 2]);
  });

  /** A row store whose writes can be made to fail, or held until the test lets them go. */
  const flakyRows = () => {
    const disk = rows();
    let mode: "ok" | "fail" | "hold" = "ok", reached: (() => void) | undefined, letGo: ((error: Error) => void) | undefined;
    const store: TaskRowStore = {
      ...disk,
      put: async (row) => {
        if (mode === "fail") throw new Error("disk full");
        if (mode === "hold") {
          mode = "ok";
          reached?.();
          await new Promise<never>((_, reject) => { letGo = reject; });
        }
        await disk.put(row);
      },
    };
    const holdNext = () => {
      mode = "hold";
      return new Promise<void>((resolve) => { reached = resolve; });
    };
    return { disk, store, holdNext, fail: (on: boolean) => { mode = on ? "fail" : "ok"; }, reject: (error: Error) => letGo?.(error) };
  };

  it("**取消写不下去**：照实失败、仍排着（盘上也是）；写下去了才算取消，重启读回来也不跑", async () => {
    const io = flakyRows();
    const first = bench({ store: io.store });
    const one = await first.queue.enqueue(ask());
    io.fail(true);
    await expect(first.queue.cancel(one.ref)).rejects.toThrow("disk full");
    expect([first.queue.get(one.ref)?.state, io.disk.seen.get(one.ref.id)?.state]).toEqual(["queued", "queued"]);
    io.fail(false);
    expect((await first.queue.cancel(one.ref)).state).toBe("cancelled");
    const second = bench({ store: io.store });
    await second.queue.hydrate();
    await second.queue.tick(NOW + 10_000);
    expect([second.queue.find("nightly")?.state, first.ran.length + second.ran.length]).toEqual(["cancelled", 0]);
  });

  it("**开跑写不下去时被叫停**：取消先落盘、次数全退回，重启读回来不跑；连取消也写不下去就照实回到排着", async () => {
    const io = flakyRows();
    const first = bench({ store: io.store });
    const one = await first.queue.enqueue(ask({ maxAttempts: 3 }));
    let reached = io.holdNext();
    let ticking = first.queue.tick(NOW + 1_000);
    await reached;
    expect((await first.queue.cancel(one.ref)).state).toBe("running");
    io.reject(new Error("disk full"));
    await ticking;
    expect(first.queue.get(one.ref)).toMatchObject({ state: "cancelled", attempts: 0, runs: 0 });
    expect(io.disk.seen.get(one.ref.id)?.state).toBe("cancelled");
    const second = bench({ store: io.store });
    await second.queue.hydrate();
    await second.queue.tick(NOW + 10_000);
    expect([second.queue.find("nightly")?.state, first.ran.length + second.ran.length]).toEqual(["cancelled", 0]);

    const other = await first.queue.enqueue(ask({ key: "other", maxAttempts: 3 }));
    reached = io.holdNext();
    ticking = first.queue.tick(NOW + 1_000);
    await reached;
    await first.queue.cancel(other.ref);
    io.fail(true);
    io.reject(new Error("disk full"));
    await expect(ticking).rejects.toThrow("disk full");
    io.fail(false);
    expect(first.queue.get(other.ref)).toMatchObject({ state: "queued", attempts: 0, runs: 0 });
    expect(io.disk.seen.get(other.ref.id)?.state).toBe("queued");
    expect((await first.queue.cancel(other.ref)).state).toBe("cancelled");
    expect(first.ran).toHaveLength(0);
  });
});

describe("没有接着的进程，就不许说关窗口仍在跑", () => {
  it("**跟着窗口走的 Host：说不能,而且说得出为什么**", () => {
    const { queue } = bench({ detached: false });
    const claim = queue.claim();
    expect(claim.survivesWindowClose).toBe(false);
    expect(claim.why).toContain("headless");
  });

  it("**无界面那台：说能**", () => {
    expect(bench({ detached: true }).queue.claim().survivesWindowClose).toBe(true);
  });
});

describe("重启恢复队列", () => {
  it("**排着的读得回来,还能接着跑**", async () => {
    const disk = rows();
    const first = bench({ store: disk });
    await first.queue.enqueue(ask());

    // 换一个进程：同一本盘，新的一份内存。
    const second = bench({ store: disk });
    await second.queue.hydrate();
    const back = second.queue.find("nightly");
    expect(back?.state).toBe("queued");
    expect(back?.work).toEqual(WORK);
    expect(back?.dueAtMs).toBe(NOW + 1_000);

    await second.queue.tick(NOW + 1_000);
    expect(second.ran).toHaveLength(1);
  });

  it("**跑完的读回来还是跑完的**,不重跑", async () => {
    const disk = rows();
    const first = bench({ store: disk });
    await first.queue.enqueue(ask());
    await first.queue.tick(NOW + 1_000);

    const second = bench({ store: disk });
    await second.queue.hydrate();
    await second.queue.tick(NOW + 10_000);
    expect(second.ran).toHaveLength(0);
    expect(second.queue.find("nightly")?.state).toBe("done");
  });

  it("**读回来之后定时器真的排上了**——不然那几条永远没人叫醒", async () => {
    const disk = rows();
    const first = bench({ store: disk });
    await first.queue.enqueue(ask());

    const second = bench({ store: disk });
    expect(second.armed).toHaveLength(0);
    await second.queue.hydrate();
    expect(second.armed).toHaveLength(1);
    expect(second.armed[0]?.delayMs).toBe(1_000);
  });

  it("**盘上没有排着的就不排定时,也不读表**", async () => {
    const disk = rows();
    const first = bench({ store: disk });
    await first.queue.enqueue(ask());
    await first.queue.tick(NOW + 1_000);

    let reads = 0;
    const second = bench({ store: disk });
    // `hydrate` 在装配根里跑，那一段的规矩是「别碰别的」——一次读表也是一条命令。
    const watched = createLocalQueue({
      newId: () => "x",
      now: async () => {
        reads += 1;
        return NOW;
      },
      detached: () => false,
      runner: async () => undefined,
      arm: () => () => undefined,
      store: disk,
    });
    await watched.hydrate();
    expect(reads).toBe(0);
    void second;
  });

  it("**幂等键跨重启也认**：再排一遍不多出一条", async () => {
    const disk = rows();
    const first = bench({ store: disk });
    await first.queue.enqueue(ask());

    const second = bench({ store: disk });
    await second.queue.hydrate();
    await second.queue.enqueue(ask());
    expect(second.queue.list()).toHaveLength(1);
  });

  it("**上一个进程死在半路的那一条 → 结果未知,不自动再派**", async () => {
    const disk = rows();
    const first = bench({
      store: disk,
      runner: async () => {
        // 跑到一半进程没了：盘上留下的就是 `running`。
        await new Promise(() => undefined);
      },
    });
    const one = await first.queue.enqueue(ask());
    void first.queue.tick(NOW + 1_000);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(disk.seen.get(one.ref.id)?.state).toBe("running");

    const second = bench({ store: disk });
    await second.queue.hydrate();
    // **不是 queued**（那等于自动再派一次），也**不是 failed**
    // （那是替它断言「没发生」）。
    expect(second.queue.find("nightly")?.state).toBe("reconcile-required");
    await second.queue.tick(NOW + 10_000);
    expect(second.ran).toHaveLength(0);
  });
});

describe("定时器：只排最近的一次", () => {
  const drain = () => new Promise<void>(resolve => setImmediate(resolve));

  it.each([0, 2, 10, 30])("逾期 %i 天后，按唤醒时刻处理全部到期项并安排下一项", async days => {
    const { queue, armed, ran } = bench();
    await queue.enqueue(ask({ key: "a", dueAtMs: NOW - days * 86_400_000 }));
    await queue.enqueue(ask({ key: "b", dueAtMs: NOW }));
    await queue.enqueue(ask({ key: "next", dueAtMs: FAR }));
    armed.at(-1)!.fire();
    await drain();
    expect(ran.map(task => task.key)).toEqual(["a", "b"]);
    expect(armed.at(-1)?.delayMs).toBe(FAR - NOW);
  });

  it("回拨只重挂，已替换的回调不派发，拆除时在途的读钟不会复活定时器", async () => {
    const { queue, armed, ran, clock } = bench();
    await queue.enqueue(ask());
    clock.wallTimeMs = NOW - 500;
    armed.at(-1)!.fire();
    await drain();
    expect(armed.at(-1)?.delayMs).toBe(1_500);
    expect(ran).toEqual([]);
    const stale = armed.at(-1)!;
    await queue.enqueue(ask({ key: "b", dueAtMs: FAR }));
    clock.wallTimeMs = FAR;
    stale.fire();
    await drain();
    expect(ran).toEqual([]);
    armed.at(-1)!.fire();
    queue.detachTimers();
    await drain();
    expect(ran).toEqual([]);
  });

  it("读钟失败只退避，不提前派发，恢复后只跑一次", async () => {
    let broken = false;
    const { queue, armed, ran } = bench({ now: async () => {
      if (broken) throw new Error("clock");
      return NOW;
    } });
    await queue.enqueue(ask({ dueAtMs: NOW }));
    broken = true;
    armed.at(-1)!.fire();
    await drain();
    expect(ran).toEqual([]);
    expect(armed.at(-1)?.delayMs).toBeGreaterThan(0);
    broken = false;
    armed.at(-1)!.fire();
    await drain();
    expect(ran).toHaveLength(1);
  });

  it("退避期间落盘已耗时，下一次按剩余时长触发，查询结果和执行器均改不了下轮工作", async () => {
    const store = rows(), seen: unknown[] = [];
    const { queue, armed, clock } = bench({ store: { ...store, async put(input) {
      if (input.value.state === "queued" && input.value.attempts === 1) clock.wallTimeMs += 300;
      await store.put(input);
    } }, runner: async task => {
      seen.push(task.work.payload.scope);
      Object.assign(task.work.payload, { scope: "changed by runner" });
      if (seen.length === 1) return { outcome: "retry" };
    } });
    const first = await queue.enqueue(ask({ dueAtMs: NOW }));
    Object.assign(first.work.payload, { scope: "changed by caller" });
    await queue.tick(NOW);
    expect(armed.at(-1)?.delayMs).toBe(700);
    clock.wallTimeMs += 700;
    armed.at(-1)!.fire();
    await drain();
    expect(seen).toEqual(["orders", "orders"]);
    expect(store.seen.get(first.ref.id)?.work).toEqual(WORK);
  });

  it("取消待落盘不忙等，若保存失败仍自动唤醒", async () => {
    const store = rows(), gate = Promise.withResolvers<void>();
    const { queue, armed, ran } = bench({ store: { ...store, async put(input) {
      if (input.value.state === "cancelled") return gate.promise;
      await store.put(input);
    } } });
    const task = await queue.enqueue(ask({ dueAtMs: NOW }));
    const cancel = queue.cancel(task.ref);
    const before = armed.length;
    armed.at(-1)!.fire();
    await drain();
    expect(ran).toEqual([]);
    expect(armed).toHaveLength(before);
    gate.reject(new Error("save failed"));
    await expect(cancel).rejects.toThrow("save failed");
    expect(armed).toHaveLength(before + 1);
    armed.at(-1)!.fire();
    await drain();
    expect(ran).toHaveLength(1);
  });

  it("不成数的到期时间不能破坏其他闹钟", async () => {
    const { queue, armed } = bench();
    await queue.enqueue(ask());
    await expect(queue.enqueue(ask({ key: "bad", dueAtMs: NaN }))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(queue.list()).toHaveLength(1);
    expect(armed.at(-1)?.delayMs).toBe(1_000);
  });

  it("**按最近那条排**", async () => {
    const { queue, armed } = bench();
    await queue.enqueue(ask({ key: "far", dueAtMs: NOW + 9_000 }));
    await queue.enqueue(ask({ key: "near", dueAtMs: NOW + 500 }));
    expect(armed[armed.length - 1]?.delayMs).toBe(500);
  });

  it("**跑完之后按下一条重排**", async () => {
    const { queue, armed } = bench();
    await queue.enqueue(ask({ key: "one", dueAtMs: NOW + 100 }));
    await queue.enqueue(ask({ key: "two", dueAtMs: NOW + 5_000 }));
    const before = armed.length;
    await queue.tick(NOW + 100);
    expect(armed.length).toBe(before + 1);
    expect(armed[armed.length - 1]?.delayMs).toBe(4_900);
  });
});

describe("超过 32 位定时器上限的延时分段挂接", () => {
  const DAY = 86_400_000;
  afterEach(() => {
    vi.useRealTimers();
  });

  it("**30 天后的那一刻才触发**，不在 1ms 后提前触发", () => {
    vi.useFakeTimers();
    let fired = 0;
    armBoundedTimeout(30 * DAY, () => { fired += 1; });
    vi.advanceTimersByTime(MAX_TIMER_DELAY_MS);
    expect(fired).toBe(0);
    vi.advanceTimersByTime(30 * DAY - MAX_TIMER_DELAY_MS - 1);
    expect(fired).toBe(0);
    vi.advanceTimersByTime(1);
    expect(fired).toBe(1);
    vi.advanceTimersByTime(60 * DAY);
    expect(fired).toBe(1);
  });

  it("**分段途中撤掉就不再触发**；永不到点的不挂定时器", () => {
    vi.useFakeTimers();
    let fired = 0;
    const disarm = armBoundedTimeout(60 * DAY, () => { fired += 1; });
    vi.advanceTimersByTime(MAX_TIMER_DELAY_MS + 1);
    disarm();
    disarm();
    vi.advanceTimersByTime(120 * DAY);
    expect(fired).toBe(0);
    armBoundedTimeout(Number.POSITIVE_INFINITY, () => { fired += 1; });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("**装配好的 Runtime 上排在 30 天后的任务不会马上跑**", async () => {
    const ran: QueuedTask[] = [];
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), onQueuedWork: async (task) => { ran.push(task); } });
    try {
      const session = await runtime.sessions.create();
      const now = (await runtime.readClock()).wallTimeMs;
      const one = await runtime.queue.enqueue({ key: "monthly", sessionRef: session.ref, work: WORK, dueAtMs: now + 30 * DAY });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(ran).toHaveLength(0);
      expect(runtime.queue.get(one.ref)?.state).toBe("queued");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("接在装配好的 Runtime 上", () => {
  it("**排一条、到点、真的开了一次,而且留下回执**", async () => {
    const ran: QueuedTask[] = [];
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      onQueuedWork: async (task) => {
        ran.push(task);
      },
    });
    const session = await runtime.sessions.create();
    const one = await runtime.queue.enqueue({
      key: "nightly",
      sessionRef: session.ref,
      work: WORK,
      // **排到很远以后**：这一组要手推 `tick`，真定时器插一脚就不确定了。
      dueAtMs: 0,
    });
    const receipt = await runtime.queue.runDue();
    expect(receipt.runs).toBe(1);
    expect(ran).toHaveLength(1);
    expect(runtime.queue.get(one.ref)?.state).toBe("done");
    await runtime.shutdown();
  });

  it("**叫停 runtime.queue 上正在跑的那一条：onQueuedWork 收到 abort**，停下后记 cancelled", async () => {
    let started!: (signal: AbortSignal) => void;
    const running = new Promise<AbortSignal>((resolve) => { started = resolve; });
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      onQueuedWork: (_task, signal) => {
        started(signal);
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
        });
      },
    });
    const session = await runtime.sessions.create();
    const one = await runtime.queue.enqueue({ key: "nightly", sessionRef: session.ref, work: WORK, dueAtMs: 0, maxAttempts: 3 });
    const ticking = runtime.queue.runDue();
    const signal = await running;
    expect(signal.aborted).toBe(false);
    expect((await runtime.queue.cancel(one.ref)).state).toBe("running");
    expect(signal.aborted).toBe(true);
    await ticking;
    expect(runtime.queue.get(one.ref)).toMatchObject({ state: "cancelled", runs: 1 });
    await runtime.shutdown();
  });

  it("**没挂执行器 → 到点是一次明确失败**,不是静默不跑", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    const session = await runtime.sessions.create();
    const one = await runtime.queue.enqueue({
      key: "nightly",
      sessionRef: session.ref,
      work: WORK,
      // **排到很远以后**：这一组要手推 `tick`，真定时器插一脚就不确定了。
      dueAtMs: 0,
      maxAttempts: 1,
    });
    await runtime.queue.runDue();
    expect(runtime.queue.get(one.ref)?.state).toBe("failed");
    expect(runtime.queue.get(one.ref)?.lastFailure).toBe("RUNTIME_OPTIONS_INVALID");
    await runtime.shutdown();
  });

  it("**内存 Host 上不许说关窗口仍在跑**", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    expect(runtime.queue.claim().survivesWindowClose).toBe(false);
    await runtime.shutdown();
  });

  it("**Host 说它脱得开前台,才说得出那句话**", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost({ detached: true }) });
    expect(runtime.queue.claim().survivesWindowClose).toBe(true);
    await runtime.shutdown();
  });

  it("**触发之后仍走副作用链：要批准的还是要批准**", async () => {
    let outcome: string | undefined;
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      onQueuedWork: async () => {
        const effect = await effectOwner(runtime).prepare(
          {
            kind: "external_send",
            subject: { what: "other", label: "queue:probe" },
            summary: "something the queued task wants to do",
            inputFingerprint: "q-probe",
          },
          await runtime.readClock(),
        );
        outcome = effect.state;
      },
    });
    const session = await runtime.sessions.create();
    await runtime.queue.enqueue({ key: "n", sessionRef: session.ref, work: WORK, dueAtMs: 0 });
    await runtime.queue.runDue();
    // 无人值守**不得把「要批准」当成已经批准**。
    expect(outcome).not.toBe("authorized");
    await runtime.shutdown();
  });

  it("**关掉 Runtime 之后够不着队列**", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    await runtime.shutdown();
    expect(() => runtime.queue.list()).toThrow();
  });
});


describe("首次入队提交控制", () => {
  it("无store也等待本次检查，拒绝后同key可重新核权", async () => {
    const { queue, ran } = bench(), gate = Promise.withResolvers<void>();
    const request = ask(), first = queue.enqueue(request, { beforeCommit: async () => { await gate.promise; throw new Error("refused"); } });
    const rejected = expect(first).rejects.toThrow("refused");
    expect(queue.find(request.key)).toBeUndefined(); await queue.tick(NOW + 5000); expect(ran).toHaveLength(0);
    gate.resolve(); await rejected;
    expect((await queue.enqueue(request)).state).toBe("queued");
  });

  it("完整读取确认缺失可重新提交；坏行不能当作不存在或执行", async () => {
    const disk = rows(); let writes = 0, savedId = "";
    const { queue, ran } = bench({ store: { ...disk, put: async request => {
      writes++; savedId ||= request.id; expect(request.id).toBe(savedId);
      if (writes === 1) throw new Error("save failed before commit");
      return disk.put(request);
    } } });
    await expect(queue.enqueue(ask())).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    const fresh = { ...ask(), work: { kind: "nightly-check", payload: { scope: "different" } }, dueAtMs: NOW + 20_000, maxAttempts: 5 };
    const accepted = await queue.enqueue(fresh, { beforeCommit: async () => {} });
    expect(accepted.ref.id).toBe(savedId); expect(writes).toBe(2);
    expect(accepted.work).toEqual(fresh.work); expect(accepted.dueAtMs).toBe(fresh.dueAtMs);
    const corrupt = bench({ store: { ...disk, put: async () => { throw new Error("save outcome unknown"); },
      get: async () => ({ shape: 1, value: { key: "other" } as StoredTask }) } });
    await expect(corrupt.queue.enqueue(ask())).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(corrupt.queue.enqueue(ask())).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await corrupt.queue.tick(NOW + 5000); expect(corrupt.ran).toHaveLength(0); expect(ran).toHaveLength(0);
  });
});


it("入队立即冻结signal身份，但保留该signal的实时取消", async () => {
  const { queue } = bench(), original = new AbortController(), replacement = new AbortController();
  const options = { signal: original.signal }, pending = queue.enqueue(ask(), options);
  options.signal = replacement.signal; original.abort();
  await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  expect(queue.list()).toEqual([]);
});


it("无store的最终检查不能返回Promise，迟到拒绝不会成为未处理异常", async () => {
  const { queue, ran } = bench();
  await expect(queue.enqueue(ask(), { beforeCommit: async () => async () => { throw new Error("late refusal"); } }))
    .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  await queue.tick(NOW + 5000); expect(ran).toEqual([]); expect(queue.list()).toEqual([]);
});

describe("排程的处置、作用域及周期", () => {
  it.each(["POLICY_DENIED", "EFFECT_NOT_AUTHORIZED", "CANCELLED", "REJECTED", "RETRY", "UNKNOWN", "SKIP"] as const)(
    "执行器只用明确回执授权自动重试，%s", async kind => {
    const { queue } = bench({ runner: async () => {
      if (kind === "REJECTED") return { outcome: "refused" };
      if (kind === "RETRY") return { outcome: "retry" };
      if (kind === "UNKNOWN") return { outcome: "reconcile-required" };
      if (kind === "SKIP") return { outcome: "skip" };
      throw Object.assign(new Error("raw task diagnostic"), { code: kind });
    } });
    const item = await queue.enqueue(ask({ maxAttempts: 2 }));
    await queue.tick(NOW + 1000);
    await queue.tick(NOW + 100_000);
    const end = queue.get(item.ref)!;
    expect(end.state).toBe(kind === "UNKNOWN" ? "reconcile-required" : kind === "SKIP" ? "done" : "failed");
    expect(end.runs).toBe(kind === "RETRY" ? 2 : 1);
    expect(JSON.stringify(end)).not.toContain("raw task diagnostic");
  });

  it("同键不能读另一个会话、种类和周期，重复调用者的取消不替换首次提交", async () => {
    const { queue } = bench();
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const first = queue.enqueue(ask(), { beforeCommit: async () => { entered.resolve(); await release.promise; } });
    await entered.promise;
    const variants = [
      { ...ask(), sessionRef: { ...SESSION, id: "other" } },
      { ...ask(), work: { ...WORK, kind: "other" } }, { ...ask(), everyMs: 1_000 },
    ];
    for (const variant of variants) await expect(queue.enqueue(variant)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    await expect(queue.enqueue(ask(), { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: "CANCELLED" });
    release.resolve();
    const saved = await first;
    for (const variant of variants) await expect(queue.enqueue(variant)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    expect(await queue.enqueue(ask({ dueAtMs: NOW + 3000 }))).toEqual(saved);
  });

  it("周期执行不重叠，取消成功收场的那一期后不再派出", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const { queue } = bench({ runner: async () => { entered.resolve(); await release.promise; } });
    const item = await queue.enqueue({ ...ask(), everyMs: 100 });
    const tick = queue.tick(NOW + 1_000);
    await entered.promise;
    expect(await queue.tick(NOW + 90_000)).toEqual({ runs: 0, done: 0 });
    await queue.cancel(item.ref);
    release.resolve();
    expect(await tick).toEqual({ runs: 1, done: 1 });
    expect(await queue.tick(NOW + 180_000)).toEqual({ runs: 0, done: 0 });
    expect(queue.get(item.ref)).toMatchObject({ state: "done", runs: 1, occurrence: 1 });
  });

  it("间隔与尝试次数拒绝非有限、负数、零及小数", async () => {
    const { queue } = bench();
    for (const field of ["everyMs", "maxAttempts"]) for (const bad of [Infinity, NaN, -2, 0, 0.1])
      await expect(queue.enqueue({ ...ask(), [field]: bad })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(queue.list()).toEqual([]);
  });
});

it.each(["cancel", "enqueue", "due"])("a late %s clock reading cannot postpone work armed by a newer reading", async action => {
  let time = NOW, hold = false;
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const { queue, armed, ran } = bench({ now: async () => {
    const when = time;
    if (hold) { hold = false; entered.resolve(); await release.promise; }
    return when;
  } });
  const later = ask({ key: "later", dueAtMs: NOW + 200_000 });
  const first = action === "cancel" ? await queue.enqueue(later) : undefined;
  hold = true;
  const a = first ? queue.cancel(first.ref) : action === "due" ? queue.runDue() : queue.enqueue(later);
  await entered.promise;
  time = NOW + 100_000;
  await queue.enqueue(ask({ key: "due", dueAtMs: time }));
  expect(armed.at(-1)?.delayMs).toBe(0);
  release.resolve(); await a;
  if (ran.length === 0) {
    expect(armed.at(-1)?.delayMs).toBe(0);
    armed.at(-1)!.fire();
    await new Promise(resolve => setImmediate(resolve));
  }
  expect(ran.map(one => one.key)).toEqual(["due"]);
});
