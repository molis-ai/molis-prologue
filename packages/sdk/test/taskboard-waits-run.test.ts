import { effectOwner, openForInspection, waitOwner } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type AgentLoop, type ModelEvent, type Runtime, type WaitLimits } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { armBackgroundWake, DEFAULT_WAIT_LIMITS } from "../src/orchestration/core/index.js";
import { approvalWaitState } from "../src/orchestration/core/wait-sources.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * A step's wait through a real run and a real reopen (docs/slices/taskboard-collaboration.md, 等待 and 接续): the model's
 * `board-wait` registers the wait on its own step and ends its run, the step waits with no live attempt, and once the
 * wait is over its continuation is eligible. On reopen, what a crash left between the board and the wait is reconciled.
 */
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
type Frames = { readonly frames: readonly string[] };

const call = (id: string, name: string, args: unknown): Frames => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});
const say = (text: string): Frames => ({
  frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'],
});

async function open(host: ReturnType<typeof createMemoryHost>, waits: Partial<WaitLimits> = {}) {
  return openForInspection({
    app: APP, host, config: { waits }, network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
}

async function runBound(runtime: Runtime, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, board: string, node: string): Promise<{ events: ModelEvent[]; results: string[] }> {
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    session, rootRef: grant.ref, collaboration: { board, node },
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "do the step" }] },
    agent: { idempotencyKey: `k-${node}`, mode: "build" },
  });
  const events: ModelEvent[] = [];
  const results: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  return { events, results };
}

