type BoardArrangement = Extract<WaitArrangement, { scope: { kind: "board-step" } }>;
import { createPatternExecutor } from "../src/host/plugin/pattern-runner.js";
import { describe, expect, it, vi } from "vitest";
import { createBackgroundRegistry, createWaitRegistry, DEFAULT_EXTERNAL_LIMITS, describeWait, judgeWait, type BackgroundTask, type WaitArrangement, type WaitCondition } from "../src/orchestration/core/index.js";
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
      read: async (id: string, cursor = 0, stderrCursor = 0) => {
        const one = commands.get(id)!;
        const out = Buffer.from(one.stdout), err = Buffer.from(one.stderr);
        return { stdout: out.subarray(cursor).toString(), stderr: err.subarray(stderrCursor).toString(), cursor: out.length, stderrCursor: err.length, done: one.finished, exitCode: one.exitCode, truncated: false };
      },
      cancel: async (id: string) => { const one = commands.get(id)!; if (one.finished) return false; one.end({ exitCode: undefined, cancelled: true, timedOut: false }); return true; },
    },
  };
}
const memoryStore = <T>(beforeWrite?: (row: T) => void) => {
  const rows = new Map<string, T>();
  return { rows, store: { put: async (row: { id: string; value: T }) => { beforeWrite?.(row.value); rows.set(row.id, row.value); return { at: 1 }; }, list: async () => [...rows.values()].map((value) => ({ value, at: 1 })) } as never };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let clock = 1_000;
const now = async () => clock;

describe("后台命令属于会话：有上限、能等、能停、跨重启", () => {
  it("每个会话同时有上限；等它结束不用问；按字样等输出；超时和打断都说清楚；停掉记为 stopped", async () => {
    const fake = fakeHost(), kept = memoryStore<unknown>();
    const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now, limits: { outliveRun: true, maxPerSession: 2 }, store: kept.store });
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    const events: string[] = [];
    registry.subscribe((event) => events.push(`${event.type}:${event.task.id}:${event.task.state}`));
    for (const id of ["c1", "c2"]) { fake.add(id); registry.admit(a)(); registry.started({ id, session: a, summary: `sh ${id}` }, clock); }
    expect(() => registry.admit(a)).toThrow(/at most 2/);
    registry.admit(b)();
    // Waiting for an end: nothing asks in the meantime, and the end answers it.
    const ending = registry.wait({ ids: ["c1"], until: "exit", timeoutMs: 5_000 });
    fake.commands.get("c1")!.stdout = "all tests passed\n";
    fake.commands.get("c1")!.end({ exitCode: 0, cancelled: false, timedOut: false });
    const ended = await ending;
    expect(ended.changed.map((one) => [one.task.id, one.task.state, one.task.exitCode])).toEqual([["c1", "succeeded", 0]]);
    // An ended command answers at once, and frees its place.
    expect((await registry.wait({ ids: ["c1"], until: "exit", timeoutMs: 5_000 })).changed[0]!.task.state).toBe("succeeded");
    fake.add("c3"); registry.admit(a)(); registry.started({ id: "c3", session: a, summary: "sh dev" }, clock);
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
    const again = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fakeHost().host, now, store: kept.store });
    await again.hydrate(3_000);
    expect(again.list({ session: "a" }).map((task: BackgroundTask) => [task.id, task.state])).toEqual([["c1", "succeeded"], ["c2", "stopped"], ["c3", "interrupted"]]);
    expect(again.get("c3")!.endedAtMs).toBe(3_000);
  }, 20_000);
});

describe("后台命令的上限可配：默认放宽，不成数的回默认，超长输出留最新一段", () => {
  it("进程退出后读钟失败也归还会话额度，保留真实回执，不补写时间", async () => {
    const fake = fakeHost();
    const kept = memoryStore<unknown>();
    const session = mintRef("session", "s");
    const registry = createBackgroundRegistry({
      patterns: createPatternExecutor(5000), host: fake.host, now: async () => { throw new Error("clock unavailable"); },
      limits: { maxPerSession: 1, outliveRun: true }, store: kept.store,
    });
    const task = fake.add("job");
    registry.started({ id: "job", session, summary: "work" }, clock);
    expect(() => registry.admit(session)).toThrow(/at most 1/);
    task.end({ exitCode: 7, cancelled: false, timedOut: false });
    await tick();
    await registry.flush();
    expect(registry.get("job")).toMatchObject({ state: "failed", exitCode: 7 });
    expect(registry.takeEnded(session.id)).toHaveLength(1);
    expect(kept.rows.get("job")).toMatchObject({ state: "failed", exitCode: 7 });
    expect(kept.rows.get("job")).not.toHaveProperty("endedAtMs");
    registry.admit(session)();
    registry.close(clock);
  });

  it("启动占用额度，启动失败归还，不能以重复释放放行更多命令，重启不占用", async () => {
    const fake = fakeHost();
    const store = memoryStore<unknown>().store;
    const create = () => createBackgroundRegistry({
      patterns: createPatternExecutor(5000), host: fake.host, now, store, limits: { maxPerSession: 1, outliveRun: true },
    });
    const registry = create();
    const a = mintRef("session", "a");
    const abort = registry.admit(a);
    expect(() => registry.admit(a)).toThrow(/at most 1/);
    registry.admit(mintRef("session", "b"))();
    abort();
    const release = registry.admit(a);
    abort();
    expect(() => registry.admit(a)).toThrow(/at most 1/);
    fake.add("job");
    release();
    registry.started({ id: "job", session: a, summary: "sh" }, clock);
    release();
    expect(() => registry.admit(a)).toThrow(/at most 1/);
    await registry.flush();
    const again = create();
    await again.hydrate(clock + 1);
    expect(again.get("job")?.state).toBe("interrupted");
    again.admit(a)();
    again.close(clock + 2);
    registry.close(clock + 2);
    expect(() => registry.admit(a)).toThrow();
    expect(() => registry.started({ id: "late", session: a, summary: "sh" }, clock + 3)).toThrow();
    expect(registry.get("late")).toBeUndefined();
  });

  it("默认不限制后台命令数；看一眼（peek）既看 stdout 也看 stderr；交回的输出按配置留尾巴", async () => {
    const fake = fakeHost();
    const roomy = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now });
    const a = mintRef("session", "a");
    for (let i = 0; i < 33; i += 1) { fake.add(`d${String(i)}`); roomy.admit(a)(); roomy.started({ id: `d${String(i)}`, session: a, summary: "sh" }, clock); }
    expect(roomy.list({ session: a.id, running: true })).toHaveLength(33);
    // A failing build prints its error on stderr: a look at the command sees it, and a match finds it there.
    fake.commands.get("d0")!.stdout = "compiling…\n";
    fake.commands.get("d0")!.stderr = "error TS2322: bad type\n";
    expect(await roomy.peek("d0", 0, /error TS\d+/)).toMatchObject({ matched: "error TS2322: bad type", text: expect.stringContaining("compiling…") });
    expect(await roomy.peek("d0", 0, /error TS\d+/)).toMatchObject({ text: expect.stringContaining("error TS2322") });

    const tight = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now, limits: { outliveRun: false, maxPerSession: 1.7, maxWaitOutputChars: 8 } });
    fake.add("t1"); tight.admit(a)(); tight.started({ id: "t1", session: a, summary: "sh" }, clock);
    expect(() => tight.admit(a)).toThrow(/at most 1\)/);
    fake.commands.get("t1")!.stdout = "0123456789abcdef";
    expect((await tight.peek("t1", 0))?.text).toBe("…89abcdef");

    fake.commands.get("t1")!.stdout = "😊1234567";
    expect(await tight.peek("t1", 0, /123/)).toMatchObject({ text: "…1234567", matched: "…1234567" });
    const nonsense = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now, limits: { outliveRun: false, maxPerSession: Number.POSITIVE_INFINITY, maxWaitOutputChars: -3 } });
    for (let i = 0; i < 16; i += 1) nonsense.started({ id: `d${String(i)}`, session: a, summary: "sh" }, clock);
    expect(() => nonsense.admit(a)()).not.toThrow();
    fake.commands.get("t1")!.stdout = "x".repeat(40_000);
    nonsense.started({ id: "t1", session: mintRef("session", "b"), summary: "sh" }, clock);
    expect((await nonsense.peek("t1", 0))?.text).toHaveLength(32_001);
  });
});

