import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  projectInputReceipts,
  type ModelEvent,
  type PolicyRule,
  type PrologueHost,
  type Run,
  type SteerReceipt,
} from "../src/index.js";
import { createInputHandling, createTodoList } from "../src/agent/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/**
 * 输入回执第四刀：任务图、待办与问题引用输入（[合同](../../../docs/slices/input-board-refs.md)）的公开入口证据，内存 Host。
 * 真实 Node Host 的落盘重开、强杀与干净包在 `input-board-refs-node.live.test.ts` 与 `fixtures/input-board-refs-consumer.mjs`。
 *
 * 模型是**脚本函数**：每次请求给它第几次、请求体里出现过的输入编号，它回哪些帧。
 */

const APP = { appId: "prologue.input-board-refs", appVersion: "0.1.0" };
const ALLOW_TOOLS: PolicyRule = { source: "user", effect: "allow", match: { what: "tool" } };

const says = (text: string): readonly string[] => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];
interface ToolUse {
  readonly id: string;
  readonly name: string;
  readonly args: unknown;
}
const calls = (...uses: readonly ToolUse[]): readonly string[] => [
  ...uses.map(
    (use, index) =>
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":${String(index)},"id":"${use.id}","function":{"name":"${use.name}","arguments":${JSON.stringify(
        JSON.stringify(use.args),
      )}}}]}}]}\n`,
  ),
  "data: [DONE]\n",
];
const use = (id: string, name: string, args: unknown): ToolUse => ({ id, name, args });
const ack = (id: string, items: unknown): ToolUse => use(id, "acknowledge-inputs", { items });

interface Call {
  readonly n: number;
  readonly body: string;
  readonly ids: readonly string[];
}
const idsIn = (body: string): string[] => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map((one) => one[1]!);

function scripted(script: (call: Call) => readonly string[]) {
  const inner = createMemoryHost({ network: { model: true } });
  const bodyOf = new Map<string, string>();
  let next = 0;
  let n = 0;
  const host: PrologueHost = {
    ...inner,
    async prepareModelNetwork(input) {
      const id = `scripted-${String((next += 1))}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      const body = bodyOf.get(exec.handle.id) ?? "";
      for (const frame of script({ n: n++, body, ids: idsIn(body) })) exec.onFrame(frame);
      return "completed";
    },
  };
  return host;
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

async function boot(host: PrologueHost, tool: { readonly inputWaitTtlMs?: number } = {}) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [ALLOW_TOOLS],
    config: { agent: { breaker: { maxConsecutiveErrors: 99, maxRepeatedCalls: 99, maxRepeatedText: 99 } }, tool },
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  let starts = 0;
  const start = async (text: string, onEvent?: (event: ModelEvent, run: Run) => void, collaboration?: { board: string; node: string }) => {
    const seen: ModelEvent[] = [];
    starts += 1;
    const started = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text }],
      },
      agent: { idempotencyKey: `board-refs-${String(starts)}`, mode: "build" },
      ...(collaboration === undefined ? {} : { collaboration }),
    });
    if (onEvent !== undefined) started.run.subscribe((event) => onEvent(event, started.run));
    return { seen, ended: waitTerminal(started.run, seen), ...started };
  };
  return { runtime, session, start };
}

const results = (events: readonly ModelEvent[]) =>
  new Map(events.flatMap((event) => (event.type === "tool-result" ? [[event.callId, event] as const] : [])));
const outcomeOf = (events: readonly ModelEvent[], id: string): string => {
  const event = results(events).get(id) as { outcome: string; errorCode?: string } | undefined;
  return event === undefined ? "missing" : `${event.outcome}:${event.errorCode ?? ""}`;
};
const textOf = (events: readonly ModelEvent[], id: string): string => (results(events).get(id) as { text?: string } | undefined)?.text ?? "";
const acknowledged = (events: readonly ModelEvent[]) => events.filter((event) => event.type === "inputs-acknowledged");

/** 第一段回复说完时各收下一条补充，返回回执。 */
function steerAfterFirst(
  one: { run: Run; control: { steer(input: { text: string }): Promise<SteerReceipt> } },
  texts: readonly string[],
): Promise<SteerReceipt>[] {
  const asked: Promise<SteerReceipt>[] = [];
  one.run.subscribe((event) => {
    if (event.type === "text-delta" && event.text === "first") for (const text of texts) asked.push(one.control.steer({ text }));
  });
  return asked;
}

