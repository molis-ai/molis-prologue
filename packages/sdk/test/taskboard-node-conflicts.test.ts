import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueError, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf, memoryRows } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

/*
 * P2k（docs/slices/taskboard-collaboration.md「板的写法」）：带版本的改图只看这次碰到的那几步在给的版本之后有没有被改过。
 * 几个会话、Runtime 自己的记账共用一张板时，别的步骤怎么动，都不让一次改图落空；同一步被别人改过，才是冲突。
 */

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const one = mintRef("session", "s-1");
const two = mintRef("session", "s-2");

function store() {
  let n = 0;
  return createRunBoard(() => `b${String(++n)}`);
}

async function refused(run: () => Promise<unknown>): Promise<PrologueError> {
  try { await run(); } catch (error) { return error as PrologueError; }
  throw new Error("Expected this to be refused.");
}

/** A project's board: one root, a block for each of two sessions under it. */
async function project(boards: ReturnType<typeof store>) {
  const board = await boardOf(boards, { keepFinished: 10, nodes: [
    { id: "project", title: "project", ...NODE },
    { id: "a", title: "a", ...NODE, parent: "project", assignee: one },
    { id: "b", title: "b", ...NODE, parent: "project", assignee: two },
  ] });
  return board;
}

const node = (boards: ReturnType<typeof store>, board: { ref: ReturnType<typeof mintRef<"task-board">> }, id: string) =>
  boards.get(board.ref).nodes.find((entry) => entry.id === id)!;