it("合法分组可重复，App 给的标志保留且不修改其 lastIndex", async () => {
  const fake = fakeHost();
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now });
  const one = fake.add("pattern");
  registry.started({ id: "pattern", session: mintRef("session", "p"), summary: "build" }, clock);
  one.stdout = "no\nReady12READY34\n";
  const match = /^(?:ready\d+)+$/gi;
  match.lastIndex = 4;
  try {
    expect(await registry.peek("pattern", 0, match)).toMatchObject({ matched: "Ready12READY34" });
    const found = await registry.wait({ ids: ["pattern"], until: "output", match, timeoutMs: 5000 });
    expect(found.changed[0]?.output?.matched).toBe("Ready12READY34");
    expect(match.lastIndex).toBe(4);
  } finally { registry.close(clock); }
});

describe("stderr 有自己的起点：给了游标的等待，旧 stderr 不算新输出", () => {
  it("进程内等待、查看与停泊等待都只看起点之后的 stderr；窗口滑动后位置不漂", async () => {
    const fake = fakeHost();
    const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now });
    const a = mintRef("session", "a");
    const one = fake.add("c"); registry.started({ id: "c", session: a, summary: "sh build" }, clock);
    one.stdout = "line1\n"; one.stderr = "error: old\n";
    // From the stdout cursor: the stderr already there is old, so nothing new comes and the wait times out.
    const quiet = await registry.wait({ ids: ["c"], until: "output", match: /error/, cursor: 6, timeoutMs: 50 });
    expect([quiet.timedOut, quiet.changed]).toEqual([true, []]);
    // Without a cursor everything counts, stderr too (as before).
    expect((await registry.wait({ ids: ["c"], until: "output", match: /error/, timeoutMs: 5000 })).changed[0]?.output?.matched).toBe("error: old");
    // peek: from a stderr position handed back by an earlier look, only what came after.
    const mark = (await registry.peek("c", 6))!.stderrCursor;
    expect(mark).toBe(new TextEncoder().encode("error: old\n").length);
    expect((await registry.peek("c", 6, /error/, mark))?.matched).toBeUndefined();
    one.stderr += "error: new\n";
    expect((await registry.peek("c", 6, /error/, mark))?.matched).toBe("error: new");

    // A parked wait registered with a stdout cursor records where stderr stood: old stderr does not satisfy it.
    const commandOutput = vi.fn(registry.peek.bind(registry));
    const waits = createWaitRegistry({
      onCommandExitObserved: registry.acknowledgeExit,
      newId: () => "w-err", now, limits: { maxDeadlineMs: 600_000, maxConditions: 4, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: { arm: async () => undefined, settle: async () => undefined, prepareStepCancellation: () => async () => undefined },
      sources: {
        command: (id) => registry.get(id), commandOutput,
        envelope: () => undefined, replyTo: () => undefined, node: () => undefined, pending: () => undefined, holds: () => true,
      },
    });
    const armed = await waits.arm({ session: a, by: "app", reason: "等新报错", arrangement: {
      scope: { kind: "board-step" as const, board: "p", node: "s", generation: 1 }, on: [{ kind: "command", task: "c", until: "output", match: "(?:err[o]+r)+", cursor: 6 }],
      mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: clock + 60_000, autoContinue: true,
    } }, clock);
    expect(armed.wait.state).toBe("waiting");
    expect(commandOutput).toHaveBeenCalledTimes(1);
    expect(armed.wait.on[0]).toMatchObject({ stderrCursor: new TextEncoder().encode("error: old\nerror: new\n").length });
    await waits.check(clock);
    expect(waits.get("w-err")?.state).toBe("waiting");
    // The Host's window slides (old bytes dropped): the recorded position still points past what was seen.
    const dropped = new TextEncoder().encode("error: old\n").length;
    const read = fake.host.read;
    fake.host.read = async (id: string, cursor = 0, stderrCursor = 0) => ({ ...(await read(id, cursor, Math.max(stderrCursor, dropped))), stderrDroppedBytes: Math.max(0, dropped - stderrCursor) });
    await waits.check(clock);
    expect(waits.get("w-err")?.state).toBe("waiting");
    one.stderr += "error: fresh\n";
    await waits.check(clock);
    const seen = waits.get("w-err")!;
    expect(seen.observations[0]?.output).toEqual({ cursor: 6, stderrCursor: 35, done: false, droppedBytes: 0, stderrDroppedBytes: 0 });
    expect(describeWait(seen)).toContain("cursor 6 stderrCursor 35");
    expect(waits.get("w-err")?.observations[0]?.fact).toBe("command-output");
    expect(waits.get("w-err")).toMatchObject({ state: "satisfied", observations: [{ status: "satisfied", note: "matched: error: fresh" }] });
    one.end({ exitCode: 22, timedOut: false, cancelled: false });
    await registry.wait({ ids: ["c"], until: "exit", timeoutMs: 5_000 });
    expect(registry.takeEnded("other")).toEqual([]);
    expect(registry.takeEnded(a.id)).toMatchObject([{ id: "c", state: "failed", exitCode: 22 }]);
    expect(registry.takeEnded(a.id)).toEqual([]);
    expect(registry.get("c")?.exitCode).toBe(22);
    waits.close();
  });
});

