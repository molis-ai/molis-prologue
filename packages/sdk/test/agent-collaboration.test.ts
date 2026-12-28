import { deliveryOwner, effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it, vi } from "vitest";
import {
  createIgnoreRules,
  createSystemToolRunner,
  type CollaborationHost,
  type DispatchAdmission,
  type DispatchVerdict,
  type ModelEvent,
  type PrologueError,
  type Runtime,
  type RunBinding,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { armBackgroundWake, checkCollaboration, MAX_DISPATCH_REFUSAL_CODE_CHARS, MAX_DISPATCH_REFUSAL_NOTE_CHARS, MAX_DISPATCH_RESERVATION_CHARS, openCollaborationAttempt } from "../src/orchestration/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

type Frames = { readonly frames: readonly string[] };

function call(id: string, name: string, args: unknown): Frames {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string): Frames {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function harness(turns: Frames[], extra: { readonly collaborationHost?: CollaborationHost } = {}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } }, probe);
  const runtime = await openForInspection({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...extra,
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const start = (session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, collaboration: unknown) =>
    runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "do the step" }],
      },
      agent: { idempotencyKey: key, mode: "build" },
      ...(collaboration === undefined ? {} : { collaboration: collaboration as { board: string; node: string } }),
    });
  return { runtime, probe, start };
}

function finished(run: { subscribe(listener: (event: ModelEvent) => void): unknown }, onEvent?: (event: ModelEvent) => void): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      onEvent?.(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen);
    });
  });
}

/** Run 的终态事件之后，尝试收场是紧跟着异步落下的：等到没有活着的尝试再看图。 */
async function untilSettled(runtime: Runtime, board: ReturnType<Runtime["boards"]["get"]>["ref"], only?: string): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    const live = runtime.boards.get(board).nodes
      .filter((node) => only === undefined || node.id === only)
      .some((node) => node.attempts.some((one) => one.state === "running" || one.state === "dispatching"));
    if (!live) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("An attempt never settled.");
}

