import { describe, expect, it } from "vitest";
import { createBackgroundRegistry, createWaitRegistry, type BackgroundTask } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";

/** A Host whose background commands the test drives: what they print, and when and how they end. */
function fakeHost() {
  const commands = new Map<string, { stdout: string; stderr: string; end: (receipt: { exitCode: number | undefined; cancelled: boolean; timedOut: boolean }) => void; done: Promise<{ exitCode: number | undefined; cancelled: boolean; timedOut: boolean }>; exitCode?: number; finished: boolean }>();
  const add = (id: string) => {
    let end!: (receipt: { exitCode: number | undefined; cancelled: boolean; timedOut: boolean }) => void;
    const done = new Promise<{ exitCode: number | undefined; cancelled: boolean; timedOut: boolean }>((resolve) => { end = resolve; });
    const one = { stdout: "", stderr: "", end: (receipt: { exitCode: number | undefined; cancelled: boolean; timedOut: boolean }) => { one.finished = true; if (receipt.exitCode !== undefined) one.exitCode = receipt.exitCode; end(receipt); }, done, finished: false } as { stdout: string; stderr: string; end: typeof end; done: typeof done; exitCode?: number; finished: boolean };
    commands.set(id, one);
    return one;
  };
  return {
    commands, add,
    host: {
      wait: (id: string) => commands.get(id)!.done,
      read: async (id: string, cursor = 0) => {
        const one = commands.get(id)!;
        return { stdout: one.stdout.slice(cursor), stderr: one.stderr, cursor: one.stdout.length, done: one.finished, exitCode: one.exitCode, truncated: false };
      },
      cancel: async (id: string) => { const one = commands.get(id)!; if (one.finished) return false; one.end({ exitCode: undefined, cancelled: true, timedOut: false }); return true; },
    },
  };
}
const memoryStore = <T>() => {
  const rows = new Map<string, T>();
  return { rows, store: { put: async (row: { id: string; value: T }) => { rows.set(row.id, row.value); }, list: async () => [...rows.values()].map((value) => ({ value })) } as never };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let clock = 1_000;
const now = async () => clock;

describe("后台命令属于会话：有上限、能等、能停、跨重启", () => {
  it("每个会话同时有上限；等它结束不用问；按字样等输出；超时和打断都说清楚；停掉记为 stopped", async () => {
    const fake = fakeHost(), kept = memoryStore<unknown>();
    const registry = createBackgroundRegistry({ host: fake.host, now, limits: { outliveRun: true, maxPerSession: 2 }, store: kept.store });
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    const events: string[] = [];
    registry.subscribe((event) => events.push(`${event.type}:${event.task.id}:${event.task.state}`));
    for (const id of ["c1", "c2"]) { fake.add(id); registry.admit(a); registry.started({ id, session: a, summary: `sh ${id}` }, clock); }
    expect(() => registry.admit(a)).toThrow(/at most 2/);
    registry.admit(b);
    // Waiting for an end: nothing asks in the meantime, and the end answers it.
    const ending = registry.wait({ ids: ["c1"], until: "exit", timeoutMs: 5_000 });
    fake.commands.get("c1")!.stdout = "all tests passed\n";
    fake.commands.get("c1")!.end({ exitCode: 0, cancelled: false, timedOut: false });
    const ended = await ending;
    expect(ended.changed.map((one) => [one.task.id, one.task.state, one.task.exitCode])).toEqual([["c1", "succeeded", 0]]);
    // An ended command answers at once, and frees its place.
    expect((await registry.wait({ ids: ["c1"], until: "exit", timeoutMs: 5_000 })).changed[0]!.task.state).toBe("succeeded");
    fake.add("c3"); registry.admit(a); registry.started({ id: "c3", session: a, summary: "sh dev" }, clock);
    // Waiting for a line: only a matching one counts.
    const ready = registry.wait({ ids: ["c3"], until: "output", match: /READY on \d+/, timeoutMs: 5_000 });
    fake.commands.get("c3")!.stdout += "compiling…\n";
    await new Promise((resolve) => setTimeout(resolve, 700));
    fake.commands.get("c3")!.stdout += "READY on 3000\n";
    const seen = await ready;
    expect(seen.changed[0]!.output?.matched).toBe("READY on 3000");
    // From the cursor it returned, only what is new counts.
    const quiet = await registry.wait({ ids: ["c3"], until: "output", cursor: seen.changed[0]!.output!.cursor, timeoutMs: 200 });
    expect(quiet.timedOut).toBe(true);
    const controller = new AbortController();
    const stopped = registry.wait({ ids: ["c2"], until: "exit", timeoutMs: 5_000, signal: controller.signal });
    controller.abort();
    expect((await stopped).interrupted).toBe(true);
    expect(await registry.stop("c2")).toBe(true);
    await tick(); await tick();
    expect(registry.get("c2")!.state).toBe("stopped");
    expect(await registry.stop("c2")).toBe(false);
    expect(events).toEqual(["started:c1:running", "started:c2:running", "ended:c1:succeeded", "started:c3:running", "ended:c2:stopped"]);
    // Closing cuts off what still runs and hands it back to be stopped.
    clock = 2_000;
    expect(registry.close(clock)).toEqual(["c3"]);
    expect(registry.get("c3")!.state).toBe("interrupted");
    await registry.flush();
    // A new process knows every command and how it ended; one recorded running is cut off.
    (kept.rows.get("c3") as { state: string }).state = "running";
    const again = createBackgroundRegistry({ host: fakeHost().host, now, store: kept.store });
    await again.hydrate(3_000);
    expect(again.list({ session: "a" }).map((task: BackgroundTask) => [task.id, task.state])).toEqual([["c1", "succeeded"], ["c2", "stopped"], ["c3", "interrupted"]]);
    expect(again.get("c3")!.endedAtMs).toBe(3_000);
  }, 20_000);
});

describe("挂起：等后台命令、答复或另一项工作，事后唤醒", () => {
  const setup = () => {
    const tasks = new Map<string, BackgroundTask>(), envelopes = new Map<string, { state: string; from: string; to: string }>();
    const replies = new Map<string, { id: string; body: string }>(), nodes = new Map<string, { state: "running" | "succeeded" | "failed"; title: string; holder?: string }>();
    const output = new Map<string, string>();
    const kept = memoryStore<unknown>();
    let n = 0;
    const make = () => createWaitRegistry({
      newId: () => `w${String(++n)}`, now, store: kept.store, limits: { defaultTtlMs: 10_000, maxConditions: 3, maxReasonChars: 200, maxDataBytes: 100 },
      sources: {
        command: (id) => tasks.get(id),
        commandOutput: async (id, cursor, match) => {
          const text = (output.get(id) ?? "").slice(cursor);
          const line = match === undefined ? (text ? "" : undefined) : text.split("\n").find((one) => match.test(one));
          return { text, cursor: (output.get(id) ?? "").length, ...(line === undefined ? {} : { matched: line }) };
        },
        envelope: (id) => envelopes.get(id),
        replyTo: (id) => replies.get(id),
        node: (board, node) => nodes.get(`${board}/${node}`),
      },
    });
    const task = (id: string, state: BackgroundTask["state"], exitCode?: number): void => {
      tasks.set(id, { id, session: mintRef("session", "a"), summary: `npm ${id}`, state, ...(exitCode === undefined ? {} : { exitCode }), startedAtMs: 1 });
    };
    return { tasks, envelopes, replies, nodes, output, kept, make, task };
  };

  it("命令结束才唤醒；同一会话再挂起是合并；已发生的立刻唤醒；恢复、取消、到期各有去处", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    const events: string[] = [];
    waits.subscribe((event) => events.push(`${event.type}:${event.wait.ref.id}`));
    world.task("test", "running");
    world.envelopes.set("e1", { state: "delivered", from: "a", to: "b" });
    const parked = await waits.park({ session: a, on: [{ kind: "command", task: "test", until: "exit" }], reason: "等测试跑完" }, clock);
    expect(parked.state).toBe("waiting");
    // Parking again while it waits adds to what it waits for.
    const merged = await waits.park({ session: a, on: [{ kind: "envelope", envelope: "e1" }], reason: "也等 B 答复" }, clock);
    expect(merged.ref.id).toBe(parked.ref.id);
    expect(merged.on.map((one) => one.kind)).toEqual(["command", "envelope"]);
    await waits.check(clock);
    expect(waits.get(parked.ref.id)!.state).toBe("waiting");
    world.output.set("test", "82 passed\n");
    world.task("test", "failed", 1);
    await waits.check(clock + 1);
    const fired = waits.get(parked.ref.id)!;
    expect(fired.state).toBe("fired");
    expect(fired.fired?.outcome).toBe("failed");
    expect(fired.fired?.text).toContain("npm test: failed (exit 1)");
    expect(fired.fired?.text).toContain("82 passed");
    waits.resume(fired.ref.id, clock + 2);
    expect(() => waits.resume(fired.ref.id, clock + 3)).toThrow(/already resumed/);
    // Already happened: fires at once. An answer beats a settled envelope.
    world.replies.set("e1", { id: "e2", body: "改好了" });
    const answered = await waits.park({ session: b, on: [{ kind: "envelope", envelope: "e1" }], reason: "等答复" }, clock);
    expect([answered.state, answered.fired?.outcome, answered.fired?.text, answered.fired?.reply]).toEqual(["fired", "answered", "改好了", "e2"]);
    waits.cancel(answered.ref.id, clock, "person started it");
    // Another session's work: done wakes, failed wakes as not done.
    world.nodes.set("p/n1", { state: "running", title: "改接口" });
    const work = await waits.park({ session: b, on: [{ kind: "board-node", board: "p", node: "n1" }], reason: "等改接口", by: "app", data: { body: { task: "x" } } }, clock);
    world.nodes.set("p/n1", { state: "failed", title: "改接口" });
    await waits.check(clock);
    expect([waits.get(work.ref.id)!.fired?.outcome, waits.get(work.ref.id)!.by, waits.get(work.ref.id)!.data]).toEqual(["not-done", "app", { body: { task: "x" } }]);
    waits.cancel(work.ref.id, clock);
    // Expiry.
    world.task("dev", "running");
    const long = await waits.park({ session: b, on: [{ kind: "command", task: "dev", until: "exit" }], reason: "等 dev" }, clock);
    await waits.check(clock + 10_001);
    expect(waits.get(long.ref.id)!.state).toBe("expired");
    // Bad input is refused, not kept.
    await expect(waits.park({ session: a, on: [{ kind: "command", task: "nope", until: "exit" }], reason: "x" }, clock)).rejects.toThrow(/no background command nope/);
    await expect(waits.park({ session: a, on: [{ kind: "command", task: "dev", until: "output", match: "(" }], reason: "x" }, clock)).rejects.toThrow(/not a valid regular expression/);
    await expect(waits.park({ session: a, on: [{ kind: "command", task: "dev", until: "exit" }], reason: "x", data: "y".repeat(200) }, clock)).rejects.toThrow(/at most 100 bytes/);
    expect(events).toEqual(["parked:w1", "parked:w1", "fired:w1", "resumed:w1", "parked:w2", "fired:w2", "cancelled:w2", "parked:w3", "fired:w3", "cancelled:w3", "parked:w4", "expired:w4"]);
    waits.close();
  });

  it("互相等会拒绝：沿着「谁在等谁」查到自己，就说清是哪个圈", async () => {
    const world = setup(), waits = world.make();
    const [a, b, c] = ["a", "b", "c"].map((id) => mintRef("session", id));
    // a waits for b's answer.
    world.envelopes.set("ab", { state: "delivered", from: "a", to: "b" });
    await waits.park({ session: a!, on: [{ kind: "envelope", envelope: "ab" }], reason: "等 b 答复" }, clock);
    // b waiting for a's answer would close the circle.
    world.envelopes.set("ba", { state: "delivered", from: "b", to: "a" });
    const refused = await waits.park({ session: b!, on: [{ kind: "envelope", envelope: "ba" }], reason: "等 a 答复" }, clock).then(() => undefined, (error: { code: string; message: string }) => error);
    expect(refused?.code).toBe("WAIT_CYCLE");
    expect(refused?.message).toMatch(/b → a → b/);
    expect(waits.list({ session: "b" })).toEqual([]);
    // Through a work item: c holds the node b waits on, and c would wait on a (who waits on b): refused too.
    world.nodes.set("p/nc", { state: "running", title: "c 的工作", holder: "c" });
    await waits.park({ session: b!, on: [{ kind: "board-node", board: "p", node: "nc" }], reason: "等 c 做完", by: "app" }, clock);
    world.envelopes.set("ca", { state: "delivered", from: "c", to: "a" });
    await expect(waits.park({ session: c!, on: [{ kind: "envelope", envelope: "ca" }], reason: "等 a" }, clock)).rejects.toThrow(/c → a → b → c/);
    // Waiting on someone who waits on nobody is fine.
    world.envelopes.set("cx", { state: "delivered", from: "c", to: "x" });
    expect((await waits.park({ session: c!, on: [{ kind: "envelope", envelope: "cx" }], reason: "等 x" }, clock)).state).toBe("waiting");
    waits.close();
  });

  it("等输出里的字样由计时器去看；落盘后重开，挂起期间发生的事照样唤醒", async () => {
    const world = setup(), waits = world.make();
    world.task("dev", "running");
    world.task("build", "running");
    const onDev = await waits.park({ session: mintRef("session", "a"), on: [{ kind: "command", task: "dev", until: "output", match: "READY" }], reason: "等服务起来" }, clock);
    const onBuild = await waits.park({ session: mintRef("session", "c"), on: [{ kind: "command", task: "build", until: "exit" }], reason: "等构建" }, clock);
    world.output.set("dev", "starting\nREADY on 3000\n");
    for (const deadline = Date.now() + 3_000; waits.get(onDev.ref.id)!.state === "waiting";) {
      if (Date.now() > deadline) throw new Error("the output wait never fired");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(waits.get(onDev.ref.id)!.fired?.text).toContain("matched: READY on 3000");
    await waits.flush();
    waits.close();
    // The process goes; the build is cut off while nobody runs. The next process wakes whoever waited on it.
    world.task("build", "interrupted");
    const again = world.make();
    await again.hydrate();
    expect(again.get(onBuild.ref.id)!.state).toBe("waiting");
    await again.check(clock);
    expect([again.get(onBuild.ref.id)!.state, again.get(onBuild.ref.id)!.fired?.outcome]).toEqual(["fired", "interrupted"]);
    expect(again.list({ states: ["fired"] }).map((wait) => wait.reason)).toEqual(["等服务起来", "等构建"]);
    again.close();
  }, 20_000);
});