/**
 * 板工具只给绑定了节点的跑用（P2d）：备一块常驻板，一个归这条会话的根节点 `root`，再加几个别的节点；
 * 回来的 `collaboration` 铺进 `start` 的第三个参数。
 */
async function boardFor(runtime: Awaited<ReturnType<typeof boot>>["runtime"], session: Awaited<ReturnType<typeof boot>>["session"], more: readonly ReturnType<typeof node>[]) {
  const held = await runtime.boards.admit({
    standing: { keepFinished: 5 },
    nodes: [{ ...node("root"), assignee: session.ref }, ...more],
  });
  return { held, collaboration: { board: held.ref.id, node: "root" } };
}

const node = (id: string) => ({ id, title: id, dependsOn: [] as string[], onFailure: "block-for-human" as const });

describe("板工具：forInputs 与 inputs 经引擎盖章写进图", () => {
  it("revise(add) 的 forInputs 成为新节点的 origins，会话取这一跑自己的；report 的 inputs 进那条报告；节点 origins 不因报告而变", async () => {
    let boardId = "";
    // 绑定的跑开跑时板上已经记了这一次尝试，版本不是 1：脚本在请求那一刻现取。
    let version = (): number => 1;
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(
          use("add", "board-revise", { board: boardId, version: version(), node: "b", change: "add", title: "b", dependsOn: ["a"], onFailure: "block-for-human", forInputs: [ids[0], ids[0]] }),
          use("rep", "board-report", { board: boardId, version: version() + 1, node: "a", note: "looked at it", inputs: [ids[0]] }),
        )
        : says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const { held, collaboration } = await boardFor(runtime, session, [node("a")]);
      boardId = held.ref.id;
      version = () => runtime.boards.get(held.ref).version;
      const one = await start("go", undefined, collaboration);
      const asked = steerAfterFirst(one, ["also cover the signup route"]);
      // 每笔写完后板的版本：add、report 各 +1（跑结束时还会记一笔尝试收尾，不在这两笔之间）。
      const versions: Record<string, number> = {};
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") versions.first = version();
        if (event.type === "tool-result") versions[event.callId] = version();
      });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      expect(outcomeOf(one.seen, "add")).toBe("returned:");
      expect(outcomeOf(one.seen, "rep")).toBe("returned:");
      const after = runtime.boards.get(held.ref);
      const stamp = { session: session.ref.id, input: steerId };
      expect(after.nodes.find((one_) => one_.id === "b")?.origins).toEqual([stamp]);
      expect(after.nodes.find((one_) => one_.id === "a")?.origins).toBeUndefined();
      expect(after.nodes.find((one_) => one_.id === "a")?.reports[0]?.inputs).toEqual([stamp]);
      expect(versions.add).toBe(versions.first! + 1);
      expect(versions.rep).toBe(versions.add! + 1);
      expect(after.version).toBeGreaterThanOrEqual(versions.rep!);
    } finally {
      await runtime.shutdown();
    }
  });

  it("board-plan：每个节点只带自己的 forInputs；rewire / reassign 的 forInputs 并进节点已有的 origins 并去重", async () => {
    let boardId = "";
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(use("plan", "board-plan", { nodes: [
          { id: "x", title: "x", onFailure: "block-for-human", forInputs: [ids[0]] },
          { id: "y", title: "y", onFailure: "block-for-human" },
        ] }))
        : n === 2 ? calls(
          use("wire", "board-revise", { board: boardId, version: 1, node: "y", change: "depends-on", dependsOn: ["x"], forInputs: [ids[0]] }),
          use("wire2", "board-revise", { board: boardId, version: 2, node: "y", change: "depends-on", dependsOn: ["x"], forInputs: [ids[0], ids[1]] }),
          use("hand", "board-revise", { board: boardId, version: 3, node: "x", change: "assignee", forInputs: [ids[1]] }),
        )
        : says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const { collaboration } = await boardFor(runtime, session, []);
      const one = await start("go", (event) => {
        if (event.type === "tool-result" && event.callId === "plan") boardId = /board (\S+) at version/.exec((event as { text: string }).text)?.[1] ?? "";
      }, collaboration);
      const asked = steerAfterFirst(one, ["first extra", "second extra"]);
      expect((await one.ended).type).toBe("completed");
      const [a, b] = (await Promise.all(asked)).map((one_) => one_.steerId);
      const after = runtime.boards.get(mintRef("task-board", boardId));
      expect(after.nodes.find((one_) => one_.id === "x")?.origins).toEqual([{ session: session.ref.id, input: a }, { session: session.ref.id, input: b }]);
      expect(after.nodes.find((one_) => one_.id === "y")?.origins).toEqual([{ session: session.ref.id, input: a }, { session: session.ref.id, input: b }]);
      expect(outcomeOf(one.seen, "plan")).toBe("returned:");
    } finally {
      await runtime.shutdown();
    }
  });

  it("没读到的 / 形状不对的 / 想自己填会话的 / 超过 8 条的：整次拒绝，图一个字节不动", async () => {
    let boardId = "";
    let version = (): number => 1;
    const seen = { version: 0 };
    const host = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      if (n > 1) return says("done");
      seen.version = version();
      const base = { board: boardId, version: seen.version, node: "z", change: "add", title: "z", dependsOn: [], onFailure: "block-for-human" };
      return calls(
        use("unread", "board-revise", { ...base, forInputs: ["steer-nope"] }),
        use("shape-number", "board-revise", { ...base, forInputs: [7] }),
        use("shape-empty", "board-revise", { ...base, forInputs: [""] }),
        use("shape-obj", "board-revise", { ...base, forInputs: [{ session: "someone-else", input: ids[0] }] }),
        use("shape-str", "board-revise", { ...base, forInputs: ids[0] }),
        use("nine", "board-revise", { ...base, forInputs: ids.slice(0, 9) }),
        use("report-unread", "board-report", { board: boardId, version: seen.version, node: "a", note: "n", inputs: ["steer-nope"] }),
        use("plan-unread", "board-plan", { nodes: [{ id: "p", title: "p", onFailure: "block-for-human", forInputs: ["steer-nope"] }] }),
      );
    });
    const { runtime, session, start } = await boot(host);
    try {
      const { held, collaboration } = await boardFor(runtime, session, [node("a")]);
      boardId = held.ref.id;
      version = () => runtime.boards.get(held.ref).version;
      const one = await start("go", undefined, collaboration);
      const lastResult = { version: -1 };
      one.run.subscribe((event) => { if (event.type === "tool-result" && event.callId === "plan-unread") lastResult.version = version(); });
      const asked = steerAfterFirst(one, Array.from({ length: 9 }, (_, index) => `extra ${String(index)}`));
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      expect(["unread", "report-unread", "plan-unread"].map((id) => outcomeOf(one.seen, id))).toEqual(Array(3).fill("failed:AGENT_INPUT_NOT_READ"));
      expect(["shape-number", "shape-empty", "shape-obj", "shape-str"].map((id) => outcomeOf(one.seen, id))).toEqual(Array(4).fill("failed:TOOL_ARGUMENTS_INVALID"));
      // 第 9 条：九条都是读到的，形状也对，超上限归图的存储拒。
      expect(outcomeOf(one.seen, "nine")).toBe("failed:TASKBOARD_PROPOSAL_INVALID");
      // 八笔被拒的调用没有让板动一个字节：版本还是它们开始时的版本，没有新节点、没有 origins、没有报告。
      const after = runtime.boards.get(held.ref);
      expect(lastResult.version).toBe(seen.version);
      expect(after.nodes.map((one_) => one_.id)).toEqual(["root", "a"]);
      expect(after.nodes.some((one_) => one_.origins !== undefined)).toBe(false);
      expect(after.nodes.find((one_) => one_.id === "a")?.reports).toHaveLength(0);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("acknowledge-inputs 的新目标：节点、待办、问题", () => {
  it("todo 与 board-node 目标：存在就落账（带 board 原样），不存在 / 缺 board / 别的种类带 board：拒绝且零落账；重排待办后同一个编号仍指得到", async () => {
    let boardId = "";
    const host = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      const a = ids[0]!;
      if (n === 1) {
        return calls(
          use("todo-1", "update-todo", { items: [{ id: "t1", text: "write the test" }, { id: "t2", text: "fix it" }] }),
          use("todo-done", "update-todo", { id: "t1", state: "done" }),
          // 重排：t1 沿用编号（保持 done），文字可以变；t3 由引擎铸号。
          use("todo-2", "update-todo", { items: [{ id: "t2", text: "fix it properly" }, { id: "t1", text: "write the test (renamed)" }, { text: "ship" }] }),
        );
      }
      if (n === 2) {
        return calls(
          ack("ok-todo", [{ input: a, treatment: "later-step", targets: [{ kind: "todo", id: "t1" }] }]),
          ack("ok-node", [{ input: a, treatment: "later-step", targets: [{ kind: "board-node", board: boardId, id: "a" }] }]),
          ack("no-todo", [{ input: a, treatment: "later-step", targets: [{ kind: "todo", id: "t9" }] }]),
          ack("no-node", [{ input: a, treatment: "later-step", targets: [{ kind: "board-node", board: boardId, id: "ghost" }] }]),
          ack("no-board", [{ input: a, treatment: "later-step", targets: [{ kind: "board-node", board: "board-nope", id: "a" }] }]),
          ack("node-without-board", [{ input: a, treatment: "later-step", targets: [{ kind: "board-node", id: "a" }] }]),
          ack("board-on-todo", [{ input: a, treatment: "later-step", targets: [{ kind: "todo", id: "t1", board: boardId }] }]),
          ack("dup-node", [{ input: a, treatment: "later-step", targets: [{ kind: "board-node", board: boardId, id: "a" }, { kind: "board-node", board: boardId, id: "a" }] }]),
        );
      }
      return says("done");
    });
    const { runtime, start } = await boot(host);
    try {
      const held = await runtime.boards.admit({ nodes: [node("a")] });
      boardId = held.ref.id;
      const one = await start("go");
      const asked = steerAfterFirst(one, ["leave it for step a"]);
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      expect(["ok-todo", "ok-node"].map((id) => outcomeOf(one.seen, id))).toEqual(["returned:", "returned:"]);
      expect(["no-todo", "no-node", "no-board"].map((id) => outcomeOf(one.seen, id))).toEqual(Array(3).fill("failed:AGENT_INPUT_REF_REJECTED"));
      expect(["node-without-board", "board-on-todo", "dup-node"].map((id) => outcomeOf(one.seen, id))).toEqual(Array(3).fill("failed:TOOL_ARGUMENTS_INVALID"));
      // 账上只有两笔说明，目标原样。
      expect(acknowledged(one.seen).map((event) => (event as { items: unknown }).items)).toEqual([
        [expect.objectContaining({ steerId, targets: [{ kind: "todo", id: "t1" }] })],
        [expect.objectContaining({ steerId, targets: [{ kind: "board-node", board: boardId, id: "a" }] })],
      ]);
      // 待办：换批后编号沿用、状态保留、结果里回了编号。
      const lists = one.seen.flatMap((event) => (event.type === "todo-changed" ? [event.items] : []));
      const last = lists.at(-1)!;
      expect(last.map((item) => [item.id, item.state])).toEqual([["t2", "pending"], ["t1", "done"], [expect.stringMatching(/^todo-/), "pending"]]);
      expect(textOf(one.seen, "todo-2")).toContain("t1: write the test (renamed)");
      expect(projectInputReceipts(one.seen)[0]?.handling?.targets).toEqual([{ kind: "board-node", board: boardId, id: "a" }]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("board-node 目标不认别的会话的问题，pending 目标：问过的问题可以指，别的会话的和不存在的拒绝", async () => {
    const state: { pending?: string; foreign?: string } = {};
    const host = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      if (n === 1) return calls(use("ask", "ask-user", { why: "which route?", about: ids[0] }));
      if (n === 2) {
        const a = ids[0]!;
        return calls(
          ack("ok-pending", [{ input: a, treatment: "needs-clarification", targets: [{ kind: "pending", id: state.pending }] }]),
          ack("no-pending", [{ input: a, treatment: "needs-clarification", targets: [{ kind: "pending", id: "pending-nope" }] }]),
          ack("foreign-pending", [{ input: a, treatment: "needs-clarification", targets: [{ kind: "pending", id: state.foreign }] }]),
          ack("by-note", [{ input: a, treatment: "needs-clarification", note: "I will ask later" }]),
          ack("clarify-nothing", [{ input: a, treatment: "needs-clarification" }]),
        );
      }
      return says("done");
    });
    const { runtime, start } = await boot(host);
    try {
      // 别的会话里的一个问题。
      const other = await runtime.sessions.create();
      const foreign = await runtime.effects.pendings.open({ kind: "text", why: "someone else's", ttlMs: 60_000, origin: { session: other.ref.id } }, await runtime.readClock());
      state.foreign = foreign.ref.id;
      const one = await start("go", (event, run) => {
        void run;
        if (event.type === "awaiting-input") {
          state.pending = event.pendingRef.id;
          void runtime.readClock().then((now) => runtime.effects.pendings.answer(event.pendingRef, { kind: "text", text: "the signup route" }, now));
        }
      });
      const asked = steerAfterFirst(one, ["also the signup route"]);
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      expect(outcomeOf(one.seen, "ok-pending")).toBe("returned:");
      expect(["no-pending", "foreign-pending"].map((id) => outcomeOf(one.seen, id))).toEqual(Array(2).fill("failed:AGENT_INPUT_REF_REJECTED"));
      expect(outcomeOf(one.seen, "by-note")).toBe("returned:");
      expect(outcomeOf(one.seen, "clarify-nothing")).toBe("failed:TOOL_ARGUMENTS_INVALID");
      // 模型能拿到问题编号：结果里带着；答上了的题，键叫 answered（BL-176），pending 目标照样指得到它。
      expect(JSON.parse(textOf(one.seen, "ask"))).toEqual({ kind: "text", value: "the signup route", answered: state.pending });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("问题：about、落定事件与回执投影", () => {
  it("ask-user 带读到的输入的 about：awaiting-input 带 about，回答后账上记 pending-settled（只带引用），投影 questions 为 settled；Pending 上也有 about", async () => {
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? calls(use("ask", "ask-user", { why: "which route?", about: ids[0] })) : says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const one = await start("go", (event) => {
        if (event.type === "awaiting-input") {
          void runtime.readClock().then((now) => runtime.effects.pendings.answer(event.pendingRef, { kind: "text", text: "the signup route" }, now));
        }
      });
      const asked = steerAfterFirst(one, ["also the signup route"]);
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      const stamp = { session: session.ref.id, input: steerId };
      const awaiting = one.seen.find((event) => event.type === "awaiting-input") as { pendingRef: { id: string }; about?: unknown };
      expect(awaiting.about).toEqual(stamp);
      const closed = one.seen.filter((event) => event.type === "pending-settled" || event.type === "pending-expired" || event.type === "pending-cancelled");
      expect(closed).toEqual([{ type: "pending-settled", pendingRef: expect.objectContaining({ id: awaiting.pendingRef.id }), about: stamp }]);
      // 落定事件不带题目也不带回答。
      expect(JSON.stringify(closed)).not.toContain("signup route");
      expect(JSON.stringify(closed)).not.toContain("which route");
      expect(runtime.effects.pendings.get(mintRef("pending", awaiting.pendingRef.id))?.about).toEqual(stamp);
      expect(projectInputReceipts(one.seen)[0]).toMatchObject({ steerId, state: "read", questions: [{ pending: awaiting.pendingRef.id, state: "settled" }] });
      expect(projectInputReceipts(await session.replay(one.run.ref))).toEqual(projectInputReceipts(one.seen));
    } finally {
      await runtime.shutdown();
    }
  });

  it("没读到的 about：整次拒绝，零问题（不开 Pending、没有 awaiting-input）；about 不是字符串也是形状错", async () => {
    const host = scripted(({ n }) =>
      n === 0 ? says("first") : n === 1 ? calls(use("ask-unread", "ask-user", { why: "q", about: "steer-nope" }), use("ask-shape", "ask-user", { why: "q", about: { input: "x" } })) : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, ["something"]);
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      expect(outcomeOf(one.seen, "ask-unread")).toBe("failed:AGENT_INPUT_NOT_READ");
      expect(outcomeOf(one.seen, "ask-shape")).toBe("failed:TOOL_ARGUMENTS_INVALID");
      expect(one.seen.some((event) => event.type === "awaiting-input")).toBe(false);
      expect(await runtime.effects.pendings.readByOrigin({ session: one.run.ref.id, run: one.run.ref.id })).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("问题被取消：账上记 pending-cancelled，模型拿到带编号的 CANCELLED，投影 cancelled；不带 about 的问题不进任何输入的 questions", async () => {
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? calls(use("ask", "ask-user", { why: "q1", about: ids[0] }), use("plain", "ask-user", { why: "q2" })) : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go", (event) => {
        if (event.type === "awaiting-input") void runtime.effects.pendings.cancel(event.pendingRef);
      });
      const asked = steerAfterFirst(one, ["something"]);
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      const cancelled = one.seen.filter((event) => event.type === "pending-cancelled");
      expect(cancelled).toHaveLength(2);
      expect(outcomeOf(one.seen, "ask")).toBe("failed:CANCELLED");
      // 带着题号，模型才能在说明里指向它；写成 Question <id>，不写 pending，免得读成还在等（I17）。
      expect(textOf(one.seen, "ask")).toMatch(/Question \S+ was cancelled before it was answered/);
      const [receipt] = projectInputReceipts(one.seen);
      expect(receipt).toMatchObject({ steerId, questions: [{ state: "cancelled" }] });
      expect(receipt?.questions).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("问题过期：账上记 pending-expired，模型拿到带编号的 PENDING_EXPIRED，投影 expired", async () => {
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? calls(use("ask", "ask-user", { why: "q", about: ids[0] })) : says("done"));
    const { runtime, start } = await boot(host, { inputWaitTtlMs: 40 });
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, ["something"]);
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      expect(one.seen.filter((event) => event.type === "pending-expired")).toHaveLength(1);
      expect(outcomeOf(one.seen, "ask")).toBe("failed:PENDING_EXPIRED");
      expect(textOf(one.seen, "ask")).toMatch(/Question \S+ expired before it was answered/);
      expect(projectInputReceipts(one.seen)[0]?.questions).toEqual([{ pending: expect.any(String), state: "expired" }]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("这一跑在等回答时被停下：问题跟着被取消并如实记 pending-cancelled，之后才是这一跑的终态", async () => {
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? calls(use("ask", "ask-user", { why: "q", about: ids[0] })) : says("done"));
    const { runtime, start } = await boot(host);
    try {
      let stop: (() => void) | undefined;
      const one = await start("go", (event) => {
        if (event.type === "awaiting-input") stop?.();
      });
      stop = () => one.control.stop("stopped");
      const asked = steerAfterFirst(one, ["something"]);
      const ended = await one.ended;
      await Promise.all(asked);
      expect(ended.type).toBe("cancelled");
      const types = one.seen.map((event) => event.type);
      expect(types.indexOf("pending-cancelled")).toBeGreaterThan(types.indexOf("awaiting-input"));
      expect(types.indexOf("pending-cancelled")).toBeLessThan(types.lastIndexOf("cancelled"));
      expect(projectInputReceipts(one.seen)[0]?.questions).toEqual([{ pending: expect.any(String), state: "cancelled" }]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("投影：账说不清的问题记 unresolved", () => {
  const base = (type: string, extra: Record<string, unknown>) => ({ type, ...extra }) as unknown as ModelEvent;
  const prompt = base("prompt", { role: "user", text: "do it", atMs: 1, steerId: "steer-1" });
  const asked = base("awaiting-input", { pendingRef: mintRef("pending", "q1"), kind: "text", why: "q", about: { session: "s", input: "steer-1" } });

  it("这一跑已经有终态而问题没有落定事件：unresolved，不猜成取消；这一跑还没结束：open", () => {
    const failed = base("failed", { error: { code: "RUN_INTERRUPTED", message: "x" } });
    expect(projectInputReceipts([prompt, asked])[0]?.questions).toEqual([{ pending: "q1", state: "open" }]);
    expect(projectInputReceipts([prompt, asked, failed])[0]?.questions).toEqual([{ pending: "q1", state: "unresolved" }]);
  });

  it("落定事件按问题编号对上；问着别的输入的问题、没有 about 的问题都不挂到这一条上", () => {
    const other = base("awaiting-input", { pendingRef: mintRef("pending", "q2"), kind: "text", why: "q", about: { session: "s", input: "steer-2" } });
    const plain = base("awaiting-input", { pendingRef: mintRef("pending", "q3"), kind: "text", why: "q" });
    const settled = base("pending-settled", { pendingRef: mintRef("pending", "q1") });
    const expired = base("pending-expired", { pendingRef: mintRef("pending", "q2") });
    const [receipt] = projectInputReceipts([prompt, asked, other, plain, settled, expired]);
    expect(receipt?.questions).toEqual([{ pending: "q1", state: "settled" }]);
    // 一个问题只落定一次：之后再来的落定事件不改它。
    expect(projectInputReceipts([prompt, asked, settled, base("pending-cancelled", { pendingRef: mintRef("pending", "q1") })])[0]?.questions).toEqual([{ pending: "q1", state: "settled" }]);
    // 没问过问题的输入没有这一栏。
    expect(projectInputReceipts([prompt])[0]?.questions).toBeUndefined();
  });
});

describe("待办：模型给的编号", () => {
  const list = () => {
    let seq = 0;
    return createTodoList({ emit: () => undefined, newId: () => `todo-${String((seq += 1))}` });
  };

  it("同一个编号是同一条：状态保留、文字可改；新编号从 pending 起；没出现的就没有了；铸的编号避开模型给的和旧清单里的", () => {
    const todo = list();
    todo.replace([{ text: "a", id: "todo-2" }, { text: "b", id: "keep" }]);
    todo.setState("keep", "done");
    // 引擎铸号会先撞上 todo-1（空闲）再 todo-2（被模型占了）：必须跳过。
    todo.replace([{ text: "b2", id: "keep" }, { text: "minted-1" }, { text: "minted-2" }, { text: "a", id: "todo-2" }]);
    expect(todo.items.map((item) => [item.id, item.text, item.state])).toEqual([
      ["keep", "b2", "done"],
      ["todo-1", "minted-1", "pending"],
      ["todo-3", "minted-2", "pending"],
      ["todo-2", "a", "pending"],
    ]);
    todo.replace([{ text: "only" }]);
    expect(todo.items).toHaveLength(1);
    expect(todo.items[0]?.id).not.toBe("keep");
  });

  it("编号形状不对或同一批重复：AGENT_CONTROL_INVALID，清单不变", () => {
    const todo = list();
    todo.replace([{ text: "a", id: "a" }]);
    for (const id of ["", "has space", "x".repeat(41), "路径"]) {
      expect(() => todo.replace([{ text: "z", id }])).toThrowError(expect.objectContaining({ code: "AGENT_CONTROL_INVALID" }));
    }
    expect(() => todo.replace([{ text: "p", id: "dup" }, { text: "q", id: "dup" }])).toThrowError(expect.objectContaining({ code: "AGENT_CONTROL_INVALID" }));
    expect(todo.items.map((item) => item.id)).toEqual(["a"]);
  });
});

describe("不在一跑里的执行器（公开的 createSystemToolRunner）没有输入可指", () => {
  it("板工具没有绑定就不可用（TASKBOARD_NOT_BOUND）、板零变化；带 about 的 ask-user 没有输入可指（AGENT_INPUT_NOT_READ）、零问题", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [ALLOW_TOOLS],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const held = await runtime.boards.admit({ nodes: [node("a")] });
      const invoker = runtime.createToolInvoker();
      const runner = runtime.createSystemToolRunner(grant.ref);
      const invoke = async (name: string, args: Record<string, unknown>) => {
        try {
          const observed = await invoker.invoke({ request: { name, args }, run: runner, recheck: () => true, recheckInput: () => true, now: await runtime.readClock() });
          return `ok:${observed.text}`;
        } catch (error) {
          return `thrown:${(error as { code?: string }).code ?? ""}`;
        }
      };
      // 跑外的板工具：P2d 起没有绑定就不协作，连引用都轮不到核——先是 TASKBOARD_NOT_BOUND，板零变化。
      const board = [
        await invoke("board-revise", { board: held.ref.id, version: 1, node: "b", change: "add", title: "b", dependsOn: [], onFailure: "block-for-human", forInputs: ["steer-1"] }),
        await invoke("board-report", { board: held.ref.id, version: 1, node: "a", note: "n", inputs: ["steer-1"] }),
      ];
      expect(board.map((one) => one.replace(/^thrown:/, "failed:"))).toEqual(Array(2).fill("failed:TASKBOARD_NOT_BOUND"));
      expect(runtime.boards.get(held.ref).version).toBe(1);
      // ask-user 不是协作工具，跑外照样能问；带 about 却没有这一跑的输入可指：整次拒绝，零问题。
      expect((await invoke("ask-user", { why: "q", about: "steer-1" })).replace(/^thrown:/, "failed:")).toBe("failed:AGENT_INPUT_NOT_READ");
      expect(runtime.boards.get(held.ref).nodes[0]?.reports[0]?.inputs).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("board-node 目标与绑定的板（绑定由调用方在 at.binding 里给，每次调用现取）", () => {
  const ledger = () => {
    const emitted: ModelEvent[] = [];
    const nodes = new Set(["b1:a", "b2:a"]);
    const one = createInputHandling({
      emit: (event) => emitted.push(event),
      limits: { max: 2, holdFinish: false },
      session: "s-1",
      nodeExists: async (board, node) => nodes.has(`${board}:${node}`),
    });
    one.noteApplied("steer-1");
    one.noteRead(["steer-1"], "call-1");
    return { one, emitted };
  };
  const target = (board: string) => [{ input: "steer-1", treatment: "later-step", targets: [{ kind: "board-node", board, id: "a" }] }];
  // 这一轮两种有条件的目标都提了（列了任务图工具、注入了解析器）：这里核的是绑定与读口。
  const offered = { targets: { appRef: true, boardNode: true, todo: true } };

  it("没绑定：只核存在；绑定了：只能指绑定的那块板，别的板上的节点即使存在也拒绝，零落账", async () => {
    const free = ledger();
    await expect(free.one.acknowledge(target("b2"), offered)).resolves.toContain("Recorded");
    expect(free.emitted).toHaveLength(1);

    const bound = ledger();
    const at = { ...offered, binding: { board: "b1" } };
    await expect(bound.one.acknowledge(target("b2"), at)).rejects.toMatchObject({ code: "AGENT_INPUT_REF_REJECTED" });
    expect(bound.emitted).toEqual([]);
    await expect(bound.one.acknowledge(target("b1"), at)).resolves.toContain("Recorded");
    expect(bound.emitted).toHaveLength(1);
  });

  it("读口抛错按「没有」算，错误文字里没有读口的异常正文；没有注入读口的账一律拒", async () => {
    const throwing = createInputHandling({
      emit: () => undefined, limits: { max: 2, holdFinish: false }, session: "s-1",
      nodeExists: async () => { throw new Error("SECRET-INTERNAL-DETAIL"); },
    });
    throwing.noteApplied("steer-1");
    throwing.noteRead(["steer-1"], "call-1");
    let caught: { code: string; message: string } | undefined;
    try {
      await throwing.acknowledge(target("b1"), offered);
    } catch (error) {
      caught = error as { code: string; message: string };
    }
    expect(caught).toMatchObject({ code: "AGENT_INPUT_REF_REJECTED" });
    expect(caught?.message).not.toContain("SECRET-INTERNAL-DETAIL");
    const bare = createInputHandling({ emit: () => undefined, limits: { max: 2, holdFinish: false } });
    bare.noteApplied("steer-1");
    bare.noteRead(["steer-1"], "call-1");
    await expect(bare.acknowledge(target("b1"), offered)).rejects.toMatchObject({ code: "AGENT_INPUT_REF_REJECTED" });
    await expect(bare.acknowledge([{ input: "steer-1", treatment: "later-step", targets: [{ kind: "todo", id: "t" }] }], offered)).rejects.toMatchObject({ code: "AGENT_INPUT_REF_REJECTED" });
    expect(() => bare.inputRefs(["steer-1"])).toThrowError(expect.objectContaining({ code: "AGENT_INPUT_NOT_READ" }));
  });
});

describe("App 自己开的问题可以带 about，只核形状", () => {
  it("形状对：Pending 上有 about，多余的键丢掉；形状不对：PENDING_KIND_MISMATCH，没有开出问题", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost({ network: { model: true } }), preset: "local-agent", network: { model: true } });
    try {
      const now = await runtime.readClock();
      const opened = await runtime.effects.pendings.open({ kind: "text", why: "q", ttlMs: 60_000, about: { session: "s-1", input: "steer-1", extra: "dropped" } as never }, now);
      expect(runtime.effects.pendings.get(opened.ref)?.about).toEqual({ session: "s-1", input: "steer-1" });
      const before = runtime.effects.pendings.get(opened.ref);
      for (const about of [{ session: "", input: "x" }, { session: "s", input: 3 }, { session: "x".repeat(201), input: "i" }, "steer-1", null]) {
        await expect(runtime.effects.pendings.open({ kind: "text", why: "q", ttlMs: 60_000, about: about as never }, now))
          .rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      }
      expect(runtime.effects.pendings.get(opened.ref)).toEqual(before);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("绑定了任务图节点的一跑（P2c 的真实绑定）", () => {
  it("board-node 目标只能指绑定的那块板：别的板上的节点即使存在也拒绝、零落账；绑定的板上的照常；没绑定的一跑不受限", async () => {
    const state: { mine?: string; other?: string } = {};
    const host = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(
          ack("on-mine", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "board-node", board: state.mine, id: "root" }] }]),
          ack("on-other", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "board-node", board: state.other, id: "elsewhere" }] }]),
        )
        : says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const mine = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ ...node("root"), assignee: session.ref }] });
      const other = await runtime.boards.admit({ nodes: [node("elsewhere")] });
      state.mine = mine.ref.id;
      state.other = other.ref.id;
      const one = await start("go", undefined, { board: mine.ref.id, node: "root" });
      const asked = steerAfterFirst(one, ["leave it for the root step"]);
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      expect(outcomeOf(one.seen, "on-mine")).toBe("returned:");
      expect(outcomeOf(one.seen, "on-other")).toBe("failed:AGENT_INPUT_REF_REJECTED");
      expect(acknowledged(one.seen)).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });
});