describe("P2k 按节点判冲突：带版本的改图只看碰到的那几步", () => {
  it("两块各改各的：拿着同一个旧版本，碰的那一步没变就落下；每一步记下它最后被改时的版本", async () => {
    const boards = store();
    const board = await project(boards);
    // 开板是第 1 版，这一组步骤是第 2 版加上去的。
    expect(board.nodes.map((entry) => entry.changedAt)).toEqual([2, 2, 2]);
    const seen = board.version;
    const afterA = await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "a 开始", atMs: 1 });
    // The board moved on; b was not touched, so b's holder reporting from the version it read still lands.
    const afterB = await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b 开始", atMs: 2 });
    expect(afterB.version).toBe(afterA.version + 1);
    expect([node(boards, board, "a").reports.length, node(boards, board, "b").reports.length]).toEqual([1, 1]);
    expect([node(boards, board, "project").changedAt, node(boards, board, "a").changedAt, node(boards, board, "b").changedAt]).toEqual([seen, afterA.version, afterB.version]);
  });

  it("同一步在给的版本之后被别人改过：冲突，说出是哪一步，图一个字节不动", async () => {
    const boards = store();
    const board = await project(boards);
    const seen = board.version;
    await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, human: { kind: "human", id: "person" }, override: true, note: "人先改了 a", atMs: 1 });
    const before = boards.get(board.ref);
    const error = await refused(() => boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "旧版本", atMs: 2 }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
    expect(error.message).toContain(`Step "a" changed after version ${String(seen)}`);
    expect(boards.get(board.ref)).toEqual(before);
  });

  it("比现在还新的版本、改整张板（取消整张板），照旧比整张板的版本", async () => {
    const boards = store();
    const board = await project(boards);
    expect((await refused(() => boards.report({ ref: board.ref, expectedVersion: board.version + 1, nodeId: "a", by: undefined, session: one, note: "x", atMs: 1 }))).code).toBe("TASKBOARD_CONFLICT");
    await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "b", by: undefined, session: two, note: "b", atMs: 1 });
    expect((await refused(() => boards.cancelBoard({ ref: board.ref, expectedVersion: board.version }))).code).toBe("TASKBOARD_CONFLICT");
  });

  it("加一步碰到的是它的父步骤与依赖：它们在那之后被改过才冲突；不挂在谁下面、不依赖谁就不比", async () => {
    const boards = store();
    const board = await project(boards);
    const seen = board.version;
    await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b 动了", atMs: 1 });
    // Under a, after only b moved: lands.
    await boards.add({ ref: board.ref, expectedVersion: seen, nodes: [{ id: "a1", title: "a1", ...NODE, parent: "a", assignee: one }]});
    // Depending on b, which moved after the version given: refused.
    const error = await refused(() => boards.add({ ref: board.ref, expectedVersion: seen, nodes: [{ id: "a2", title: "a2", ...NODE, parent: "a", dependsOn: ["b"] }]}));
    expect(error.message).toMatch(/Step "b" changed/);
    // Standing on its own: nothing to compare.
    await boards.add({ ref: board.ref, expectedVersion: seen, nodes: [{ id: "loose", title: "loose", ...NODE }]});
    expect(boards.get(board.ref).nodes.map((entry) => entry.id)).toEqual(["project", "a", "b", "a1", "loose"]);
  });

  it("改依赖碰到的是这一步与它的新依赖；改派碰到的是这一步", async () => {
    const boards = store();
    const board = await boardOf(boards, { nodes: [
      { id: "x", title: "x", ...NODE }, { id: "y", title: "y", ...NODE }, { id: "z", title: "z", ...NODE },
    ] });
    const seen = board.version;
    await boards.transition({ ref: board.ref, nodeId: "y", to: "running" });
    expect((await refused(() => boards.rewire({ ref: board.ref, expectedVersion: seen, nodeId: "x", dependsOn: ["y"] }))).message).toMatch(/Step "y" changed/);
    await boards.rewire({ ref: board.ref, expectedVersion: seen, nodeId: "x", dependsOn: ["z"] });
    // The rewire changed x itself: a reassign from the old version is refused; z's is not.
    expect((await refused(() => boards.reassign({ ref: board.ref, expectedVersion: seen, nodeId: "x", assignee: one }))).message).toMatch(/Step "x" changed/);
    await boards.reassign({ ref: board.ref, expectedVersion: seen, nodeId: "z", assignee: one });
    expect(node(boards, board, "z").assignee).toEqual(one);
  });

  it("Runtime 自己记账（开尝试）改的是那一步：拿着之前的版本，那一步报不上去，别的步骤照样报", async () => {
    const boards = store();
    const board = await project(boards);
    const seen = board.version;
    await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    await boards.beginAttempt({ ref: board.ref, nodeId: "a", scope: { node: "a", generation: 1 }, attempt: { session: one, requestKey: "start:k" }, atMs: 1 });
    expect((await refused(() => boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "旧", atMs: 1 }))).code).toBe("TASKBOARD_CONFLICT");
    await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b", atMs: 1 });
  });

  it("重开读回来，每一步改过的那一版跟着它那一格回来：旧版本只碰没变的那一步照样报得上，碰改过的照样冲突", async () => {
    const disk = memoryRows();
    let n = 0;
    const first = createRunBoard(() => `b${String(++n)}`, disk.store);
    const board = await boardOf(first, { nodes: [{ id: "p", title: "p", ...NODE }, { id: "q", title: "q", ...NODE }] });
    const seen = board.version;
    await first.report({ ref: board.ref, expectedVersion: seen, nodeId: "p", by: undefined, note: "改过", atMs: 1 });
    const boards = createRunBoard(() => `c${String(++n)}`, disk.store);
    await boards.hydrate();
    expect(boards.get(board.ref).nodes.map((entry) => entry.changedAt)).toEqual([seen + 1, seen]);
    expect((await refused(() => boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "p", by: undefined, note: "旧", atMs: 1 }))).code).toBe("TASKBOARD_CONFLICT");
    // q has not changed since `seen`, though the board is past it now.
    await boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "q", by: undefined, note: "q", atMs: 1 });
  });

  it("一跑往自己持着的步骤记回执：它自己照旧能用之前读到的版本；别人、别的跑、别的尝试、夹在中间的改动照样冲突", async () => {
    const boards = store();
    const board = await project(boards);
    const version = () => boards.get(board.ref).version;
    const begin = async (run: string) => {
      await boards.beginAttempt({ ref: board.ref, nodeId: "a", attempt: { session: one, run: mintRef("run", run), requestKey: `start:${run}` }, atMs: 1 });
      return node(boards, board, "a").attempts.at(-1)!.id;
    };
    const receipt = (run: string, attemptId: string, id: string) => boards.recordReceipt({ ref: board.ref, scope: { node: "a", generation: 1 }, session: one.id, run, attemptId,
      receipt: { kind: "file", effectRef: mintRef("effect", id), checkpointId: id } });
    const report = (expectedVersion: number, run?: string) => boards.report({ ref: board.ref, expectedVersion, nodeId: "a", by: undefined, note: "", atMs: 2,
      ...(run === undefined ? { human: { kind: "human" as const, id: "person" }, override: true } : { session: one, madeIn: { run } }) });
    await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    const first = await begin("r1");
    const seen = version();
    await receipt("r1", first, "e1");
    await receipt("r1", first, "e2");
    // Everyone else who read the step before has to read it again.
    expect((await refused(() => report(seen))).code).toBe("TASKBOARD_CONFLICT");
    expect((await refused(() => report(seen, "r2"))).code).toBe("TASKBOARD_CONFLICT");
    // The run that wrote the files knows about them, for a step it adds under its own as well.
    await boards.add({ ref: board.ref, expectedVersion: seen, nodes: [{ id: "a1", title: "a1", ...NODE, parent: "a", assignee: one }], madeIn: { run: "r1" } });
    await report(seen, "r1");
    // A person's change between two of its receipts is news to it.
    const mine = version();
    await receipt("r1", first, "e3");
    const person = (await report(version())).version;
    await receipt("r1", first, "e4");
    expect((await refused(() => report(mine, "r1"))).message).toMatch(/Step "a" changed/);
    await report(person, "r1");
    // So is another attempt on the step, whoever records on it.
    const before = version();
    await boards.settleAttempt({ ref: board.ref, nodeId: "a", attemptId: first, state: "settled", atMs: 3 });
    await receipt("r2", await begin("r2"), "e5");
    for (const run of ["r1", "r2"]) expect((await refused(() => report(before, run))).code).toBe("TASKBOARD_CONFLICT");
  });
});