async function until(what: () => boolean, label: string): Promise<void> {
  for (const deadline = Date.now() + 3_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("board-wait：绑定在步骤上的跑登记等待并让出，等待落定后接续由它推出", () => {
  it.each(["after", "receipts"] as const)("未设置条件额度时，第九个仍在跑的孩子先失败也能唤醒父步骤 %s", async timing => {
    const runtime = await open(createMemoryHost({}));
    try {
      const boards = runBoardOf(runtime);
      const parentSession = (await runtime.sessions.create()).ref;
      const parentRun = mintRef("run", "parent-run");
      const children = Array.from({ length: 9 }, (_, index) => ({
        ref: mintRef("subagent", "sub-" + index), run: mintRef("run", "child-run-" + index),
        session: mintRef("session", "child-" + index), key: "key-" + index,
        parent: "parent", parentRun, parentSession, state: "running" as const, startedAtMs: 1,
      }));
      const { ref } = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: parentSession },
        ...children.map(({ key, session }) => ({ id: key, title: key, ...NODE, parent: "root", assignee: session })),
      ] });
      for (const { key, session, run } of [{ key: "root", session: parentSession, run: parentRun }, ...children]) {
        await boards.beginAttempt({ ref, nodeId: key, attempt: { session, run, requestKey: key }, atMs: 1 });
        await boards.transition({ ref, nodeId: key, to: "running" });
      }
      const owner = waitOwner(runtime);
      const during = timing === "receipts";
      if (during) await boards.transition({ ref, nodeId: "key-0", to: "succeeded" });
      const firstRead = children.map((child, i) => during && i === 0 ? { ...child, state: "completed" as const } : child);
      const finish = () => boards.transition({ ref, nodeId: "key-8", to: "failed" });
      await armBackgroundWake({
        boards, waits: owner, subagents: { list: () => firstRead }, session: parentSession,
        run: during ? mintRef("run", "next-parent") : parentRun,
        unread: async () => { await finish(); return new Set(); },
        binding: { board: ref.id, node: "root", generation: 1 }, nowMs: 10, reminded: new Set(), limits: DEFAULT_WAIT_LIMITS,
      });
      const [wait] = runtime.waits.list({ board: ref.id });
      expect(wait?.on).toHaveLength(during ? 8 : 9);
      if (!during) {
        // One that went well waits for the rest.
        await boards.transition({ ref, nodeId: "key-7", to: "succeeded" });
        await owner.check(11);
        expect(runtime.waits.get(wait!.ref.id)?.state).toBe("waiting");
        await finish();
      }
      await owner.check(12);
      expect(runtime.waits.get(wait!.ref.id)?.state).toBe("failed");
      expect(runtime.boards.get(ref).nodes.find(one => one.id === "root")?.continuation?.state).toBe("eligible");
    } finally { await runtime.shutdown(); }
  });

  it.each(["default", "pack", "app"] as const)("board-wait 仅使用明确给出的期限与条件额度，按本次配置冻结 %s", async policy => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const app = policy === "app" ? { maxDeadlineMs: 90_000, maxConditions: 15, maxReasonChars: 8000 } : {};
    const runtime = await open(host, app);
    try {
      const reason = "  " + "真实理由".repeat(850) + "\n";
      const session = await runtime.sessions.create(policy === "default" ? {} : {
        pack: { id: "acme.wait", config: { waits: { maxDeadlineMs: 60_000, maxConditions: policy === "app" ? 1 : 12 } } },
      });
      const ids = Array.from({ length: 10 }, (_, i) => "side" + i);
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        ...ids.map(id => ({ id, title: id, ...NODE, parent: "root", assignee: mintRef("session", "other") })),
      ] });
      const on = ids.map(node => ({ kind: "node", board: board.ref.id, node }));
      const deadlineMinutes = 60 * 24 * 35;
      turns.push(call("t1", "board-wait", { on, reason, deadlineMinutes }), say("Waiting"));
      const { results } = await runBound(runtime, session, board.ref.id, "root");
      const [wait] = runtime.waits.list({ board: board.ref.id, node: "root" });
      expect(wait, results.join("\n")).toBeDefined();
      expect(wait?.reason === reason).toBe(true);
      expect(wait).toMatchObject({ state: "waiting", on });
      expect(wait!.deadlineMs! - wait!.createdAtMs).toBe(policy === "app" ? 90_000 : policy === "pack" ? 60_000 : deadlineMinutes * 60_000);
    } finally { await runtime.shutdown(); }
  });

  it.each([{ maxConditions: 1 }, { maxReasonChars: 3 }])("场景包主动限制登记时，拒绝超额且不留下半个等待 %j", async waits => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const runtime = await open(host);
    try {
      const session = await runtime.sessions.create({ pack: { id: "acme.wait", config: { waits } } });
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        ...["first", "second"].map(id => ({ id, title: id, ...NODE, parent: "root", assignee: mintRef("session", "other") })),
      ] });
      const on = ["first", "second"].map(node => ({ kind: "node", board: board.ref.id, node }));
      turns.push(call("t1", "board-wait", { on, reason: "long reason" }), say("No wait"));
      const { results } = await runBound(runtime, session, board.ref.id, "root");
      expect(results[0]).toContain("WAIT_CONDITION_INVALID");
      expect(runtime.waits.list({ board: board.ref.id })).toEqual([]);
      expect(runtime.boards.get(board.ref).nodes.find(one => one.id === "root")?.wait).toBeUndefined();
    } finally { await runtime.shutdown(); }
  });

  it.each(["normal", "busy", "answered"])("发信成功后，自动理由适配应用给的空间，按等待实际结果交回回执 %s", async stage => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const commit = host.storage.commit.bind(host.storage);
    let refused = 0;
    host.storage.commit = async row => {
      if (stage === "busy" && row.kind.endsWith("~waits")) { refused++; throw new Error("disk busy"); }
      return commit(row);
    };
    const runtime = await open(host, { maxReasonChars: 3 });
    try {
      const session = await runtime.sessions.create(), peer = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "peer", title: "peer", ...NODE, assignee: peer.ref },
      ] });
      if (stage === "answered") {
        const owner = waitOwner(runtime);
        const arm = owner.arm.bind(owner);
        owner.arm = async (...input) => {
          const [message] = runtime.delivery.list({ to: peer.ref });
          await runtime.delivery.post({ from: peer.ref, to: session.ref, kind: "reply", inReplyTo: message!.ref, body: "answer", idempotencyKey: "answer" });
          return arm(...input);
        };
      }
      turns.push(call("t1", "session-send", { to: peer.ref.id, kind: "request", body: "please reply", idempotencyKey: "send", wait: true }),
        say("Waiting"));
      const { results } = await runBound(runtime, session, board.ref.id, "root");
      const [wait] = runtime.waits.list({ board: board.ref.id, node: "root" });
      const sent = runtime.delivery.list({ to: peer.ref });
      expect(sent).toHaveLength(1);
      expect(results[0]).toContain(sent[0]!.ref.id);
      if (stage === "answered") {
        expect(wait?.state).toBe("satisfied");
        expect(results[0]).toContain("already");
        expect(results[0]).toContain("satisfied");
        expect(results[0]).not.toContain("end this turn");
        return;
      }
      if (stage === "busy") {
        expect(refused).toBe(1);
        expect(wait).toBeUndefined();
        expect(results[0]).toContain("wait could not be confirmed");
        expect(results[0]).not.toContain("disk busy");
        return;
      }
      expect(wait, results.join("\n")).toMatchObject({ state: "waiting", on: [{ kind: "envelope" }] });
      expect(wait?.reason.length).toBe(3);
      const target = wait!.on[0]!;
      if (target.kind === "envelope") expect(results[0]).toContain(target.envelope.id);
      expect(results[0]).toContain("wait for the answer");
    } finally { await runtime.shutdown(); }
  });

  it("发信后取消与等待登记失败交错，保留已送达编号，不继续转交", async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "src/a.ts": "a\n" } });
    const stop = new AbortController();
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async row => {
      if (row.kind.endsWith("~waits")) { stop.abort(); throw new Error("disk busy"); }
      return commit(row);
    };
    let recipient = "", result = "";
    const loop: AgentLoop = async ctx => {
      const observation = await ctx.work.invoker.invoke({
        request: { name: "session-send", args: { to: recipient, kind: "handoff", steps: ["next"], body: "handoff", idempotencyKey: "h", wait: true } },
        now: await ctx.run.now(), recheck: () => true, run: ctx.work.runTool, signal: stop.signal,
      });
      result = observation.text;
      ctx.run.emit({ type: "completed" });
    };
    const runtime = await openForInspection({
      app: APP, host, network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      slots: { "agent-loop": { version: "1", impl: loop } },
    });
    try {
      const session = await runtime.sessions.create(), peer = await runtime.sessions.create();
      recipient = peer.ref.id;
      const board = await boardOf(runtime.boards, { nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "next", title: "next", ...NODE, assignee: session.ref },
        { id: "peer", title: "peer", ...NODE, assignee: peer.ref },
      ] });
      const { events } = await runBound(runtime, session, board.ref.id, "root");
      expect(stop.signal.aborted, JSON.stringify(events.at(-1))).toBe(true);
      const sent = runtime.delivery.list({ to: peer.ref });
      expect(sent).toHaveLength(1);
      expect(result).toContain(sent[0]!.ref.id);
      expect(sent[0]!.body).toContain("Confirm ownership");
      expect(sent[0]!.body).not.toContain("They are yours now");
      expect(result).toContain("wait could not be confirmed");
      expect(result).not.toContain("end this turn");
      expect(runtime.boards.get(board.ref).nodes.find(one => one.id === "next")?.assignee).toEqual(session.ref);
    } finally { await runtime.shutdown(); }
  });

  it("让出：步骤 waiting、接续 armed；等的那一步做完，等待 satisfied、接续 eligible", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const runtime = await open(host);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "c", title: "c", ...NODE, parent: "root", assignee: mintRef("session", "other") },
      ] });
      await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to: "running" });
      turns.push(call("t1", "board-wait", { on: [{ kind: "node", board: board.ref.id, node: "c" }], reason: "c 的结果" }), say("在等 c"));
      const { events, results } = await runBound(runtime, session, board.ref.id, "root");
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/^the step waits \(wait /);
      const root = () => runtime.boards.get(board.ref).nodes.find((one) => one.id === "root")!;
      // The run's attempt is closed after its end (off the run's own path); then the step waits with no live attempt.
      await until(() => root().attempts.every((one) => one.state === "settled"), "the run's attempt being closed");
      expect([root().state, root().continuation?.state]).toEqual(["waiting", "armed"]);
      const [wait] = runtime.waits.list({ board: board.ref.id, node: "root" });
      expect([wait?.state, wait?.by, wait?.reason, root().wait?.ref.id]).toEqual(["waiting", "agent", "c 的结果", wait?.ref.id]);
      expect(wait).not.toHaveProperty("deadlineMs");

      await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to: "succeeded" });
      await until(() => runtime.waits.get(wait!.ref.id)?.state === "satisfied", "the wait being satisfied");
      expect([root().state, root().continuation?.state, root().wait]).toEqual(["waiting", "eligible", undefined]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("已落定的当场交回：不让出，接续记 result-first，步骤不进 waiting", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const runtime = await open(host);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "c", title: "c", ...NODE, parent: "root", assignee: mintRef("session", "other") },
      ] });
      for (const to of ["running", "succeeded"] as const) {
        await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to });
      }
      turns.push(call("t1", "board-wait", { on: [{ kind: "node", board: board.ref.id, node: "c" }], reason: "c 的结果" }), say("c 已经好了"));
      const { events, results } = await runBound(runtime, session, board.ref.id, "root");
      expect(events.at(-1)?.type).toBe("completed");
      expect(results[0]).toMatch(/^already decided, nothing to wait for; go on/);
      const node = () => runtime.boards.get(board.ref).nodes.find((one) => one.id === "root")!;
      await until(() => node().attempts.every((one) => one.state === "settled"), "the run's attempt being closed");
      const root = node();
      expect([root.continuation?.state, root.continuation?.reason?.code, root.wait]).toEqual(["cancelled", "RESULT_FIRST", undefined]);
      expect(root.state).not.toBe("waiting");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("重开对账：板上的接续与盘上的等待对不上时，按等待推出去", () => {
  it("接续 armed 却没有那个等待：作废，步骤回 ready；等待已落定而接续还 armed：按终态推出；还在等的照旧", async () => {
    const host = createMemoryHost({ network: { model: true } });
    let first = await open(host);
    const me = (await first.sessions.create()).ref;
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: [
      { id: "ghost", title: "armed, its wait never written", ...NODE, assignee: me },
      { id: "late", title: "its wait ended, the board never heard", ...NODE, assignee: me },
      { id: "keep", title: "still waiting", ...NODE, assignee: me },
      { id: "x", title: "x", ...NODE, assignee: mintRef("session", "other") },
      { id: "y", title: "y", ...NODE, assignee: mintRef("session", "other") },
    ] });
    const ref = board.ref;
    const move = (runtime: Runtime, nodeId: string, to: "running" | "waiting" | "succeeded") =>
      runtime.boards.transition({ ref, expectedVersion: runtime.boards.get(ref).version, nodeId, to });
    const scope = (node: string) => ({ node, generation: 1 });
    const arrangement = (node: string, on: string) => ({
      scope: { kind: "board-step" as const, board: ref.id, ...scope(node) }, on: [{ kind: "node" as const, board: ref.id, node: on }], mode: "all" as const, until: "success" as const,
      onFailure: "block" as const, onEarlyContinue: "keep" as const, autoContinue: true,
    });
    try {
      for (const id of ["ghost", "late", "keep", "x", "y"]) await move(first, id, "running");
      // A crash between the board's write and the wait's: the step holds an armed continuation on a wait that is nowhere.
      await runBoardOf(first).armWait({ ref, scope: scope("ghost"), wait: mintRef("wait", "ghost-wait"), target: me, auto: true });
      // A crash between the wait's end and the board's: the wait is satisfied, the step's continuation still armed on it.
      const done = await first.waits.arm({ session: me, arrangement: { ...arrangement("late", "x"), deadlineMs: (await first.readClock()).wallTimeMs + 60_000 }, reason: "x 做完", by: "app" });
      await move(first, "x", "succeeded");
      await until(() => first.waits.get(done.wait.ref.id)?.state === "satisfied", "the late wait being satisfied");
      await runBoardOf(first).armWait({ ref, scope: scope("late"), wait: done.wait.ref, target: me, auto: true });
      // And one still waiting, on a step that has not ended.
      const waiting = await first.waits.arm({ session: me, arrangement: arrangement("keep", "y"), reason: "y 做完", by: "app" });
      for (const id of ["ghost", "late", "keep"]) await move(first, id, "waiting");
      await first.shutdown();

      first = await open(host);
      const by = new Map(first.boards.get(ref).nodes.map((node) => [node.id, node]));
      expect([by.get("ghost")?.state, by.get("ghost")?.continuation?.state, by.get("ghost")?.continuation?.reason?.code, by.get("ghost")?.wait])
        .toEqual(["ready", "cancelled", "WAIT_MISSING_ON_REOPEN", undefined]);
      expect([by.get("late")?.state, by.get("late")?.continuation?.state, by.get("late")?.wait]).toEqual(["waiting", "eligible", undefined]);
      expect([by.get("keep")?.state, by.get("keep")?.continuation?.state, first.waits.get(waiting.wait.ref.id)?.state]).toEqual(["waiting", "armed", "waiting"]);
      await move(first, "y", "succeeded");
      await waitOwner(first).check((await first.readClock()).wallTimeMs);
      expect(first.waits.get(waiting.wait.ref.id)?.state).toBe("satisfied");
      expect(first.boards.get(ref).nodes.find(node => node.id === "keep")?.continuation?.state).toBe("eligible");
    } finally {
      await first.shutdown();
    }
  });
});

