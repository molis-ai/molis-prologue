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

describe("后台命令的上限可配：默认放宽，不成数的回默认，超长输出留最新一段", () => {
  it("默认一个会话 16 条；看一眼（peek）既看 stdout 也看 stderr；交回的输出按配置留尾巴", async () => {
    const fake = fakeHost();
    const roomy = createBackgroundRegistry({ host: fake.host, now });
    const a = mintRef("session", "a");
    for (let i = 0; i < 16; i += 1) { fake.add(`d${String(i)}`); roomy.admit(a); roomy.started({ id: `d${String(i)}`, session: a, summary: "sh" }, clock); }
    expect(() => roomy.admit(a)).toThrow(/at most 16/);
    // A failing build prints its error on stderr: a look at the command sees it, and a match finds it there.
    fake.commands.get("d0")!.stdout = "compiling…\n";
    fake.commands.get("d0")!.stderr = "error TS2322: bad type\n";
    expect(await roomy.peek("d0", 0, /error TS\d+/)).toMatchObject({ matched: "error TS2322: bad type", text: expect.stringContaining("compiling…") });
    expect(await roomy.peek("d0", 0, /error TS\d+/)).toMatchObject({ text: expect.stringContaining("error TS2322") });

    const tight = createBackgroundRegistry({ host: fake.host, now, limits: { outliveRun: false, maxPerSession: 1.7, maxWaitOutputChars: 8 } });
    fake.add("t1"); tight.admit(a); tight.started({ id: "t1", session: a, summary: "sh" }, clock);
    expect(() => tight.admit(a)).toThrow(/at most 1\)/);
    fake.commands.get("t1")!.stdout = "0123456789abcdef";
    expect((await tight.peek("t1", 0))?.text).toBe("…89abcdef");

    const nonsense = createBackgroundRegistry({ host: fake.host, now, limits: { outliveRun: false, maxPerSession: Number.POSITIVE_INFINITY, maxWaitOutputChars: -3 } });
    for (let i = 0; i < 16; i += 1) nonsense.started({ id: `d${String(i)}`, session: a, summary: "sh" }, clock);
    expect(() => nonsense.admit(a)).toThrow(/at most 16/);
    fake.commands.get("t1")!.stdout = "x".repeat(40_000);
    nonsense.started({ id: "t1", session: mintRef("session", "b"), summary: "sh" }, clock);
    expect((await nonsense.peek("t1", 0))?.text).toHaveLength(32_001);
  });
});