describe("COLLAB-01 开跑前核对：核不过这一次起不来，不出网、不动图、不消耗开始键", () => {
  it("形状不对、板或节点不在、节点已结束或还没就绪、负责人是别人，各自报各自的码", async () => {
    const { runtime, probe, start } = await harness([say("unused")]);
    try {
      const session = await runtime.sessions.create();
      const other = mintRef("session", "elsewhere");
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "mine", title: "mine", ...NODE, assignee: session.ref },
        { id: "theirs", title: "theirs", ...NODE, assignee: other },
        { id: "open", title: "nobody's", ...NODE },
        { id: "later", title: "later", dependsOn: ["mine"], onFailure: "block-for-human", assignee: session.ref },
        { id: "done", title: "done", ...NODE, assignee: session.ref },
      ] });
      let held = await runtime.boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "done", by: undefined, session: session.ref, note: "started", atMs: 1, to: "running" });
      held = await runtime.boards.report({ ref: held.ref, expectedVersion: held.version, nodeId: "done", by: undefined, session: session.ref, note: "ok", atMs: 2, to: "succeeded" });
      const id = board.ref.id;
      const refuse = async (collaboration: unknown, code: string) => {
        const error = await failure(() => start(session, "k-check", collaboration));
        expect(error.code, JSON.stringify(collaboration)).toBe(code);
      };
      await refuse({ board: id, node: "" }, "AGENT_START_INVALID");
      await refuse({ board: "", node: "mine" }, "AGENT_START_INVALID");
      await refuse("mine", "AGENT_START_INVALID");
      await refuse(["mine"], "AGENT_START_INVALID");
      await refuse({ board: "no-such-board", node: "mine" }, "TASKBOARD_NOT_FOUND");
      await refuse({ board: id, node: "ghost" }, "TASKBOARD_NOT_FOUND");
      await refuse({ board: id, node: "done" }, "TASKBOARD_CONFLICT");
      await refuse({ board: id, node: "later" }, "TASKBOARD_CONFLICT");
      await refuse({ board: id, node: "theirs" }, "TASKBOARD_NOT_ASSIGNED");

      held = runtime.boards.get(board.ref);
      expect(held.nodes.every((node) => node.attempts.length === 0)).toBe(true);
      expect(probe.bodies ?? []).toEqual([]);
      // 一个都没消耗开始键：同一个键随后带着对的绑定照常起得来。
      const ok = await start(session, "k-check", { board: id, node: "mine" });
      expect((await finished(ok.run)).at(-1)?.type).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-01b 没定负责人的节点：开跑一步认领", () => {
  it("开跑时节点还没定负责人：同一次写入认领给这个会话（代次加一、进展留一条交接），尝试开在新的一代；多余的键不看", async () => {
    const { runtime, probe, start } = await harness([say("done")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "open", title: "nobody's", ...NODE }] });
      const seen: string[] = [];
      runtime.boards.subscribe((event) => { if (event.board === board.ref.id) seen.push(event.type); });
      // 代次不是 App 给的：带了也不用，不拒。
      const { run } = await start(session, "k-claim", { board: board.ref.id, node: "open", generation: 9, extra: true });
      expect((await finished(run)).at(-1)?.type).toBe("completed");
      await untilSettled(runtime, board.ref);
      const node = runtime.boards.get(board.ref).nodes[0]!;
      expect(node).toMatchObject({ state: "running", generation: 2, assignee: { kind: "session", id: session.ref.id } });
      expect(node.attempts).toHaveLength(1);
      expect(node.attempts[0]).toMatchObject({ generation: 2, state: "settled", run: { id: run.ref.id } });
      expect(node.reports).toHaveLength(1);
      expect(node.reports[0]?.handover).toEqual({ from: undefined, to: session.ref });
      // 认领与开尝试是一次写入；绑 Run 与带到 running 是一次写入。
      expect(seen.slice(0, 4)).toEqual(["handed-over", "attempt", "attempt", "node-state"]);
      expect((probe.bodies ?? []).length).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("别的会话已经认领了：这一跑起不来（TASKBOARD_NOT_ASSIGNED），不出网，图不动", async () => {
    const { runtime, probe, start } = await harness([say("unused")]);
    try {
      const first = await runtime.sessions.create();
      const second = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "open", title: "nobody's", ...NODE }] });
      const claimed = await runBoardOf(runtime).beginAttempt({ ref: board.ref, nodeId: "open", attempt: { session: first.ref, requestKey: "first" }, atMs: 1, claim: true });
      expect(claimed.nodes[0]?.assignee).toEqual(first.ref);
      const error = await failure(() => start(second, "k-late", { board: board.ref.id, node: "open" }));
      expect(error.code).toBe("TASKBOARD_NOT_ASSIGNED");
      expect(runtime.boards.get(board.ref)).toEqual(claimed);
      expect(probe.bodies ?? []).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-02 绑定：开尝试、Run 绑上去、节点带到 running，跑完收场而节点自己不动", () => {
  it("尝试开在节点当前这一代，首个请求前就绑上 Run（attemptOf 找得回），跑完尝试 settled、节点仍是 running", async () => {
    const { runtime, probe, start } = await harness([say("done")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
      ] });
      // 此刻节点换过一次手（权威变过）：尝试开在第 2 代。
      const bumped = await runtime.boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "root", assignee: session.ref });
      expect(bumped.nodes[0]?.generation).toBe(2);
      const { run } = await start(session, "k-bind", { board: board.ref.id, node: "root" });
      const events = await finished(run);
      expect(events.at(-1)?.type).toBe("completed");
      await untilSettled(runtime, board.ref);

      const after = runtime.boards.get(board.ref);
      const node = after.nodes[0]!;
      expect(node.state).toBe("running");
      expect(node.attempts).toHaveLength(1);
      expect(node.attempts[0]).toMatchObject({ generation: 2, state: "settled", run: { id: run.ref.id }, session: { id: session.ref.id }, requestKey: "start:k-bind" });
      expect(node.attempts[0]?.reason).toBeUndefined();
      expect(runtime.boards.attemptOf(run.ref)).toEqual({ board: board.ref, node: "root", attempt: node.attempts[0]?.id, generation: 2 });
      expect((probe.bodies ?? []).length).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("没绑的跑：板上一个尝试都不留，行为和以前一样", async () => {
    const { runtime, start } = await harness([say("done")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
      const { run } = await start(session, "k-plain", undefined);
      expect((await finished(run)).at(-1)?.type).toBe("completed");
      const after = runtime.boards.get(board.ref);
      expect(after.nodes[0]).toMatchObject({ state: "ready", attempts: [], generation: 1 });
      expect(runtime.boards.attemptOf(run.ref)).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("取消的跑：尝试 settled 并写明 RUN_CANCELLED；节点不被改成 cancelled", async () => {
    const { runtime, start } = await harness([call("c1", "board-read", { board: "x" }), say("late")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
      const { run } = await start(session, "k-cancel", { board: board.ref.id, node: "n" });
      const ended = finished(run, (event) => {
        if (event.type === "tool-result") void run.cancel();
      });
      const events = await ended;
      expect(events.at(-1)?.type).toBe("cancelled");
      await untilSettled(runtime, board.ref);
      const node = runtime.boards.get(board.ref).nodes[0]!;
      expect(node.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_CANCELLED" } });
      expect(node.state).toBe("running");
    } finally {
      await runtime.shutdown();
    }
  });

  it("同一个开始键只能开一次尝试：再用同一个键是冲突，不出网，图不动", async () => {
    const { runtime, probe, start } = await harness([say("one"), say("two")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
      const first = await start(session, "k-once", { board: board.ref.id, node: "n" });
      await finished(first.run);
      await untilSettled(runtime, board.ref);
      const requests = (probe.bodies ?? []).length;
      const version = runtime.boards.get(board.ref).version;
      const error = await failure(() => start(session, "k-once", { board: board.ref.id, node: "n" }));
      expect(error.code).toBe("TASKBOARD_CONFLICT");
      expect(error.message).toMatch(/already opened an attempt/);
      expect((probe.bodies ?? []).length).toBe(requests);
      expect(runtime.boards.get(board.ref).version).toBe(version);
      // 新的键照常再开一次。
      const second = await start(session, "k-again", { board: board.ref.id, node: "n" });
      await finished(second.run);
      await untilSettled(runtime, board.ref);
      expect(runtime.boards.get(board.ref).nodes[0]?.attempts.map((one) => one.requestKey)).toEqual(["start:k-once", "start:k-again"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("开了尝试却没来得及绑 Run（重启、或收场没记上）：同一个键、同一代，接着用那次 dispatching 的尝试；节点换过一代就拒绝", async () => {
    const { runtime, start } = await harness([say("resumed")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "a", title: "a", ...NODE, assignee: session.ref },
        { id: "b", title: "b", ...NODE, assignee: session.ref },
      ] });
      // 上一次起跑开了尝试就断了：a 上留着一次 dispatching，b 上也有一次，随后 b 改过派（代次 +1）。
      let now = board;
      for (const node of ["a", "b"]) {
        now = await runBoardOf(runtime).beginAttempt({ ref: now.ref, expectedVersion: now.version, nodeId: node,
          attempt: { session: session.ref, requestKey: `start:k-${node}` }, atMs: 1 });
      }
      now = await runtime.boards.reassign({ ref: now.ref, expectedVersion: now.version, nodeId: "b", assignee: session.ref });
      expect(now.nodes.find((node) => node.id === "b")?.generation).toBe(2);

      const stale = await failure(() => start(session, "k-b", { board: board.ref.id, node: "b" }));
      expect(stale.code).toBe("TASKBOARD_STALE_GENERATION");

      const { run } = await start(session, "k-a", { board: board.ref.id, node: "a" });
      expect((await finished(run)).at(-1)?.type).toBe("completed");
      await untilSettled(runtime, board.ref, "a");
      const attempts = runtime.boards.get(board.ref).nodes.find((node) => node.id === "a")!.attempts;
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({ state: "settled", run: { id: run.ref.id }, requestKey: "start:k-a" });
    } finally {
      await runtime.shutdown();
    }
  });

  it("绑定位置进开始指纹：同一个键换了节点是幂等冲突，不是复用", async () => {
    const { runtime, start } = await harness([say("one")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "a", title: "a", ...NODE, assignee: session.ref },
        { id: "b", title: "b", ...NODE, assignee: session.ref },
      ] });
      const first = await start(session, "k-same", { board: board.ref.id, node: "a" });
      await finished(first.run);
      await untilSettled(runtime, board.ref);
      const error = await failure(() => start(session, "k-same", { board: board.ref.id, node: "b" }));
      expect(error.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect(runtime.boards.get(board.ref).nodes.find((node) => node.id === "b")?.attempts).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-03 绑定的跑每次改图都带着它那一代：节点换手之后旧的跑写不进去", () => {
  /** 在第 n 个工具结果出来的当口（下一次请求之前）同步地做点什么：脚本里的下一轮由它按真实版本现排。 */
  function onResults(handlers: Array<(text: string) => void>): (event: ModelEvent) => void {
    let seen = 0;
    return (event) => {
      if (event.type !== "tool-result") return;
      handlers[seen]?.(event.text);
      seen += 1;
    };
  }

  it("同一块板：代次对得上照常改；root 换手（代次 +1）之后同一个跑的 board-report 报 TASKBOARD_STALE_GENERATION，图不动", async () => {
    const turns: Frames[] = [];
    const { runtime, start } = await harness(turns);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
      ] });
      const id = board.ref.id;
      const versionOf = (text: string) => Number(/at version (\d+)/.exec(text)?.[1]);
      const results: string[] = [];
      turns.push(call("t1", "board-read", { board: id }));
      const handle = onResults([
        (text) => {
          turns.push(call("t2", "board-report", { board: id, version: versionOf(text), node: "root", note: "started" }));
        },
        () => {
          // root 交给了别的会话：权威换手，代次 +1。这一跑只报得了它持着的 root，挡下它的是代次。
          // 改图落盘之后才换进内存，换手此刻还没生效；但同一张板的改动排成一列，下一次报告排在它后面，
          // 那时板正好比现在高一版——模型拿的是换手之后的版本，版本对得上。
          const before = runtime.boards.get(board.ref).version;
          void runtime.boards.handOver({ ref: board.ref, expectedVersion: before, nodeId: "root",
            from: session.ref, to: mintRef("session", "someone-else"), note: "taken over", atMs: 5 });
          turns.push(call("t3", "board-report", { board: id, version: before + 1, node: "root", note: "after the hand-over", state: "succeeded" }), say("done"));
        },
      ]);
      const { run } = await start(session, "k-scope", { board: id, node: "root" });
      const events = await finished(run, (event) => {
        if (event.type === "tool-result") results.push(event.text);
        handle(event);
      });
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[1]).not.toMatch(/TASKBOARD_/);
      expect(results[2]).toMatch(/TASKBOARD_STALE_GENERATION/);
      const after = runtime.boards.get(board.ref);
      const root = after.nodes.find((node) => node.id === "root")!;
      expect(root.state).toBe("running");
      expect(root.reports.map((one) => one.note)).toEqual(["started", "taken over"]);
      expect(root.generation).toBe(2);
    } finally {
      await runtime.shutdown();
    }
  });

  it("board-plan 往绑定的板上加步骤：代次对得上就加；root 换手之后报 TASKBOARD_STALE_GENERATION，一步都不加", async () => {
    const turns: Frames[] = [];
    const { runtime, start } = await harness(turns);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const add = vi.spyOn(runBoardOf(runtime), "add");
      const plan = (key: string) => call(key, "board-plan", { nodes: [{ id: "p1", title: "p1", dependsOn: [], onFailure: "block-for-human" }] });
      const results: string[] = [];
      turns.push(plan("p-ok"));
      const handle = onResults([
        () => {
          void runtime.boards.handOver({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "root",
            from: session.ref, to: mintRef("session", "someone-else"), note: "taken over", atMs: 5 });
          turns.push(plan("p-stale"), say("done"));
        },
      ]);
      const { run } = await start(session, "k-plan", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => {
        if (event.type === "tool-result") results.push(event.text);
        handle(event);
      });
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).not.toMatch(/TASKBOARD_/);
      expect(results[1]).toMatch(/TASKBOARD_STALE_GENERATION/);
      // 第一次加上了；位置过期之后那一次在板的写里按代次拒了，板上仍只有 p1。
      expect(add).toHaveBeenCalledTimes(2);
      expect(runtime.boards.get(board.ref).nodes.map((one) => one.id)).toEqual(["root", "p1"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

function toolNamesIn(body: string): readonly string[] {
  return ((JSON.parse(body) as { readonly tools?: readonly { readonly name: string }[] }).tools ?? []).map((tool) => tool.name);
}

const BOUND_ONLY = ["board-open", "dispatch-subagent", "board-plan", "board-revise", "board-report", "board-wait", "session-send", "session-inject"];

describe("COLLAB-06 没绑节点的跑里协作工具不进名单；绑了的都在", () => {
  it("没绑：board-read 在、四个协作工具不在；绑了：全在。点名这些工具的角色在没绑的跑里照样冻得出来（只是模型看不见）", async () => {
    const { runtime, probe, start } = await harness([say("plain"), say("bound"), say("persona")]);
    try {
      const persona = runtime.characters.create({ id: "planner", name: "Planner", role: "plans", tools: ["read", "board-read", ...BOUND_ONLY] });
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });

      const plain = await start(session, "k-plain", undefined);
      await finished(plain.run);
      const bound = await start(session, "k-bound", { board: board.ref.id, node: "root" });
      await finished(bound.run);
      const [unboundBody, boundBody] = probe.bodies ?? [];
      for (const name of BOUND_ONLY) expect(toolNamesIn(unboundBody!), name).not.toContain(name);
      expect(toolNamesIn(unboundBody!)).toContain("board-read");
      for (const name of [...BOUND_ONLY, "board-read"]) expect(toolNamesIn(boundBody!), name).toContain(name);

      // A character that names them still starts unbound — the ceiling is not narrowed, only what the model is shown.
      const cred = await runtime.credentials.write({ label: "k2", secret: { plaintext: new TextEncoder().encode("sk-y") } });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: "plan" }] },
        agent: { idempotencyKey: "k-persona", mode: "build", toolNames: [] },
      });
      expect((await finished(run)).at(-1)?.type).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-07 绕过名单直调协作工具：没绑报 TASKBOARD_NOT_BOUND，零派出、零改图、零发信", () => {
  it("dispatch-subagent、board-plan、board-revise、board-report、board-wait、session-send、session-inject 都被挡在执行体里；board-read 不挡；绑了就放行", async () => {
    const { runtime } = await harness([]);
    try {
      const calls: string[] = [];
      let binding: RunBinding | undefined;
      const surface = {
        plan: async () => { calls.push("plan"); return runtime.boards.get(mintRef("task-board", "none")); },
        read: async () => { calls.push("read"); return { version: 1, nodes: [], cursor: undefined }; },
        addNode: async () => { calls.push("addNode"); throw new Error("not reached"); },
        rewire: async () => { calls.push("rewire"); throw new Error("not reached"); },
        reassign: async () => { calls.push("reassign"); throw new Error("not reached"); },
        report: async () => { calls.push("report"); throw new Error("not reached"); },
        name: () => "x",
      };
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        pendings: effectOwner(runtime).pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
        board: surface as never,
        dispatchSubagent: (async () => { calls.push("dispatch"); throw new Error("not reached"); }) as never,
        orchestration: {
          send: async () => { calls.push("send"); throw new Error("not reached"); },
          inject: async () => { calls.push("inject"); throw new Error("not reached"); },
        } as never,
        collaboration: () => binding,
      });
      const abort = { requested: () => false, subscribe: () => () => undefined };
      const call = (name: string, args: Record<string, unknown>) =>
        runner({ registration: runtime.systemTools.find((one) => one.name === name)!.registration, args, abort });
      const refuse = async (name: string, args: Record<string, unknown>) => {
        const error = await failure(() => call(name, args));
        expect(error.code, name).toBe("TASKBOARD_NOT_BOUND");
      };
      await refuse("dispatch-subagent", { instruction: "x", tools: [], idempotencyKey: "k" });
      await refuse("board-plan", { nodes: [{ id: "n", title: "n", dependsOn: [], onFailure: "block-for-human" }] });
      await refuse("board-revise", { board: "b", version: 1, add: { id: "n", title: "n", dependsOn: [], onFailure: "block-for-human" } });
      await refuse("board-report", { board: "b", version: 1, node: "n", note: "x" });
      await refuse("board-wait", { on: [{ kind: "node", board: "b", node: "n" }], reason: "x" });
      await refuse("session-send", { to: "s", kind: "notice", body: "hi", idempotencyKey: "k" });
      await refuse("session-inject", { session: "s", text: "hi", idempotencyKey: "k" });
      expect(calls).toEqual([]);
      await call("board-read", { board: "b" });
      expect(calls).toEqual(["read"]);
      // Bound: the same call is no longer refused for want of a binding (the stub then stops it).
      binding = { board: "b", node: "n", generation: 1 };
      const reached = await failure(() => call("dispatch-subagent", { instruction: "x", tools: [], idempotencyKey: "k" }));
      expect(reached.code).not.toBe("TASKBOARD_NOT_BOUND");
      expect(calls).toEqual(["read", "dispatch"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("绑了板、没持步骤（T3）：改图的与派子任务照常进执行体；要持步骤的四样报 TASKBOARD_NOT_BOUND、零调用；没接 board-open 的执行体报 TOOL_UNAVAILABLE", async () => {
    const { runtime } = await harness([]);
    try {
      const calls: string[] = [];
      const surface = {
        plan: async () => { calls.push("plan"); throw new Error("stub"); },
        read: async () => { calls.push("read"); return { version: 1, nodes: [], cursor: undefined }; },
        add: async () => { calls.push("add"); throw new Error("stub"); },
        rewire: async () => { calls.push("rewire"); throw new Error("stub"); },
        reassign: async () => { calls.push("reassign"); throw new Error("stub"); },
        abandon: async () => { calls.push("abandon"); throw new Error("stub"); },
        report: async () => { calls.push("report"); throw new Error("stub"); },
      };
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        pendings: effectOwner(runtime).pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
        board: surface as never,
        dispatchSubagent: (async () => { calls.push("dispatch"); throw new Error("stub"); }) as never,
        orchestration: {
          send: async () => { calls.push("send"); throw new Error("stub"); },
          inject: async () => { calls.push("inject"); throw new Error("stub"); },
        } as never,
        collaboration: () => undefined,
        boundBoard: "b",
      });
      const abort = { requested: () => false, subscribe: () => () => undefined };
      const call = (name: string, args: Record<string, unknown>) =>
        runner({ registration: runtime.systemTools.find((one) => one.name === name)!.registration, args, abort });
      for (const [name, args] of [
        ["board-report", { board: "b", version: 1, node: "n", note: "x" }],
        ["board-wait", { on: [{ kind: "node", board: "b", node: "n" }], reason: "x" }],
        ["session-send", { to: "s", kind: "notice", body: "hi", idempotencyKey: "k" }],
        ["session-inject", { session: "s", text: "hi", idempotencyKey: "k" }],
      ] as const) {
        const error = await failure(() => call(name, args));
        expect(error.code, name).toBe("TASKBOARD_NOT_BOUND");
      }
      expect(calls).toEqual([]);
      expect((await failure(() => call("board-open", { node: "n" }))).code).toBe("TOOL_UNAVAILABLE");
      await failure(() => call("board-plan", { nodes: [{ id: "n", title: "n", dependsOn: [], onFailure: "block-for-human" }] }));
      await failure(() => call("board-revise", { board: "b", version: 1, node: "n", change: "abandon", note: "x" }));
      // Holding no step, a dispatch goes on: the child's step will sit on the board's top level.
      await failure(() => call("dispatch-subagent", { instruction: "x", tools: [], idempotencyKey: "k" }));
      expect(calls).toEqual(["plan", "abandon", "dispatch"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("开场告诉模型绑了哪张板、持哪一步（T3）", () => {
  it("持一步：运行时的一行写板和那一步；只绑板：写没持步骤；没绑：没有这一行", async () => {
    const { runtime, probe, start } = await harness([say("held"), say("board"), say("plain")]);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const id = board.ref.id;
      await finished((await start(session, "k-held", { board: id, node: "root" })).run);
      await finished((await start(session, "k-board", { board: id })).run);
      await finished((await start(session, "k-plain", undefined)).run);
      const [held, onlyBoard, plain] = probe.bodies ?? [];
      expect(held).toContain(`Task board \\"${id}\\"; you hold step \\"root\\".`);
      expect(onlyBoard).toContain(`Task board \\"${id}\\"; you hold no step.`);
      expect(plain).not.toContain("Task board");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-08 孩子没起来：它的步骤原样退回", () => {
  it("点名的步骤交回父会话、不点名新建的步骤被取消；两种都留下一次 refused 的尝试（意图上过板，没有 Run）", async () => {
    const turns: Frames[] = [];
    const { runtime, start } = await harness(turns);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "a", title: "fix a", ...NODE, parent: "root", assignee: session.ref },
      ] });
      const id = board.ref.id;
      // A hook stops the child's first prompt, so it cannot start — after its step was already given to it.
      runtime.hooks.register({
        id: "block-the-child",
        event: "prompt-submit",
        handler: (payload: unknown) =>
          JSON.stringify(payload).includes("BLOCK-THE-CHILD") ? { kind: "deny" as const, why: "no children today" } : { kind: "allow" as const },
      });
      turns.push(
        call("p1", "dispatch-subagent", { instruction: "BLOCK-THE-CHILD fix a", tools: [], idempotencyKey: "named", node: "a" }),
        call("p2", "dispatch-subagent", { instruction: "BLOCK-THE-CHILD look", tools: [], idempotencyKey: "free" }),
        say("done"),
      );
      const results: string[] = [];
      const { run } = await start(session, "k-rollback", { board: id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/no children today/);
      expect(results[1]).toMatch(/no children today/);
      const after = runtime.boards.get(board.ref);
      const a = after.nodes.find((node) => node.id === "a")!;
      expect(a.state).toBe("ready");
      expect(a.attempts).toHaveLength(1);
      expect(a.attempts[0]).toMatchObject({ state: "refused" });
      expect(a.attempts[0]?.run).toBeUndefined();
      expect(a.assignee).toEqual(session.ref);
      expect(a.reports.map((one) => one.handover === undefined ? one.note : "handover")).toEqual(["handover", "handover"]);
      const free = after.nodes.find((node) => node.id === "root.free")!;
      expect(free).toMatchObject({ state: "cancelled", parent: "root" });
      expect(free.attempts).toHaveLength(1);
      expect(free.attempts[0]).toMatchObject({ state: "refused" });
      expect(free.attempts[0]?.run).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-09 派出的四步：意图先上板，再问 App，再起孩子；拒绝就原样退回", () => {
  /** 一个父跑：绑 root，下面有可点名的 a；排好派出，记下每个工具结果。 */
  async function dispatching(host: CollaborationHost | undefined, dispatchArgs: Record<string, unknown>) {
    const turns: Frames[] = [];
    const h = await harness(turns, host === undefined ? {} : { collaborationHost: host });
    const session = await h.runtime.sessions.create();
    const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
      { id: "root", title: "root", ...NODE, assignee: session.ref },
      { id: "a", title: "fix a", ...NODE, parent: "root", assignee: session.ref },
    ] });
    turns.push(call("p1", "dispatch-subagent", { instruction: "do the part", tools: [], idempotencyKey: "kid", ...dispatchArgs }), say("child said"), say("done"));
    const results: string[] = [];
    const { run } = await h.start(session, "k-four", { board: board.ref.id, node: "root" });
    const events = await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
    await untilSettled(h.runtime, board.ref, "root");
    return { ...h, session, board, results, events };
  }

  it("App 同意：问它的时候意图已在板上（步骤是孩子的、尝试 dispatching、还没有 Run）；预留与来源记在尝试上；孩子随后跑完", async () => {
    let asked: DispatchAdmission | undefined;
    let seen: { readonly node: unknown; readonly attempt: unknown; readonly run: unknown } | undefined;
    let runtimeRef: Runtime | undefined;
    const host: CollaborationHost = {
      admitDispatch: async (request) => {
        asked = request;
        const node = runtimeRef!.boards.get(mintRef("task-board", request.board)).nodes.find((one) => one.id === request.node)!;
        seen = { node: { state: node.state, assignee: node.assignee }, attempt: node.attempts[0]?.state, run: node.attempts[0]?.run };
        return { admit: true, reservation: "res-42" };
      },
    };
    const turns: Frames[] = [];
    const h = await harness(turns, { collaborationHost: host });
    runtimeRef = h.runtime;
    try {
      const session = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      turns.push(call("p1", "dispatch-subagent", { instruction: "do the part", tools: [], idempotencyKey: "kid", maxTurns: 3 }), say("child said"), say("done"));
      const { run } = await h.start(session, "k-four", { board: board.ref.id, node: "root" });
      expect((await finished(run)).at(-1)?.type).toBe("completed");
      await untilSettled(h.runtime, board.ref);
      const child = h.runtime.subagents.list()[0]!;

      expect(asked).toMatchObject({
        board: board.ref.id, node: "root.kid", key: "kid", model: "primary",
        // The child holds what it needs to read and report on its own step, as far as the parent holds it.
        tools: ["board-read", "board-report"],
        parent: { board: board.ref.id, node: "root", session: { id: session.ref.id } },
        child: { session: { id: child.session.id } },
      });
      expect(asked?.parent.run.id).toBe(run.ref.id);
      // At the moment the App was asked: the step is the child's, the attempt only dispatching, no run yet.
      expect(seen).toEqual({ node: { state: "ready", assignee: child.session }, attempt: "dispatching", run: undefined });
      const kid = h.runtime.boards.get(board.ref).nodes.find((node) => node.id === "root.kid")!;
      expect(kid.attempts).toHaveLength(1);
      expect(kid.attempts[0]).toMatchObject({
        state: "settled", reservation: "res-42", session: { id: child.session.id },
        origin: { session: { id: session.ref.id }, run: { id: run.ref.id } },
      });
      expect(kid.attempts[0]?.run).toBeDefined();
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("App 拒绝：模型读到拒绝的码，零孩子、孩子那边零请求；新建的步骤取消、尝试 refused 并带码", async () => {
    const host: CollaborationHost = { admitDispatch: async () => ({ admit: false, code: "OUT_OF_BUDGET", note: "no room this week" }) };
    const d = await dispatching(host, {});
    try {
      expect(d.events.at(-1)?.type).toBe("completed");
      expect(d.results[0]).toMatch(/TASKBOARD_DISPATCH_REFUSED/);
      expect(d.results[0]).toContain("OUT_OF_BUDGET: no room this week");
      expect(d.runtime.subagents.list()).toEqual([]);
      // The parent's own request and its reading of the refusal are the only two model requests: no child ran.
      expect((d.probe.bodies ?? []).length).toBe(2);
      const kid = d.runtime.boards.get(d.board.ref).nodes.find((node) => node.id === "root.kid")!;
      expect(kid.state).toBe("cancelled");
      expect(kid.attempts).toHaveLength(1);
      expect(kid.attempts[0]).toMatchObject({ state: "refused", reason: { code: "TASKBOARD_DISPATCH_REFUSED" } });
      expect(kid.attempts[0]?.run).toBeUndefined();
    } finally {
      await d.runtime.shutdown();
    }
  });

  it("App 答复超长（OM-O11）：只截给人看的说明，拒绝照收 App 的码；标识类字段原样收——超长预留、超长码照旧按拒绝算（HOST_FAILED），零派出", async () => {
    const longNote = await dispatching({ admitDispatch: async () => ({ admit: false, code: "OUT_OF_BUDGET", note: "n".repeat(500) }) }, {});
    try {
      expect(longNote.results[0]).toMatch(/TASKBOARD_DISPATCH_REFUSED/);
      expect(longNote.results[0]).toContain(`OUT_OF_BUDGET: ${"n".repeat(MAX_DISPATCH_REFUSAL_NOTE_CHARS - 1)}…`);
      expect(longNote.results[0]).not.toContain("n".repeat(MAX_DISPATCH_REFUSAL_NOTE_CHARS));
      expect(longNote.results[0]).not.toContain("HOST_FAILED");
      expect(longNote.runtime.subagents.list()).toEqual([]);
    } finally {
      await longNote.runtime.shutdown();
    }
    const oddNote = await dispatching({ admitDispatch: async () => JSON.parse('{"admit":false,"code":"OUT_OF_BUDGET","note":42}') as DispatchVerdict }, {});
    try {
      // A note that is not a string is dropped; the refusal keeps the App's code.
      expect(oddNote.results[0]).toMatch(/TASKBOARD_DISPATCH_REFUSED/);
      expect(oddNote.results[0]).toContain("OUT_OF_BUDGET");
      expect(oddNote.results[0]).not.toContain("HOST_FAILED");
      expect(oddNote.runtime.subagents.list()).toEqual([]);
    } finally {
      await oddNote.runtime.shutdown();
    }
    for (const verdict of [
      { admit: true, reservation: "r".repeat(MAX_DISPATCH_RESERVATION_CHARS + 1) },
      { admit: true, reservation: 42 },
      { admit: false, code: "X".repeat(MAX_DISPATCH_REFUSAL_CODE_CHARS + 1) },
    ]) {
      const d = await dispatching({ admitDispatch: async () => verdict as unknown as DispatchVerdict }, {});
      try {
        expect(d.results[0]).toMatch(/TASKBOARD_DISPATCH_REFUSED/);
        expect(d.results[0]).toContain("HOST_FAILED");
        expect(d.results[0]).not.toContain("r".repeat(MAX_DISPATCH_RESERVATION_CHARS));
        expect(d.runtime.subagents.list()).toEqual([]);
        // The parent's own request and its reading of the refusal are the only two model requests: no child ran.
        expect((d.probe.bodies ?? []).length).toBe(2);
        const kid = d.runtime.boards.get(d.board.ref).nodes.find((node) => node.id === "root.kid")!;
        expect(kid.attempts[0]).toMatchObject({ state: "refused" });
        expect(kid.attempts[0]?.reservation).toBeUndefined();
        expect(kid.attempts[0]?.run).toBeUndefined();
      } finally {
        await d.runtime.shutdown();
      }
    }
  });

  it("孩子新建的那一步跟着派出方那一步的失败策略走（OM-O07），不写死 block-for-human", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", dependsOn: [], onFailure: "fail-dependents", assignee: session.ref },
      ] });
      turns.push(call("p1", "dispatch-subagent", { instruction: "do the part", tools: [], idempotencyKey: "kid", maxTurns: 3 }), say("child said"), say("done"));
      const { run } = await h.start(session, "k-policy", { board: board.ref.id, node: "root" });
      expect((await finished(run)).at(-1)?.type).toBe("completed");
      await untilSettled(h.runtime, board.ref);
      expect(h.runtime.boards.get(board.ref).nodes.find((node) => node.id === "root.kid")).toMatchObject({ parent: "root", onFailure: "fail-dependents" });
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("App 拒绝点名的步骤：步骤交回父会话、仍是 ready；抛错或认不出是同意还是拒绝（缺码、不是对象）一律按拒绝算，码 HOST_FAILED", async () => {
    for (const verdict of [
      () => Promise.reject(new Error("host down")),
      () => Promise.resolve({ admit: false } as unknown as DispatchVerdict),
      () => Promise.resolve("yes" as unknown as DispatchVerdict),
    ]) {
      const d = await dispatching({ admitDispatch: verdict }, { node: "a" });
      try {
        expect(d.results[0]).toMatch(/TASKBOARD_DISPATCH_REFUSED/);
        expect(d.results[0]).toContain("HOST_FAILED");
        const a = d.runtime.boards.get(d.board.ref).nodes.find((node) => node.id === "a")!;
        expect(a.state).toBe("ready");
        expect(a.assignee).toEqual(d.session.ref);
        expect(a.attempts[0]).toMatchObject({ state: "refused", reason: { code: "TASKBOARD_DISPATCH_REFUSED" } });
        expect(d.runtime.subagents.list()).toEqual([]);
      } finally {
        await d.runtime.shutdown();
      }
    }
  });
});

describe("COLLAB-10 通信：同项目会话默认互通，位置是可选的追踪标签；带了说不准的位置不入队", () => {
  async function pair() {
    const h = await harness([]);
    const a = await h.runtime.sessions.create();
    const b = await h.runtime.sessions.create();
    const c = await h.runtime.sessions.create();
    // p (a) ─┬─ k1 (b) ─ g (c)      p 的孩子 k1、k2；g 是 k1 的孩子
    //        └─ k2 (c)
    const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
      { id: "p", title: "p", ...NODE, assignee: a.ref },
      { id: "k1", title: "k1", ...NODE, parent: "p", assignee: b.ref },
      { id: "k2", title: "k2", ...NODE, parent: "p", assignee: c.ref },
      { id: "g", title: "g", ...NODE, parent: "k1", assignee: c.ref },
    ] });
    const other = await boardOf(h.runtime.boards, { nodes: [{ id: "x", title: "x", ...NODE, assignee: c.ref }] });
    return { ...h, a, b, c, board: board.ref.id, otherBoard: other.ref.id };
  }
  const mail = (h: Awaited<ReturnType<typeof pair>>, key: string, extra: Record<string, unknown>) => {
    const who = { to: h.b.ref, from: h.a.ref, kind: "request" as const, body: "go", idempotencyKey: key };
    return failure(async () => { await h.runtime.delivery.post({ ...who, ...extra } as never); });
  };

  it("不带位置的信照常入队：request / notice / handoff、inject / status / cancel-request 和 people 受众的信都不要求位置", async () => {
    const h = await pair();
    try {
      for (const kind of ["request", "notice", "handoff", "inject", "status", "cancel-request"]) {
        await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind, body: "x", idempotencyKey: `free-${kind}` } as never);
      }
      await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "request", body: "x", idempotencyKey: "people", audience: "people" });
      expect(h.runtime.delivery.list({ to: h.b.ref }).map((one) => one.kind).sort())
        .toEqual(["cancel-request", "handoff", "inject", "notice", "request", "request", "status"]);
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("图上任意两步之间都放行（父子、兄弟、祖孙、叔侄）；发给自己、不存在的步骤、收件人不是那一步的负责人、不存在的板，各自被拒", async () => {
    const h = await pair();
    try {
      const ok = (key: string, scope: Record<string, string>, to: "b" | "c" | "a", from: "a" | "b" | "c" = "a") =>
        h.runtime.delivery.post({ to: h[to].ref, from: h[from].ref, kind: "request", body: "go", idempotencyKey: key, scope: { board: h.board, ...scope } } as never);
      await ok("down", { from: "p", to: "k1" }, "b");
      await ok("up", { from: "k1", to: "p" }, "a", "b");
      await ok("across", { from: "k1", to: "k2" }, "c", "b");
      const refuses = async (key: string, scope: Record<string, string>, to: "a" | "b" | "c") => {
        const error = await mail(h, key, { to: h[to].ref, scope: { board: h.board, ...scope } });
        expect(error.code, key).toBe("DELIVERY_SCOPE_REFUSED");
      };
      await ok("grand", { from: "p", to: "g" }, "c");                    // 祖→孙
      await ok("uncle", { from: "g", to: "k2" }, "c", "c");              // 孙→叔
      await refuses("self", { from: "p", to: "p" }, "a");
      await refuses("ghost", { from: "p", to: "nope" }, "b");
      await refuses("wrong-holder", { from: "p", to: "k1" }, "c"); // k1 的负责人是 b，不是 c
      const crossBoard = await mail(h, "cross", { to: h.c.ref, scope: { board: h.otherBoard, from: "x", to: "x" } });
      expect(crossBoard.code).toBe("DELIVERY_SCOPE_REFUSED");
      const noBoard = await mail(h, "noboard", { scope: { board: "no-such-board", from: "p", to: "k1" } });
      expect(noBoard.code).toBe("DELIVERY_SCOPE_REFUSED");
      expect(h.runtime.delivery.list({ to: h.c.ref })).toHaveLength(3); // 放行的 across、grand、uncle
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("回信的位置必须是原信的反向，且要点名它回的那封；伪回信、无头回信、答一封没有位置的信都被拒；撤回请求是请求方自己、同向", async () => {
    const h = await pair();
    try {
      const asked = await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "request", body: "go", idempotencyKey: "ask", scope: { board: h.board, from: "p", to: "k1" } });
      const reply = (key: string, extra: Record<string, unknown>) => failure(async () => {
        await h.runtime.delivery.post({ to: h.a.ref, from: h.b.ref, kind: "reply", body: "done", idempotencyKey: key, inReplyTo: asked.ref, ...extra } as never);
      });
      await h.runtime.delivery.post({ to: h.a.ref, from: h.b.ref, kind: "reply", body: "done", idempotencyKey: "good", inReplyTo: asked.ref, scope: { board: h.board, from: "k1", to: "p" } });
      expect((await reply("same-way", { scope: { board: h.board, from: "p", to: "k1" } })).code).toBe("DELIVERY_SCOPE_REFUSED");
      expect((await reply("other-step", { scope: { board: h.board, from: "k2", to: "p" } })).code).toBe("DELIVERY_SCOPE_REFUSED");
      expect((await failure(async () => {
        await h.runtime.delivery.post({ to: h.a.ref, from: h.b.ref, kind: "reply", body: "done", idempotencyKey: "headless", scope: { board: h.board, from: "k1", to: "p" } });
      })).code).toBe("DELIVERY_SCOPE_REFUSED");
      const bare = await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "inject", body: "x", idempotencyKey: "bare" });
      expect((await failure(async () => {
        await h.runtime.delivery.post({ to: h.a.ref, from: h.b.ref, kind: "reply", body: "done", idempotencyKey: "to-bare", inReplyTo: bare.ref, scope: { board: h.board, from: "k1", to: "p" } });
      })).code).toBe("DELIVERY_SCOPE_REFUSED");
      // 撤回：请求方自己，位置与原信同向。
      await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "cancel-request", body: "never mind", idempotencyKey: "withdraw", inReplyTo: asked.ref, scope: { board: h.board, from: "p", to: "k1" } });
      expect((await failure(async () => {
        await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "cancel-request", body: "never mind", idempotencyKey: "withdraw-back", inReplyTo: asked.ref, scope: { board: h.board, from: "k1", to: "p" } });
      })).code).toBe("DELIVERY_SCOPE_REFUSED");
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("同一个幂等键换了位置是冲突，不是复用", async () => {
    const h = await pair();
    try {
      const first = await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "request", body: "go", idempotencyKey: "same", scope: { board: h.board, from: "p", to: "k1" } });
      const again = await h.runtime.delivery.post({ to: h.b.ref, from: h.a.ref, kind: "request", body: "go", idempotencyKey: "same", scope: { board: h.board, from: "p", to: "k1" } });
      expect(again.ref.id).toBe(first.ref.id);
      expect((await mail(h, "same", { scope: { board: h.board, from: "k2", to: "k1" } })).code).toBe("DELIVERY_CONFLICT");
    } finally {
      await h.runtime.shutdown();
    }
  });
});

describe("COLLAB-11 模型寄信：位置从这一跑的绑定派生，不是模型给的；发送方代次不对就发不出去；交接必须点名步骤", () => {
  async function drive(script: (ctx: { other: string; stranger: string; board: string }) => Frames[], options: { bumpAfterFirst?: boolean } = {}) {
    const turns: Frames[] = [];
    const h = await harness(turns);
    const session = await h.runtime.sessions.create();
    const other = await h.runtime.sessions.create();
    const stranger = await h.runtime.sessions.create();
    const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
      { id: "root", title: "root", ...NODE, assignee: session.ref },
      { id: "kid", title: "kid", ...NODE, parent: "root", assignee: other.ref },
      { id: "mine", title: "mine", ...NODE, parent: "root", assignee: session.ref },
    ] });
    turns.push(...script({ other: other.ref.id, stranger: stranger.ref.id, board: board.ref.id }));
    const results: string[] = [];
    let bumped = false;
    const { run } = await h.start(session, "k-letters", { board: board.ref.id, node: "root" });
    const events = await finished(run, (event) => {
      if (event.type !== "tool-result") return;
      results.push(event.text);
      if (options.bumpAfterFirst === true && !bumped) {
        bumped = true;
        void h.runtime.boards.handOver({ ref: board.ref, expectedVersion: h.runtime.boards.get(board.ref).version, nodeId: "root",
          from: session.ref, to: mintRef("session", "someone-else"), note: "taken over", atMs: 5 });
      }
    });
    return { ...h, session, other, stranger, board, results, events };
  }

  it("发给持有步骤的会话：信带着 { 板, 自己的步骤, 对方的步骤 }；不在这棵会话树、也不在这张图上的会话被拒、信不入队", async () => {
    const d = await drive(({ other, stranger }) => [
      call("s1", "session-send", { to: other, kind: "request", body: "please look", idempotencyKey: "m1" }),
      call("s2", "session-send", { to: stranger, kind: "notice", body: "psst", idempotencyKey: "m2" }),
      call("s3", "session-send", { to: "someone-unrelated", kind: "notice", body: "psst", idempotencyKey: "m3" }),
      say("done"),
    ]);
    try {
      expect(d.events.at(-1)?.type, JSON.stringify(d.results)).toBe("completed");
      expect(d.results[0]).toMatch(/envelope .* is queued/);
      expect(d.results[1]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(d.results[2]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      const sent = d.runtime.delivery.list({ to: d.other.ref });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ kind: "request", scope: { board: d.board.ref.id, from: "root", to: "kid" } });
      expect(d.runtime.delivery.list({ to: d.stranger.ref })).toHaveLength(0);
    } finally {
      await d.runtime.shutdown();
    }
  });

  it("发送方的步骤换手（代次变了）之后，同一个跑再发就报 TASKBOARD_STALE_GENERATION，信不入队", async () => {
    const d = await drive(({ other }) => [
      call("s1", "session-send", { to: other, kind: "notice", body: "first", idempotencyKey: "n1" }),
      call("s2", "session-send", { to: other, kind: "notice", body: "second", idempotencyKey: "n2" }),
      say("done"),
    ], { bumpAfterFirst: true });
    try {
      expect(d.results[0]).toMatch(/envelope .* is queued/);
      expect(d.results[1]).toMatch(/TASKBOARD_STALE_GENERATION/);
      expect(d.runtime.delivery.list({ to: d.other.ref })).toHaveLength(1);
    } finally {
      await d.runtime.shutdown();
    }
  });

  it("交接必须点名自己的未完成步骤（没有步骤的交接被拒）；点名的步骤随信换手；板只能是这一跑绑的那块", async () => {
    const d = await drive(({ other, board }) => [
      call("h1", "session-send", { to: other, kind: "handoff", body: "take it", idempotencyKey: "h-nosteps" }),
      call("h2", "session-send", { to: other, kind: "handoff", body: "take it", idempotencyKey: "h-board", board: "elsewhere", steps: ["mine"] }),
      call("h3", "session-send", { to: other, kind: "handoff", body: "take it", idempotencyKey: "h-ok", board, steps: ["mine"] }),
      say("done"),
    ]);
    try {
      expect(d.events.at(-1)?.type, JSON.stringify(d.results)).toBe("completed");
      expect(d.results[0]).toMatch(/TOOL_ARGUMENTS_INVALID/);
      expect(d.results[0]).toContain("names, in steps");
      expect(d.results[1]).toMatch(/TOOL_ARGUMENTS_INVALID/);
      expect(d.results[2]).toMatch(/steps mine are now held by session/);
      const mine = d.runtime.boards.get(d.board.ref).nodes.find((node) => node.id === "mine")!;
      expect(mine.assignee).toEqual(d.other.ref);
      expect(d.runtime.delivery.list({ to: d.other.ref }).map((one) => one.kind)).toEqual(["handoff"]);
    } finally {
      await d.runtime.shutdown();
    }
  });

  it("跨树交接被拒（C-11）：收件会话不在这棵会话树、也不在这张图上——零入队、步骤不换手", async () => {
    const d = await drive(({ stranger, board }) => [
      call("x1", "session-send", { to: stranger, kind: "handoff", body: "take it", idempotencyKey: "x-hand", board, steps: ["mine"] }),
      call("x2", "session-send", { to: stranger, kind: "request", body: "do it", idempotencyKey: "x-ask" }),
      call("x3", "session-inject", { session: stranger, text: "psst", idempotencyKey: "x-inject" }),
      say("done"),
    ]);
    try {
      expect(d.events.at(-1)?.type, JSON.stringify(d.results)).toBe("completed");
      expect(d.results[0]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(d.results[1]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(d.results[2]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      const mine = d.runtime.boards.get(d.board.ref).nodes.find((node) => node.id === "mine")!;
      expect(mine.assignee).toEqual(d.session.ref);
      expect(d.runtime.delivery.list({ to: d.stranger.ref })).toHaveLength(0);
    } finally {
      await d.runtime.shutdown();
    }
  });

  it("App 那条路也只在同一作用域里投：同图（不相邻）放行；不给板规则时别的板上持步骤的也够得着，交接只在同一张板；一步不持、又不同树的被拒、零入队（T4）", async () => {
    const h = await harness([]);
    try {
      const a = await h.runtime.sessions.create();
      const far = await h.runtime.sessions.create();
      const near = await h.runtime.sessions.create();
      const lone = await h.runtime.sessions.create();
      await boardOf(h.runtime.boards, { nodes: [
        { id: "p", title: "p", ...NODE, assignee: a.ref },
        { id: "k", title: "k", ...NODE, parent: "p" },
        { id: "g", title: "g", ...NODE, parent: "k", assignee: near.ref },
      ] });
      await boardOf(h.runtime.boards, { nodes: [{ id: "x", title: "x", ...NODE, assignee: far.ref }] });
      await h.runtime.delivery.post({ to: near.ref, from: a.ref, kind: "request", body: "go", idempotencyKey: "near" });
      // No board rule: every board may be changed, so a session holding a step on another board is reachable.
      await h.runtime.delivery.post({ to: far.ref, from: a.ref, kind: "request", body: "go", idempotencyKey: "far-request" });
      // A handoff changes hands on one board: across boards it is refused (hand work over with board-plan).
      const handoff = await failure(async () => {
        await h.runtime.delivery.post({ to: far.ref, from: a.ref, kind: "handoff", body: "go", idempotencyKey: "far-handoff" } as never);
      });
      expect(handoff.code).toBe("DELIVERY_SCOPE_REFUSED");
      expect(handoff.message).toContain("board-plan");
      for (const kind of ["request", "notice", "handoff"]) {
        const error = await failure(async () => {
          await h.runtime.delivery.post({ to: lone.ref, from: a.ref, kind, body: "go", idempotencyKey: `lone-${kind}` } as never);
        });
        expect(error.code, kind).toBe("DELIVERY_SCOPE_REFUSED");
      }
      expect(h.runtime.delivery.list({ to: near.ref })).toHaveLength(1);
      expect(h.runtime.delivery.list({ to: far.ref })).toHaveLength(1);
      expect(h.runtime.delivery.list({ to: lone.ref })).toHaveLength(0);
    } finally {
      await h.runtime.shutdown();
    }
  });
});

describe("COLLAB-12 收件会话不必先在本进程打开（OM-C16）", () => {
  it("重启后没 open() 过、但盘上在的会话照样收得到模型寄的信", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const boot = () => openForInspection({ app: APP, host, network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
    const first = await boot();
    const session = await first.sessions.create();
    const other = await first.sessions.create();
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: [
      { id: "root", title: "root", ...NODE, assignee: session.ref },
      { id: "kid", title: "kid", ...NODE, parent: "root", assignee: other.ref },
    ] });
    await first.shutdown();
    const runtime = await boot();
    try {
      const reopened = await runtime.sessions.open(session.ref);
      if (reopened === undefined) throw new Error("the session should reopen");
      turns.push(
        call("s1", "session-send", { to: other.ref.id, kind: "request", body: "please look", idempotencyKey: "after-restart" }),
        say("done"),
      );
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const { run } = await runtime.startAgentRun({
        session: reopened,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: "tell the other step" }] },
        agent: { idempotencyKey: "send-after-restart", mode: "build" },
        collaboration: { board: board.ref.id, node: "root" },
      });
      const results: string[] = [];
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/envelope .* is queued/);
      expect(runtime.delivery.list({ to: other.ref })).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-13 模型寄出的每一种信都过同一作用域那一关（C-11）", () => {
  it("inject / status 发不到别的会话树；跟着一封信回话也只能回给原发件人，且同样要在作用域里；被拒的收件会话不进名单", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const outsider = await h.runtime.sessions.create();
      const stranger = await h.runtime.sessions.create();
      // The run is bound to its own step (the collaboration tools need that); neither other session is on this board or in this tree.
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      // An App-delivered status from the outsider: nothing about it makes the outsider (or anyone else) reachable.
      const status = await h.runtime.delivery.post({ to: session.ref, from: outsider.ref, kind: "status", body: "fyi", idempotencyKey: "app-status" });
      turns.push(
        call("i1", "session-inject", { session: stranger.ref.id, text: "do this", idempotencyKey: "x1" }),
        call("s1", "session-send", { to: stranger.ref.id, kind: "inject", body: "do this", idempotencyKey: "x2", inReplyTo: status.ref.id }),
        call("s2", "session-send", { to: outsider.ref.id, kind: "status", body: "ack", idempotencyKey: "x3", inReplyTo: status.ref.id }),
        say("done"),
      );
      const results: string[] = [];
      const { run } = await h.start(session, "reach", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
      expect(events.at(-1)?.type, JSON.stringify([results, events.at(-1)])).toBe("completed");
      expect(results[0]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(results[1]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(results[2]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(h.runtime.delivery.list({ to: stranger.ref })).toHaveLength(0);
      expect(h.runtime.delivery.list({ to: outsider.ref })).toHaveLength(0);
    } finally {
      await h.runtime.shutdown();
    }
  });
});

describe("COLLAB-14 被拒的寄信不把盘上的会话认进本进程（OM-C16 跟进）", () => {
  it("模型寄给别的会话树里一条没打开过的会话被拒之后，它仍不是本进程认得的收件人", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const boot = () => openForInspection({ app: APP, host, network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
    const first = await boot();
    const session = await first.sessions.create();
    const stranger = await first.sessions.create();
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
    await first.shutdown();
    const runtime = await boot();
    try {
      const reopened = await runtime.sessions.open(session.ref);
      if (reopened === undefined) throw new Error("the session should reopen");
      turns.push(call("i1", "session-inject", { session: stranger.ref.id, text: "do this", idempotencyKey: "leak" }), say("done"));
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const { run } = await runtime.startAgentRun({
        session: reopened,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: "poke the stranger" }] },
        agent: { idempotencyKey: "leak-run", mode: "build" },
        collaboration: { board: board.ref.id, node: "root" },
      });
      const results: string[] = [];
      await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
      expect(results[0]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      // Still unknown to this process: a plain delivery to it is refused at the recipient check.
      expect(() => deliveryOwner(runtime).send({ to: stranger.ref, from: session.ref, kind: "status", body: "x", idempotencyKey: "after-leak" }, 0))
        .toThrow(expect.objectContaining({ code: "DELIVERY_RECIPIENT_INVALID" }));
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("COLLAB-15 父步骤换手之后，孩子的回信由新持有者收到（模型寄信那条路）", () => {
  it("回给原发件人被拒（它已不持有那一步），回给那一步现在的持有者照常入队", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const parent = await h.runtime.sessions.create();
      const child = await h.runtime.sessions.create();
      const successor = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
        { id: "p", title: "p", ...NODE, assignee: parent.ref },
        { id: "k", title: "k", ...NODE, parent: "p", assignee: child.ref },
      ] });
      const asked = await h.runtime.delivery.post({ to: child.ref, from: parent.ref, kind: "request", body: "look", idempotencyKey: "ask",
        scope: { board: board.ref.id, from: "p", to: "k" } });
      await h.runtime.boards.handOver({ ref: board.ref, expectedVersion: h.runtime.boards.get(board.ref).version, nodeId: "p",
        from: parent.ref, to: successor.ref, note: "taken over", atMs: 1 });
      turns.push(
        call("r1", "session-send", { to: parent.ref.id, kind: "reply", body: "done", idempotencyKey: "to-old", inReplyTo: asked.ref.id }),
        call("r2", "session-send", { to: successor.ref.id, kind: "reply", body: "done", idempotencyKey: "to-new", inReplyTo: asked.ref.id }),
        say("done"),
      );
      const results: string[] = [];
      const { run } = await h.start(child, "reply-after-handover", { board: board.ref.id, node: "k" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.push(event.text); });
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(results[1]).toMatch(/envelope .* is queued/);
      expect(h.runtime.delivery.list({ to: successor.ref })).toEqual([expect.objectContaining({ kind: "reply", scope: { board: board.ref.id, from: "k", to: "p" } })]);
    } finally {
      await h.runtime.shutdown();
    }
  });
});

describe("COLLAB-16 模型归档 / 分叉的会话也要在同一作用域里（C-11）", () => {
  it("别的会话树里的会话归档、分叉都报 DELIVERY_SCOPE_REFUSED、什么都不动；同一棵树（自己）与同一张图上的会话照常", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const stranger = await h.runtime.sessions.create();
      const peer = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "peer", title: "peer", ...NODE, assignee: peer.ref },
      ] });
      turns.push(
        call("a1", "session-archive", { session: stranger.ref.id }),
        call("f1", "session-fork", { session: stranger.ref.id, inheritance: "none" }),
        call("l1", "session-list", {}),
        call("f2", "session-fork", { session: session.ref.id, inheritance: "none" }),
        call("f3", "session-fork", { session: peer.ref.id, inheritance: "none" }),
        call("l2", "session-list", {}),
        call("a2", "session-archive", { session: peer.ref.id }),
        say("done"),
      );
      const results = new Map<string, string>();
      const { run } = await h.start(session, "archive-fork-reach", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
      expect(events.at(-1)?.type, JSON.stringify([...results])).toBe("completed");
      // Another session tree: refused before the session is even opened; it stays active and nothing was forked from it.
      expect(results.get("a1")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was archived/su);
      expect(results.get("f1")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was forked/su);
      expect((await h.runtime.sessions.open(stranger.ref))?.state).toBe("active");
      const before = new Set(results.get("l1")?.split("\n"));
      // Its own session (same tree) and a peer on the same board: forked and archived as before.
      const forkedSelf = /^session (\S+)$/u.exec(results.get("f2") ?? "")?.[1];
      const forkedPeer = /^session (\S+)$/u.exec(results.get("f3") ?? "")?.[1];
      expect(forkedSelf, results.get("f2")).toEqual(expect.any(String));
      expect(forkedPeer, results.get("f3")).toEqual(expect.any(String));
      expect(new Set(results.get("l2")?.split("\n"))).toEqual(new Set([...before, forkedSelf, forkedPeer]));
      expect(results.get("a2")).toBe("archived");
      expect((await h.runtime.sessions.open(peer.ref))?.state).toBe("archived");
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("模型派出的孩子在同一棵会话树里：分叉、归档它照常", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      // The child's session id is known only once it is dispatched: these turns read it when they are served.
      const child = (): string => h.runtime.subagents.list()[0]?.session.id ?? "no-child-yet";
      turns.push(
        call("d1", "dispatch-subagent", { instruction: "look around", tools: [], idempotencyKey: "kid" }),
        say("child said"),
        { get frames() { return call("f1", "session-fork", { session: child(), inheritance: "none" }).frames; } },
        { get frames() { return call("a1", "session-archive", { session: child() }).frames; } },
        say("done"),
      );
      const results = new Map<string, string>();
      const { run } = await h.start(session, "child-reach", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
      expect(events.at(-1)?.type, JSON.stringify([...results])).toBe("completed");
      const [kid] = h.runtime.subagents.list();
      expect(kid?.parentSession.id).toBe(session.ref.id);
      expect(results.get("f1")).toMatch(/^session \S+$/u);
      expect(results.get("a1")).toBe("archived");
      expect((await h.runtime.sessions.open(kid!.session))?.state).toBe("archived");
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("模型建出来、分叉出来的会话挂在建它的会话树里：寄信、注入、等信、分叉、归档照常；App 自己建的仍够不着（113-7 R5，C-11）", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const stranger = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const results = new Map<string, string>();
      // Ids the model gets back are known only once it has them: these turns read them when they are served.
      const made = (callId: string): string => /^session (\S+)$/u.exec(results.get(callId) ?? "")?.[1] ?? `no-${callId}-yet`;
      const envelope = (callId: string): string => /^envelope (\S+) is /u.exec(results.get(callId) ?? "")?.[1] ?? `no-${callId}-yet`;
      const later = (build: () => Frames): Frames => ({ get frames() { return build().frames; } });
      turns.push(
        call("c1", "session-create", {}),
        later(() => call("s1", "session-send", { to: made("c1"), kind: "request", body: "look into it", idempotencyKey: "ask-made" })),
        later(() => call("i1", "session-inject", { session: made("c1"), text: "context", idempotencyKey: "inject-made" })),
        later(() => call("w1", "session-wait", { envelope: envelope("s1") })),
        later(() => call("f1", "session-fork", { session: made("c1"), inheritance: "none" })),
        later(() => call("s2", "session-send", { to: made("f1"), kind: "notice", body: "you are a fork", idempotencyKey: "notice-fork" })),
        later(() => call("a1", "session-archive", { session: made("f1") })),
        say("done"),
      );
      const { run } = await h.start(session, "made-reach", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
      expect(events.at(-1)?.type, JSON.stringify([...results])).toBe("completed");
      const created = made("c1"), forked = made("f1");
      expect(created).not.toMatch(/^no-/u);
      expect(forked).not.toMatch(/^no-/u);
      // The created and forked sessions are in this session tree: every model reach works (it used to be DELIVERY_SCOPE_REFUSED).
      expect(results.get("s1")).toMatch(/^envelope \S+ is queued/u);
      expect(results.get("i1")).toMatch(/^injected as envelope \S+/u);
      expect(results.get("w1")).toMatch(/^envelope is \S+$/u);
      expect(results.get("s2")).toMatch(/^envelope \S+ is queued/u);
      expect(results.get("a1")).toBe("archived");
      expect(h.runtime.delivery.list({ to: mintRef("session", created) }).map((one) => one.kind).sort()).toEqual(["inject", "request"]);
      expect((await h.runtime.sessions.open(mintRef("session", forked)))?.state).toBe("archived");
      // The App's own fork of the created session is not hung under anyone, and a session the App made itself is its own
      // tree: both still out of reach, nothing queued, nothing archived.
      const opened = await h.runtime.sessions.open(mintRef("session", created));
      const { session: appFork } = await opened!.fork({ inheritance: "none" });
      turns.push(
        call("s3", "session-send", { to: stranger.ref.id, kind: "notice", body: "hello", idempotencyKey: "notice-stranger" }),
        call("a2", "session-archive", { session: stranger.ref.id }),
        call("a3", "session-archive", { session: appFork.ref.id }),
        say("done again"),
      );
      const { run: again } = await h.start(session, "made-reach-again", { board: board.ref.id, node: "root" });
      await finished(again, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
      expect(results.get("s3")).toMatch(/DELIVERY_SCOPE_REFUSED/u);
      expect(results.get("a2")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was archived/su);
      expect(h.runtime.delivery.list({ to: stranger.ref })).toHaveLength(0);
      expect((await h.runtime.sessions.open(stranger.ref))?.state).toBe("active");
      expect(results.get("a3")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was archived/su);
      expect((await h.runtime.sessions.open(appFork.ref))?.state).toBe("active");
    } finally {
      await h.runtime.shutdown();
    }
  });

  it("模型建出来的会话只挂进这个 App 自己的树：同一台 Host 上另一个 App 的模型够不着它，它也连不到另一个 App 的会话（C-11）", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const boot = (appId: string) => openForInspection({ app: { appId, appVersion: "0.1.0" }, host, network: { model: true }, preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
    const results = new Map<string, string>();
    const made = (callId: string): string => /^session (\S+)$/u.exec(results.get(callId) ?? "")?.[1] ?? `no-${callId}-yet`;
    const later = (build: () => Frames): Frames => ({ get frames() { return build().frames; } });
    const runIn = async (runtime: Runtime, key: string) => {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const { run } = await runtime.startAgentRun({ session, collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: key }] },
        agent: { idempotencyKey: key, mode: "build" } });
      return finished(run, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
    };
    const first = await boot("prologue.app-one");
    const second = await boot("prologue.app-two");
    try {
      turns.push(call("c1", "session-create", {}), say("made"));
      expect((await runIn(first, "one")).at(-1)?.type).toBe("completed");
      turns.push(
        call("c2", "session-create", {}),
        later(() => call("s1", "session-send", { to: made("c1"), kind: "notice", body: "hi", idempotencyKey: "cross-send" })),
        later(() => call("f1", "session-fork", { session: made("c1"), inheritance: "all" })),
        later(() => call("a1", "session-archive", { session: made("c1") })),
        say("done"),
      );
      expect((await runIn(second, "two")).at(-1)?.type, JSON.stringify([...results])).toBe("completed");
      expect(made("c2")).not.toMatch(/^no-/u);
      // The other App's model-created session is nothing to this App: not in any of its trees, nothing sent, forked or archived.
      expect(results.get("s1")).toMatch(/DELIVERY_SCOPE_REFUSED/u);
      expect(results.get("f1")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was forked/su);
      expect(results.get("a1")).toMatch(/DELIVERY_SCOPE_REFUSED.*nothing was archived/su);
      expect((await first.sessions.open(mintRef("session", made("c1"))))?.state).toBe("active");
      expect(await second.sessions.open(mintRef("session", made("c1")))).toBeUndefined();
      expect(first.delivery.list({ to: mintRef("session", made("c1")) })).toHaveLength(0);
    } finally {
      await first.shutdown();
      await second.shutdown();
    }
  });

  it("session-wait 只看得到自己是一端、或有一端够得着的信；别处两条会话之间的信报 DELIVERY_SCOPE_REFUSED", async () => {
    const turns: Frames[] = [];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create();
      const stranger = await h.runtime.sessions.create();
      const outsider = await h.runtime.sessions.create();
      const peer = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "peer", title: "peer", ...NODE, assignee: peer.ref },
      ] });
      // App deliveries: one between two sessions out of reach, one to this session, one from a board peer to a stranger.
      const elsewhere = await h.runtime.delivery.post({ to: stranger.ref, from: outsider.ref, kind: "status", body: "private", idempotencyKey: "elsewhere" });
      const mine = await h.runtime.delivery.post({ to: session.ref, from: outsider.ref, kind: "status", body: "fyi", idempotencyKey: "mine" });
      const peers = await h.runtime.delivery.post({ to: stranger.ref, from: peer.ref, kind: "status", body: "peer note", idempotencyKey: "peers" });
      turns.push(
        call("w1", "session-wait", { envelope: elsewhere.ref.id }),
        call("w2", "session-wait", { envelope: mine.ref.id }),
        call("w3", "session-wait", { envelope: peers.ref.id }),
        say("done"),
      );
      const results = new Map<string, string>();
      const { run } = await h.start(session, "wait-reach", { board: board.ref.id, node: "root" });
      const events = await finished(run, (event) => { if (event.type === "tool-result") results.set(event.callId, event.text); });
      expect(events.at(-1)?.type, JSON.stringify([...results])).toBe("completed");
      expect(results.get("w1")).toMatch(/DELIVERY_SCOPE_REFUSED/u);
      expect(results.get("w1")).not.toMatch(/envelope is/u);
      expect(results.get("w2")).toMatch(/^envelope is \S+$/u);
      expect(results.get("w3")).toMatch(/^envelope is \S+$/u);
    } finally {
      await h.runtime.shutdown();
    }
  });
});