describe("等待（统一协作合同）：步骤上的一组条件、四态观察、按组判定，等待是结果的权威", () => {
  type Seen = { state: "open" | "settled" | "expired" | "cancelled"; kind: string; session?: string; denied?: true };
  const setup = (onRead?: (id: string) => Promise<void>) => {
    const tasks = new Map<string, BackgroundTask>(), envelopes = new Map<string, { state: string; from: string; to: string }>();
    const replies = new Map<string, { id: string; atMs?: number }>();
    const nodes = new Map<string, { state: "running" | "succeeded" | "failed" | "cancelled" | "needs-reconciliation" | "waiting"; holder?: string; endedAtMs?: number }>();
    const questions = new Map<string, Seen>();
    const output = new Map<string, string>();
    const related = new Map<string, ReadonlySet<string>>();
    /** The App's board rule, as `session/board` pairs it refuses to read. */
    const unreadable = new Set<string>();
    const peeked: string[] = [];
    const kept = memoryStore<unknown>();
    /** What the registry asked of the board, in order. */
    const board: string[] = [];
    let failBoardArm = false;
    /** Waits whose step no longer holds them (handed over, or arming another). */
    const dropped = new Set<string>();
    let n = 0;
    const make = (store = kept.store, readClock = now) => createWaitRegistry({
      newId: () => `w${String(++n)}`, now: readClock, store,
      limits: { maxDeadlineMs: 10_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: {
        arm: async ({ scope, wait }) => {
          if (failBoardArm) throw Object.assign(new Error("already armed"), { code: "WAIT_ALREADY_ARMED" });
          board.push(`arm ${scope.board}/${scope.node} ${wait.id}`);
        },
        settle: async ({ board: id, node, wait, outcome, onFailure }) => { board.push(`settle ${id}/${node} ${wait.id} ${outcome} ${onFailure}`); },
        prepareStepCancellation: ({ board: id, node }) => async () => { board.push(`cancel ${id}/${node}`); },
      },
      sources: {
        command: (id) => tasks.get(id),
        commandOutput: async (id, cursor, match) => {
          await onRead?.(id);
          peeked.push(id);
          const text = (output.get(id) ?? "").slice(cursor);
          const line = match === undefined ? (text ? "" : undefined) : text.split("\n").find((one) => match.test(one));
          return { text, cursor: (output.get(id) ?? "").length, stderrCursor: 0, done: false, ...(line === undefined ? {} : { matched: line }) };
        },
        envelope: (id) => envelopes.get(id),
        replyTo: (id) => replies.get(id),
        node: (b, id) => nodes.get(`${b}/${id}`),
        pending: (id) => questions.get(id),
        holds: (_board, _node, wait) => !dropped.has(wait),
        related: (session) => related.get(session) ?? new Set([session]),
        readsBoard: (session, b) => !unreadable.has(`${session}/${b}`),
      },
    });
    const task = (id: string, state: BackgroundTask["state"], exitCode?: number, endedAtMs?: number): void => {
      tasks.set(id, { id, session: mintRef("session", "a"), summary: `npm ${id}`, state, ...(exitCode === undefined ? {} : { exitCode }), startedAtMs: 1,
        ...(endedAtMs === undefined ? {} : { endedAtMs }) });
    };
    const arrangement = (on: WaitCondition[], extra: Partial<BoardArrangement> = {}): BoardArrangement => ({
      scope: { kind: "board-step" as const, board: "p", node: "step", generation: 1 }, on, mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
      autoContinue: true, ...extra,
    });
    return { tasks, envelopes, replies, nodes, questions, output, related, unreadable, peeked, kept, board, make, task, arrangement, dropped, failArm: (on: boolean) => { failBoardArm = on; } };
  };

  it.each([
    [["running", "succeeded"], "waiting"],
    [["succeeded", "succeeded"], "satisfied"],
    [["running", "failed"], "failed"],
    [["running", "cancelled"], "waiting"],
    [["succeeded", "cancelled"], "satisfied"],
    [["cancelled", "cancelled"], "failed"],
    [["cancelled", "needs-reconciliation"], "needs-reconciliation"],
  ] as const)("派出去的几份活等齐（early）：%s → %s；谁登记的都一样，不加 early 照各自的判定", async (states, expected) => {
    const world = setup(), registry = world.make();
    try {
      states.forEach((state, index) => { world.nodes.set(`p/part-${index}`, { state }); });
      const on = states.map((_, index) => ({ kind: "node" as const, board: "p", node: `part-${index}`, asks: { since: clock } }));
      for (const by of ["agent", "app"] as const) {
        const { wait } = await registry.arm({ session: mintRef("session", "a"), by, reason: "parts",
          arrangement: world.arrangement(on, { mode: "all", until: "settled", early: true, onFailure: "continue" }) }, clock);
        expect([by, wait.state]).toEqual([by, expected]);
      }
      const plain = await registry.arm({ session: mintRef("session", "a"), reason: "parts",
        arrangement: world.arrangement(on, { mode: "any", until: "settled", onFailure: "continue" }) }, clock);
      expect(plain.wait.state).toBe(states.some(one => one === "succeeded") ? "satisfied" : "failed");
    } finally { registry.close(); }
  });

  it("early 只属于等齐：别的组合一律拒绝，什么都不登记", async () => {
    const world = setup(), registry = world.make();
    try {
      world.nodes.set("p/part", { state: "running" });
      for (const extra of [{ mode: "any", until: "settled", early: true }, { mode: "all", until: "success", early: true }, { mode: "all", until: "settled", early: false }]) {
        await expect(registry.arm({ session: mintRef("session", "a"), reason: "parts",
          arrangement: world.arrangement([{ kind: "node", board: "p", node: "part" }], extra as never) }, clock)).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
      }
      expect(registry.list()).toEqual([]);
    } finally { registry.close(); }
  });

  it.each(["initial", "cursor", "restart"] as const)("任一命令成功即可结算，不被旁路慢读阻塞 %s", async phase => {
    const slow = Promise.withResolvers<void>();
    let checking = phase !== "restart";
    const world = setup(async id => { if (id === "slow" && checking) await slow.promise; });
    for (const id of ["slow", "fast"]) world.task(id, "running");
    const ready = () => world.output.set("fast", "READY\n");
    if (checking) ready();
    let waits = world.make();
    try {
      const arrangement = world.arrangement(["slow", "fast"].map(task => ({
        kind: "command" as const, task, until: "output" as const, match: "^READY$",
        ...(phase === "cursor" ? { cursor: 0 } : {}),
      })), { mode: "any" });
      const run = async () => {
        const armed = await waits.arm({ session: mintRef("session", "a"), reason: "ready", arrangement }, clock);
        if (phase === "restart") {
          expect(armed.wait.state).toBe("waiting");
          waits.close();
          waits = world.make();
          await waits.hydrate();
          checking = true;
          ready();
          await waits.check(clock);
        }
        return waits.get(armed.wait.ref.id);
      };
      const outcome = await Promise.race([run(), new Promise(resolve => setImmediate(() => resolve("blocked")))]);
      expect(outcome).toMatchObject({ state: "satisfied", observations: [
        { status: "pending" }, { status: "satisfied", fact: "command-output" },
      ] });
      const committed = structuredClone(outcome);
      const effects = [...world.board];
      world.output.set("slow", "READY\n");
      slow.resolve();
      await tick();
      await waits.check(clock);
      expect(waits.get((committed as { ref: { id: string } }).ref.id)).toEqual(committed);
      expect(world.board).toEqual(effects);
    } finally { slow.resolve(); waits.close(); }
  });

  it("未完成的全部等待在关闭前不会误判，关闭能结束在途读取", async () => {
    const slow = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
    const world = setup(async id => { if (id === "slow") { entered.resolve(); await slow.promise; } });
    for (const id of ["fast", "slow"]) world.task(id, "running");
    world.output.set("fast", "READY");
    const waits = world.make();
    const arrangement = world.arrangement(["fast", "slow"].map(task => ({
      kind: "command" as const, task, until: "output" as const, match: "READY",
    })));
    try {
      const result = waits.arm({ session: mintRef("session", "a"), arrangement, reason: "all" }, clock);
      await entered.promise;
      await tick();
      expect(world.board).toHaveLength(1);
      waits.close();
      await expect(result).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
      slow.resolve();
      await tick();
      expect(world.board).toHaveLength(1);
    } finally { slow.resolve(); waits.close(); }
  });

  it.each(["any", "all"] as const)("未命中的 %s 读取不会拖过调用者的截止", async mode => {
    const slow = Promise.withResolvers<void>();
    const world = setup(async id => { if (id === "slow") await slow.promise; });
    for (const id of ["slow", "other"]) world.task(id, "running");
    vi.useFakeTimers({ now: clock });
    const waits = world.make(undefined, async () => Date.now());
    try {
      const arrangement = world.arrangement(["slow", "other"].map(task => ({
        kind: "command" as const, task, until: "output" as const, match: "READY",
      })), { mode, deadlineMs: clock + 5 });
      const pending = waits.arm({ session: mintRef("session", "a"), reason: "deadline", arrangement }, clock);
      await vi.advanceTimersByTimeAsync(6);
      const result = await Promise.race([pending, Promise.resolve(undefined)]);
      slow.resolve();
      const armed = await pending;
      expect(result?.wait.state).toBe("expired");
      world.output.set("slow", "READY");
      await vi.advanceTimersByTimeAsync(5);
      expect(waits.get(armed.wait.ref.id)?.state).toBe("expired");
    } finally { slow.resolve(); waits.close(); vi.useRealTimers(); }
  });

  it.each(["frozen", "unavailable"])("物理定时器只中断慢读，不能替 Host 判定过期 %s", async mode => {
    vi.useFakeTimers({ now: clock });
    const slow = Promise.withResolvers<void>();
    const world = setup(async () => { await slow.promise; });
    world.task("slow", "running");
    let recovered = false;
    const waits = world.make(undefined, async () => {
      if (!recovered && mode === "unavailable") throw new Error("clock down");
      return recovered ? clock + 60 : clock;
    });
    try {
      const arrangement = world.arrangement([{ kind: "command", task: "slow", until: "output" }], { deadlineMs: clock + 5 });
      const pending = waits.arm({ session: mintRef("session", "a"), reason: "deadline", arrangement }, clock);
      await vi.advanceTimersByTimeAsync(6);
      const { wait } = await pending;
      expect(wait.state).toBe("waiting");
      expect(world.kept.rows.get(wait.ref.id)).toMatchObject({ state: "waiting" });
      recovered = true;
      await vi.advanceTimersByTimeAsync(1001);
      expect(waits.get(wait.ref.id)).toMatchObject({ state: "expired", settledAtMs: clock + 60 });
    } finally { slow.resolve(); waits.close(); vi.useRealTimers(); }
  });

  it("没有截止时取消也能停止卡住的复查，迟到命中无权继续", async () => {
    const slow = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
    let blocked = false;
    const world = setup(async () => { if (blocked) { entered.resolve(); await slow.promise; } });
    world.task("slow", "running");
    const waits = world.make();
    try {
      const armed = await waits.arm({ session: mintRef("session", "a"), reason: "cancel",
        arrangement: world.arrangement([{ kind: "command", task: "slow", until: "output", match: "READY" }]) }, clock);
      blocked = true;
      const checking = waits.check(clock);
      await entered.promise;
      const pending = waits.cancel(armed.wait.ref.id, clock);
      const result = await Promise.race([pending, new Promise<undefined>(resolve => setImmediate(() => resolve(undefined)))]);
      slow.resolve();
      await checking;
      await pending;
      expect(result?.state).toBe("cancelled");
      world.output.set("slow", "READY");
      await tick();
      expect(waits.get(armed.wait.ref.id)?.state).toBe("cancelled");
    } finally { slow.resolve(); waits.close(); }
  });

  it("登记时取不到输出起点，不能后移游标而漏报登记后的内容", async () => {
    const world = setup(async () => { throw new Error("Output unavailable"); });
    world.task("build", "running");
    const waits = world.make();
    try {
      const arrangement = world.arrangement([{ kind: "command", task: "build", until: "output", cursor: 0, match: "READY" }]);
      await expect(waits.arm({ session: mintRef("session", "a"), reason: "ready", arrangement }, clock))
        .rejects.toMatchObject({ code: "WORKSPACE_READ_FAILED" });
      expect(world.board).toEqual([]);
      expect(waits.list()).toEqual([]);
    } finally { waits.close(); }
  });

  it.each(["queued", "immediate"])("取消不会被排队复查再次挂起 %s", async phase => {
    const slow = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
    let checking = false, reads = 0;
    const world = setup(async () => { if (checking) { reads++; entered.resolve(); await slow.promise; } });
    world.task("build", "running");
    const waits = world.make();
    const arrangement = world.arrangement([{ kind: "command", task: "build", until: "output", match: "READY" }]);
    try {
      const { wait } = await waits.arm({ session: mintRef("session", "a"), reason: "wait", arrangement }, clock);
      checking = true;
      const first = waits.check(clock);
      if (phase === "queued") await entered.promise;
      const second = waits.check(clock);
      const cancel = waits.cancel(wait.ref.id, clock);
      const pending = Promise.all([first, second, cancel]);
      const result = await Promise.race([pending, new Promise<undefined>(resolve => setImmediate(() => resolve(undefined)))]);
      slow.resolve();
      await pending;
      expect(result?.[2].state).toBe("cancelled");
      expect(reads).toBeLessThanOrEqual(1);
    } finally { slow.resolve(); waits.close(); }
  });

  it("同一轮多个登记各自观察，先满足的一条可以先结算", async () => {
    const stall = Promise.withResolvers<void>(), firstRead = Promise.withResolvers<void>();
    let checking = false;
    const world = setup(async id => {
      if (checking && id === "first") { firstRead.resolve(); await stall.promise; }
    });
    const waits = world.make();
    try {
      const arm = async (task: string) => {
        world.task(task, "running");
        const arrangement = world.arrangement([{ kind: "command", task, until: "output", match: "READY" }], {
          deadlineMs: clock + 1000, scope: { kind: "board-step" as const, board: "p", node: task, generation: 1 },
        });
        return (await waits.arm({ session: mintRef("session", "a"), reason: "ready", arrangement }, clock)).wait;
      };
      const first = await arm("first"), second = await arm("second");
      checking = true;
      world.output.set("second", "READY\n");
      const pass = waits.check(clock);
      await firstRead.promise;
      await tick();
      const before = waits.get(second.ref.id)?.state;
      stall.resolve();
      await pass;
      expect(before).toBe("satisfied");
      expect(waits.get(first.ref.id)?.state).toBe("waiting");
    } finally { stall.resolve(); waits.close(); }
  });

  it.each([false, true])("第一次自动复查有一条命令未返回，其他等待仍会再次唤醒，包括另有更远的截止 %s", async later => {
    vi.useFakeTimers();
    const stall = Promise.withResolvers<void>();
    let checking = false, slowReads = 0, fastReads = 0;
    const world = setup(async id => {
      if (!checking) return;
      if (id === "fast") { fastReads++; if (later && fastReads === 1) await tick(); }
      else { slowReads++; await stall.promise; }
    });
    const waits = world.make();
    try {
      for (const task of ["slow", "fast"]) {
        world.task(task, "running");
        const arrangement = world.arrangement([{ kind: "command", task, until: "output", match: "READY" }], {
          scope: { kind: "board-step" as const, board: "p", node: task, generation: 1 },
        });
        await waits.arm({ session: mintRef("session", "a"), reason: task, arrangement }, clock);
      }
      if (later) {
        world.task("third", "running");
        await waits.arm({ session: mintRef("session", "a"), reason: "exit",
          arrangement: world.arrangement([{ kind: "command", task: "third", until: "exit" }], {
            scope: { kind: "board-step" as const, board: "p", node: "third", generation: 1 }, deadlineMs: clock + 9000,
          }) }, clock);
      }
      checking = true;
      await vi.advanceTimersByTimeAsync(1010);
      expect(fastReads).toBe(1);
      world.output.set("fast", "READY");
      await vi.advanceTimersByTimeAsync(1000);
      expect(waits.list().find(wait => wait.reason === "fast")?.state).toBe("satisfied");
      expect(slowReads).toBe(1);
    } finally { stall.resolve(); waits.close(); vi.useRealTimers(); }
  });

  it.each([false, true])("挂起已落盘，下一次调度取时短暂失败不改变登记结果也不漏掉后续输出，已有远期截止 %s", async later => {
    vi.useFakeTimers({ now: clock });
    const world = setup();
    let unavailable = false;
    const waits = world.make(undefined, async () => {
      if (unavailable) throw new Error("temporary clock failure");
      return Date.now();
    });
    try {
      if (later) {
        world.task("long", "running");
        await waits.arm({ session: mintRef("session", "a"), reason: "long", arrangement: world.arrangement(
          [{ kind: "command", task: "long", until: "exit" }], {
            scope: { kind: "board-step" as const, board: "p", node: "long", generation: 1 }, deadlineMs: clock + 9000,
          }) }, clock);
      }
      unavailable = true;
      world.task("fast", "running");
      const arrangement = world.arrangement([{ kind: "command", task: "fast", until: "output", match: "READY" }]);
      const { wait } = await waits.arm({ session: mintRef("session", "a"), reason: "fast", arrangement }, clock);
      expect(wait.state).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1010);
      unavailable = false;
      world.output.set("fast", "READY");
      await vi.advanceTimersByTimeAsync(1000);
      expect(waits.get(wait.ref.id)?.state).toBe("satisfied");
    } finally { waits.close(); vi.useRealTimers(); }
  });

  it("旧轮慢读恢复不推迟其他等待已排好的观察，按真实经过的时间检查截止", async () => {
    vi.useFakeTimers({ now: clock });
    const stall = Promise.withResolvers<void>();
    let checking = false;
    const world = setup(async id => { if (checking && id === "slow") await stall.promise; });
    const waits = world.make(undefined, async () => Date.now());
    try {
      for (const task of ["slow", "fast"]) {
        world.task(task, "running");
        const arrangement = world.arrangement([{ kind: "command", task, until: "output", match: "READY" }], {
          scope: { kind: "board-step" as const, board: "p", node: task, generation: 1 },
          ...(task === "fast" && { deadlineMs: clock + 3100 }),
        });
        await waits.arm({ session: mintRef("session", "a"), reason: task, arrangement }, clock);
      }
      checking = true;
      await vi.advanceTimersByTimeAsync(2900);
      stall.resolve();
      await vi.advanceTimersByTimeAsync(50);
      world.output.set("fast", "READY");
      await vi.advanceTimersByTimeAsync(1000);
      expect(waits.list().find(one => one.reason === "fast")).toMatchObject({ state: "satisfied", settledAtMs: clock + 3000 });
    } finally { stall.resolve(); waits.close(); vi.useRealTimers(); }
  });

  it("截止结算写入失败会重试，存储未恢复期间不循环空转", async () => {
    vi.useFakeTimers({ now: clock });
    const world = setup();
    let failedWrites = 0, busy = true;
    const kept = memoryStore<{ state: string }>(row => {
      if (row.state === "expired" && busy) { failedWrites++; throw new Error("disk busy"); }
    });
    const waits = world.make(kept.store, async () => Date.now());
    try {
      world.task("job", "running");
      const arrangement = world.arrangement([{ kind: "command", task: "job", until: "exit" }], { deadlineMs: clock + 10 });
      const { wait } = await waits.arm({ session: mintRef("session", "a"), reason: "job", arrangement }, clock);
      await vi.advanceTimersByTimeAsync(100);
      expect(failedWrites).toBe(1);
      expect(waits.get(wait.ref.id)?.state).toBe("waiting");
      busy = false;
      await vi.advanceTimersByTimeAsync(1000);
      expect(waits.get(wait.ref.id)?.state).toBe("expired");
      expect(kept.rows.get(wait.ref.id)?.state).toBe("expired");
    } finally { waits.close(); vi.useRealTimers(); }
  });

  it("取消未提交时不丢原等待，重新检查仍能满足", async () => {
    const world = setup();
    world.task("build", "running");
    const store = memoryStore<{ state: string }>(row => {
      if (row.state === "cancelled") throw new Error("disk busy");
    });
    const writes = store.rows;
    const waits = world.make(store.store);
    try {
      const { wait } = await waits.arm({ session: mintRef("session", "a"), reason: "build",
        arrangement: world.arrangement([{ kind: "command", task: "build", until: "output", match: "READY" }]) }, clock);
      await expect(waits.cancel(wait.ref.id, clock)).rejects.toThrow("disk busy");
      expect(writes.get(wait.ref.id)).toMatchObject({ state: "waiting" });
      world.output.set("build", "READY");
      await waits.check(clock);
      expect(writes.get(wait.ref.id)).toMatchObject({ state: "satisfied" });
    } finally { waits.close(); }
  });

  it("RR-05 组判定：all/any 等成功；all + settled 等每一个落定，any + settled 先落定的那个就定；unknown 永远不算成功也不算失败", () => {
    expect(judgeWait("all", "success", ["satisfied", "satisfied"])).toBe("satisfied");
    expect(judgeWait("all", "success", ["satisfied", "failed"])).toBe("failed");
    expect(judgeWait("all", "success", ["satisfied", "pending"])).toBe("waiting");
    expect(judgeWait("any", "success", ["pending", "satisfied"])).toBe("satisfied");
    expect(judgeWait("any", "success", ["failed", "failed"])).toBe("failed");
    expect(judgeWait("any", "success", ["failed", "unknown"])).toBe("waiting");
    expect(judgeWait("all", "settled", ["satisfied", "failed"])).toBe("failed");
    expect(judgeWait("all", "settled", ["satisfied", "satisfied"])).toBe("satisfied");
    expect(judgeWait("all", "settled", ["satisfied", "unknown"])).toBe("waiting");
    expect(judgeWait("any", "settled", ["satisfied", "unknown"])).toBe("satisfied");
    expect(judgeWait("any", "settled", ["failed", "pending"])).toBe("failed");
    expect(judgeWait("any", "settled", ["failed", "satisfied"])).toBe("satisfied");
    expect(judgeWait("any", "settled", ["unknown", "pending"])).toBe("waiting");
  });

  it("C-11：一次 Run 的命令、请求、问题等待只能落在自己会话与其派出链上，别的会话的一律当作不存在、一个字不读；别的板上的步骤按 App 的板规则（T4）", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a");
    world.related.set("a", new Set(["a", "a-child"]));
    const command = (id: string, session: string) => world.tasks.set(id, { id, session: mintRef("session", session), summary: `npm ${id}`, state: "running", startedAtMs: 1 });
    command("theirs", "b"); command("own", "a"); command("kid", "a-child");
    world.output.set("theirs", "TOKEN=other-session-secret\n");
    world.envelopes.set("e-b", { state: "delivered", from: "b", to: "c" });
    world.questions.set("q-b", { kind: "questionnaire", state: "open", session: "b" });
    world.nodes.set("foreign/step", { state: "succeeded", holder: "b" });
    world.nodes.set("closed/step", { state: "running", holder: "b" });
    world.unreadable.add("a/closed");
    world.nodes.set("p/handed", { state: "running", holder: "b" });
    const byRun = (on: WaitCondition) => waits.arm({ session: a, by: "agent", arrangement: world.arrangement([on]), reason: "wait" }, clock);
    for (const [on, said] of [
      [{ kind: "command", task: "theirs", until: "output", match: "TOKEN=.*" }, "There is no background command theirs."],
      [{ kind: "envelope", envelope: mintRef("envelope", "e-b") }, "There is no envelope e-b."],
      [{ kind: "pending", pending: { ...mintRef("pending", "q-b"), revision: 1 } }, "There is no question q-b."],
    ] as const) {
      const refused = await byRun(on as WaitCondition).then(() => undefined, (error: { code?: string; message?: string }) => error);
      expect(refused).toMatchObject({ code: "WAIT_CONDITION_INVALID" });
      expect(refused?.message).toContain(said);
      expect(refused?.message).not.toContain("other-session-secret");
    }
    // A step on a board the App's rule does not let this session read: refused as such, nothing armed.
    const closed = await byRun({ kind: "node", board: "closed", node: "step" }).then(() => undefined, (error: { code?: string; message?: string }) => error);
    expect(closed).toMatchObject({ code: "TASKBOARD_ACCESS_DENIED" });
    expect(closed?.message).toContain("closed");
    expect(world.peeked).toEqual([]);
    expect(waits.list()).toEqual([]);
    // Its own command, a subagent's command, a step of its own board (even one handed to another session), and a step on
    // another board the rule lets it read (another session's, outside its lineage) still work.
    for (const on of [{ kind: "command", task: "own", until: "exit" }, { kind: "command", task: "kid", until: "exit" }, { kind: "node", board: "p", node: "handed" },
      { kind: "node", board: "foreign", node: "step" }] as const) {
      const armed = await byRun(on as WaitCondition);
      expect(["waiting", "satisfied"]).toContain(armed.wait.state);
    }
    // The App's own call is not limited: it is the trusted assembler.
    expect((await waits.arm({ session: a, by: "app", arrangement: world.arrangement([{ kind: "command", task: "theirs", until: "exit" }]), reason: "app" }, clock)).wait.state).toBe("waiting");
    waits.close();
  });

  it("登记按序写、每步等落盘：先板后等待再看一眼；写不下去就撤回板上的那一步，整次失败", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a");
    world.task("test", "running");
    const events: string[] = [];
    waits.subscribe((event) => events.push(`${event.type}:${event.wait.ref.id}:${event.wait.state}`));
    const { wait, already } = await waits.arm({ session: a, arrangement: world.arrangement([{ kind: "command", task: "test", until: "exit" }]), reason: "等测试跑完" }, clock);
    expect([wait.state, already, world.board]).toEqual(["waiting", false, ["arm p/step w1"]]);
    expect(world.kept.rows.has("w1")).toBe(true);
    // The board refuses (the step already waits): nothing is written.
    world.failArm(true);
    await expect(waits.arm({ session: a, arrangement: world.arrangement([{ kind: "command", task: "test", until: "exit" }]), reason: "再等一次" }, clock)).rejects.toThrow(/already armed/);
    expect(world.kept.rows.has("w2")).toBe(false);
    world.failArm(false);
    // The wait cannot be written: the board's step is undone (cancelled), and the call fails.
    const broken = { put: async () => { throw new Error("disk full"); }, list: async () => [] } as never;
    const onBroken = world.make(broken);
    await expect(onBroken.arm({ session: a, arrangement: world.arrangement([{ kind: "command", task: "test", until: "exit" }]), reason: "x" }, clock)).rejects.toThrow(/disk full/);
    expect(world.board.at(-1)).toMatch(/^settle p\/step w\d+ cancelled block$/);
    expect(events).toEqual(["armed:w1:waiting", "observed:w1:waiting"]);
    waits.close(); onBroken.close();
  });

  it.each(["owner", "app", "relative"])("an observed exit is acknowledged only for the agent owner including on recovery, %s", async who => {
    const a = mintRef("session", "owner");
    const fake = fakeHost(), kept = memoryStore<unknown>(), archived = memoryStore<unknown>();
    const make = async () => {
      const background = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now, store: kept.store });
      await background.hydrate(clock);
      const waits = createWaitRegistry({ newId: () => "observed", now, store: archived.store,
        onCommandExitObserved: background.acknowledgeExit,
        board: { arm: async () => undefined, settle: async () => undefined, prepareStepCancellation: () => async () => undefined },
        sources: { related: () => new Set(["relative", "owner"]), command: background.get, commandOutput: background.peek, envelope: () => undefined, replyTo: () => undefined,
          node: () => undefined, pending: () => undefined, holds: () => true } });
      await waits.hydrate();
      return { background, waits };
    };
    const { background, waits } = await make();
    for (const id of ["one", "two"]) {
      const process = fake.add(id);
      background.started({ id, session: a, summary: "check" }, clock);
      process.end({ exitCode: 4, timedOut: false, cancelled: false });
      await background.wait({ ids: [id], until: "exit", timeoutMs: 5_000 });
    }
    const seen = await waits.arm({ session: who === "relative" ? mintRef("session", "relative") : a, by: who === "app" ? "app" : "agent", reason: "observe exit", arrangement: {
      scope: { kind: "board-step" as const, board: "p", node: "s", generation: 1 }, on: [{ kind: "command", task: "one", until: "exit" }],
      mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", autoContinue: true, ...(who === "app" && { afterwards: "end-step" as const }) } }, clock);
    expect(seen.wait.observations[0]).toMatchObject({ fact: "command-exit", status: "failed" });
    expect(background.takeEnded(a.id).map(item => item.id)).toEqual(who === "owner" ? ["two"] : ["one", "two"]);
    waits.close(); await background.flush();
    const restored = await make();
    expect(restored.waits.get("observed")?.state).toBe("failed");
    expect(restored.background.takeEnded(a.id).map(item => item.id)).toEqual(who === "owner" ? ["two"] : ["one", "two"]);
    restored.waits.close();
  });

  it("已经落定的当场交回、不让出，接续记 result-first；命令非零退出是 failed，按 onFailure 走", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a");
    world.task("lint", "succeeded", 0, 900);
    const done = await waits.arm({ session: a, arrangement: world.arrangement([{ kind: "command", task: "lint", until: "exit" }]), reason: "等 lint" }, clock);
    expect([done.already, done.wait.state, done.wait.observations[0]?.status, done.wait.observations[0]?.factAtMs]).toEqual([true, "satisfied", "satisfied", 900]);
    expect(world.board.at(-1)).toBe("settle p/step w1 result-first block");
    world.task("test", "running");
    const later = await waits.arm({ session: a, arrangement: world.arrangement([{ kind: "command", task: "test", until: "exit" }], { onFailure: "continue" }), reason: "等测试" }, clock);
    world.task("test", "failed", 1, clock + 1);
    await waits.check(clock + 1);
    const ended = waits.get(later.wait.ref.id)!;
    expect([ended.state, ended.observations[0]?.note]).toEqual(["failed", "failed (exit 1)"]);
    expect(world.board.at(-1)).toBe("settle p/step w2 failed continue");
    expect(describeWait(ended)).toContain("background command test (exit): failed (failed (exit 1))");
    waits.close();
  });

  it("四态：步骤、答复、问题各有 satisfied/failed/pending/unknown；审批不是等待条件", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a");
    world.nodes.set("p/other", { state: "running", holder: "b" });
    world.envelopes.set("e1", { state: "delivered", from: "a", to: "c" });
    world.questions.set("q1", { kind: "questionnaire", state: "open" });
    const all = await waits.arm({ session: a, reason: "等三样", arrangement: world.arrangement([
      { kind: "node", board: "p", node: "other" }, { kind: "envelope", envelope: mintRef("envelope", "e1") }, { kind: "pending", pending: { id: "q1", revision: 1 } },
    ]) }, clock);
    expect(all.wait.observations.map((one) => one.status)).toEqual(["pending", "pending", "pending"]);
    world.nodes.set("p/other", { state: "succeeded", holder: "b", endedAtMs: clock });
    world.replies.set("e1", { id: "e2" });
    world.questions.set("q1", { kind: "questionnaire", state: "settled" });
    await waits.check(clock);
    expect(waits.get(all.wait.ref.id)!.state).toBe("satisfied");
    expect(world.board.at(-1)).toBe("settle p/step w1 satisfied block");
    // An effect's approval can be waited on; settled without being given (denied) fails, by onFailure.
    world.questions.set("ap", { kind: "effect-approval", state: "open" });
    const approval = await waits.arm({ session: a, reason: "等批准", arrangement: world.arrangement([{ kind: "pending", pending: { id: "ap", revision: 1 } }], { scope: { kind: "board-step" as const, board: "p", node: "s-ap", generation: 1 } }) }, clock);
    expect(approval.wait.state).toBe("waiting");
    world.questions.set("ap", { kind: "effect-approval", state: "settled", denied: true });
    await waits.check(clock);
    expect([waits.get(approval.wait.ref.id)!.state, waits.get(approval.wait.ref.id)!.observations[0]]).toEqual(["failed", expect.objectContaining({ status: "failed", note: "denied" })]);
    // Gone, or needing reconciliation, is unknown: never satisfied, never failed.
    world.nodes.set("p/vanishing", { state: "running" });
    const gone = await waits.arm({ session: a, reason: "等它", arrangement: world.arrangement([{ kind: "node", board: "p", node: "vanishing" }]) }, clock);
    world.nodes.delete("p/vanishing");
    await waits.check(clock + 1);
    expect([waits.get(gone.wait.ref.id)!.state, waits.get(gone.wait.ref.id)!.observations[0]?.status]).toEqual(["waiting", "unknown"]);
    // A source that cannot be read is unknown too, and says so; the failure is not swallowed into "still pending".
    world.nodes.set("p/broken", { state: "running" });
    const broken = await waits.arm({ session: a, reason: "等它", arrangement: world.arrangement([{ kind: "node", board: "p", node: "broken" }], { scope: { kind: "board-step" as const, board: "p", node: "s2", generation: 1 } }) }, clock);
    world.nodes.set("p/broken", { get state(): "running" { throw new Error("disk read failed"); } });
    await waits.check(clock + 1);
    const seen = waits.get(broken.wait.ref.id)!.observations[0];
    expect([seen?.status, seen?.note]).toEqual(["unknown", "could not look: disk read failed"]);
    waits.close();
  });

  it("rejects mismatched question and envelope versions before arming the board", async () => {
    const world = setup(), waits = world.make(), session = mintRef("session", "a");
    world.questions.set("q", { state: "open", kind: "choice", session: "a" });
    world.envelopes.set("e", { state: "sent", from: "a", to: "b" });
    for (const on of [[{ kind: "pending", pending: { id: "q", revision: 2 } }],
      [{ kind: "envelope", envelope: { ...mintRef("envelope", "e"), revision: 2 } }]] as WaitCondition[][]) {
      await expect(waits.arm({ session, reason: "wait", arrangement: world.arrangement(on) }, clock)).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    }
    expect(world.board).toEqual([]);
    waits.close();
  });

  it.each([false, true])("an output match survives a moving window and a later exit, restart=%s", async restart => {
    const world = setup(), session = mintRef("session", "a");
    let waits = world.make();
    world.task("server", "running"); world.task("build", "running");
    const { wait } = await waits.arm({ session, reason: "wait", arrangement: world.arrangement([
      { kind: "command", task: "server", until: "output", match: "READY" },
      { kind: "command", task: "build", until: "exit" }]) }, clock);
    world.output.set("server", "READY");
    await waits.check(clock + 10);
    const matched = waits.get(wait.ref.id)?.observations[0];
    expect(matched).toMatchObject({ fact: "command-output", status: "satisfied", atMs: clock + 10 });
    world.output.delete("server");
    world.task("server", restart ? "interrupted" : "failed", 1, clock + 11);
    if (restart) { waits.close(); waits = world.make(); await waits.hydrate(); }
    world.task("build", "succeeded", 0, clock + 14);
    await waits.check(clock + 15);
    expect(waits.get(wait.ref.id)?.state).toBe("satisfied");
    expect(waits.get(wait.ref.id)?.observations[0]).toEqual(matched);
    waits.close();
  });

  it.each([true, false])("untimed answers and output count at expiry only with an on-time observation (%s)", async saw => {
    const world = setup(), waits = world.make(), session = mintRef("session", "a");
    world.questions.set("q", { state: "open", kind: "choice", session: "a" });
    world.task("msg", "running"); world.task("late-check", "running");
    const armed = await waits.arm({ session, reason: "wait", arrangement: world.arrangement([
      { kind: "pending", pending: { id: "q", revision: 1 } }, { kind: "command", task: "msg", until: "output", match: "READY" },
      { kind: "command", task: "late-check", until: "exit" }], { deadlineMs: clock + 100 }) }, clock);
    world.questions.set("q", { state: "settled", kind: "choice", session: "a" });
    world.output.set("msg", "READY");
    if (saw) await waits.check(clock + 50);
    world.task("late-check", "succeeded", 0, clock + 90);
    await waits.check(clock + 200);
    expect(waits.get(armed.wait.ref.id)?.state).toBe(saw ? "satisfied" : "expired");
    waits.close();
  });

  it.each(["initial", "ongoing"])("uses Host time when %s command output actually arrives", async phase => {
    const initial = clock;
    let waitForRead = phase === "initial";
    const world = setup(async () => {
      if (waitForRead) { await tick(); clock = initial + 200; world.output.set("slow", "READY"); }
    }), waits = world.make();
    world.task("slow", "running");
    try {
      const { wait } = await waits.arm({ session: mintRef("session", "a"), reason: "wait", arrangement: world.arrangement([
        { kind: "command", task: "slow", until: "output", match: "READY" }], { deadlineMs: initial + 100 }) }, clock);
      if (!waitForRead) { waitForRead = true; await waits.check(initial + 50); }
      expect(waits.get(wait.ref.id)).toMatchObject({ state: "expired", settledAtMs: initial + 200 });
    } finally { waits.close(); clock = initial; }
  });

  it("期限：截止前发生的算数；到期还 pending 是 expired，还 unknown 要对账；被截断的命令立刻要对账", async () => {
    const world = setup(), waits = world.make();
    const a = mintRef("session", "a");
    world.task("slow", "running");
    const pendingAtDeadline = await waits.arm({ session: a, reason: "等慢的", arrangement: world.arrangement([{ kind: "command", task: "slow", until: "exit" }], { deadlineMs: clock + 100 }) }, clock);
    await waits.check(clock + 101);
    expect(waits.get(pendingAtDeadline.wait.ref.id)!.state).toBe("expired");
    expect(world.board.at(-1)).toBe("settle p/step w1 expired block");
    // It happened before the deadline but is seen after it: it counts.
    world.task("quick", "running");
    const seenLate = await waits.arm({ session: a, reason: "等快的", arrangement: world.arrangement([{ kind: "command", task: "quick", until: "exit" }], { deadlineMs: clock + 100 }) }, clock);
    world.task("quick", "succeeded", 0, clock + 50);
    await waits.check(clock + 200);
    expect(waits.get(seenLate.wait.ref.id)!.state).toBe("satisfied");
    // After the deadline it does not.
    world.task("tardy", "running");
    const tooLate = await waits.arm({ session: a, reason: "等迟到的", arrangement: world.arrangement([{ kind: "command", task: "tardy", until: "exit" }], { deadlineMs: clock + 100 }) }, clock);
    world.task("tardy", "succeeded", 0, clock + 150);
    await waits.check(clock + 200);
    expect(waits.get(tooLate.wait.ref.id)!.state).toBe("expired");
    // Interrupted (a restart cut it off) will say nothing again: reconcile now, not at the deadline.
    world.task("cut", "running");
    const cut = await waits.arm({ session: a, reason: "等被截断的", arrangement: world.arrangement([{ kind: "command", task: "cut", until: "exit" }]) }, clock);
    world.task("cut", "interrupted");
    await waits.check(clock + 1);
    expect(waits.get(cut.wait.ref.id)!.state).toBe("needs-reconciliation");
    expect(world.board.at(-1)).toBe("settle p/step w4 needs-reconciliation block");
    waits.close();
  });

  it("only a wait with a finite deadline gets an expiry timer", async () => {
    const world = setup(), waits = world.make(), began = clock;
    world.task("job", "running");
    const arrangement = world.arrangement([{ kind: "command", task: "job", until: "exit" }]);
    const request = { session: mintRef("session", "a"), reason: "wait for exit", arrangement };
    vi.useFakeTimers();
    try {
      for (const deadlineMs of [Infinity, NaN, began, began + 10_001]) {
        await expect(waits.arm({ ...request, arrangement: { ...arrangement, deadlineMs } }, began))
          .rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
      }
      const indefinite = await waits.arm(request, began);
      expect(vi.getTimerCount()).toBe(0);
      const timed = await waits.arm({ ...request, arrangement: {
        ...arrangement, scope: { ...arrangement.scope, node: "timed" }, deadlineMs: began + 100,
      } }, began);
      clock = began + 101;
      await vi.advanceTimersByTimeAsync(101);
      expect(waits.get(timed.wait.ref.id)?.state).toBe("expired");
      expect(waits.get(indefinite.wait.ref.id)?.state).toBe("waiting");
      expect(vi.getTimerCount()).toBe(0);
    } finally { waits.close(); clock = began; vi.useRealTimers(); }
  });

  it("人提前继续：等待记 cancelled，观察保持原样，不当成满足", async () => {
    const world = setup(), waits = world.make();
    world.task("long", "running");
    const armed = await waits.arm({ session: mintRef("session", "a"), reason: "等很久的", arrangement: world.arrangement([{ kind: "command", task: "long", until: "exit" }]) }, clock);
    const cancelled = await waits.cancel(armed.wait.ref.id, clock + 1, "person went on");
    expect([cancelled.state, cancelled.note, cancelled.observations[0]?.status]).toEqual(["cancelled", "person went on", "pending"]);
    expect(world.board.at(-1)).toBe("settle p/step w1 cancelled block");
    await expect(waits.cancel(armed.wait.ref.id, clock + 2)).rejects.toThrow(/already cancelled/);
    waits.close();
  });

  it("互相等会拒绝：沿着「谁在等谁」查到自己，就说清是哪个圈（答复与步骤的持有者都算）", async () => {
    const world = setup(), waits = world.make();
    const [a, b, c] = ["a", "b", "c"].map((id) => mintRef("session", id));
    world.envelopes.set("ab", { state: "delivered", from: "a", to: "b" });
    await waits.arm({ session: a!, reason: "等 b 答复", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ab") }], { scope: { kind: "board-step" as const, board: "p", node: "sa", generation: 1 } }) }, clock);
    world.envelopes.set("ba", { state: "delivered", from: "b", to: "a" });
    const refused = await waits.arm({ session: b!, reason: "等 a 答复", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ba") }], { scope: { kind: "board-step" as const, board: "p", node: "sb", generation: 1 } }) }, clock)
      .then(() => undefined, (error: { code: string; message: string }) => error);
    expect(refused?.code).toBe("WAIT_CYCLE");
    expect(refused?.message).toMatch(/b → a → b/);
    world.nodes.set("p/nc", { state: "running", holder: "c" });
    await waits.arm({ session: b!, reason: "等 c 做完", by: "app", arrangement: world.arrangement([{ kind: "node", board: "p", node: "nc" }], { scope: { kind: "board-step" as const, board: "p", node: "sb", generation: 1 } }) }, clock);
    world.envelopes.set("ca", { state: "delivered", from: "c", to: "a" });
    await expect(waits.arm({ session: c!, reason: "等 a", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ca") }], { scope: { kind: "board-step" as const, board: "p", node: "sc", generation: 1 } }) }, clock))
      .rejects.toThrow(/c → a → b → c/);
    waits.close();
  });

  it("等输出里的字样由计时器去看；落盘后重开读回，补看一次，期间被截断的要对账", async () => {
    const world = setup(), waits = world.make();
    world.task("dev", "running");
    world.task("build", "running");
    const onDev = await waits.arm({ session: mintRef("session", "a"), reason: "等服务起来",
      arrangement: world.arrangement([{ kind: "command", task: "dev", until: "output", match: "READY" }], { scope: { kind: "board-step" as const, board: "p", node: "sa", generation: 1 } }) }, clock);
    const onBuild = await waits.arm({ session: mintRef("session", "c"), reason: "等构建",
      arrangement: world.arrangement([{ kind: "command", task: "build", until: "exit" }], { scope: { kind: "board-step" as const, board: "p", node: "sc", generation: 1 } }) }, clock);
    world.output.set("dev", "starting\nREADY on 3000\n");
    for (const deadline = Date.now() + 3_000; waits.get(onDev.wait.ref.id)!.state === "waiting";) {
      if (Date.now() > deadline) throw new Error("the output wait never settled");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(waits.get(onDev.wait.ref.id)!.observations[0]?.note).toBe("matched: READY on 3000");
    waits.close();
    world.task("build", "interrupted");
    const again = world.make();
    await again.hydrate();
    expect(again.get(onBuild.wait.ref.id)!.state).toBe("waiting");
    await again.check(clock);
    expect(again.get(onBuild.wait.ref.id)!.state).toBe("needs-reconciliation");
    expect(again.list({ states: ["satisfied", "needs-reconciliation"] }).map((wait) => wait.reason)).toEqual(["等服务起来", "等构建"]);
    again.close();
  }, 20_000);
});

it.each(["exit", "close"])("background output waits cannot miss %s during the first read", async action => {
  const fake = fakeHost(), one = fake.add("build"), read = fake.host.read;
  let resume!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; }), started = new Promise<void>(resolve => { entered = resolve; });
  fake.host.read = async id => { entered(); await gate; return read(id); };
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now });
  registry.started({ id: "build", session: mintRef("session", "a"), summary: "build" }, clock);
  const pending = registry.wait({ ids: ["build"], until: "output", timeoutMs: 300 });
  await started;
  if (action === "exit") one.end({ exitCode: 0, timedOut: false, cancelled: false });
  else registry.close(clock);
  await tick(); resume();
  expect(await pending).toMatchObject({ timedOut: false, interrupted: false, changed: [{ task: { state: action === "exit" ? "succeeded" : "interrupted" } }] });
});

it("peek and wait bound a matched line to the same excerpt as output", async () => {
  const fake = fakeHost(), one = fake.add("build");
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now, limits: { maxWaitOutputChars: 12, maxPerSession: 2, outliveRun: false } });
  registry.started({ id: "build", session: mintRef("session", "a"), summary: "build" }, clock);
  expect((await registry.peek("build", 0, /.*/))?.matched).toBeUndefined();
  expect(await registry.wait({ ids: ["build"], until: "output", timeoutMs: 10, match: /^$/ })).toMatchObject({ changed: [], timedOut: true });
  one.stdout = "A".repeat(200) + "READY";
  const peek = await registry.peek("build", 0, /READY/);
  const next = await registry.wait({ ids: ["build"], until: "output", timeoutMs: 5000, match: /READY/ });
  for (const snippet of [peek, next.changed[0]?.output]) {
    expect(snippet?.matched).toMatch(/READY$/);
    expect(snippet?.matched?.length).toBeLessThanOrEqual(13);
  }
  registry.close(clock);
});