describe("stderr 有自己的起点：给了游标的等待，旧 stderr 不算新输出", () => {
  it("进程内等待、查看与停泊等待都只看起点之后的 stderr；窗口滑动后位置不漂", async () => {
    const fake = fakeHost();
    const registry = createBackgroundRegistry({ host: fake.host, now });
    const a = mintRef("session", "a");
    const one = fake.add("c"); registry.started({ id: "c", session: a, summary: "sh build" }, clock);
    one.stdout = "line1\n"; one.stderr = "error: old\n";
    // From the stdout cursor: the stderr already there is old, so nothing new comes and the wait times out.
    const quiet = await registry.wait({ ids: ["c"], until: "output", match: /error/, cursor: 6, timeoutMs: 50 });
    expect([quiet.timedOut, quiet.changed]).toEqual([true, []]);
    // Without a cursor everything counts, stderr too (as before).
    expect((await registry.wait({ ids: ["c"], until: "output", match: /error/, timeoutMs: 50 })).changed[0]?.output?.matched).toBe("error: old");
    // peek: from a stderr position handed back by an earlier look, only what came after.
    const mark = (await registry.peek("c", 6))!.errCursor;
    expect(mark).toBe(new TextEncoder().encode("error: old\n").length);
    expect((await registry.peek("c", 6, /error/, mark))?.matched).toBeUndefined();
    one.stderr += "error: new\n";
    expect((await registry.peek("c", 6, /error/, mark))?.matched).toBe("error: new");

    // A parked wait registered with a stdout cursor records where stderr stood: old stderr does not satisfy it.
    const waits = createWaitRegistry({
      newId: () => "w-err", now, limits: { maxDeadlineMs: 600_000, maxConditions: 4, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: { arm: async () => undefined, settle: async () => undefined, cancelStep: async () => undefined },
      sources: {
        command: (id) => registry.get(id), commandOutput: (id, cursor, match, errCursor) => registry.peek(id, cursor, match, errCursor),
        envelope: () => undefined, replyTo: () => undefined, node: () => undefined, pending: () => undefined, holds: () => true,
      },
    });
    const armed = await waits.arm({ session: a, by: "app", reason: "等新报错", arrangement: {
      scope: { board: "p", node: "s", generation: 1 }, on: [{ kind: "command", task: "c", until: "output", match: "error", cursor: 6 }],
      mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: clock + 60_000, autoContinue: true,
    } }, clock);
    expect(armed.wait.state).toBe("waiting");
    expect(armed.wait.on[0]).toMatchObject({ errCursor: new TextEncoder().encode("error: old\nerror: new\n").length });
    await waits.check(clock);
    expect(waits.get("w-err")?.state).toBe("waiting");
    // The Host's window slides (old bytes dropped): the recorded position still points past what was seen.
    const dropped = new TextEncoder().encode("error: old\n").length;
    const read = fake.host.read;
    fake.host.read = async (id: string, cursor = 0) => ({ ...(await read(id, cursor)), stderr: one.stderr.slice("error: old\n".length), stderrDroppedBytes: dropped });
    await waits.check(clock);
    expect(waits.get("w-err")?.state).toBe("waiting");
    one.stderr += "error: fresh\n";
    await waits.check(clock);
    expect(waits.get("w-err")).toMatchObject({ state: "satisfied", observations: [{ status: "satisfied", note: "matched: error: fresh" }] });
    waits.close();
  });
});

describe("等待（统一协作合同）：步骤上的一组条件、四态观察、按组判定，等待是结果的权威", () => {
  type Seen = { state: "open" | "settled" | "expired" | "cancelled"; kind: string; session?: string; denied?: true };
  const setup = () => {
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
    const make = (store = kept.store) => createWaitRegistry({
      newId: () => `w${String(++n)}`, now, store,
      limits: { maxDeadlineMs: 10_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: {
        arm: async ({ scope, wait }) => {
          if (failBoardArm) throw Object.assign(new Error("already armed"), { code: "WAIT_ALREADY_ARMED" });
          board.push(`arm ${scope.board}/${scope.node} ${wait.id}`);
        },
        settle: async ({ board: id, node, wait, outcome, onFailure }) => { board.push(`settle ${id}/${node} ${wait.id} ${outcome} ${onFailure}`); },
        cancelStep: async ({ board: id, node }) => { board.push(`cancel ${id}/${node}`); },
      },
      sources: {
        command: (id) => tasks.get(id),
        commandOutput: async (id, cursor, match) => {
          peeked.push(id);
          const text = (output.get(id) ?? "").slice(cursor);
          const line = match === undefined ? (text ? "" : undefined) : text.split("\n").find((one) => match.test(one));
          return { text, cursor: (output.get(id) ?? "").length, ...(line === undefined ? {} : { matched: line }) };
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
    const arrangement = (on: WaitCondition[], extra: Partial<WaitArrangement> = {}): WaitArrangement => ({
      scope: { board: "p", node: "step", generation: 1 }, on, mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
      autoContinue: true, ...extra,
    });
    return { tasks, envelopes, replies, nodes, questions, output, related, unreadable, peeked, kept, board, make, task, arrangement, dropped, failArm: (on: boolean) => { failBoardArm = on; } };
  };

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
    const approval = await waits.arm({ session: a, reason: "等批准", arrangement: world.arrangement([{ kind: "pending", pending: { id: "ap", revision: 1 } }], { scope: { board: "p", node: "s-ap", generation: 1 } }) }, clock);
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
    const broken = await waits.arm({ session: a, reason: "等它", arrangement: world.arrangement([{ kind: "node", board: "p", node: "broken" }], { scope: { board: "p", node: "s2", generation: 1 } }) }, clock);
    world.nodes.set("p/broken", { get state(): "running" { throw new Error("disk read failed"); } });
    await waits.check(clock + 1);
    const seen = waits.get(broken.wait.ref.id)!.observations[0];
    expect([seen?.status, seen?.note]).toEqual(["unknown", "could not look: disk read failed"]);
    waits.close();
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
    await waits.arm({ session: a!, reason: "等 b 答复", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ab") }], { scope: { board: "p", node: "sa", generation: 1 } }) }, clock);
    world.envelopes.set("ba", { state: "delivered", from: "b", to: "a" });
    const refused = await waits.arm({ session: b!, reason: "等 a 答复", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ba") }], { scope: { board: "p", node: "sb", generation: 1 } }) }, clock)
      .then(() => undefined, (error: { code: string; message: string }) => error);
    expect(refused?.code).toBe("WAIT_CYCLE");
    expect(refused?.message).toMatch(/b → a → b/);
    world.nodes.set("p/nc", { state: "running", holder: "c" });
    await waits.arm({ session: b!, reason: "等 c 做完", by: "app", arrangement: world.arrangement([{ kind: "node", board: "p", node: "nc" }], { scope: { board: "p", node: "sb", generation: 1 } }) }, clock);
    world.envelopes.set("ca", { state: "delivered", from: "c", to: "a" });
    await expect(waits.arm({ session: c!, reason: "等 a", arrangement: world.arrangement([{ kind: "envelope", envelope: mintRef("envelope", "ca") }], { scope: { board: "p", node: "sc", generation: 1 } }) }, clock))
      .rejects.toThrow(/c → a → b → c/);
    waits.close();
  });

  it("等输出里的字样由计时器去看；落盘后重开读回，补看一次，期间被截断的要对账", async () => {
    const world = setup(), waits = world.make();
    world.task("dev", "running");
    world.task("build", "running");
    const onDev = await waits.arm({ session: mintRef("session", "a"), reason: "等服务起来",
      arrangement: world.arrangement([{ kind: "command", task: "dev", until: "output", match: "READY" }], { scope: { board: "p", node: "sa", generation: 1 } }) }, clock);
    const onBuild = await waits.arm({ session: mintRef("session", "c"), reason: "等构建",
      arrangement: world.arrangement([{ kind: "command", task: "build", until: "exit" }], { scope: { board: "p", node: "sc", generation: 1 } }) }, clock);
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
