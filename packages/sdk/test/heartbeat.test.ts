import { describe, expect, it } from "vitest";
import {
  createHeartbeatRegistry,
  createRuntime,
  type ClockReading,
  type Heartbeat,
  type HeartbeatDeps,
  type HeartbeatRegistry,
  type PrologueError,
  type Session,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SESSION = { kind: "session" as const, id: "s-1", revision: 1 };

const at = (monotonicMs: number): ClockReading => ({ wallTimeMs: 1_700_000_000_000, monotonicMs });

/** 排定时那一口的假实现：**记下排了什么，不真的等**。 */
interface Timers {
  armed: { delayMs: number; fire: () => void }[];
  disarmed: number;
}

function bench(over: Partial<{
  alive: () => boolean;
  unsettled: () => number;
}> = {}): { registry: HeartbeatRegistry; timers: Timers } {
  const timers: Timers = { armed: [], disarmed: 0 };
  let ids = 0;
  const deps: HeartbeatDeps = {
    newId: () => `hb-${(ids += 1)}`,
    alive: over.alive ?? (() => true),
    unsettled: over.unsettled ?? (() => 0),
    arm: (delayMs, fire) => {
      timers.armed.push({ delayMs, fire });
      return () => {
        timers.disarmed += 1;
      };
    },
  };
  return { registry: createHeartbeatRegistry(deps), timers };
}

const beating = (calls: string[], name = "beat") => async (): Promise<void> => {
  calls.push(name);
};

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("Runtime 存活才允许登记", () => {
  it("**活着就登记得上,下一次到点算得出来**", () => {
    const { registry } = bench();
    const one = registry.register(
      { sessionRef: SESSION, everyMs: 1_000, beat: async () => undefined },
      at(500),
    );
    expect(one.state).toBe("beating");
    expect(one.dueAtMs).toBe(1_500);
    expect(one.beats).toBe(0);
  });

  it("**Runtime 已关还想登记 → 当场失败**", () => {
    const { registry } = bench({ alive: () => false });
    expect(
      fail(() =>
        registry.register({ sessionRef: SESSION, everyMs: 1_000, beat: async () => undefined }, at(0)),
      ).code,
    ).toBe("RUNTIME_NOT_READY");
  });

  it("**节奏得是个正数**", () => {
    const { registry } = bench();
    expect(
      fail(() =>
        registry.register({ sessionRef: SESSION, everyMs: 0, beat: async () => undefined }, at(0)),
      ).code,
    ).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("到点：唤醒原会话，不新建无关的", () => {
  it("**没到点不跳**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    registry.register({ sessionRef: SESSION, everyMs: 1_000, beat: beating(calls) }, at(0));
    expect((await registry.tick(at(999))).beats).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("**到点就跳,而且跳的是原来那条会话**", async () => {
    const seen: string[] = [];
    const { registry } = bench();
    const one = registry.register(
      {
        sessionRef: SESSION,
        everyMs: 1_000,
        beat: async () => {
          seen.push(SESSION.id);
        },
      },
      at(0),
    );
    expect((await registry.tick(at(1_000))).beats).toBe(1);
    expect(seen).toEqual(["s-1"]);
    expect(registry.get(one.ref)?.beats).toBe(1);
    // 下一次是**再隔一个节奏**，不是从这一刻重新起算两倍。
    expect(registry.get(one.ref)?.dueAtMs).toBe(2_000);
  });

  it("**慢了一拍不补跳一堆,也不偷偷慢慢补**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    const one = registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls) }, at(0));
    // 隔了十个节奏才推一次——**只跳一次**，不把欠的十次一口气补上。
    expect((await registry.tick(at(1_000))).beats).toBe(1);
    expect(calls).toHaveLength(1);
    /*
     * 而且下一次是**从这一刻起再隔一个节奏**。
     *
     * 在原来那个点上加的话，下一个点还在过去，于是接下来每一次 tick
     * 都会再跳一下把欠的补完——看不出来地补，比一口气补更难发现。
     */
    expect(registry.get(one.ref)?.dueAtMs).toBe(1_100);
    expect((await registry.tick(at(1_001))).beats).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("**跳够次数就自己停**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    const one = registry.register(
      { sessionRef: SESSION, everyMs: 100, maxBeats: 2, beat: beating(calls) },
      at(0),
    );
    await registry.tick(at(100));
    await registry.tick(at(200));
    await registry.tick(at(300));
    expect(calls).toHaveLength(2);
    expect(registry.get(one.ref)?.state).toBe("stopped");
  });

  it("**那一下自己炸了：记下来,但不停表,也不饿死后面的**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    const bad = registry.register(
      { sessionRef: SESSION, everyMs: 100, beat: async () => { throw new Error("continuation blew up"); } },
      at(0),
    );
    const good = registry.register(
      { sessionRef: SESSION, everyMs: 100, beat: beating(calls, "good") },
      at(0),
    );
    const receipt = await registry.tick(at(100));
    expect(receipt.beats).toBe(2);
    // 排在炸掉那条后面的**照样跳到了**。
    expect(calls).toEqual(["good"]);
    expect(registry.get(bad.ref)?.failures).toBe(1);
    expect(registry.get(bad.ref)?.state).toBe("beating");
    expect(registry.get(good.ref)?.failures).toBe(0);
  });
});

describe("Runtime 关掉之后心跳次数为零", () => {
  it("**一次都不跳**", async () => {
    const calls: string[] = [];
    let alive = true;
    const { registry } = bench({ alive: () => alive });
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls) }, at(0));
    await registry.tick(at(100));
    expect(calls).toHaveLength(1);

    alive = false;
    for (const when of [200, 300, 400, 10_000]) {
      expect((await registry.tick(at(when))).beats).toBe(0);
    }
    // **一次都没多跳。**
    expect(calls).toHaveLength(1);
  });

  it("**说得出零是因为 Runtime 关了**,不是「没到点」", async () => {
    const { registry } = bench({ alive: () => false });
    expect((await registry.tick(at(10_000))).held).toBe("runtime-stopped");
  });

  it("**表也停了**：下一个进程不会看见一堆「在跳」的记录", async () => {
    let alive = true;
    const { registry } = bench({ alive: () => alive });
    const one = registry.register({ sessionRef: SESSION, everyMs: 100, beat: async () => undefined }, at(0));
    alive = false;
    await registry.tick(at(100));
    expect(registry.get(one.ref)?.state).toBe("stopped");
  });
});