it.each(["cancel", "deadline", "shutdown", "exit-and-close", "exit-and-deadline"])("%s releases an output wait even when the initial Host read has not returned", async reason => {
  const fake = fakeHost(); fake.add("build");
  let resume!: () => void;
  const stalled = new Promise<void>(resolve => { resume = resolve; });
  const inner = fake.host.read, abort = new AbortController();
  const read = vi.fn(async (id: string) => { await stalled; return inner(id); });
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: { ...fake.host, read }, now });
  registry.started({ id: "build", session: mintRef("session", "a"), summary: "build" }, clock);
  const wait = registry.wait({ ids: ["build"], until: "output", cursor: 0, signal: abort.signal, timeoutMs: reason === "deadline" || reason === "exit-and-deadline" ? 10 : 0 });
  try {
    expect(read).toHaveBeenCalledTimes(1);
    if (reason === "cancel") abort.abort();
    if (reason === "exit-and-close" || reason === "exit-and-deadline") {
      fake.commands.get("build")!.end({ exitCode: 0, timedOut: false, cancelled: false });
      await tick();
      expect(registry.get("build")?.state).toBe("succeeded");
      if (reason === "exit-and-close") registry.close(clock);
    }
    if (reason === "shutdown") registry.close(clock);
    const outcome = await wait;
    if (reason === "exit-and-deadline") {
      expect(outcome.changed[0]?.task).toMatchObject({ state: "succeeded", exitCode: 0 });
      expect(outcome.changed[0]?.output).toBeUndefined();
    }
    if (reason === "exit-and-close") expect(outcome.changed[0]?.task.state).toBe("succeeded");
    expect(outcome.interrupted).toBe(reason === "cancel");
    expect(outcome.timedOut).toBe(reason === "deadline");
    if (reason === "shutdown") expect(outcome.changed[0]?.task.state).toBe("interrupted");
  } finally { resume(); registry.close(clock); }
  await tick();
  expect(read).toHaveBeenCalledTimes(1);
});