describe("等副作用审批（113-7 OM-O09）：批准满足、拒绝按 onFailure、「稍后」仍在等、取消算失败", () => {
  const SUBJECT = { what: "path" as const, segments: ["src", "a.ts"] };
  async function approvalWait(onFailure: "block" | "continue" = "block") {
    const runtime = await openForInspection({
      app: APP, host: createMemoryHost(), posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }],
    });
    const owner = await runtime.sessions.create();
    const effect = await effectOwner(runtime).prepare({ kind: "local_write", subject: SUBJECT, summary: "write a.ts", inputFingerprint: `fp-${onFailure}` }, await runtime.readClock());
    const approval = effect.pending!;
    const board = await boardOf(runtime.boards, { nodes: [{ id: "waiter", title: "waiter", ...NODE, assignee: owner.ref }] });
    await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "running" });
    const armed = await runtime.waits.arm({ session: owner.ref, by: "app", reason: "等人批准写 a.ts", arrangement: {
      scope: { kind: "board-step" as const, board: board.ref.id, node: "waiter", generation: 1 }, on: [{ kind: "pending", pending: { id: approval.ref.id, revision: 1 } }],
      mode: "all", until: "success", onFailure, onEarlyContinue: "keep", deadlineMs: (await runtime.readClock()).wallTimeMs + 600_000, autoContinue: false,
    } });
    expect(armed.wait.state).toBe("waiting");
    const settle = async () => { await waitOwner(runtime).check((await runtime.readClock()).wallTimeMs); return runtime.waits.get(armed.wait.ref.id)!; };
    return { runtime, effect, approval, armed, settle, board };
  }

  it("批准：等待满足", async () => {
    const { runtime, approval, settle } = await approvalWait();
    await runtime.effects.answer(approval.ref, { kind: "effect-approval", answer: "allow" });
    expect((await settle()).state).toBe("satisfied");
    await runtime.shutdown();
  });

  it("拒绝：这一项失败，按 onFailure 走", async () => {
    for (const onFailure of ["block", "continue"] as const) {
      const { runtime, approval, settle, board } = await approvalWait(onFailure);
      await runtime.effects.answer(approval.ref, { kind: "effect-approval", answer: "deny" });
      expect(await settle()).toMatchObject({ state: "failed", observations: [{ status: "failed", note: "denied" }] });
      expect(runtime.boards.get(board.ref).nodes[0]?.continuation?.state).toBe(onFailure === "block" ? "blocked" : "eligible");
      await runtime.shutdown();
    }
  });

  it("「稍后」不是已答：仍在等，跟着新开的那一笔走，那一笔批了才满足", async () => {
    const { runtime, effect, approval, settle } = await approvalWait();
    const later = await runtime.effects.answer(approval.ref, { kind: "effect-approval", answer: "later" });
    expect(later.reopened).toBeDefined();
    expect(await settle()).toMatchObject({ state: "waiting", observations: [{ status: "pending" }] });
    expect(runtime.effects.get(effect.ref)?.pending?.ref.id).toBe(later.reopened!.ref.id);
    await runtime.effects.answer(later.reopened!.ref, { kind: "effect-approval", answer: "allow" });
    expect((await settle()).state).toBe("satisfied");
    await runtime.shutdown();
  });

  it("审批被取消：这一项失败；等待自己被取消也照常收场", async () => {
    const one = await approvalWait();
    await effectOwner(one.runtime).pendings.cancel(one.approval.ref);
    expect(await one.settle()).toMatchObject({ state: "failed", observations: [{ status: "failed", note: "cancelled" }] });
    await one.runtime.shutdown();
    const two = await approvalWait();
    expect((await two.runtime.waits.cancel(two.armed.wait.ref.id, "enough")).state).toBe("cancelled");
    expect(two.runtime.effects.get(two.effect.ref)?.state).toBe("awaiting-approval");
    await two.runtime.shutdown();
  });

  it("读不到那一笔副作用或它当前的审批：unknown（undefined），不回退到原来那一笔", () => {
    expect(approvalWaitState(undefined)).toBeUndefined();
    // The effect still names an approval, but it cannot be read: not the original one, which a "later" may have settled.
    expect(approvalWaitState({ state: "awaiting-approval", pending: undefined })).toBeUndefined();
    const current = (state: "open" | "settled" | "expired" | "cancelled") => ({ state }) as never;
    expect(approvalWaitState({ state: "awaiting-approval", pending: current("open") })).toEqual({ state: "open" });
    expect(approvalWaitState({ state: "denied", pending: current("settled") })).toEqual({ state: "settled", denied: true });
    expect(approvalWaitState({ state: "authorized", pending: current("settled") })).toEqual({ state: "settled" });
  });
});