describe("未知副作用挡住自动续跑", () => {
  it("**有一笔不知道做没做成 → 这一轮不跳**", async () => {
    const calls: string[] = [];
    let unsettled = 1;
    const { registry } = bench({ unsettled: () => unsettled });
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls) }, at(0));
    const held = await registry.tick(at(100));
    expect(held.beats).toBe(0);
    expect(held.held).toBe("unsettled-effects");
    expect(calls).toHaveLength(0);

    // **是按住，不是跳过**：那一笔一收口，下一次就续上。
    unsettled = 0;
    expect((await registry.tick(at(150))).beats).toBe(1);
    expect(calls).toHaveLength(1);
  });
});

describe("停心跳：停的是以后，不是刚才", () => {
  it("**停了就不再跳**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    const one = registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls) }, at(0));
    await registry.tick(at(100));
    registry.stop(one.ref);
    await registry.tick(at(200));
    expect(calls).toHaveLength(1);
    expect(registry.get(one.ref)?.state).toBe("stopped");
  });

  it("**已经跳过的那几次不因为停了就不算数**", async () => {
    const { registry } = bench();
    const one = registry.register({ sessionRef: SESSION, everyMs: 100, beat: async () => undefined }, at(0));
    await registry.tick(at(100));
    await registry.tick(at(200));
    expect(registry.stop(one.ref).beats).toBe(2);
    expect(registry.get(one.ref)?.beats).toBe(2);
  });

  it("**停一条不影响另一条**", async () => {
    const calls: string[] = [];
    const { registry } = bench();
    const one = registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls, "one") }, at(0));
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: beating(calls, "two") }, at(0));
    registry.stop(one.ref);
    await registry.tick(at(100));
    expect(calls).toEqual(["two"]);
  });
});