it("an exit delivered to this agent consumes only its own reminder", async () => {
  const fake = fakeHost();
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: fake.host, now });
  const one = mintRef("session", "owner");
  for (const id of ["direct", "app", "relative", "partial"]) {
    fake.add(id);
    registry.started({ id, session: one, summary: id }, clock);
  }
  const partial = fake.commands.get("partial")!;
  partial.stdout = "ok";
  expect((await registry.waitForAgent(one.id, { ids: ["partial"], until: "output", timeoutMs: 5000 })).changed)
    .toMatchObject([{ task: { state: "running" } }]);
  for (const [id, command] of fake.commands) {
    command.end({ exitCode: 4, timedOut: false, cancelled: false });
    const wait = { ids: [id], until: "exit", timeoutMs: 5000 } as const;
    const seen = id === "direct" || id === "relative"
      ? await registry.waitForAgent(id === "direct" ? one.id : "other", wait)
      : await registry.wait(wait);
    expect(seen.changed).toMatchObject([{ task: { id, state: "failed", exitCode: 4 } }]);
  }
  expect(registry.takeEnded(one.id).map(task => task.id).sort()).toEqual(["app", "partial", "relative"]);
  expect(registry.takeEnded(one.id)).toEqual([]);
});

it.each([["fast", "slow"], ["slow", "fast"]])("任一命令满足就交付，无需等待相邻慢读取 %s %s", async (a, b) => {
  const fake = fakeHost(), stalled = Promise.withResolvers<void>();
  const fast = fake.add("fast");
  fake.add("slow");
  fast.stdout = "READY\n";
  const read = vi.fn(async (id: string, cursor?: number, stderrCursor?: number) => {
    if (id === "slow") await stalled.promise;
    return fake.host.read(id, cursor, stderrCursor);
  });
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: { ...fake.host, read }, now });
  for (const id of [a, b]) registry.started({ id, session: mintRef("session", "a"), summary: "check" }, clock);
  try {
    const found = await registry.wait({ ids: [a, b], until: "output", match: /^READY$/, timeoutMs: 1500 });
    expect(found).toMatchObject({ changed: [{ task: { id: "fast" }, output: { matched: "READY" } }], timedOut: false });
    stalled.resolve();
    await tick();
    expect(read.mock.calls.filter(([id]) => id === "fast")).toHaveLength(1);
    expect(registry.get("slow")?.state).toBe("running");
  } finally { stalled.resolve(); registry.close(clock); }
});

