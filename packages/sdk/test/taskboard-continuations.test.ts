type BoardArrangement = Extract<WaitArrangement, { scope: { kind: "board-step" } }>;
import { sessionCommands } from "../src/session/core/index.js";
import { openForInspection as createRuntime, waitOwner } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type CollaborationHost, type Continuation, type ContinuationStartAnswer, type ModelEvent, type PrologueHost, type Run, type Runtime } from "../src/index.js";
import { createContinuationDriver, createWaitRegistry, DEFAULT_EXTERNAL_LIMITS, describeWait, MAX_DISPATCH_REFUSAL_CODE_CHARS, MAX_DISPATCH_REFUSAL_NOTE_CHARS, type BackgroundTask, type NodeProposal, type WaitArrangement } from "../src/orchestration/core/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * 接续（docs/slices/taskboard-collaboration.md「接续」）：等待结束之后这一步由谁、怎样接着干——
 * 占用（接续自己的 revision 做 CAS）、交给还活着的那一跑、请 App 起跑、App 用请求键起跑、提前继续、换手作废、重开收回。
 */
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const me = mintRef("session", "s-1");

function store() {
  let n = 0;
  return createRunBoard(() => `id${String(++n)}`);
}
async function eligibleOn(boards: ReturnType<typeof store>, nodes: readonly NodeProposal[] = [{ id: "a", title: "a", ...NODE, assignee: me }]) {
  const board = await boardOf(boards, { keepFinished: 10, nodes });
  await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
  const wait = mintRef("wait", "w1");
  await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true });
  await boards.transition({ ref: board.ref, nodeId: "a", to: "waiting" });
  await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome: "satisfied", onFailure: "block" });
  return board.ref;
}
const continuationOf = (boards: ReturnType<typeof store>, ref: ReturnType<typeof mintRef<"task-board">>) =>
  boards.get(ref).nodes.find((one) => one.id === "a")!.continuation as Continuation;

describe("接续认领与空闲通知交错", () => {
  it.each(["host", "before", "after"] as const)("空闲在 %s 到达，回 later 的同键接续只开一次，不必再等一次空闲", async when => {
    const boards = store();
    const ref = await eligibleOn(boards);
    const key = continuationOf(boards, ref).requestKey;
    const enter = Promise.withResolvers<void>();
    const leave = Promise.withResolvers<void>();
    const pause = async () => { enter.resolve(); await leave.promise; };
    const attempts: string[] = [];
    const materials: string[] = [];
    const errors: unknown[] = [];
    const run = mintRef("run", "the-only-continuation");
    const driver = createContinuationDriver({
      boards: { ...boards, async releaseContinuation(input) {
        if (when === "before") await pause();
        const result = await boards.releaseContinuation(input);
        if (when === "after") await pause();
        return result;
      } },
      waits: { get: () => undefined },
      reportsOf: async () => [],
      material: async (_session, id) => { materials.push(id); },
      host: { admitDispatch: async () => ({ admit: true }), async startContinuation({ continuation }) {
        attempts.push(continuation.requestKey);
        if (attempts.length > 1) return { run };
        if (when === "host") await pause();
        return { later: { code: "SESSION_BUSY" } };
      } },
      onFailure: (_, error) => errors.push(error),
    });
    const resuming = driver.resume();
    await enter.promise;
    expect(continuationOf(boards, ref).state).toBe(when === "after" ? "eligible" : "claimed");
    await driver.sessionIdle("different");
    await Promise.all([driver.sessionIdle(me.id), driver.sessionIdle(me.id), driver.push(ref.id, "a")]);
    expect(attempts).toEqual([key]);
    leave.resolve();
    await resuming;
    expect(continuationOf(boards, ref)).toMatchObject({ state: "started", run });
    await driver.sessionIdle(me.id);
    expect(attempts).toEqual([key, key]);
    expect(materials).toEqual([`continuation:${key}`]);
    expect(errors).toEqual([]);
  });
});

it("旧等待的空闲回调不能占用同版本、非自动的新等待", async () => {
  const boards = store();
  const ref = await eligibleOn(boards);
  const first = continuationOf(boards, ref);
  const authorized = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let busy = true;
  const started: string[] = [];
  const driver = createContinuationDriver({
    boards, waits: { get: () => undefined }, reportsOf: async () => [], material: async () => undefined,
    sessionBusy: () => busy,
    authorizeSession: async () => {
      if (!busy) { authorized.resolve(); await released.promise; }
      return () => undefined;
    },
    host: { admitDispatch: async () => ({ admit: true }), startContinuation: async ({ continuation }) => {
      started.push(continuation.requestKey);
      return { run: mintRef("run", "unexpected") };
    } }, onFailure: (_, e) => { throw e; },
  });
  await driver.resume();
  busy = false;
  const pushing = driver.sessionIdle(me.id);
  await authorized.promise;
  await boards.transition({ ref, nodeId: "a", to: "running" });
  const wait = mintRef("wait", "successor-wait");
  await boards.armWait({ ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: false });
  await boards.transition({ ref, nodeId: "a", to: "waiting" });
  await boards.settleWait({ ref, nodeId: "a", wait, outcome: "satisfied", onFailure: "block" });
  const second = continuationOf(boards, ref);
  expect(second.ref).not.toEqual(first.ref);
  released.resolve();
  await pushing;
  expect(started).toEqual([]);
  expect(continuationOf(boards, ref)).toEqual(second);
});

it("读板不能替等待主人开自动接续，旧身份即使有相同修订号也无权占用、释放或开始", async () => {
  const boards = store();
  const ref = await eligibleOn(boards);
  const current = continuationOf(boards, ref);
  expect(Reflect.set(current, "auto", false)).toBe(false);
  expect(Reflect.set(current.target.session, "id", "another")).toBe(false);
  const stale = { ref, nodeId: "a", continuationId: "unrelated", revision: current.revision };
  await expect(boards.claimContinuation({ ...stale, claim: { mode: "start" } })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
  await boards.claimContinuation({ ...stale, continuationId: current.ref.id, claim: { mode: "start" } });
  const release = { ...stale, revision: current.revision + 1 };
  await expect(boards.releaseContinuation({ ...release, to: "blocked" })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
  await expect(boards.beginContinuation({ ...release, run: mintRef("run", "wrong") })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
  expect(continuationOf(boards, ref)).toMatchObject({ state: "claimed", auto: true, target: { session: me } });
});

describe("接续的材料失败之后可以重来（OM-O11）", () => {
  it("第一次放材料失败：这一次照实失败；同一个请求键再开跑时重新放，不拿缓存的失败挡住；放成了之后同键只放一次", async () => {
    const boards = store();
    const ref = await eligibleOn(boards);
    const puts: string[] = [];
    let failNext = true;
    const driver = createContinuationDriver({
      boards,
      waits: { get: () => undefined },
      material: async (_session, key) => {
        if (failNext) {
          failNext = false;
          throw createPrologueError("STORAGE_UNAVAILABLE", "the delivery store is down for a moment");
        }
        puts.push(key);
      },
      reportsOf: async () => [],
      onFailure: () => undefined,
    });
    const key = continuationOf(boards, ref).requestKey;
    const start = () => driver.claimAtStart({ binding: { board: ref.id, node: "a" }, key, session: me });
    await expect(start()).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(continuationOf(boards, ref)).toMatchObject({ state: "claimed", claim: { mode: "start" } });
    await expect(start()).resolves.toMatchObject({ own: false });
    expect(puts).toEqual([`continuation:${key}`]);
    await start();
    expect(puts).toEqual([`continuation:${key}`]);
  });
});

describe("板上的接续：占用、放回、起来，都用接续自己的 revision 做 CAS", () => {
  it("只有一个占得到：同一个 revision 第二次占报 TASKBOARD_CONTINUATION_CONFLICT；放回 eligible 再占；交给活着的跑、吃下记 started", async () => {
    const boards = store();
    const ref = await eligibleOn(boards);
    const at = continuationOf(boards, ref).revision;
    await boards.claimContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at, claim: { mode: "start" } });
    await expect(boards.claimContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at, claim: { mode: "start" } })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
    expect([continuationOf(boards, ref).state, continuationOf(boards, ref).claim]).toEqual(["claimed", { mode: "start" }]);
    await boards.releaseContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at + 1, to: "eligible" });
    // Eligible again, but at a later revision: a claim made from the earlier read loses.
    await expect(boards.claimContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at, claim: { mode: "start" } })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
    const run = mintRef("run", "r-1");
    await boards.claimContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at + 2, claim: { mode: "deliver", run } });
    await boards.beginContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at + 3, run });
    const started = continuationOf(boards, ref);
    expect([started.state, started.run?.id, started.claim, started.revision]).toEqual(["started", "r-1", undefined, at + 4]);
    await expect(boards.beginContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at + 4, run })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
  });

  it("起跑被拒：接续 blocked、原因照抄，等着的步骤跟着 blocked；占着的时候不登记新的等待", async () => {
    const boards = store();
    const ref = await eligibleOn(boards);
    const at = continuationOf(boards, ref).revision;
    await boards.claimContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at, claim: { mode: "start" } });
    await boards.transition({ ref, nodeId: "a", to: "running" });
    await expect(boards.armWait({ ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w2"), target: me, auto: true }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
    await boards.transition({ ref, nodeId: "a", to: "waiting" });
    await boards.releaseContinuation({ ref, nodeId: "a", continuationId: continuationOf(boards, ref).ref.id, revision: at + 1, to: "blocked", reason: { code: "NO_BUDGET" } });
    const a = boards.get(ref).nodes.find((one) => one.id === "a")!;
    expect([a.state, a.continuation?.state, a.continuation?.reason?.code]).toEqual(["blocked", "blocked", "NO_BUDGET"]);
  });

  it("提前继续（continued）：接续直接 eligible，等着的步骤仍在等；换手（代次 +1）作废还在路上的接续、清掉等待引用，已经起来的不改写", async () => {
    const boards = store();
    const board = await boardOf(boards, { keepFinished: 10, nodes: [{ id: "a", title: "a", ...NODE, assignee: me }] });
    await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    const wait = mintRef("wait", "w1");
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true });
    await boards.transition({ ref: board.ref, nodeId: "a", to: "waiting" });
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome: "continued", onFailure: "block" });
    let a = boards.get(board.ref).nodes.find((one) => one.id === "a")!;
    expect([a.state, a.continuation?.state, a.wait]).toEqual(["waiting", "eligible", undefined]);

    const other = mintRef("session", "s-2");
    await boards.handOver({ ref: board.ref, nodeId: "a", from: me, to: other, note: "taken over", atMs: 1 });
    a = boards.get(board.ref).nodes.find((one) => one.id === "a")!;
    expect([a.generation, a.continuation?.state, a.continuation?.reason?.code]).toEqual([2, "cancelled", "STEP_GENERATION_CHANGED"]);

    const boards2 = store();
    const ref2 = await eligibleOn(boards2);
    const at = continuationOf(boards2, ref2).revision;
    await boards2.claimContinuation({ ref: ref2, nodeId: "a", continuationId: continuationOf(boards2, ref2).ref.id, revision: at, claim: { mode: "start" } });
    await boards2.beginContinuation({ ref: ref2, nodeId: "a", continuationId: continuationOf(boards2, ref2).ref.id, revision: at + 1, run: mintRef("run", "r-9") });
    await boards2.handOver({ ref: ref2, nodeId: "a", from: me, to: other, note: "taken over", atMs: 1 });
    expect(continuationOf(boards2, ref2).state).toBe("started");
  });
});

