import { describe, expect, it, vi } from "vitest";
import {
  createIgnoreRules,
  createRuntime,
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
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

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
  const runtime = await createRuntime({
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
  it("形状不对、板或节点不在、节点已结束或还没就绪、负责人不是这个会话，各自报各自的码", async () => {
    const { runtime, probe, start } = await harness([say("unused")]);
    try {
      const session = await runtime.sessions.create();
      const other = mintRef("session", "elsewhere");
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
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
      await refuse({ board: id }, "AGENT_START_INVALID");
      await refuse({ board: id, node: "mine", generation: 1 }, "AGENT_START_INVALID");
      await refuse({ board: "", node: "mine" }, "AGENT_START_INVALID");
      await refuse("mine", "AGENT_START_INVALID");
      await refuse(["mine"], "AGENT_START_INVALID");
      await refuse({ board: "no-such-board", node: "mine" }, "TASKBOARD_NOT_FOUND");
      await refuse({ board: id, node: "ghost" }, "TASKBOARD_NOT_FOUND");
      await refuse({ board: id, node: "done" }, "TASKBOARD_CONFLICT");
      await refuse({ board: id, node: "later" }, "TASKBOARD_CONFLICT");
      await refuse({ board: id, node: "theirs" }, "TASKBOARD_NOT_ASSIGNED");
      await refuse({ board: id, node: "open" }, "TASKBOARD_NOT_ASSIGNED");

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

describe("COLLAB-02 绑定：开尝试、Run 绑上去、节点带到 running，跑完收场而节点自己不动", () => {
  it("尝试开在节点当前这一代，首个请求前就绑上 Run（attemptOf 找得回），跑完尝试 settled、节点仍是 running", async () => {
    const { runtime, probe, start } = await harness([say("done")]);
    try {
      const session = await runtime.sessions.create();
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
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
      const board = await runtime.boards.admit({ nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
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
      const board = await runtime.boards.admit({ nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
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
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "n", title: "n", ...NODE, assignee: session.ref }] });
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
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
        { id: "a", title: "a", ...NODE, assignee: session.ref },
        { id: "b", title: "b", ...NODE, assignee: session.ref },
      ] });
      // 上一次起跑开了尝试就断了：a 上留着一次 dispatching，b 上也有一次，随后 b 改过派（代次 +1）。
      let now = board;
      for (const node of ["a", "b"]) {
        now = await runtime.boards.beginAttempt({ ref: now.ref, expectedVersion: now.version, nodeId: node,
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
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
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
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "step", title: "step", ...NODE, assignee: session.ref },
      ] });
      const id = board.ref.id;
      const versionOf = (text: string) => Number(/at version (\d+)/.exec(text)?.[1]);
      const results: string[] = [];
      turns.push(call("t1", "board-read", { board: id }));
      const handle = onResults([
        (text) => {
          turns.push(call("t2", "board-report", { board: id, version: versionOf(text), node: "step", note: "started", state: "running" }));
        },
        () => {
          // root 交给了别的会话：权威换手，代次 +1。run 里 step 的负责人没变，所以挡下它的只可能是代次。
          void runtime.boards.handOver({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "root",
            from: session.ref, to: mintRef("session", "someone-else"), note: "taken over", atMs: 5 });
          turns.push(call("t3", "board-report", { board: id, version: runtime.boards.get(board.ref).version, node: "step", note: "after the hand-over", state: "succeeded" }), say("done"));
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
      const step = after.nodes.find((node) => node.id === "step")!;
      expect(step.state).toBe("running");
      expect(step.reports.map((one) => one.note)).toEqual(["started"]);
      expect(after.nodes.find((node) => node.id === "root")?.generation).toBe(2);
    } finally {
      await runtime.shutdown();
    }
  });

  it("新开一块计划板：代次对得上就开；root 换手之后 board-plan 报 TASKBOARD_STALE_GENERATION，零新板", async () => {
    const turns: Frames[] = [];
    const { runtime, start } = await harness(turns);
    try {
      const session = await runtime.sessions.create();
      const board = await runtime.boards.admit({ nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const admit = vi.spyOn(runtime.boards, "admit");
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
      // 第一次开了一块；位置过期之后那一次在 assertScope 就停了，没走到 admit。
      expect(admit).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

function toolNamesIn(body: string): readonly string[] {
  return ((JSON.parse(body) as { readonly tools?: readonly { readonly name: string }[] }).tools ?? []).map((tool) => tool.name);
}

const BOUND_ONLY = ["dispatch-subagent", "board-plan", "board-revise", "board-report"];

describe("COLLAB-06 没绑节点的跑里协作工具不进名单；绑了的都在", () => {
  it("没绑：board-read 在、四个协作工具不在；绑了：全在。点名这些工具的角色在没绑的跑里照样冻得出来（只是模型看不见）", async () => {
    const { runtime, probe, start } = await harness([say("plain"), say("bound"), say("persona")]);
    try {
      const persona = runtime.characters.create({ id: "planner", version: 1, name: "Planner", role: "plans", tools: ["read", "board-read", ...BOUND_ONLY] });
      runtime.characters.publish(persona.ref);
      const session = await runtime.sessions.create();
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });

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
        workspace: "none",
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

describe("COLLAB-07 绕过名单直调协作工具：没绑报 TASKBOARD_NOT_BOUND，零派出、零改图", () => {
  it("dispatch-subagent、board-plan、board-revise、board-report 都被挡在执行体里；board-read 不挡；绑了就放行", async () => {
    const { runtime } = await harness([]);
    try {
      const calls: string[] = [];
      let binding: RunBinding | undefined;
      const surface = {
        plan: async () => { calls.push("plan"); return runtime.boards.get(mintRef("task-board", "none")); },
        read: async () => { calls.push("read"); return { version: 1, terminal: false, nodes: [], cursor: undefined }; },
        addNode: async () => { calls.push("addNode"); throw new Error("not reached"); },
        rewire: async () => { calls.push("rewire"); throw new Error("not reached"); },
        reassign: async () => { calls.push("reassign"); throw new Error("not reached"); },
        report: async () => { calls.push("report"); throw new Error("not reached"); },
        name: () => "x",
      };
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        pendings: runtime.effects.pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
        board: surface as never,
        dispatchSubagent: (async () => { calls.push("dispatch"); throw new Error("not reached"); }) as never,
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
});

describe("COLLAB-08 孩子没起来：它的步骤原样退回", () => {
  it("点名的步骤交回父会话、不点名新建的步骤被取消；两种都留下一次 refused 的尝试（意图上过板，没有 Run）", async () => {
    const turns: Frames[] = [];
    const { runtime, start } = await harness(turns);
    try {
      const session = await runtime.sessions.create();
      const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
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
    const board = await h.runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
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
      const board = await h.runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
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

  it("App 拒绝点名的步骤：步骤交回父会话、仍是 ready；抛错或答复不合规矩（预留超长、缺码）一律按拒绝算，码 HOST_FAILED", async () => {
    for (const verdict of [
      () => Promise.reject(new Error("host down")),
      () => Promise.resolve({ admit: true, reservation: "r".repeat(300) } as DispatchVerdict),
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

describe("COLLAB-04 acknowledge-inputs 的执行体和板工具从同一处取绑定", () => {
  it("系统执行器把 collaboration() 的结果作为 binding 交给 acknowledgeInputs；没绑就没有这一栏", async () => {
    const { runtime } = await harness([]);
    try {
      const registration = runtime.systemTools.find((one) => one.name === "acknowledge-inputs")?.registration;
      expect(registration).toBeDefined();
      const seen: Array<{ toolCallId?: string; binding?: RunBinding }> = [];
      let bound: RunBinding | undefined = { board: "b-1", node: "root", generation: 3 };
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        pendings: runtime.effects.pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
        collaboration: () => bound,
        acknowledgeInputs: async (_items, at) => {
          seen.push(at);
          return "ok";
        },
      });
      const abort = { requested: () => false, subscribe: () => () => undefined };
      await runner({ registration: registration!, args: { items: [] }, abort, callId: "call-1" });
      bound = undefined;
      await runner({ registration: registration!, args: { items: [] }, abort, callId: "call-2" });
      expect(seen).toEqual([
        { toolCallId: "call-1", binding: { board: "b-1", node: "root", generation: 3 } },
        { toolCallId: "call-2" },
      ]);
    } finally {
      await runtime.shutdown();
    }
  });
});