it.each(["stdout", "stderr"] as const)("同一行分批出现可命中且不会串流 %s", async stream => {
  const fake = fakeHost(), one = fake.add("service");
  const other = stream === "stdout" ? "stderr" : "stdout";
  const read = vi.fn(async (id: string, cursor?: number, stderrCursor?: number) => {
    const result = await fake.host.read(id, cursor, stderrCursor);
    if (one[stream] === "REA") {
      one[stream] += "DY\n";
      one[other] += "READY-other\n";
    }
    return result;
  });
  one[stream] = "REA";
  one[other] = "DY\n";
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: { ...fake.host, read }, now });
  registry.started({ id: "service", session: mintRef("session", "a"), summary: "check" }, clock);
  try {
    const result = await registry.wait({ ids: ["service"], until: "output", match: /^READY$/, timeoutMs: 2500 });
    expect(result.changed[0]?.output?.matched).toBe("READY");
    expect(read).toHaveBeenCalledTimes(2);
  } finally { registry.close(clock); }
});

it.each(["stdout", "stderr"] as const)("丢过字节的窗口不会补成不存在的匹配 %s", async stream => {
  const fake = fakeHost(), one = fake.add("service");
  let n = 0;
  const read = async (id: string, cursor?: number, stderrCursor?: number) => {
    const result = await fake.host.read(id, cursor, stderrCursor);
    n++;
    const stdout = stream === "stdout";
    if (n === 1) return { ...result, [stream]: "REA", cursor: stdout ? 3 : 0, stderrCursor: stdout ? 0 : 3 };
    if (n === 2) return { ...result, [stream]: "DY\n", cursor: stdout ? 8 : 0,
      ...(stdout ? { droppedBytes: 2 } : { stderrDroppedBytes: 2, stderrCursor: 8 }) };
    one.end({ exitCode: 0, cancelled: false, timedOut: false });
    return { ...result, [stream]: "READY-ok\n", cursor: stdout ? 17 : 0, stderrCursor: stdout ? 0 : 17, done: true };
  };
  const registry = createBackgroundRegistry({ patterns: createPatternExecutor(5000), host: { ...fake.host, read }, now });
  registry.started({ id: "service", session: mintRef("session", "a"), summary: "check" }, clock);
  try {
    const result = await registry.wait({ ids: ["service"], until: "output", match: /^READY(?:-ok)?$/, timeoutMs: 5000 });
    expect(result.changed[0]?.output).toMatchObject(stream === "stdout"
      ? { droppedBytes: 2, stderrDroppedBytes: 0 }
      : { droppedBytes: 0, stderrDroppedBytes: 2 });
    expect(result.changed[0]?.output?.matched).toBe("READY-ok");
  } finally { registry.close(clock); }
});