describe("登记表这一侧：提前继续、步骤不再持有的等待、交回给等它的人", () => {
  const now = async () => 1_000;
  const setup = (nodes: Map<string, { state: "running" | "succeeded" | "waiting"; holder?: string }>, holds = (_wait: string) => true) => {
    const board: string[] = [];
    const waits = createWaitRegistry({
      newId: (() => { let n = 0; return () => `w${String(++n)}`; })(), now,
      limits: { maxDeadlineMs: 10_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: {
        arm: async ({ scope, wait }) => { board.push(`arm ${scope.node} ${wait.id}`); },
        settle: async ({ node, wait, outcome }) => { board.push(`settle ${node} ${wait.id} ${outcome}`); },
        prepareStepCancellation: ({ node }) => async () => { board.push(`cancel ${node}`); },
      },
      sources: {
        command: (): BackgroundTask | undefined => undefined,
        commandOutput: async () => undefined,
        envelope: () => undefined,
        replyTo: () => undefined,
        node: (_b, id) => nodes.get(id),
        pending: () => undefined,
        holds: (_b, _n, wait) => holds(wait),
      },
    });
    const arrangement = (on: string[], extra: Partial<BoardArrangement> = {}): BoardArrangement => ({
      scope: { kind: "board-step" as const, board: "p", node: "step", generation: 1 }, on: on.map((node) => ({ kind: "node" as const, board: "p", node })), mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", deadlineMs: 6_000, autoContinue: true, ...extra,
    });
    return { waits, board, arrangement };
  };

  it("提前继续：等待记取消（观察原样、标 continued），板这边记 continued；onEarlyContinue: cancel 只取消还没结束的那几步", async () => {
    const nodes = new Map<string, { state: "running" | "succeeded" | "waiting"; holder?: string }>([["x", { state: "running", holder: "b" }], ["y", { state: "succeeded", holder: "b" }]]);
    const world = setup(nodes);
    const armed = await world.waits.arm({ session: me, reason: "x 和 y", arrangement: world.arrangement(["x", "y"], { onEarlyContinue: "cancel" }) }, 1_000);
    const went = await world.waits.continueEarly(armed.wait.ref.id, 1_001, "the person went on");
    expect([went.state, went.continued, went.note, went.observations.map((one) => one.status)]).toEqual(["cancelled", true, "the person went on", ["pending", "satisfied"]]);
    expect(world.board.slice(1)).toEqual(["settle step w1 continued", "cancel x"]);
    await expect(world.waits.continueEarly(armed.wait.ref.id, 1_002)).rejects.toThrow(/already cancelled/);
    world.waits.close();
  });

  it("步骤不再持有这个等待（换了手、登记了别的）：下一次看时取消它，不再等", async () => {
    const dropped = new Set<string>();
    const world = setup(new Map([["x", { state: "running", holder: "b" }]]), (wait) => !dropped.has(wait));
    const armed = await world.waits.arm({ session: me, reason: "x", arrangement: world.arrangement(["x"]) }, 1_000);
    dropped.add(armed.wait.ref.id);
    await world.waits.check(1_001);
    expect([world.waits.get(armed.wait.ref.id)?.state, world.waits.get(armed.wait.ref.id)?.note]).toEqual(["cancelled", "the step no longer waits on it"]);
    world.waits.close();
  });

  it("等的那一步没做完就回到了等它的人手上（子任务没做完就结束了）：算失败，不再等到期限", async () => {
    const nodes = new Map<string, { state: "running" | "succeeded" | "waiting"; holder?: string }>([["x", { state: "running", holder: "child" }]]);
    const world = setup(nodes);
    const armed = await world.waits.arm({ session: me, reason: "孩子那一步", arrangement: world.arrangement(["x"], { until: "settled", onFailure: "continue" }) }, 1_000);
    nodes.set("x", { state: "running", holder: me.id });
    await world.waits.check(1_001);
    const ended = world.waits.get(armed.wait.ref.id)!;
    expect([ended.state, ended.observations[0]?.status, ended.observations[0]?.note]).toEqual(["failed", "failed", "back with you unfinished"]);
    expect(world.board.at(-1)).toBe("settle step w1 failed");
    world.waits.close();
  });
});

// ── Runtime: a scripted model whose turns are made when asked for (they may name a board made after the host), and can be
// held, so a test decides what happens between two of them.

const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
const calls = (id: string, name: string, args: unknown) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
  "data: [DONE]\n",
];

function gatedHost(turnAt: (nth: number) => readonly string[] | undefined, gate: (nth: number) => Promise<void> | undefined = () => undefined) {
  const inner = createMemoryHost({ network: { model: true }, files: { "a.ts": "a\n" } });
  const bodyOf = new Map<string, string>();
  const bodies: string[] = [];
  let next = 0;
  let served = 0;
  const host: PrologueHost = {
    ...inner,
    async prepareModelNetwork(input) {
      const id = `gated-${(next += 1)}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      const nth = served;
      served += 1;
      bodies.push(bodyOf.get(exec.handle.id) ?? "");
      await gate(nth);
      const frames = turnAt(nth);
      if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${String(nth)}`);
      for (const frame of frames) exec.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return { host, bodies };
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });
}
async function until(what: () => boolean, label: string): Promise<void> {
  for (const deadline = Date.now() + 4_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

type Port = (runtime: () => Runtime) => CollaborationHost;

async function world(host: PrologueHost, port?: Port, continuationCoalesceMs?: number, maxTotalChars?: number) {
  let runtime!: Runtime;
  runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    config: {
      ...(continuationCoalesceMs !== undefined && { orchestration: { continuationCoalesceMs } }),
      ...(maxTotalChars !== undefined && { context: { reminders: { maxTotalChars } } }),
    },
    ...(port === undefined ? {} : { collaborationHost: port(() => runtime) }),
  });
  const rootRef = (await runtime.workspace.authorize({ path: "/project" })).ref;
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
  const start = (text: string) => ({ protocol: "openai-compatible" as const, endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef,
    messages: [{ role: "user" as const, text }] });
  const session = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
    { id: "root", title: "root", ...NODE, assignee: session.ref },
    { id: "c", title: "c", ...NODE, parent: "root", assignee: mintRef("session", "other") },
  ] });
  await runtime.boards.transition({ ref: board.ref, nodeId: "c", to: "running" });
  const at = { board: board.ref.id, node: "root" };
  const step = (id = "root") => runtime.boards.get(board.ref).nodes.find((one) => one.id === id)!;
  const startOn = (key: string, text = "do the step") =>
    runtime.startAgentRun({ session, rootRef, collaboration: at, start: start(text), agent: { idempotencyKey: key, mode: "build" }, history: "session" });
  return { runtime, session, board, at, step, startOn, rootRef, credentialRef };
}

