import { describe, expect, it } from "vitest";
import { createRuntime, type BoardAccess, type ModelEvent, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

type Turn = { readonly frames: readonly string[] };
function call(id: string, name: string, args: unknown): Turn {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}
function say(text: string): Turn {
  return { frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] };
}
/** The board's version is known only when the model is asked. */
function lazy(make: () => Turn): Turn {
  return { get frames() { return make().frames; } };
}

async function bench(boardAccess?: BoardAccess) {
  const turns: Turn[] = [];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ network: { model: true }, script: { turns }, files: { "a.ts": "a\n" } }),
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(boardAccess === undefined ? {} : { boardAccess }),
  });
  return { runtime, turns };
}

async function runOn(runtime: Runtime, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, collaboration: { board: string; node?: string }): Promise<string[]> {
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    collaboration,
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
      messages: [{ role: "user", text: "get it done" }] },
    agent: { idempotencyKey: `access-${Math.random()}`, mode: "build", budget: { maxTurns: 30 } },
  });
  const results: string[] = [];
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  expect(seen.at(-1)?.type, JSON.stringify(results)).toBe("completed");
  return results;
}

describe("App 的板规则（任务板重构 T4）", () => {
  it("跨板交办走 board-plan：新步骤记下从哪一步来、可以写会话负责人；规则不许的板读、改、等、寄信一律拒，零写入；App 自己的调用和删板不问规则", async () => {
    let closed = "";
    const asked: string[] = [];
    const { runtime, turns } = await bench((who, board, action) => {
      asked.push(`${who.session.id}:${board}:${action}`);
      return board !== closed;
    });
    try {
      const s = await runtime.sessions.create();
      const t = await runtime.sessions.create();
      const u = await runtime.sessions.create();
      const home = await boardOf(runtime.boards, { nodes: [{ id: "mine", title: "mine", ...NODE, assignee: s.ref }] });
      const other = await boardOf(runtime.boards, { nodes: [{ id: "t-step", title: "t's", ...NODE, assignee: t.ref }] });
      const shut = await boardOf(runtime.boards, { nodes: [{ id: "u-step", title: "u's", ...NODE, assignee: u.ref }] });
      closed = shut.ref.id;
      const shutVersion = shut.version;
      turns.push(
        lazy(() => call("c1", "board-plan", { board: other.ref.id, version: runtime.boards.get(other.ref).version,
          nodes: [{ id: "asked", title: "look into it", ...NODE, session: t.ref.id }] })),
        call("c2", "board-plan", { board: closed, nodes: [{ id: "nope", title: "nope", ...NODE }] }),
        call("c3", "board-read", { board: closed }),
        call("c4", "board-wait", { on: [{ kind: "node", board: closed, node: "u-step" }], reason: "wait on u" }),
        call("c5", "session-send", { to: u.ref.id, kind: "request", body: "please", idempotencyKey: "to-u" }),
        call("c6", "session-send", { to: t.ref.id, kind: "request", body: "please", idempotencyKey: "to-t" }),
        call("c7", "session-send", { to: t.ref.id, kind: "handoff", body: "yours", idempotencyKey: "hand-t", steps: ["mine"] }),
        call("c8", "board-plan", { nodes: [{ id: "both", title: "both", ...NODE, assignee: "x", session: t.ref.id }] }),
        say("done"),
      );
      const results = await runOn(runtime, s, { board: home.ref.id, node: "mine" });

      // Handed to another board: the step records where it came from and who owns it.
      expect(results[0]).toContain(`board ${other.ref.id} at version`);
      const handed = runtime.boards.get(other.ref).nodes.find((node) => node.id === "asked")!;
      expect(handed.from).toEqual({ board: home.ref.id, node: "mine" });
      expect(handed.assignee).toEqual(t.ref);
      // The closed board: not changed, read or waited on.
      expect(results[1]).toMatch(/TASKBOARD_ACCESS_DENIED: This session may not change task board/);
      expect(results[2]).toMatch(/TASKBOARD_ACCESS_DENIED: This session may not read task board/);
      expect(results[3]).toMatch(/TASKBOARD_ACCESS_DENIED/);
      expect(runtime.boards.get(shut.ref).version).toBe(shutVersion);
      expect(runtime.waits.list()).toEqual([]);
      // A session working only on the closed board is out of reach; one on a board both may change is reached.
      expect(results[4]).toMatch(/DELIVERY_SCOPE_REFUSED: That session is neither in this session tree nor reachable on a task board/);
      expect(results[5]).toMatch(/envelope .* is queued/);
      expect(runtime.delivery.list({ to: u.ref })).toHaveLength(0);
      expect(runtime.delivery.list({ to: t.ref })).toHaveLength(1);
      // A handoff stays on one board.
      expect(results[6]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(runtime.boards.get(home.ref).nodes.find((node) => node.id === "mine")?.assignee).toEqual(s.ref);
      expect(results[7]).toMatch(/TOOL_ARGUMENTS_INVALID: Step "both" names both an assignee and a session/);
      // The rule was asked about this session.
      expect(asked).toContain(`${s.ref.id}:${closed}:write`);
      expect(asked).toContain(`${s.ref.id}:${closed}:read`);

      // The App's own calls never ask the rule: adding to and removing the closed board both go through.
      const before = asked.length;
      await runtime.boards.add({ ref: shut.ref, expectedVersion: runtime.boards.get(shut.ref).version, nodes: [{ id: "by-app", title: "by the app", ...NODE }] });
      await runtime.boards.remove(shut.ref);
      expect(asked.length).toBe(before);
    } finally {
      await runtime.shutdown();
    }
  });

  it("规则不许改自己绑的板：board-open、派子任务、board-plan 一律 TASKBOARD_ACCESS_DENIED，零写入、零派出；读照样", async () => {
    let home = "";
    const { runtime, turns } = await bench((_who, board, action) => !(board === home && action === "write"));
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "ready", title: "ready", ...NODE }] });
      home = board.ref.id;
      const version = board.version;
      turns.push(
        call("c1", "board-open", { id: "own", title: "own", onFailure: "block-for-human" }),
        call("c2", "board-open", { node: "ready" }),
        call("c3", "dispatch-subagent", { instruction: "do it", idempotencyKey: "kid" }),
        call("c4", "board-plan", { nodes: [{ id: "more", title: "more", ...NODE }] }),
        call("c5", "board-read", { board: home }),
        say("done"),
      );
      const results = await runOn(runtime, s, { board: home });
      for (const at of [0, 1, 2, 3]) expect(results[at], String(at)).toMatch(/TASKBOARD_ACCESS_DENIED/);
      expect(results[4]).toContain("board at version");
      const after = runtime.boards.get(board.ref);
      expect(after.version).toBe(version);
      expect(after.nodes.flatMap((node) => node.attempts)).toEqual([]);
      expect(runtime.subagents.list()).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("点名会话当负责人：会话得在、规则得许它改那张板，一组里有一个不行整组零写入；交接给规则不许改这张板的会话被拒", async () => {
    let shutFor = "";
    let home = "";
    // u may not change this run's board; it may change a side board where both work, so s still reaches it.
    const { runtime, turns } = await bench((who, board, action) => !(who.session.id === shutFor && action === "write" && board === home));
    try {
      const s = await runtime.sessions.create();
      const t = await runtime.sessions.create();
      const u = await runtime.sessions.create();
      shutFor = u.ref.id;
      const board = await boardOf(runtime.boards, { nodes: [
        { id: "mine", title: "mine", ...NODE, assignee: s.ref },
        { id: "mine-too", title: "mine too", ...NODE, assignee: s.ref },
        { id: "u-step", title: "u's", ...NODE, assignee: u.ref },
      ] });
      home = board.ref.id;
      await boardOf(runtime.boards, { nodes: [{ id: "s-side", title: "s side", ...NODE, assignee: s.ref }, { id: "u-side", title: "u side", ...NODE, assignee: u.ref }] });
      const ghost = "00000000-0000-4000-8000-000000000000";
      turns.push(
        lazy(() => call("c1", "board-plan", { version: runtime.boards.get(board.ref).version,
          nodes: [{ id: "fine", title: "fine", ...NODE, session: t.ref.id }, { id: "barred", title: "barred", ...NODE, session: u.ref.id }] })),
        lazy(() => call("c2", "board-plan", { version: runtime.boards.get(board.ref).version,
          nodes: [{ id: "fine", title: "fine", ...NODE, session: t.ref.id }, { id: "nobody", title: "nobody", ...NODE, session: ghost }] })),
        call("c3", "session-send", { to: u.ref.id, kind: "handoff", body: "yours", idempotencyKey: "hand-u", steps: ["mine"] }),
        lazy(() => call("c4", "board-plan", { version: runtime.boards.get(board.ref).version,
          nodes: [{ id: "fine", title: "fine", ...NODE, session: t.ref.id }] })),
        say("done"),
      );
      const results = await runOn(runtime, s, { board: home, node: "mine" });
      expect(results[0]).toMatch(new RegExp(`TASKBOARD_ACCESS_DENIED: Session ${u.ref.id} may not change task board`));
      expect(results[1]).toMatch(new RegExp(`TASKBOARD_PROPOSAL_INVALID: There is no session ${ghost} to own a step`));
      expect(results[2]).toMatch(/DELIVERY_SCOPE_REFUSED: .*which the app's board rule lets both of you change/);
      expect(runtime.delivery.list({ to: u.ref })).toHaveLength(0);
      // Nothing from the refused groups landed; the step that was not handed over is still this session's.
      const after = runtime.boards.get(board.ref);
      expect(after.nodes.map((node) => node.id)).toEqual(["mine", "mine-too", "u-step", "fine"]);
      expect(after.nodes.find((node) => node.id === "mine")?.assignee).toEqual(s.ref);
      expect(after.nodes.find((node) => node.id === "fine")?.assignee).toEqual(t.ref);
    } finally {
      await runtime.shutdown();
    }
  });

  it("没有规则时点名会话当负责人也得是这台 Runtime 里真有的会话", async () => {
    const { runtime, turns } = await bench();
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "mine", title: "mine", ...NODE, assignee: s.ref }] });
      const ghost = "00000000-0000-4000-8000-000000000000";
      turns.push(
        call("c1", "board-plan", { version: board.version, nodes: [{ id: "nobody", title: "nobody", ...NODE, session: ghost }] }),
        say("done"),
      );
      const results = await runOn(runtime, s, { board: board.ref.id, node: "mine" });
      expect(results[0]).toMatch(/TASKBOARD_PROPOSAL_INVALID: There is no session/);
      expect(runtime.boards.get(board.ref).nodes.map((node) => node.id)).toEqual(["mine"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("board-wait 等一步算读：规则不许改自己绑的板、许读，这一跑照样挂得上等待；不许读就拒、不挂", async () => {
    let home = "";
    let readable = true;
    const { runtime, turns } = await bench((_who, board, action) => board !== home || (action === "read" && readable));
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [
        { id: "mine", title: "mine", ...NODE, assignee: s.ref },
        { id: "first", title: "first", ...NODE },
      ] });
      home = board.ref.id;
      turns.push(call("c1", "board-wait", { on: [{ kind: "node", board: home, node: "first" }], reason: "after first" }), say("waiting"));
      const results = await runOn(runtime, s, { board: home, node: "mine" });
      expect(results[0]).not.toMatch(/TASKBOARD_ACCESS_DENIED/);
      const armed = runtime.waits.list();
      expect(armed).toHaveLength(1);
      expect(armed[0]).toMatchObject({ on: [{ kind: "node", board: home, node: "first" }], reason: "after first" });
      expect(runtime.boards.get(board.ref).nodes.find((node) => node.id === "first")?.attempts).toEqual([]);

      readable = false;
      const t = await runtime.sessions.create();
      await runtime.boards.add({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodes: [{ id: "theirs", title: "theirs", ...NODE, assignee: t.ref }] });
      turns.push(call("c2", "board-wait", { on: [{ kind: "node", board: home, node: "first" }], reason: "after first" }), say("done"));
      const denied = await runOn(runtime, t, { board: home, node: "theirs" });
      expect(denied[0]).toMatch(/TASKBOARD_ACCESS_DENIED/);
      expect(runtime.waits.list()).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("规则抛错按不许算", async () => {
    const { runtime, turns } = await bench(() => { throw new Error("rule broke"); });
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { nodes: [{ id: "x", title: "x", ...NODE }] });
      turns.push(call("c1", "board-read", { board: board.ref.id }), say("done"));
      const results = await runOn(runtime, s, { board: board.ref.id });
      expect(results[0]).toMatch(/TASKBOARD_ACCESS_DENIED/);
      expect(results[0]).not.toContain("rule broke");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("派子任务与 board-open 的新步骤：加那一步和开尝试同一次写入（T4）", () => {
  it("板存储：beginAttempt 带 add 一次写进步骤和尝试；依赖没成、编号和尝试对不上、编号被占一律零写入；同一个键再来回原来那次", async () => {
    const boards = createRunBoard(() => `id-${Math.random().toString(36).slice(2)}`);
    const board = await boardOf(boards, { nodes: [{ id: "pending", title: "pending", ...NODE }] });
    const ref = board.ref;
    const session = mintRef("session", "s");
    const events: string[] = [];
    boards.subscribe((event) => events.push(`${event.type}@${String(boards.get(ref).version)}`));
    const attempt = { session, requestKey: "start:k1" };
    const v = board.version;
    const after = await boards.beginAttempt({ ref, nodeId: "n1", attempt, atMs: 1, add: { id: "n1", title: "n1", ...NODE, assignee: session } });
    expect(after.version).toBe(v + 1);
    const n1 = after.nodes.find((node) => node.id === "n1")!;
    expect(n1.attempts.map((one) => one.state)).toEqual(["dispatching"]);
    expect(events).toEqual([`node-added@${String(v + 1)}`, `attempt@${String(v + 1)}`]);
    // The same key again: the same attempt, nothing written.
    const again = await boards.beginAttempt({ ref, nodeId: "n1", attempt, atMs: 2, add: { id: "n1", title: "n1", ...NODE, assignee: session } });
    expect(again.version).toBe(v + 1);
    expect(again.nodes.find((node) => node.id === "n1")!.attempts).toHaveLength(1);
    const refuse = async (input: Parameters<typeof boards.beginAttempt>[0]) => boards.beginAttempt(input).then(() => undefined, (error: { code?: string; message?: string }) => error);
    // Waits on a step that has not succeeded: neither the step nor its attempt is written.
    expect(await refuse({ ref, nodeId: "n2", attempt: { session, requestKey: "start:k2" }, atMs: 3, add: { id: "n2", title: "n2", dependsOn: ["pending"], onFailure: "block-for-human", assignee: session } }))
      .toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(await refuse({ ref, nodeId: "n3", attempt: { session, requestKey: "start:k3" }, atMs: 3, add: { id: "other", title: "x", ...NODE } }))
      .toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    expect(await refuse({ ref, nodeId: "n1", attempt: { session, requestKey: "start:k4" }, atMs: 3, add: { id: "n1", title: "n1", ...NODE } }))
      .toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    const final = boards.get(ref);
    expect(final.version).toBe(v + 1);
    expect(final.nodes.map((node) => node.id).sort()).toEqual(["n1", "pending"]);
  });

  it("板存储：beginAttempt 带 take 一次写进交接和尝试；写着的已不是 from 就 TASKBOARD_NOT_ASSIGNED、零写入", async () => {
    const boards = createRunBoard(() => `id-${Math.random().toString(36).slice(2)}`);
    const parent = mintRef("session", "parent"), child = mintRef("session", "child");
    const board = await boardOf(boards, { nodes: [{ id: "c", title: "c", ...NODE, assignee: parent }] });
    const ref = board.ref;
    const v = board.version;
    const events: string[] = [];
    boards.subscribe((event) => events.push(`${event.type}@${String(boards.get(ref).version)}`));
    const stale = await boards.beginAttempt({ ref, nodeId: "c", attempt: { session: child, requestKey: "start:k0" }, atMs: 1,
      take: { from: mintRef("session", "someone"), note: "x" } }).then(() => undefined, (error: { code?: string }) => error);
    expect(stale).toMatchObject({ code: "TASKBOARD_NOT_ASSIGNED" });
    expect(boards.get(ref).version).toBe(v);
    const after = await boards.beginAttempt({ ref, nodeId: "c", attempt: { session: child, requestKey: "start:k1" }, atMs: 2,
      take: { from: parent, note: "taken on by subagent \"k1\"" } });
    const c = after.nodes.find((node) => node.id === "c")!;
    expect(after.version).toBe(v + 1);
    expect(c.assignee).toEqual(child);
    expect(c.generation).toBe(2);
    expect(c.attempts.map((one) => [one.state, one.generation])).toEqual([["dispatching", 2]]);
    expect(c.reports.at(-1)).toMatchObject({ handover: { from: parent, to: child } });
    expect(events).toEqual([`handed-over@${String(v + 1)}`, `attempt@${String(v + 1)}`]);
  });

  it("一跑里：board-open 开新步骤、派子任务开新步骤，各自的步骤和尝试落在同一个板版本上", async () => {
    const { runtime, turns } = await bench();
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "seed", title: "seed", ...NODE }] });
      const events: string[] = [];
      runtime.boards.subscribe((event) => {
        if (event.board !== board.ref.id) return;
        if (event.type === "node-added" || event.type === "attempt") events.push(`${event.type}:${event.nodeId}@${String(runtime.boards.get(board.ref).version)}`);
      });
      turns.push(
        call("c1", "board-open", { id: "own", title: "own", onFailure: "block-for-human" }),
        call("c2", "dispatch-subagent", { instruction: "do a part", idempotencyKey: "kid" }),
        say("child done"),
        say("done"),
      );
      const results = await runOn(runtime, s, { board: board.ref.id });
      expect(results[0]).toContain("you hold own");
      const added = (id: string) => events.find((one) => one.startsWith(`node-added:${id}@`))?.split("@")[1];
      const opened = (id: string) => events.find((one) => one.startsWith(`attempt:${id}@`))?.split("@")[1];
      expect(added("own")).toBeDefined();
      expect(opened("own")).toBe(added("own"));
      expect(added("own.kid")).toBeDefined();
      expect(opened("own.kid")).toBe(added("own.kid"));
    } finally {
      await runtime.shutdown();
    }
  });

  it("派子任务点名一步：交给孩子和开尝试落在同一个板版本上", async () => {
    const { runtime, turns } = await bench();
    try {
      const s = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "p", title: "p", ...NODE, assignee: s.ref },
        { id: "c", title: "c", ...NODE, parent: "p", assignee: s.ref },
      ] });
      const events: string[] = [];
      runtime.boards.subscribe((event) => {
        if (event.board === board.ref.id && (event.type === "handed-over" || event.type === "attempt") && event.nodeId === "c") {
          events.push(`${event.type}@${String(runtime.boards.get(board.ref).version)}`);
        }
      });
      turns.push(call("c1", "dispatch-subagent", { instruction: "do c", idempotencyKey: "kid", node: "c" }), say("child done"), say("done"));
      await runOn(runtime, s, { board: board.ref.id, node: "p" });
      const [handed, opened] = [events.find((one) => one.startsWith("handed-over@")), events.find((one) => one.startsWith("attempt@"))];
      expect(handed).toBeDefined();
      expect(opened?.split("@")[1]).toBe(handed?.split("@")[1]);
      // The child's attempt opened on the generation the hand-over started.
      expect(runtime.boards.get(board.ref).nodes.find((node) => node.id === "c")?.attempts[0]?.generation).toBe(2);
    } finally {
      await runtime.shutdown();
    }
  });
});