// ---- The model's path: board tools in a bound run.

type Frames = { readonly frames: readonly string[] };
const call = (id: string, name: string, args: unknown): Frames => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n'] });
const say = (text: string): Frames => ({ frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] });

async function bench(turns: Frames[]) {
  const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
  const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, network: { model: true }, preset: "local-agent",
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const run = async (session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, collaboration: { board: string; node: string }) => {
    const started = await runtime.startAgentRun({ session, rootRef: grant.ref, collaboration, agent: { idempotencyKey: key, mode: "build" },
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "report" }] } });
    const results: string[] = [];
    await new Promise<void>((resolve) => started.run.subscribe((event: ModelEvent) => {
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    }));
    return results;
  };
  return { runtime, run };
}

/** A turn made when the model asks for it: what it reads, and what moves just before, happen at that moment. */
function lazy(make: () => Frames): Frames {
  return { get frames() { return make().frames; } };
}

describe("P2k 模型那条路：board-report 带着它上次读到的版本", () => {
  it("两个会话共用一张板：别的会话那一块动过，它报的那一步没变就照样落下；那一步被人改过，才把冲突交给模型", async () => {
    const turns: Frames[] = [];
    const { runtime, run } = await bench(turns);
    try {
      const first = await runtime.sessions.create(), second = await runtime.sessions.create();
      // Each session's block on the project's board, and under it the step of its own plan that its run holds.
      const board = await boardOf(runtime.boards, { keepFinished: 10, nodes: [
        { id: "project", title: "project", ...NODE },
        { id: "a", title: "a", ...NODE, parent: "project", assignee: first.ref },
        { id: "a.step", title: "a 的一步", ...NODE, parent: "a", assignee: first.ref },
        { id: "b", title: "b", ...NODE, parent: "project", assignee: second.ref },
        { id: "b.step", title: "b 的一步", ...NODE, parent: "b", assignee: second.ref },
      ] });
      const version = () => runtime.boards.get(board.ref).version;
      turns.push(lazy(() => call("t1", "board-report", { board: board.ref.id, version: version(), node: "b.step", note: "b 在做" })), say("ok"));
      expect((await run(second, "second-run", { board: board.ref.id, node: "b.step" }))[0]).toMatch(/b\.step is running/);
      // The first session's run reads the board; then the other session's block moves before it reports from what it read.
      let seen = 0;
      turns.push(lazy(() => {
        seen = version();
        void runtime.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: second.ref, note: "b 动了", atMs: 1 });
        return call("t2", "board-report", { board: board.ref.id, version: seen, node: "a.step", note: "a 在做" });
      }), say("ok"));
      expect((await run(first, "first-run", { board: board.ref.id, node: "a.step" }))[0]).toMatch(/a\.step is running/);
      expect(version()).toBeGreaterThan(seen + 1);
      expect(runtime.boards.get(board.ref).nodes.find((entry) => entry.id === "a.step")!.reports.map((entry) => entry.note)).toEqual(["a 在做"]);
      // A person changes that step; reporting it from an older version gets the conflict, naming the step.
      const before = version();
      await runtime.boards.report({ ref: board.ref, expectedVersion: before, nodeId: "a.step", by: undefined, human: { kind: "human", id: "person" }, override: true, note: "人改了这一步", atMs: 1 });
      turns.push(call("t3", "board-report", { board: board.ref.id, version: before, node: "a.step", note: "我以为没人动" }), say("ok"));
      expect((await run(first, "first-again", { board: board.ref.id, node: "a.step" }))[0]).toMatch(/Step "a\.step" changed after version/);
      expect(runtime.boards.get(board.ref).nodes.find((entry) => entry.id === "a.step")!.reports.map((entry) => entry.note)).toEqual(["a 在做", "人改了这一步"]);
    } finally { await runtime.shutdown(); }
  });

  it("受阻的那一步在给的版本之后没变，就能报回 ready；板上别处动过不算", async () => {
    const turns: Frames[] = [];
    const { runtime, run } = await bench(turns);
    try {
      const mine = await runtime.sessions.create(), other = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 10, nodes: [
        { id: "project", title: "project", ...NODE },
        { id: "a", title: "a", ...NODE, parent: "project", assignee: mine.ref },
        { id: "step", title: "step", ...NODE, parent: "a", assignee: mine.ref },
        { id: "b", title: "b", ...NODE, parent: "project", assignee: other.ref },
      ] });
      const version = () => runtime.boards.get(board.ref).version;
      let seen = 0;
      turns.push(
        lazy(() => call("t1", "board-report", { board: board.ref.id, version: version(), node: "step", state: "blocked", note: "要问一下" })),
        // It read the board after blocking; then the other block moves, before it reports back ready from what it read.
        lazy(() => {
          seen = version();
          void runtime.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: other.ref, note: "b 动了", atMs: 1 });
          return call("t2", "board-report", { board: board.ref.id, version: seen, node: "step", state: "ready", note: "问清楚了" });
        }),
        say("ok"),
      );
      const results = await run(mine, "unblock", { board: board.ref.id, node: "step" });
      expect(results[0]).toMatch(/step is blocked/);
      expect(results[1]).toMatch(/step is ready/);
      expect(runtime.boards.get(board.ref).nodes.find((entry) => entry.id === "b")!.reports.map((entry) => entry.note)).toEqual(["b 动了"]);
    } finally { await runtime.shutdown(); }
  });

  it("它刚写了文件：下一次 board-report 用写之前读到的版本，一次就成", async () => {
    const turns: Frames[] = [];
    const { runtime, run } = await bench(turns);
    try {
      const mine = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "step", title: "step", ...NODE, assignee: mine.ref }] });
      let seen = 0;
      turns.push(
        lazy(() => { seen = runtime.boards.get(board.ref).version; return call("t1", "write", { path: "new.md", text: "x\n" }); }),
        lazy(() => call("t2", "board-report", { board: board.ref.id, version: seen, node: "step", state: "succeeded", note: "写好了" })),
        say("ok"),
      );
      const results = await run(mine, "write-then-report", { board: board.ref.id, node: "step" });
      const step = runtime.boards.get(board.ref).nodes[0]!;
      expect(step.attempts[0]!.receipts).toHaveLength(1);
      expect(results[1]).toMatch(/step is succeeded/);
    } finally { await runtime.shutdown(); }
  });
});