/** The App's start port: starts the continuation under its request key, through its own start, and says which run. */
const appStarts = (started: Run[], text = "go on"): Port => (runtime) => ({
  admitDispatch: async () => ({ admit: true }),
  startContinuation: async ({ continuation, scope }) => {
    const target = await runtime().sessions.open(continuation.target.session);
    const rootRef = (await runtime().workspace.authorize({ path: "/project" })).ref;
    const credentialRef = (await runtime().credentials.write({ label: "app", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
    const next = await runtime().startAgentRun({ session: target!, rootRef, collaboration: { board: scope.board, node: scope.node }, history: "session",
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef, messages: [{ role: "user", text }] },
      agent: { idempotencyKey: continuation.requestKey, mode: "build" } });
    started.push(next.run);
    return { run: next.run.ref };
  },
});

describe("空闲会话的多个独立结果", () => {
  it("窗口 0 同时就绪不会把并发补交同一份材料报成拒绝，每个键各自接续一次", async () => {
    const { host, bodies } = gatedHost(() => says("ok"), () => undefined);
    const starts: Run[] = [];
    const w = await world(host, appStarts(starts), 0);
    try {
      const boards = runBoardOf(w.runtime);
      const steps: { ref: typeof w.board.ref; nodeId: string; wait: ReturnType<typeof mintRef<"wait">> }[] = [];
      for (let i = 0; i < 3; i++) {
        const { ref } = await boardOf(boards, { nodes: [{ id: "independent", title: "item", ...NODE, assignee: w.session.ref }] });
        const wait = mintRef("wait", "receipt-" + i);
        await boards.transition({ ref, nodeId: "independent", to: "running" });
        await boards.armWait({ ref, scope: { node: "independent", generation: 1 }, wait, target: w.session.ref, auto: true });
        await boards.transition({ ref, nodeId: "independent", to: "waiting" });
        steps.push({ ref, nodeId: "independent", wait });
      }
      const outcomes = () => steps.map(s => boards.get(s.ref).nodes[0]!.continuation!);
      for (const step of steps) await boards.settleWait({ ...step, outcome: "satisfied", onFailure: "block" });
      await until(() => starts.length === steps.length || outcomes().some(c => c.state === "blocked"), "independent starts");
      expect(outcomes().map(c => c.state)).toEqual(["started", "started", "started"]);
      expect(new Set(outcomes().map(c => c.run?.id)).size).toBe(3);
      expect((await Promise.all(starts.map(terminal))).map(event => event.type)).toEqual(["completed", "completed", "completed"]);
      expect(bodies).toHaveLength(3);
      for (const { wait } of steps) {
        const items = w.runtime.delivery.list({ to: w.session.ref }).filter(e => e.body.includes(wait.id));
        expect(items.map(e => e.state)).toEqual(["completed"]);
      }
    } finally { await w.runtime.shutdown(); }
  });

  it.each(["run", "later", "refused", "throw"] as const)("同会话跨板短窗合流，保留每个键和材料，只有主格开尝试，附带格可再安排（迟到答复 %s）", async late => {
    const { host, bodies } = gatedHost(() => says("ok"), () => undefined);
    const starts: Run[] = [];
    const errors: string[] = [];
    const keys: string[][] = [];
    const w = await world(host, rt => {
      const inner = appStarts(starts)(rt);
      return { ...inner, startContinuation: async input => {
        keys.push([input, ...input.coalesced ?? []].map(one => one.continuation.requestKey));
        const answer = await inner.startContinuation!(input).catch((error: unknown) => {
          errors.push((error as { code: string }).code);
          throw error;
        });
        if (late === "run") return answer;
        await terminal(starts[0]!);
        if (late === "later") return { later: { code: "SESSION_BUSY" } };
        if (late === "refused") return { refused: { code: "STALE" } };
        throw new Error("late callback");

      } };
    }, 80);
    try {
      const boards = runBoardOf(w.runtime);
      const second = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "peer", title: "next", ...NODE, assignee: w.session.ref }] });
      const steps = [
        { ref: w.board.ref, nodeId: "root", wait: mintRef("wait", "first-material") },
        { ref: second.ref, nodeId: "peer", wait: mintRef("wait", "second-material") },
      ];
      for (const { ref, nodeId, wait } of steps) {
        await boards.transition({ ref, nodeId, to: "running" });
        await boards.armWait({ ref, scope: { node: nodeId, generation: 1 }, wait, target: w.session.ref, auto: true });
        await boards.transition({ ref, nodeId, to: "waiting" });
      }
      for (const step of steps) await boards.settleWait({ ...step, outcome: "satisfied", onFailure: "block" });
      const peer = () => boards.get(second.ref).nodes[0]!;
      await until(() => (starts.length > 0 && peer().continuation?.state === "started") || errors.length > 0 || w.runtime.ledgerFailures.length > 0,
        "coalesced wake").catch(() => { throw new Error(JSON.stringify({ prim: w.step().continuation?.state, peer: peer().continuation?.state, keys, errors })); });
      expect({ errors, issues: w.runtime.ledgerFailures }).toEqual({ errors: [], issues: [] });
      expect(keys).toEqual([[w.step().continuation!.requestKey, peer().continuation!.requestKey]]);
      expect((await terminal(starts[0]!)).type).toBe("completed");
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toContain("first-material");
      expect(bodies[0]).toContain("second-material");
      expect(w.step().attempts).toHaveLength(1);
      expect(peer().attempts).toHaveLength(0);
      expect(peer().state).toBe("ready");
      expect(peer().continuation?.run).toEqual(starts[0]!.ref);
    } finally { await w.runtime.shutdown(); }
  });

  it("已接收材料后改派附带格，新一跑不带旧格内容", async () => {
    const { host, bodies } = gatedHost(() => says("ok"), () => undefined);
    const starts: Run[] = [];
    let w!: Awaited<ReturnType<typeof world>>;
    w = await world(host, rt => {
      const inner = appStarts(starts)(rt);
      return { ...inner, startContinuation: async input => {
        const detached = input.coalesced![0]!.scope;
        await w.runtime.boards.handOver({ ref: mintRef("task-board", detached.board), nodeId: detached.node, from: w.session.ref,
          to: mintRef("session", "new-holder"), note: "changed", atMs: 42 });
        return inner.startContinuation!(input);
      } };
    }, 60);
    try {
      const boards = runBoardOf(w.runtime);
      const second = await boardOf(boards, { nodes: [{ id: "peer", title: "other", ...NODE, assignee: w.session.ref }] });
      for (const [ref, nodeId] of [[w.board.ref, "root"], [second.ref, "peer"]] as const) {
        const wait = mintRef("wait", "marker-" + nodeId);
        await boards.transition({ ref, nodeId, to: "running" });
        await boards.armWait({ ref, scope: { node: nodeId, generation: 1 }, wait, target: w.session.ref, auto: true });
        await boards.transition({ ref, nodeId, to: "waiting" });
        await boards.settleWait({ ref, nodeId, wait, outcome: "satisfied", onFailure: "block" });
      }
      await until(() => starts.length > 0, "handover start");
      expect((await terminal(starts[0]!)).type).toBe("completed");
      expect(bodies[0]).not.toContain("marker-peer");
      expect(bodies[0]).toContain("marker-root");
    } finally { await w.runtime.shutdown(); }
  });

  it("附带等待已占用、主格已真实开启后崩溃，重开只补记启动的 Run", async () => {
    const boards = store();
    const primary = await eligibleOn(boards);
    const follower = await eligibleOn(boards);
    const root = continuationOf(boards, primary);
    const other = continuationOf(boards, follower);
    const run = mintRef("run", "actual");
    await boards.claimContinuation({ ref: primary, nodeId: "a", continuationId: root.ref.id, revision: root.revision, claim: { mode: "start" } });
    await boards.claimContinuation({ ref: follower, nodeId: "a", continuationId: other.ref.id, revision: other.revision, claim: { mode: "start",
      via: { board: primary.id, node: "a", continuationId: root.ref.id, requestKey: root.requestKey } } });
    await boards.beginContinuation({ ref: primary, nodeId: "a", continuationId: root.ref.id, revision: root.revision + 1, run });
    const actions: string[] = [];
    const driver = createContinuationDriver({
      boards, waits: { get: () => undefined }, reportsOf: async () => [], material: async () => { actions.push("delivered"); },
      host: { admitDispatch: async () => ({ admit: true }), startContinuation: async () => {
        actions.push("started"); return { refused: { code: "UNEXPECTED" } };
      } }, onFailure: (_, e) => { throw e; },
    });
    await driver.recover();
    await driver.resume();
    expect(continuationOf(boards, follower)).toMatchObject({ state: "started", run, requestKey: other.requestKey });
    expect(boards.get(follower).nodes[0]!.state).toBe("ready");
    expect(actions).toEqual([]);
  });

  it.each(["close", "revoke", "handover"] as const)("合流窗口内 %s，不放入过时材料、不唤醒", async how => {
    const boards = store();
    const ref = await eligibleOn(boards);
    let valid = true;
    const writes: string[] = [];
    const driver = createContinuationDriver({
      boards, waits: { get: () => undefined }, reportsOf: async () => [], coalesceMs: 30,
      authorizeSession: async () => () => { if (!valid) throw createPrologueError("SESSION_NOT_ACTIVE", "archived"); },
      material: async (_, key) => { writes.push(key); },
      host: { admitDispatch: async () => ({ admit: true }), startContinuation: async () => {
        writes.push("unexpected"); return { refused: { code: "UNEXPECTED" } };
      } }, onFailure: () => undefined,
    });
    await driver.resume();
    if (how === "close") driver.close();
    else if (how === "handover") await boards.handOver({ ref, nodeId: "a", from: me, to: mintRef("session", "new-owner"), note: "new", atMs: 3 });
    else valid = false;
    await new Promise(resolve => setTimeout(resolve, 65));
    expect(writes).toEqual([]);
    expect(continuationOf(boards, ref).state).toBe(how === "handover" ? "cancelled" : "eligible");
    driver.close();
  });
});