describe("定时器：只排最近的一次", () => {
  it("**两条心跳只排一个定时器,按最近那个**", () => {
    const { registry, timers } = bench();
    registry.register({ sessionRef: SESSION, everyMs: 5_000, beat: async () => undefined }, at(0));
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: async () => undefined }, at(0));
    // 一条心跳一个定时器的话，几十条会同时醒。
    expect(timers.armed[timers.armed.length - 1]?.delayMs).toBe(100);
  });

  it("**跳完之后按下一个最近的重排**", async () => {
    const { registry, timers } = bench();
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: async () => undefined }, at(0));
    const before = timers.armed.length;
    await registry.tick(at(100));
    // 不重排的话，跳完这一次就再也没有下一次了——而表上还写着「在跳」。
    expect(timers.armed.length).toBe(before + 1);
    expect(timers.armed[timers.armed.length - 1]?.delayMs).toBe(100);
  });

  it("**全停之后不再排**", async () => {
    const { registry, timers } = bench();
    registry.register({ sessionRef: SESSION, everyMs: 100, beat: async () => undefined }, at(0));
    const before = timers.armed.length;
    registry.stopAll();
    await registry.tick(at(100));
    expect(timers.armed.length).toBe(before);
    expect(timers.disarmed).toBeGreaterThan(0);
  });
});

describe("接在装配好的 Runtime 上", () => {
  async function ready() {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    const session = await runtime.sessions.create();
    return { runtime, session };
  }

  /**
   * 等真定时器把它推起来。
   *
   * **这里故意不手推 `tick`**：手推的话，测到的是状态机（上面那几组
   * 已经测过了），而这一组要问的正是「装配根真的把它接上了吗」——
   * 定时器在不在、时钟读的是不是 Host 的。
   */
  async function until(ok: () => boolean, capMs = 2_000): Promise<void> {
    const started = Date.now();
    while (!ok()) {
      if (Date.now() - started > capMs) {
        throw new Error("the heartbeat never fired on its own");
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  it("**定时器自己推起来,续上的是原来那条会话**", async () => {
    const { runtime, session } = await ready();
    const seen: string[] = [];
    await runtime.heartbeats.register({
      sessionRef: session.ref,
      everyMs: 5,
      onBeat: async (woken: Session) => {
        seen.push(woken.ref.id);
      },
    });
    await until(() => seen.length > 0);
    // **是原来那条**，不是新开的一条。
    expect(new Set(seen)).toEqual(new Set([session.ref.id]));
    await runtime.shutdown();
  });

  it("**指着一条不存在的会话 → 登记就失败**", async () => {
    const { runtime } = await ready();
    const error = await failure(() =>
      runtime.heartbeats.register({
        sessionRef: { kind: "session", id: "nope", revision: 1 },
        everyMs: 1_000,
        onBeat: async () => undefined,
      }),
    );
    expect(error.code).toBe("SESSION_NOT_ACTIVE");
    await runtime.shutdown();
  });

  it("**关掉 Runtime 之后,心跳次数为零**", async () => {
    const { runtime, session } = await ready();
    const seen: string[] = [];
    const one: Heartbeat = await runtime.heartbeats.register({
      sessionRef: session.ref,
      everyMs: 5,
      onBeat: async () => {
        seen.push("beat");
      },
    });
    await until(() => seen.length > 0);

    await runtime.shutdown();
    const after = seen.length;
    // 关掉之后再等**二十个节奏**——一次都不该多。
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen.length).toBe(after);
    expect((await runtime.heartbeats.tick()).beats).toBe(0);
    expect(runtime.heartbeats.get(one.ref)?.state).toBe("stopped");
  });

  it("**关掉之后再登记就失败**——不是登记上然后永远不跳", async () => {
    const { runtime, session } = await ready();
    await runtime.shutdown();
    const error = await failure(() =>
      runtime.heartbeats.register({
        sessionRef: session.ref,
        everyMs: 1_000,
        onBeat: async () => undefined,
      }),
    );
    expect(error.code).toBe("RUNTIME_NOT_READY");
  });

  it("**触发之后仍走副作用链：要批准的还是要批准**", async () => {
    const { runtime, session } = await ready();
    let outcome: string | undefined;
    await runtime.heartbeats.register({
      sessionRef: session.ref,
      everyMs: 5,
      onBeat: async () => {
        /*
         * 无人值守不得把「要批准」当成自动过。心跳唤醒的那一段代码
         * 和人点出来的那一段走的是**同一条链、同一个姿态**。
         */
        const effect = runtime.effects.prepare(
          {
            kind: "mutate-external",
            subject: { what: "other", label: "heartbeat:probe" },
            summary: "something the heartbeat wants to do",
            inputFingerprint: "hb-probe",
          },
          await runtime.readClock(),
        );
        outcome = effect.state;
      },
    });
    await until(() => outcome !== undefined);
    // **不是 authorized。** 默认拒绝的链上，无人值守也不会自动过。
    expect(outcome).not.toBe("authorized");
    await runtime.shutdown();
  });
});