describe("COLLAB-wake 父步骤等后台子代理：超过条件上限时已结束未告知的先挂上（OM-O12）", () => {
  it("8 个还在跑、第 9 个已经结束却没告诉这一跑：第 9 个排在前面，不被上限挤掉", async () => {
    let n = 0;
    const boards = createRunBoard(() => `w${String(++n)}`);
    const parentSession = mintRef("session", "parent");
    const parentRun = mintRef("run", "parent-run");
    const ids = Array.from({ length: 9 }, (_, at) => `c${String(at)}`);
    let board = await boardOf(boards, { keepFinished: 5, nodes: [
      { id: "step", title: "step", ...NODE, assignee: parentSession },
      ...ids.map((id) => ({ id, title: id, ...NODE, parent: "step" })),
    ] });
    board = await boards.beginAttempt({ ref: board.ref, nodeId: "step", attempt: { session: parentSession, run: parentRun, requestKey: "p" }, atMs: 1 });
    board = await boards.transition({ ref: board.ref, nodeId: "step", to: "running" });
    for (const id of ids) {
      board = await boards.beginAttempt({ ref: board.ref, nodeId: id, attempt: { session: mintRef("session", `s-${id}`), run: mintRef("run", `r-${id}`), requestKey: id }, atMs: 1 });
      board = await boards.transition({ ref: board.ref, nodeId: id, to: "running" });
    }
    const children = ids.map((id, at) => ({
      ref: mintRef("subagent", `sub-${id}`), run: mintRef("run", `r-${id}`), session: mintRef("session", `s-${id}`), parentRun, parentSession, character: undefined,
      state: at < 8 ? "running" : "completed",
    }));
    let armed: { arrangement: { on: readonly { node: string }[] }; questionsForPerson: readonly (string | undefined)[] } | undefined;
    const waits = { list: () => [], arm: async (input: typeof armed) => { armed = input; } };
    await armBackgroundWake({
      boards, waits: waits as never, subagents: { list: () => children as never }, session: parentSession, run: parentRun,
      binding: { board: board.ref.id, node: "step", generation: 1 }, nowMs: 10, reminded: new Set(),
      limits: { maxConditions: 8, maxReasonChars: 2_000, autoContinue: true },
    });
    const on = armed?.arrangement.on.map((one) => one.node) ?? [];
    expect(on).toHaveLength(8);
    expect(on[0]).toBe("c8");
    // Reply-only stop retained one background task. Ending its synchronous sibling cannot wake the reply.
    children[8]!.state = "cancelled";
    await armBackgroundWake({
      boards, waits: waits as never, subagents: { list: () => children as never }, session: parentSession, run: parentRun,
      binding: { board: board.ref.id, node: "step", generation: 1 }, nowMs: 10, reminded: new Set(),
      retained: new Set(["sub-c0"]), limits: { maxConditions: 8, maxReasonChars: 2_000, autoContinue: true },
    });
    expect(armed?.arrangement.on.map(one => one.node)).toEqual(["c0"]);
    expect(armed?.arrangement).not.toHaveProperty("deadlineMs");
    // The run failed. c8 was called off, c7 is back and was gone on from before, c6 had a different attempt at the same instant; c0 asks the person, whose question it stays.
    children.forEach((child, at) => { if (at > 1) child.state = "completed"; });
    children[8]!.state = "cancelled";
    const over = (node: string, version: string) => ({ scope: { kind: "board-step", board: board.ref.id, node: "step", generation: 1 }, session: parentSession, state: "satisfied", settledAtMs: 1,
      on: [{ kind: "node", board: board.ref.id, node }], observations: [{ status: "satisfied", atMs: 1, source: { version } }] });
    const attempt = (i: number) => boards.attemptOf(children[i]!.run)!.attempt;
    const asked = over("c3", attempt(3)), prior = over("c4", attempt(4));
    const history = [
      over("c7", attempt(7)), over("c6", "earlier"),
      { ...asked, observations: [{ ...asked.observations[0], fact: "node-asks" }] },
      { ...prior, scope: { ...prior.scope, generation: 0 } },
    ];
    const fails = (interrupted: boolean) => armBackgroundWake({
      boards, waits: { ...waits, list: () => history } as never, subagents: { list: () => children as never }, session: parentSession, run: parentRun,
      binding: { board: board.ref.id, node: "step", generation: 1 }, nowMs: 10, reminded: new Set(),
      ...(interrupted && { interrupted }), questionForPerson: child => child.session.id === "s-c0" ? "decision" : undefined, limits: { maxConditions: Infinity, maxReasonChars: 2_000, autoContinue: true },
    });
    await fails(true);
    const waited = armed!.arrangement.on as readonly { node: string; asks: unknown }[];
    expect(waited.map(one => one.node)).toEqual(expect.arrayContaining(["c3", "c4"]));
    expect(waited.map(one => one.node)).not.toContain("c7");
    expect(waited.map(one => one.node)).not.toContain("c8");
    expect(waited).toContainEqual({ kind: "node", board: board.ref.id, node: "c6", asks: {} });
    expect(waited).toContainEqual({ kind: "node", board: board.ref.id, node: "c0", asks: {} });
    expect(armed!.questionsForPerson).toEqual(waited.map(one => one.node === "c0" ? "decision" : undefined));
    expect(waited).toContainEqual({ kind: "node", board: board.ref.id, node: "c1", asks: {} });
    // After a run that ended well all of it is as before.
    await fails(false);
    expect(armed!.questionsForPerson.every(ref => ref === undefined)).toBe(true);
    expect(armed!.arrangement.on.map(one => one.node)).toEqual(expect.arrayContaining(["c7", "c8"]));
    expect(armed!.arrangement.on).toContainEqual({ kind: "node", board: board.ref.id, node: "c0", asks: {} });
  });
});