describe("接续在 Runtime 里：交给活着的跑，或请 App 起跑", () => {
  it.each([undefined, 10, 0])("提醒预算 %s，跑还活着：等待一结束就占成 deliver，下一个模型边界作为宿主材料交给它，吃下记 started（同一跑）", async limit => {
    let boardId = "";
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const { host, bodies } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      calls("t2", "board-read", { board: boardId }),
      says("done"),
    ][nth], (nth) => (nth === 1 ? held : undefined));
    const w = await world(host, undefined, undefined, limit);
    boardId = w.board.ref.id;
    const { run } = await w.startOn("k-deliver");
    const end = terminal(run);
    await until(() => w.step().continuation?.state === "armed", "the wait being armed");
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => w.step().continuation?.state === "claimed", "the continuation being claimed for the live run");
    expect(w.step().continuation?.claim).toEqual({ mode: "deliver", run: run.ref });
    release();
    expect((await end).type).toBe("completed");
    expect(bodies[2]).toContain("the wait on your step is over");
    await until(() => w.step().continuation?.state === "started", "the continuation being taken");
    expect(w.step().continuation?.run?.id).toBe(run.ref.id);
    expect(w.runtime.ledgerFailures).toEqual([]);
    await w.runtime.shutdown();
  });

  it("首帧已收到而流尚未结束时，接续已经由原运行消费", async () => {
    let boardId = "";
    const stepGate = Promise.withResolvers<void>(), first = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    const { host, bodies } = gatedHost(nth => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "continue" }),
      calls("t2", "board-read", { board: boardId }), says("done"),
    ][nth], nth => nth === 1 ? stepGate.promise : undefined);
    const w = await world({ ...host, async executeModelNetwork(request) {
      if (bodies.length !== 2) return host.executeModelNetwork(request);
      request.onFrame(says("already sent")[0]!);
      first.resolve();
      await finish.promise;
      return host.executeModelNetwork(request);
    } });
    boardId = w.board.ref.id;
    try {
      const { run } = await w.startOn("k-first-frame");
      const end = terminal(run);
      await until(() => w.step().continuation?.state === "armed", "armed");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await until(() => w.step().continuation?.state === "claimed", "claimed");
      stepGate.resolve();
      await first.promise;
      await until(() => w.step().continuation?.state === "started", "started while streaming");
      expect(w.step().continuation?.run).toEqual(run.ref);
      finish.resolve();
      expect((await end).type).toBe("completed");
      expect(bodies[2]).toContain("the wait on your step is over");
      expect(w.runtime.ledgerFailures).toEqual([]);
    } finally { stepGate.resolve(); finish.resolve(); await w.runtime.shutdown(); }
  });

  it("接续进入第三次准备后取消，未派发则放回 eligible", async () => {
    let boardId = "", third = false;
    let release!: () => void, finish!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const preparing = new Promise<void>(resolve => { finish = resolve; });
    const { host, bodies } = gatedHost(nth => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "continue" }),
      calls("t2", "board-read", { board: boardId }), says("done"),
    ][nth], nth => nth === 1 ? held : undefined);
    const w = await world({ ...host, async prepareModelNetwork(input) {
      if (bodies.length === 2) {
        third = true;
        await preparing;
      }
      return host.prepareModelNetwork(input);
    } });
    boardId = w.board.ref.id;
    try {
      const { run } = await w.startOn("k-cancel-delivery");
      const end = terminal(run);
      await until(() => w.step().continuation?.state === "armed", "armed");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await until(() => w.step().continuation?.state === "claimed", "claimed");
      const key = w.step().continuation!.requestKey;
      release();
      await until(() => third, "third prepare");
      const cancelling = run.cancel();
      finish();
      await cancelling;
      expect((await end).type).toBe("cancelled");
      expect(bodies).toHaveLength(2);
      await until(() => w.step().continuation?.state !== "claimed", "claim being settled");
      expect(w.step().continuation).toMatchObject({ state: "eligible", requestKey: key });
      expect(w.runtime.ledgerFailures).toEqual([]);
    } finally { release(); finish(); await w.runtime.shutdown(); }
  });

  it("交给它而它没吃到就结束了：放回 eligible，等待的结果进会话下一轮，请 App 用请求键起跑，那一跑看得见、记 started", async () => {
    let boardId = "";
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started: Run[] = [];
    const { host, bodies } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      says("ending without another tool"),
      says("going on from the wait"),
    ][nth], (nth) => (nth === 1 ? held : undefined));
    const w = await world(host, appStarts(started));
    boardId = w.board.ref.id;
    const { run } = await w.startOn("k-untaken");
    await until(() => w.step().continuation?.state === "armed", "the wait being armed");
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => w.step().continuation?.state === "claimed", "the continuation being claimed for the live run");
    release();
    expect((await terminal(run)).type).toBe("completed");
    await until(() => started.length === 1, "the App being asked to start");
    expect((await terminal(started[0]!)).type).toBe("completed");
    expect(bodies[2]).toContain("the wait on your step is over");
    expect(bodies[2]).toContain("c 的结果");
    const continuation = w.step().continuation;
    expect([continuation?.state, continuation?.run?.id]).toEqual(["started", started[0]!.ref.id]);
    expect(await sessionCommands(w.session).pendingInjections()).toHaveLength(0);
    expect(w.runtime.ledgerFailures).toEqual([]);
    await w.runtime.shutdown();
  });

  it("App 不起（预算不够）：接续 blocked、原因照抄，步骤交给人（blocked）；抛错或答复不合规矩按拒绝算（HOST_FAILED）", async () => {
    const cases: readonly (readonly [unknown, string, string | undefined])[] = [
      [{ refused: { code: "NO_BUDGET" } }, "NO_BUDGET", undefined],
      ["nonsense", "HOST_FAILED", undefined],
      // OM-O11: the note is for people — too long is cut, not a string is dropped; neither changes the verdict.
      [{ refused: { code: "NO_BUDGET", note: "n".repeat(500) } }, "NO_BUDGET", `${"n".repeat(MAX_DISPATCH_REFUSAL_NOTE_CHARS - 1)}…`],
      [{ refused: { code: "NO_BUDGET", note: 42 } }, "NO_BUDGET", undefined],
      // The code is an identifier: a bad one in `refused` makes the whole answer unreadable; it is not read as `later`.
      [{ refused: { code: "X".repeat(MAX_DISPATCH_REFUSAL_CODE_CHARS + 1) }, later: { code: "LATER" } }, "HOST_FAILED", undefined],
    ];
    for (const [answer, code, note] of cases) {
      let boardId = "";
      const { host } = gatedHost((nth) => [
        calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
        says("waiting"),
      ][nth]);
      const w = await world(host, () => ({ admitDispatch: async () => ({ admit: true }), startContinuation: async () => answer as never }));
      boardId = w.board.ref.id;
      const { run } = await w.startOn("k-refused");
      expect((await terminal(run)).type).toBe("completed");
      await until(() => w.step().state === "waiting", "the step waiting");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await until(() => w.step().continuation?.state === "blocked", "the continuation being blocked");
      expect([w.step().state, w.step().continuation?.reason?.code]).toEqual(["blocked", code]);
      expect(w.step().continuation?.reason?.note).toBe(note);
      await w.runtime.shutdown();
    }
  });

  it("没有 App 起跑口：停在 eligible；App 用请求键起跑就是那条接续（started）；接续还在等时用请求键起跑被拒，不开跑", async () => {
    let boardId = "";
    const { host, bodies } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      says("waiting"),
      says("going on"),
    ][nth]);
    const w = await world(host);
    boardId = w.board.ref.id;
    const { run } = await w.startOn("k-app");
    expect((await terminal(run)).type).toBe("completed");
    await until(() => w.step().state === "waiting", "the step waiting");
    const key = w.step().continuation!.requestKey;
    await expect(w.startOn(key, "too early")).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
    expect(bodies).toHaveLength(2);
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => w.step().continuation?.state === "eligible", "the continuation being eligible");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(bodies).toHaveLength(2);
    const next = await w.startOn(key, "the App goes on");
    expect((await terminal(next.run)).type).toBe("completed");
    expect(bodies[2]).toContain("the wait on your step is over");
    const continuation = w.step().continuation;
    expect([continuation?.state, continuation?.run?.id, w.step().state]).toEqual(["started", next.run.ref.id, "running"]);
    await w.runtime.shutdown();
  });

  it("App 一看到 eligible 就用请求键起跑：那一跑第一次请求里就有等待的结果（放进会话与开跑打包不交错）", async () => {
    let boardId = "";
    const { host, bodies } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      says("waiting"),
      says("going on"),
    ][nth]);
    const w = await world(host);
    boardId = w.board.ref.id;
    const { run } = await w.startOn("k-eager");
    expect((await terminal(run)).type).toBe("completed");
    await until(() => w.step().state === "waiting", "the step waiting");
    const runs: Promise<Awaited<ReturnType<typeof w.startOn>>>[] = [];
    const stop = w.runtime.boards.subscribe((event) => {
      if (event.type === "wait" && event.state === "eligible" && event.nodeId === "root") runs.push(w.startOn(w.step().continuation!.requestKey, "the App goes on at once"));
    });
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => runs.length === 1, "the App's start");
    const next = await runs[0]!;
    stop();
    expect((await terminal(next.run)).type).toBe("completed");
    expect(bodies[2]).toContain("the wait on your step is over");
    expect(bodies[2]).toContain("the App goes on at once");
    expect([w.step().continuation?.state, w.step().continuation?.run?.id]).toEqual(["started", next.run.ref.id]);
    expect(await sessionCommands(w.session).pendingInjections()).toHaveLength(0);
    expect(w.runtime.ledgerFailures).toEqual([]);
    await w.runtime.shutdown();
  });

  it("步骤编号是谁都能起的名字（带空格、中文）：请求键照样能当开跑的键", async () => {
    const { host, bodies } = gatedHost((nth) => [says("going on")][nth]);
    const w = await world(host);
    const ref = w.board.ref;
    await w.runtime.boards.add({ ref, expectedVersion: w.runtime.boards.get(ref).version, nodes: [{ id: "写 测试", title: "写测试", ...NODE, assignee: w.session.ref }]});
    await w.runtime.boards.transition({ ref, nodeId: "写 测试", to: "running" });
    const armed = await w.runtime.waits.arm({ session: w.session.ref, by: "app", reason: "c 做完", arrangement: {
      scope: { kind: "board-step" as const, board: ref.id, node: "写 测试", generation: 1 }, on: [{ kind: "node", board: ref.id, node: "c" }], mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", deadlineMs: (await w.runtime.readClock()).wallTimeMs + 60_000, autoContinue: true } });
    await w.runtime.boards.transition({ ref, nodeId: "写 测试", to: "waiting" });
    await w.runtime.waits.continueEarly(armed.wait.ref.id);
    const key = w.step("写 测试").continuation!.requestKey;
    expect(key).toMatch(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/);
    const next = await w.runtime.startAgentRun({ session: w.session, rootRef: (await w.runtime.workspace.authorize({ path: "/project" })).ref,
      collaboration: { board: ref.id, node: "写 测试" }, history: "session",
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
        credentialRef: (await w.runtime.credentials.write({ label: "k2", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref, messages: [{ role: "user", text: "go on" }] },
      agent: { idempotencyKey: key, mode: "build" } });
    expect((await terminal(next.run)).type).toBe("completed");
    expect(bodies).toHaveLength(1);
    expect([w.step("写 测试").continuation?.state, w.step("写 测试").continuation?.run?.id]).toEqual(["started", next.run.ref.id]);
    await w.runtime.shutdown();
  });

  it("人提前继续：等待取消（标 continued）、接续 eligible；onEarlyContinue: cancel 把还没结束的那一步取消", async () => {
    const { host } = gatedHost(() => undefined);
    const w = await world(host);
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "root", to: "running" });
    const armed = await w.runtime.waits.arm({ session: w.session.ref, by: "app", reason: "c 做完", arrangement: {
      scope: { kind: "board-step" as const, board: w.board.ref.id, node: "root", generation: 1 }, on: [{ kind: "node", board: w.board.ref.id, node: "c" }], mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "cancel", deadlineMs: (await w.runtime.readClock()).wallTimeMs + 60_000, autoContinue: true } });
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "root", to: "waiting" });
    const went = await w.runtime.waits.continueEarly(armed.wait.ref.id, "enough");
    expect([went.state, went.continued]).toEqual(["cancelled", true]);
    expect([w.step().continuation?.state, w.step().state, w.step("c").state]).toEqual(["eligible", "waiting", "cancelled"]);
    await w.runtime.shutdown();
  });

  it("continuing early cannot cancel a different generation that took over while the wait was committing", async () => {
    const { host } = gatedHost(() => undefined);
    const w = await world(host);
    const { ref } = w.board;
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    try {
      await w.runtime.boards.transition({ ref, nodeId: "root", to: "running" });
      const armed = await w.runtime.waits.arm({ session: w.session.ref, by: "app", reason: "hold", arrangement: {
        scope: { kind: "board-step" as const, board: ref.id, node: "root", generation: 1 }, on: [{ kind: "node", board: ref.id, node: "c" }],
        mode: "all", until: "success", onFailure: "block", onEarlyContinue: "cancel", autoContinue: false,
        deadlineMs: (await w.runtime.readClock()).wallTimeMs + 60_000 } });
      await w.runtime.boards.transition({ ref, nodeId: "root", to: "waiting" });
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async row => {
        if (row.kind.endsWith("~waits")) {
          entered.resolve();
          await release.promise;
        }
        return commit(row);
      };
      const pending = w.runtime.waits.continueEarly(armed.wait.ref.id, "stop waiting");
      await entered.promise;
      const to = mintRef("session", "new-assignee");
      const moved = await w.runtime.boards.handOver({ ref, nodeId: "c", from: mintRef("session", "other"), to,
        expectedVersion: w.runtime.boards.get(ref).version, note: "a later owner", atMs: 100 });
      const fresh = moved.nodes.find(one => one.id === "c")!;
      expect(fresh.assignee).toEqual(to);
      expect(fresh.generation).toBeGreaterThan(1);
      release.resolve();
      expect((await pending).continued).toBe(true);
      expect(w.step("c")).toEqual(fresh);
    } finally { release.resolve(); await w.runtime.shutdown(); }
  });

  it("等着的步骤换了手：接续作废（STEP_GENERATION_CHANGED），登记表下一次看时把那个等待取消", async () => {
    const { host } = gatedHost(() => undefined);
    const w = await world(host);
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "root", to: "running" });
    const armed = await w.runtime.waits.arm({ session: w.session.ref, by: "app", reason: "c 做完", arrangement: {
      scope: { kind: "board-step" as const, board: w.board.ref.id, node: "root", generation: 1 }, on: [{ kind: "node", board: w.board.ref.id, node: "c" }], mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", deadlineMs: (await w.runtime.readClock()).wallTimeMs + 60_000, autoContinue: true } });
    await w.runtime.boards.handOver({ ref: w.board.ref, nodeId: "root", from: w.session.ref, to: mintRef("session", "someone-else"), note: "taken over", atMs: 1 });
    expect([w.step().continuation?.state, w.step().continuation?.reason?.code, w.step().wait]).toEqual(["cancelled", "STEP_GENERATION_CHANGED", undefined]);
    await waitOwner(w.runtime).check((await w.runtime.readClock()).wallTimeMs);
    expect([w.runtime.waits.get(armed.wait.ref.id)?.state, w.runtime.waits.get(armed.wait.ref.id)?.note]).toEqual(["cancelled", "the step no longer waits on it"]);
    await w.runtime.shutdown();
  });
});

describe("重开：占着的接续按开跑记录收回，eligible 的接着往前走", () => {
  it("claimed{start} 而那一步上有这个请求键开的、绑了 Run 的尝试 → started；没有 → eligible，句柄交出后请 App 起跑；claimed{deliver} → eligible", async () => {
    const memory = createMemoryHost({ network: { model: true } });
    const open = (host: PrologueHost, port?: CollaborationHost) => createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, network: { model: true },
      preset: "local-agent", ...(port === undefined ? {} : { collaborationHost: port }) });
    let first = await open(memory);
    const me2 = (await first.sessions.create()).ref;
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: ["bound", "unbound", "delivering"].map((id) => ({ id, title: id, ...NODE, assignee: me2 })) });
    const ref = board.ref;
    const eligibleAt = async (runtime: Runtime, node: string): Promise<Continuation> => {
      await runtime.boards.transition({ ref, nodeId: node, to: "running" });
      const wait = mintRef("wait", `w-${node}`);
      await runBoardOf(runtime).armWait({ ref, scope: { node, generation: 1 }, wait, target: me2, auto: true });
      await runtime.boards.transition({ ref, nodeId: node, to: "waiting" });
      await runBoardOf(runtime).settleWait({ ref, nodeId: node, wait, outcome: "satisfied", onFailure: "block" });
      return runtime.boards.get(ref).nodes.find((one) => one.id === node)!.continuation!;
    };
    const bound = await eligibleAt(first, "bound");
    await runBoardOf(first).claimContinuation({ ref, nodeId: "bound", continuationId: bound.ref.id, revision: bound.revision, claim: { mode: "start" } });
    await runBoardOf(first).beginAttempt({ ref, nodeId: "bound", attempt: { session: me2, requestKey: `start:${bound.requestKey}`, run: mintRef("run", "r-bound") }, atMs: 1 });
    const unbound = await eligibleAt(first, "unbound");
    await runBoardOf(first).claimContinuation({ ref, nodeId: "unbound", continuationId: unbound.ref.id, revision: unbound.revision, claim: { mode: "start" } });
    const delivering = await eligibleAt(first, "delivering");
    await runBoardOf(first).claimContinuation({ ref, nodeId: "delivering", continuationId: delivering.ref.id, revision: delivering.revision, claim: { mode: "deliver", run: mintRef("run", "r-gone") } });
    await first.shutdown();

    const asked: string[] = [];
    first = await open(memory, { admitDispatch: async () => ({ admit: true }), startContinuation: async ({ scope }) => {
      asked.push(scope.node);
      return { refused: { code: "NOT_NOW" } };
    } });
    const by = () => new Map(first.boards.get(ref).nodes.map((node) => [node.id, node.continuation]));
    expect([by().get("bound")?.state, by().get("bound")?.run?.id]).toEqual(["started", "r-bound"]);
    // Handed back to eligible on reopen, then pushed on once the handle is out: the App is asked to start each.
    await until(() => asked.length === 2, "the App being asked for both");
    expect([...asked].sort()).toEqual(["delivering", "unbound"]);
    await first.shutdown();
  });
});