describe("COLLAB-01c 准入之后、开尝试之前改派给别的角色：拒，零绑定（C-11）", () => {
  const setup = async () => {
    let n = 0;
    const boards = createRunBoard(() => `m${String(++n)}`);
    const session = mintRef("session", "s-me");
    const mine = mintRef("character", "c-me");
    const board = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "step", title: "step", ...NODE, assignee: mine }] });
    const who = { session, character: mine };
    const collaboration = { board: board.ref.id, node: "step" };
    checkCollaboration(boards, collaboration, who);
    return { boards, board, who, collaboration };
  };

  it("改派已经落下：开尝试时再核负责人，TASKBOARD_NOT_ASSIGNED，节点不转 running、没有尝试", async () => {
    const { boards, board, who, collaboration } = await setup();
    await boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "step", assignee: mintRef("character", "c-other") });
    const error = await failure(() => openCollaborationAttempt(boards, collaboration, who, "k-1", 1));
    expect(error.code).toBe("TASKBOARD_NOT_ASSIGNED");
    const node = boards.get(board.ref).nodes[0]!;
    expect(node).toMatchObject({ state: "ready", attempts: [] });
    expect(boards.attemptOf(mintRef("run", "r-1"))).toBeUndefined();
  });

  it("改派排在开尝试的写前面、还没落下：写入时按代次核，TASKBOARD_STALE_GENERATION，零写入", async () => {
    const { boards, board, who, collaboration } = await setup();
    const reassigned = boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "step", assignee: mintRef("character", "c-other") });
    const error = await failure(() => openCollaborationAttempt(boards, collaboration, who, "k-2", 1));
    expect(error.code).toBe("TASKBOARD_STALE_GENERATION");
    const after = await reassigned;
    expect(boards.get(board.ref)).toEqual(after);
    expect(after.nodes[0]).toMatchObject({ state: "ready", attempts: [], generation: 2, assignee: { kind: "character", id: "c-other" } });
  });
});