describe("一个会话同时只起一轮（接续：会话忙时先放着，App 可以说过后再说）", () => {
  const plain = (w: Awaited<ReturnType<typeof world>>, key: string, text: string) => w.runtime.startAgentRun({ session: w.session,
    rootRef: w.rootRef, history: "session", agent: { idempotencyKey: key, mode: "build" },
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
      credentialRef: w.credentialRef, messages: [{ role: "user", text }] } });

  it.each(["busy", "same-key"] as const)("真实开跑冲突 %s：只有获准一方写尝试，接续同键只发一次", async conflict => {
    const hold = Promise.withResolvers<void>();
    const { host, bodies } = gatedHost(() => says("ok"), nth => nth === 0 && conflict === "busy" ? hold.promise : undefined);
    const starts: Run[] = [];
    const refused: string[] = [];
    const keys: string[] = [];
    let w!: Awaited<ReturnType<typeof world>>;
    w = await world(host, () => ({ admitDispatch: async () => ({ admit: true }), startContinuation: async ({ continuation }) => {
      const key = continuation.requestKey;
      keys.push(key);
      const request = () => w.startOn(key, "resume after work");
      if (conflict === "busy" && keys.length === 1) {
        const other = await plain(w, "ordinary", "not an attempt");
        try {
          await request();
        } catch (error) {
          refused.push((error as { code: string }).code);
          hold.resolve();
          await terminal(other.run);
          throw error;
        }
        throw new Error("parallel start was accepted");
      }
      const answers = await Promise.allSettled(conflict === "busy" ? [request()] : [request(), request()]);
      for (const answer of answers) {
        if (answer.status === "fulfilled") starts.push(answer.value.run);
        else refused.push((answer.reason as { code: string }).code);
      }
      return starts[0] ? { run: starts[0].ref } : { refused: { code: "NOT_STARTED" } };
    } }));
    try {
      const boards = runBoardOf(w.runtime);
      const ref = w.board.ref;
      const wait = mintRef("wait", "external-finished");
      await boards.transition({ ref, nodeId: "root", to: "running" });
      await boards.armWait({ ref, scope: { node: "root", generation: 1 }, wait, target: w.session.ref, auto: true });
      await boards.transition({ ref, nodeId: "root", to: "waiting" });
      await boards.settleWait({ ref, nodeId: "root", wait, outcome: "satisfied", onFailure: "block" });
      await until(() => starts.length > 0 || w.step().continuation?.state === "blocked", "launch result");
      expect(refused).toEqual(["SESSION_RUN_ACTIVE"]);
      expect(starts).toHaveLength(1);
      expect((await terminal(starts[0]!)).type).toBe("completed");
      expect(new Set(keys).size).toBe(1);
      expect(bodies.filter(body => body.includes("resume after work"))).toHaveLength(1);
      expect(w.step().attempts.map(a => a.run)).toEqual([starts[0]!.ref]);
      expect(w.step().continuation).toMatchObject({ state: "started", run: starts[0]!.ref });
    } finally {
      hold.resolve();
      await w.runtime.shutdown();
    }
  });

  it("RR-01 同一会话还有一跑在跑：再开一跑在开跑关口就拒（SESSION_RUN_ACTIVE），不出网、不开跑；那一跑结束后照常能开", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const { host, bodies } = gatedHost((nth) => [says("first"), says("third")][nth], (nth) => (nth === 0 ? held : undefined));
    const w = await world(host);
    const first = await plain(w, "k-first", "first");
    const end = terminal(first.run);
    await until(() => bodies.length === 1, "the first round reaching the model");
    await expect(plain(w, "k-second", "second")).rejects.toMatchObject({ code: "SESSION_RUN_ACTIVE" });
    expect(bodies).toHaveLength(1);
    release();
    expect((await end).type).toBe("completed");
    const third = await plain(w, "k-third", "third");
    expect((await terminal(third.run)).type).toBe("completed");
    expect(bodies).toHaveLength(2);
    await w.runtime.shutdown();
  });

  it("RR-02 等待结束时会话正忙（另一轮在跑）：先不问 App；那一轮结束、会话空下来再问，接续照常记 started", async () => {
    let boardId = "";
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started: Run[] = [];
    let asked = 0;
    const { host } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      says("waiting"),
      says("a round the person started"),
      says("going on from the wait"),
    ][nth], (nth) => (nth === 2 ? held : undefined));
    const counted: Port = (runtime) => {
      const inner = appStarts(started)(runtime);
      return { ...inner, startContinuation: async (request) => { asked += 1; return inner.startContinuation!(request); } };
    };
    const w = await world(host, counted);
    boardId = w.board.ref.id;
    const { run } = await w.startOn("k-busy");
    expect((await terminal(run)).type).toBe("completed");
    await until(() => w.step().state === "waiting", "the step waiting");
    const busy = await plain(w, "k-person", "a round the person started");
    const busyEnd = terminal(busy.run);
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => w.step().continuation?.state === "eligible", "the continuation being eligible");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect([asked, w.step().continuation?.state]).toEqual([0, "eligible"]);
    release();
    expect((await busyEnd).type).toBe("completed");
    await until(() => started.length === 1, "the App being asked once the session is free");
    expect((await terminal(started[0]!)).type).toBe("completed");
    expect([asked, w.step().continuation?.state, w.step().continuation?.run?.id]).toEqual([1, "started", started[0]!.ref.id]);
    expect(w.runtime.ledgerFailures).toEqual([]);
    await w.runtime.shutdown();
  });

  it("RR-03 App 答过后再说（later）：接续回 eligible、不记 blocked，不再追问；会话下一轮结束后再问一次；App 也能随时用请求键自己起", async () => {
    for (const how of ["asked-again", "app-starts"] as const) {
      let boardId = "";
      const started: Run[] = [];
      const answers: string[] = [];
      const { host, bodies } = gatedHost((nth) => [
        calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
        says("waiting"),
        says(how === "asked-again" ? "another round" : "the App goes on"),
        says("going on from the wait"),
      ][nth]);
      const later: Port = (runtime) => {
        const inner = appStarts(started)(runtime);
        return { ...inner, startContinuation: async (request) => {
          if (answers.length === 0) { answers.push("later"); return { later: { code: "SESSION_BUSY", note: "a round is under way" } }; }
          answers.push("run");
          return inner.startContinuation!(request);
        } };
      };
      const w = await world(host, later);
      boardId = w.board.ref.id;
      const { run } = await w.startOn(`k-later-${how}`);
      expect((await terminal(run)).type).toBe("completed");
      await until(() => w.step().state === "waiting", "the step waiting");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await until(() => answers.length === 1, "the App being asked");
      await until(() => w.step().continuation?.state === "eligible", "the continuation back to eligible");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([answers, w.step().state, w.step().continuation?.reason]).toEqual([["later"], "waiting", undefined]);
      if (how === "asked-again") {
        const other = await plain(w, "k-other", "another round");
        expect((await terminal(other.run)).type).toBe("completed");
        await until(() => started.length === 1, "the App being asked again once the session is free");
        expect((await terminal(started[0]!)).type).toBe("completed");
        expect([answers, w.step().continuation?.run?.id]).toEqual([["later", "run"], started[0]!.ref.id]);
      } else {
        const next = await w.startOn(w.step().continuation!.requestKey, "the App goes on");
        expect((await terminal(next.run)).type).toBe("completed");
        expect(bodies[2]).toContain("the wait on your step is over");
        expect([answers, w.step().continuation?.state, w.step().continuation?.run?.id]).toEqual([["later"], "started", next.run.ref.id]);
      }
      expect(w.runtime.ledgerFailures).toEqual([]);
      await w.runtime.shutdown();
    }
  });

  /** Two steps of the same session whose waits end together, and the App's answers in turn. */
  const together = async (answers: readonly (ContinuationStartAnswer | "run" | Promise<ContinuationStartAnswer>)[], coalesceMs = 40) => {
    const { host, bodies } = gatedHost(() => says("ok"));
    const started: Run[] = [], asked: string[][] = [];
    const w = await world(host, runtime => {
      const inner = appStarts(started)(runtime);
      return { ...inner, startContinuation: async request => {
        const answer = answers[asked.length] ?? "run";
        asked.push([request, ...request.coalesced ?? []].map(one => one.scope.node));
        return answer === "run" ? inner.startContinuation!(request) : await answer;
      } };
    }, coalesceMs);
    const boards = runBoardOf(w.runtime);
    const { ref } = await boardOf(boards, { keepFinished: 5, nodes: ["one", "two"].map(id => ({ id, title: id, ...NODE, assignee: w.session.ref })) });
    for (const id of ["one", "two"]) {
      await boards.transition({ ref, nodeId: id, to: "running" });
      await boards.armWait({ ref, scope: { node: id, generation: 1 }, wait: mintRef("wait", `${id}-material`), target: w.session.ref, auto: true });
      await boards.transition({ ref, nodeId: id, to: "waiting" });
    }
    const end = (id: string) => boards.settleWait({ ref, nodeId: id, wait: mintRef("wait", `${id}-material`), outcome: "satisfied", onFailure: "block" });
    const goesOn = (id: string) => boards.get(ref).nodes.find(one => one.id === id)!.continuation!;
    return { ...w, started, asked, bodies, end, goesOn, ref };
  };

  it("RR-12 App 说现在忙、过会儿再问（again）：会话没有别的轮次也会再问；这期间才结束的等待并进同一次，只起一轮", async () => {
    const w = await together([{ later: { code: "STORAGE_BUSY", again: true } }]);
    try {
      await w.end("one");
      await until(() => w.asked.length === 1 && w.goesOn("one").state === "eligible", "the first answer");
      await w.end("two");
      await until(() => w.started.length > 0, "the App being asked again without another round");
      expect((await terminal(w.started[0]!)).type).toBe("completed");
      await until(() => w.goesOn("two").state === "started", "the second wait taken up");
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(w.asked).toEqual([["one"], ["one", "two"]]);
      expect(w.started).toHaveLength(1);
      expect(w.bodies[0]).toContain("one-material");
      expect(w.bodies[0]).toContain("two-material");
      expect(w.runtime.ledgerFailures).toEqual([]);
    } finally { await w.runtime.shutdown(); }
  }, 15_000);

  it("RR-13 App 留给本人（held）：停在 eligible、原因写在接续上，到点不再问；App 说可以再问才问，下一轮之后也会再问", async () => {
    for (const how of ["app-asks", "next-round"] as const) {
      const w = await together([{ held: { code: "ROUNDS_ALONE", note: "enough rounds by itself" } }]);
      try {
        await w.end("one");
        await until(() => w.asked.length === 1 && w.goesOn("one").state === "eligible", "the first answer");
        expect(w.goesOn("one").reason).toEqual({ code: "ROUNDS_ALONE", note: "enough rounds by itself" });
        await new Promise(resolve => setTimeout(resolve, 2_500));
        expect(w.asked).toHaveLength(1);
        if (how === "app-asks") await w.runtime.waits.askAgain(w.session.ref.id);
        else expect((await terminal((await plain(w, "k-person", "the person goes on")).run)).type).toBe("completed");
        await until(() => w.started.length === 1, "the App being asked again");
        expect((await terminal(w.started[0]!)).type).toBe("completed");
        expect([w.goesOn("one").state, w.goesOn("one").reason]).toEqual(["started", undefined]);
      } finally { await w.runtime.shutdown(); }
    }
  }, 20_000);

  it("RR-14 同一个会话一次只问一件：还没答的时候又有一件结束、App 又说可以再问，都等答完再问，不并排问", async () => {
    const first = Promise.withResolvers<ContinuationStartAnswer>();
    const w = await together([first.promise], 0);
    try {
      await w.end("one");
      await until(() => w.asked.length === 1, "the first ask");
      await w.end("two");
      await w.runtime.waits.askAgain();
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(w.asked).toEqual([["one"]]);
      first.resolve({ held: { code: "NOT_YET" } });
      await until(() => w.started.length === 2, "both taken up");
      expect((await Promise.all(w.started.map(terminal))).map(event => event.type)).toEqual(["completed", "completed"]);
      expect(w.asked.map(names => names.length)).toEqual(w.asked.map(() => 1));
      expect([w.goesOn("one").state, w.goesOn("two").state]).toEqual(["started", "started"]);
      expect(w.runtime.ledgerFailures).toEqual([]);
    } finally { await w.runtime.shutdown(); }
  }, 15_000);

  it("RR-15 一件还没答、另一件已经在合并短窗里：前一件说过会儿再问，后一件等到那时一起走，不单独问、也不顶掉前一件", async () => {
    const first = Promise.withResolvers<ContinuationStartAnswer>();
    const w = await together([first.promise], 150);
    try {
      await w.end("one");
      await until(() => w.asked.length === 1, "the first ask");
      await w.end("two");
      first.resolve({ later: { code: "STORAGE_BUSY", again: true } });
      await until(() => w.started.length > 0, "asked for again");
      expect((await terminal(w.started[0]!)).type).toBe("completed");
      await until(() => w.goesOn("two").state === "started", "both taken up");
      expect(w.asked).toEqual([["one"], ["one", "two"]]);
      expect(w.started).toHaveLength(1);
    } finally { await w.runtime.shutdown(); }
  }, 15_000);

  it.each(["timer", "app"] as const)("RR-16 到点再问时存储又写不进：接续不丢，%s 还能再问", async how => {
    const boards = store(), ref = await eligibleOn(boards);
    const asked: string[] = [], errors: string[] = [];
    let claims = 0;
    const driver = createContinuationDriver({
      boards: { ...boards, async claimContinuation(input) {
        if (++claims === 2) throw createPrologueError("STORAGE_UNAVAILABLE", "not writable for a moment");
        return boards.claimContinuation(input);
      } },
      waits: { get: () => undefined }, reportsOf: async () => [], material: async () => undefined,
      host: { admitDispatch: async () => ({ admit: true }), startContinuation: async ({ continuation }) => {
        asked.push(continuation.requestKey);
        return asked.length === 1 ? { later: { code: "STORAGE_BUSY", again: true } } : { run: mintRef("run", "went-on") };
      } },
      onFailure: (_, error) => errors.push((error as { code: string }).code),
    });
    try {
      await driver.resume();
      await until(() => errors.length === 1, "the second try breaking");
      expect([asked.length, continuationOf(boards, ref).state]).toEqual([1, "eligible"]);
      if (how === "app") await driver.askAgain();
      for (const deadline = Date.now() + 8_000; asked.length < 2 && Date.now() < deadline;) await new Promise(resolve => setTimeout(resolve, 20));
      expect(asked).toHaveLength(2);
      expect(continuationOf(boards, ref).state).toBe("started");
      expect(errors).toEqual(["STORAGE_UNAVAILABLE"]);
    } finally { driver.close(); }
  }, 20_000);

  it("RR-17 本人自己起跑之后，原来的停顿不再拖住后面结束的等待", async () => {
    // Put off twice, so the pause still running is the second one, 4 seconds long.
    const busy = { later: { code: "STORAGE_BUSY", again: true as const } };
    const w = await together([busy, busy], 0);
    try {
      await w.end("one");
      await until(() => w.asked.length === 2 && w.goesOn("one").state === "eligible", "the second answer");
      const { run } = await w.runtime.startAgentRun({ session: w.session, rootRef: w.rootRef, collaboration: { board: w.ref.id, node: "one" }, history: "session",
        agent: { idempotencyKey: w.goesOn("one").requestKey, mode: "build" }, start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef: w.credentialRef, messages: [{ role: "user", text: "the person goes on" }] } });
      expect((await terminal(run)).type).toBe("completed");
      const ended = Date.now();
      await w.end("two");
      await until(() => w.asked.length === 3, "the next ask");
      expect(Date.now() - ended).toBeLessThan(2_500);
      expect(w.asked[2]).toEqual(["two"]);
    } finally { await w.runtime.shutdown(); }
  }, 15_000);

  it("RR-09 App 起跑时会话正好忙（SESSION_RUN_ACTIVE / RECOVERY_BUSY / RUN_PARKED）：当作 later，接续回 eligible、不记 blocked；会话下一轮结束后再问", async () => {
    for (const code of ["SESSION_RUN_ACTIVE", "SESSION_RECOVERY_BUSY", "SESSION_RUN_PARKED"] as const) {
      let boardId = "";
      const started: Run[] = [];
      let asked = 0;
      const { host } = gatedHost((nth) => [
        calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
        says("waiting"),
        says("another round"),
        says("going on from the wait"),
      ][nth]);
      const racing: Port = (runtime) => {
        const inner = appStarts(started)(runtime);
        return { ...inner, startContinuation: async (request) => {
          asked += 1;
          if (asked === 1) throw createPrologueError(code, "a person's round got there first");
          return inner.startContinuation!(request);
        } };
      };
      const w = await world(host, racing);
      boardId = w.board.ref.id;
      const { run } = await w.startOn(`k-race-${code}`);
      expect((await terminal(run)).type).toBe("completed");
      await until(() => w.step().state === "waiting", "the step waiting");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await until(() => asked === 1, "the App being asked");
      await until(() => w.step().continuation?.state === "eligible", "the continuation back to eligible");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([asked, w.step().state, w.step().continuation?.reason]).toEqual([1, "waiting", undefined]);
      const other = await plain(w, `k-other-${code}`, "another round");
      expect((await terminal(other.run)).type).toBe("completed");
      await until(() => started.length === 1, "the App being asked again once the session is free");
      expect((await terminal(started[0]!)).type).toBe("completed");
      expect([asked, w.step().continuation?.state]).toEqual([2, "started"]);
      expect(w.runtime.ledgerFailures).toEqual([]);
      await w.runtime.shutdown();
    }
  });

  it("RR-11 占下接续后会话的授权变了（归档）：不卡在 claimed——问 App 之前变的放回 eligible，问的时候变的照 App 的答复落（later 回 eligible、拒绝记 blocked 带原因、它起的那一跑照常绑上）；会话恢复后用请求键起的那一轮照常接上（started）", async () => {
    for (const when of ["claiming", "asking", "asking-refused", "asking-run"] as const) {
      let boardId = "";
      const started: Run[] = [];
      let asked = 0;
      const { host } = gatedHost((nth) => [
        calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
        says("waiting"),
        says(when === "asking-run" ? "a round the App started" : "going on from the wait"),
      ][nth]);
      let archive: (() => Promise<void>) | undefined;
      const archiving: Port = (runtime) => {
        const inner = appStarts(started)(runtime);
        return { ...inner, startContinuation: async () => {
          asked += 1;
          if (when === "asking-run") {
            // A run the App started its own way (not under the request key), ended, then the session is archived.
            const other = await w.runtime.startAgentRun({ session: w.session, rootRef: w.rootRef, history: "session",
              start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: w.credentialRef, messages: [{ role: "user", text: "a round the App started" }] },
              agent: { idempotencyKey: "k-app-own", mode: "build" } });
            started.push(other.run);
            expect((await terminal(other.run)).type).toBe("completed");
            await archive?.();
            return { run: other.run.ref };
          }
          await archive?.();
          return when === "asking-refused" ? { refused: { code: "BUDGET", note: "no budget left" } } : { later: { code: "SESSION_BUSY" } };
        } };
      };
      const w = await world(host, archiving);
      boardId = w.board.ref.id;
      const archived = Promise.withResolvers<void>();
      let once = false;
      const doArchive = () => { if (!once) { once = true; void w.session.archive().then(archived.resolve, archived.reject); } return archived.promise; };
      if (when !== "claiming") archive = doArchive;
      else w.runtime.boards.subscribe((event) => { if (event.type === "wait" && event.nodeId === "root" && event.state === "claimed") void doArchive(); });
      const { run } = await w.startOn(`k-revoked-${when}`);
      expect((await terminal(run)).type).toBe("completed");
      await until(() => w.step().state === "waiting", "the step waiting");
      await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
      await archived.promise;
      if (when === "asking-run") {
        await until(() => w.step().continuation?.state === "started", "the App's run bound");
        expect([asked, w.step().continuation?.run?.id]).toEqual([1, started[0]!.ref.id]);
        await w.runtime.shutdown();
        continue;
      }
      if (when === "asking-refused") {
        await until(() => w.step().continuation?.state === "blocked", "the refusal recorded");
        expect([asked, w.step().continuation?.reason, started.length]).toEqual([1, { code: "BUDGET", note: "no budget left" }, 0]);
        await w.runtime.shutdown();
        continue;
      }
      await until(() => w.step().continuation?.state === "eligible", "the claim given back");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([w.step().state, w.step().continuation?.state, w.step().continuation?.reason, started.length]).toEqual(["waiting", "eligible", undefined, 0]);
      // Given back, it is eligible again: the App may be asked again (it answers later here), and nothing started meanwhile.
      expect(when === "asking" ? asked >= 1 : asked === 0).toBe(true);
      // The push that met the changed session is recorded as the SDK records one that meets it before the claim.
      expect(w.runtime.ledgerFailures.length > 0 && w.runtime.ledgerFailures.every((one) => one.kind === "continuation-failed" && one.code === "SESSION_NOT_ACTIVE")).toBe(true);
      await w.session.restore();
      const session = (await w.runtime.sessions.open(w.session.ref))!;
      const next = await w.runtime.startAgentRun({ session, rootRef: w.rootRef, collaboration: w.at, history: "session",
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: w.credentialRef, messages: [{ role: "user", text: "go on" }] },
        agent: { idempotencyKey: w.step().continuation!.requestKey, mode: "build" } });
      expect((await terminal(next.run)).type).toBe("completed");
      expect([w.step().continuation?.state, w.step().continuation?.run?.id]).toEqual(["started", next.run.ref.id]);
      await w.runtime.shutdown();
    }
  });
  it("接续推送撞上已经归档的会话：不问 App、什么都不起，记 continuation-failed / SESSION_NOT_ACTIVE，接续留在 eligible（和归档进行中同一口径）", async () => {
    let boardId = "";
    const started: Run[] = [];
    let asked = 0;
    const { host } = gatedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "node", board: boardId, node: "c" }], reason: "c 的结果" }),
      says("waiting"),
    ][nth]);
    // The board's writes wait for the archive to finish once it has begun: the claim given back lands after the session is
    // archived, so the push that follows meets an archived session with what the wait brought already written.
    let hold: Promise<unknown> | undefined;
    const held = (kind: unknown) => hold !== undefined && String(kind).includes("taskboards");
    const storage = new Proxy(host.storage, {
      get(target, name) {
        const value = Reflect.get(target, name) as unknown;
        if (typeof value !== "function") return value;
        if (name !== "commit" && name !== "commitBatch" && name !== "commitGuarded") return value.bind(target);
        return async (...args: unknown[]) => {
          const inputs = (Array.isArray(args[0]) ? args[0] : [args[0]]) as readonly { readonly kind: unknown }[];
          if (inputs.some((one) => held(one.kind))) await hold?.catch(() => undefined);
          return (value as (...all: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const counting: Port = (runtime) => {
      const inner = appStarts(started)(runtime);
      return { ...inner, startContinuation: async (input) => { asked += 1; return inner.startContinuation!(input); } };
    };
    const w = await world({ ...host, storage }, counting);
    boardId = w.board.ref.id;
    let archived: Promise<void> | undefined;
    w.runtime.boards.subscribe((event) => {
      if (archived === undefined && event.type === "wait" && event.nodeId === "root" && event.state === "claimed") hold = archived = w.session.archive();
    });
    const { run } = await w.startOn("k-archived-before-push");
    expect((await terminal(run)).type).toBe("completed");
    await until(() => w.step().state === "waiting", "the step waiting");
    await w.runtime.boards.transition({ ref: w.board.ref, nodeId: "c", to: "succeeded" });
    await until(() => archived !== undefined, "the claim made");
    await archived;
    // The claim given back, then the push after it: either it records the session as not active, or it asks the App.
    await until(() => asked > 0 || w.runtime.ledgerFailures.length >= 2, "the push after the claim given back");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect([asked, started.length, w.step().state, w.step().continuation?.state]).toEqual([0, 0, "waiting", "eligible"]);
    expect(w.runtime.ledgerFailures.every((one) => one.kind === "continuation-failed" && one.code === "SESSION_NOT_ACTIVE")).toBe(true);
    await w.runtime.shutdown();
  });
});

describe("等一步时也听它问的问题（asks）：问了就算这一项有了结果，不必等到它做完", () => {
  const now = async () => 1_000;
  const world = () => {
    const asked = new Map<string, { id: string; revision: number; askedAtMs: number }>();
    const nodes = new Map<string, { state: "running" | "succeeded"; holder?: string }>([["x", { state: "running", holder: "child" }], ["y", { state: "running", holder: "other" }]]);
    const waits = createWaitRegistry({
      newId: (() => { let n = 0; return () => `w${String(++n)}`; })(), now,
      limits: { maxDeadlineMs: 10_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: { arm: async () => undefined, settle: async () => undefined, prepareStepCancellation: () => async () => undefined },
      sources: {
        command: (): BackgroundTask | undefined => undefined,
        commandOutput: async () => undefined,
        envelope: () => undefined,
        replyTo: () => undefined,
        node: (_b, id) => nodes.get(id),
        question: (_b, id) => asked.get(id),
        pending: () => undefined,
        holds: () => true,
      },
    });
    const arrangement = (on: WaitArrangement["on"]): BoardArrangement => ({ scope: { kind: "board-step" as const, board: "p", node: "step", generation: 1 }, on, mode: "any", until: "settled",
      onFailure: "continue", onEarlyContinue: "keep", deadlineMs: 6_000, autoContinue: true });
    return { waits, asked, nodes, arrangement };
  };

  it("RR-04 RR-05 孩子开了一个问题（在 since 之后）：这一项 satisfied、带问题的引用；任一项有了结果就定（any + settled 先到先定）；描述里写出来", async () => {
    const w = world();
    const armed = await w.waits.arm({ session: me, reason: "x 做完或者问我", arrangement: w.arrangement([
      { kind: "node", board: "p", node: "x", asks: { since: 900 } }, { kind: "node", board: "p", node: "y" },
    ]) }, 1_000);
    expect(armed.wait.state).toBe("waiting");
    w.asked.set("x", { id: "q-old", revision: 1, askedAtMs: 800 });
    await w.waits.check(1_001);
    expect(w.waits.get(armed.wait.ref.id)?.state).toBe("waiting");
    w.asked.set("x", { id: "q-1", revision: 1, askedAtMs: 950 });
    await w.waits.check(1_002);
    const ended = w.waits.get(armed.wait.ref.id)!;
    expect([ended.state, ended.observations[0]?.status, ended.observations[0]?.source, ended.observations[1]?.status])
      .toEqual(["satisfied", "satisfied", { ref: "q-1", version: "1" }, "pending"]);
    expect(describeWait(ended)).toContain("step x of board p (or a question it asks): satisfied (asks question q-1)");
    w.waits.close();
  });

  it("an unanswered question after the deadline is new to the next wait, even if a sibling made the deadline", async () => {
    const w = world();
    try {
      const arm = (at: number, deadlineMs: number) => w.waits.arm({ session: me, by: "app", reason: "both helpers",
        arrangement: { ...w.arrangement(["x", "y"].map(node => ({ kind: "node", board: "p", node, asks: {} }))), mode: "all", early: true, deadlineMs } }, at);
      const { wait } = await arm(1_000, 6_000);
      w.asked.set("x", { id: "late", revision: 1, askedAtMs: 6_001 });
      w.asked.set("y", { id: "on-time", revision: 1, askedAtMs: 6_000 });
      await w.waits.check(6_002);
      expect(w.waits.get(wait.ref.id)).toMatchObject({ state: "satisfied", observations: [{ status: "pending" }, { status: "satisfied" }] });
      expect((await arm(6_002, 9_000)).wait).toMatchObject({ state: "satisfied",
        observations: [{ status: "satisfied", source: { ref: "late" } }, { status: "pending" }] });
    } finally { w.waits.close(); }
  });


  it.each([900, 800])("RR-07 同一步骤前一题已通知，下一题不受重复时刻或墙钟回拨影响 %s", async askedAtMs => {
    const w = world();
    w.asked.set("x", { id: "first", revision: 1, askedAtMs: 900 });
    const arm = (at: number) => w.waits.arm({ session: me, reason: "next question", runEnded: true,
      arrangement: w.arrangement([{ kind: "node", board: "p", node: "x", asks: {} }]) }, at);
    const first = await arm(900);
    expect(first.wait.observations[0]?.source?.ref).toBe("first");
    const second = await arm(askedAtMs);
    expect(second.wait.state).toBe("waiting");
    w.asked.set("x", { id: "next", revision: 1, askedAtMs });
    await w.waits.check(askedAtMs);
    expect(w.waits.get(second.wait.ref.id)).toMatchObject({ state: "satisfied", observations: [{ source: { ref: "next" } }] });
    expect((await arm(askedAtMs)).wait.state).toBe("waiting");
    w.waits.close();
  });

  it.each(["agent", "app"] as const)("等齐时提问先叫醒，同一个问题只叫一次，之后仍等全部（%s 登记）", async by => {
    const w = world();
    const on = ["x", "y"].map(node => ({ kind: "node" as const, board: "p", node, asks: {} }));
    const arm = async () => (await w.waits.arm({ session: me, reason: "both parts", by, ...(by === "agent" && { runEnded: true }),
      arrangement: { ...w.arrangement(on), mode: "all", early: true } }, 1_000)).wait.ref.id;
    const first = await arm();
    w.asked.set("x", { id: "q-1", revision: 1, askedAtMs: 990 });
    await w.waits.check(1_001);
    expect(w.waits.get(first)).toMatchObject({ state: "satisfied", observations: [{ fact: "node-asks" }, { status: "pending" }] });
    const second = await arm();
    expect(w.waits.get(second)?.state).toBe("waiting");
    w.nodes.set("y", { state: "succeeded", holder: "other" });
    await w.waits.check(1_002);
    expect(w.waits.get(second)?.state).toBe("waiting");
    w.nodes.set("x", { state: "succeeded", holder: "child" });
    await w.waits.check(1_003);
    expect(w.waits.get(second)?.state).toBe("satisfied");
    w.waits.close();
  });

  it("RR-08 等的那一步要对账（它的跑没活过重启）：等待立刻 needs-reconciliation，不再坐到期限", async () => {
    const w = world();
    const armed = await w.waits.arm({ session: me, reason: "x 或 y", arrangement: w.arrangement([
      { kind: "node", board: "p", node: "x", asks: {} }, { kind: "node", board: "p", node: "y" },
    ]) }, 1_000);
    w.nodes.set("x", { state: "needs-reconciliation" as never, holder: "child" });
    await w.waits.check(1_001);
    const ended = w.waits.get(armed.wait.ref.id)!;
    expect([ended.state, ended.observations[0]?.status, ended.observations[0]?.note]).toEqual(["needs-reconciliation", "unknown", "the step needs reconciliation"]);
    w.waits.close();
  });

  it("RR-10 跑已收工后才挂的等待（runEnded）：已有结果就按等待自己的结果落（satisfied，接续 eligible），不当作「结果先到」取消", async () => {
    const settled: string[] = [];
    const waits = createWaitRegistry({
      newId: (() => { let n = 0; return () => `w-ended-${String(++n)}`; })(), now: async () => 1_000,
      limits: { maxDeadlineMs: 10_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true, external: DEFAULT_EXTERNAL_LIMITS },
      board: { arm: async () => undefined, settle: async (input) => { settled.push(input.outcome); }, prepareStepCancellation: () => async () => undefined },
      sources: { command: (): BackgroundTask | undefined => undefined, commandOutput: async () => undefined, envelope: () => undefined, replyTo: () => undefined,
        node: () => ({ state: "succeeded", holder: "child", endedAtMs: 990 }), pending: () => undefined, holds: () => true },
    });
    const arrangement: WaitArrangement = { scope: { kind: "board-step" as const, board: "p", node: "step", generation: 1 }, on: [{ kind: "node", board: "p", node: "x", asks: {} }],
      mode: "any", until: "settled", onFailure: "continue", onEarlyContinue: "keep", deadlineMs: 6_000, autoContinue: true };
    const ended = await waits.arm({ session: me, reason: "x", arrangement, runEnded: true }, 1_000);
    const yielded = await waits.arm({ session: me, reason: "x", arrangement: { ...arrangement, scope: { ...arrangement.scope, node: "other" } } }, 1_000);
    expect([ended.already, ended.wait.state, yielded.already, settled]).toEqual([true, "satisfied", true, ["satisfied", "result-first"]]);
    waits.close();
  });

  it("RR-04 asks 的形状不对：WAIT_CONDITION_INVALID，什么都不登记", async () => {
    const w = world();
    for (const asks of [null, [], { since: "soon" }, { since: 1.5 }, { other: 1 }]) {
      await expect(w.waits.arm({ session: me, reason: "x", arrangement: w.arrangement([{ kind: "node", board: "p", node: "x", asks } as never]) }, 1_000))
        .rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    }
    expect(w.waits.list()).toEqual([]);
    w.waits.close();
  });
});
