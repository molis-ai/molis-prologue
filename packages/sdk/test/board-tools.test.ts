import { describe, expect, it, vi } from "vitest";
import {
  createRuntime,
  type ExactRef,
  type ModelEvent,
  type PolicyRule,
  type Runtime,
  type Session,
} from "../src/index.js";
/*
 * 引用是 SDK 铸的，App 拿不到铸的那把手——**这里是测试在核对图上落定
 * 的真相**，走的不是消费者那条路。模型那条路自己会把 id 换回引用。
 */
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";
import { boardOf } from "./support/boards.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 模型这一轮点一个工具。 */
function call(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

/** 模型这一轮说句话就收工。 */
function say(text: string): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

/** 「工具这一类放行」。**没有它就是一条规则都没有**，于是撞默认拒绝。 */
const ALLOW_TOOLS = { source: "user", effect: "allow", match: { what: "tool" } } as const;
/** 「这两样写板工具不许」。 */
const DENY_BOARD_REPORT = { source: "user", effect: "deny", match: { what: "tool", name: "board-report" } } as const;
const DENY_BOARD_PLAN = { source: "user", effect: "deny", match: { what: "tool", name: "board-plan" } } as const;

type Binding = { readonly session: Session; readonly collaboration: { readonly board: string; readonly node?: string } };

interface Bench {
  readonly runtime: Runtime;
  /**
   * 排下一条 Run 要走的那几轮。
   *
   * **数组是可变的、按引用拿的**：板的 id 是存储铸的，开跑之前谁也
   * 说不出来——所以脚本得在拿到 id 之后才排得出来。
   */
  readonly stage: (turns: readonly { readonly frames: readonly string[] }[]) => void;
  /** 起一条 Run，等它收场，回工具结果那几行。`binding` 不给就绑一块新板的根步骤。 */
  readonly run: (characterRef?: ExactRef<"character">, binding?: Binding) => Promise<readonly string[]>;
  /** Bind the next run to `board` in a session of its own, holding `node` when given. */
  readonly on: (board: string, node?: string) => Promise<Binding>;
  readonly characters: Readonly<Record<string, ExactRef<"character">>>;
}

/**
 * 一台 Runtime、两个角色、一条能反复起 Run 的跑道。
 *
 * @param rules 这台 Runtime 的规则。默认放行工具那一类；给空数组就是
 * **一条规则都没有**，于是每一次调用都撞默认拒绝。
 */
async function bench(rules: readonly PolicyRule[] = [ALLOW_TOOLS], maxReportChars?: number): Promise<Bench> {
  const turns: { readonly frames: readonly string[] }[] = [];
  const host = createMemoryHost({
    network: { model: true },
    // 同一台 Host 的轮次跨 Run 顺着往下走，所以后排的那几轮归后起的 Run。
    script: { turns },
  });
  const runtime = await createRuntime({
    ...(maxReportChars && { config: { orchestration: { board: { maxReportChars } } } }),
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules,
  });
  const named = (id: string, name: string): ExactRef<"character"> => {
    const made = runtime.characters.create({ id, name, role: `${name} does one thing` });
    return made.ref;
  };
  const characters = { planner: named("planner", "Planner"), worker: named("worker", "Worker") };
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  let seq = 0;
  return {
    runtime,
    characters,
    async on(board, node) {
      return { session: await runtime.sessions.create(), collaboration: node === undefined ? { board } : { board, node } };
    },
    stage(next) {
      turns.push(...next);
    },
    async run(characterRef, binding) {
      seq += 1;
      const { run } = await runtime.startAgentRun({
        ...(binding ?? (await bound(runtime))),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "work the board" }],
        },
        agent: {
          idempotencyKey: `board-${String(seq)}-${Math.random()}`,
          mode: "build",
          ...(characterRef === undefined ? {} : { characterRef }),
        },
      });
      const results: string[] = [];
      await new Promise<void>((resolve) => {
        run.subscribe((event: ModelEvent) => {
          if (event.type === "tool-result") {
            results.push(event.text);
          }
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve();
          }
        });
      });
      return results;
    },
  };
}

/** 两个节点：`read` 谁都没派，`fix` 派给 worker 并等着 `read`。 */
function twoSteps(assignee: string): readonly Record<string, unknown>[] {
  return [
    { id: "read", title: "read the auth code", onFailure: "fail-dependents" },
    {
      id: "fix",
      title: "fix what read finds",
      dependsOn: ["read"],
      onFailure: "block-for-human",
      assignee,
    },
  ];
}

/**
 * 模型那一组加上去之后那张板的版本：App 开的空板是第 1 版，那一组是第 2 版。
 *
 * 计划落在 App 开的板上、不落在 Run 绑的那张上：绑的那张还记着这一跑自己的尝试，版本跟着跑的节奏走。
 */
const PLANNED = 2;

/** The attempt a run held is settled after the run ends, off its terminal event: wait for that write before counting versions. */
async function settled(runtime: Runtime, board: string): Promise<void> {
  await vi.waitFor(() => {
    const live = runtime.boards.get(mintRef("task-board", board)).nodes
      .flatMap((node) => node.attempts).filter((one) => one.state === "running" || one.state === "dispatching");
    expect(live).toEqual([]);
  });
}

/** App 开一张空板，回它的 id。 */
async function blank(runtime: Runtime): Promise<string> {
  return (await runtime.boards.open({ key: `work-${String(Math.random())}` })).ref.id;
}

/** 从 `board-plan` 那句回答里认板的 id。**模型接下来用的就是这个。** */
function boardIdIn(text: string): string {
  const found = /board (\S+) at version/.exec(text);
  if (found?.[1] === undefined) {
    throw new Error(`no board id in: ${text}`);
  }
  return found[1];
}

describe("模型手上那块任务图", () => {
  it("原阻塞步骤可回报 ready 后继续，但不能重置其他状态或绕过依赖", async () => {
    const b = await bench();
    const board = await boardOf(b.runtime.boards, { nodes: [
      { id: "first", title: "first", dependsOn: [], onFailure: "block-for-human" },
      { id: "second", title: "second", dependsOn: ["first"], onFailure: "block-for-human" },
    ] });
    const report = (id: string, node: string, version: number, state: string) => call(id, "board-report", { board: board.ref.id, node, version, state, note: state });
    // The board is at version 2; holding `first` claims it (3) and starts it running (4).
    b.stage([report("a", "first", 4, "ready"), report("b", "first", 4, "blocked"),
      report("c", "first", 4, "ready"), report("d", "first", 5, "ready"), report("e", "first", 6, "running"), say("resumed")]);
    const holding = await b.on(board.ref.id, "first");
    const results = await b.run(undefined, holding);
    await settled(b.runtime, board.ref.id);
    expect(results[0]).toContain("TASKBOARD_CONFLICT");
    expect(results[2]).toContain("TASKBOARD_CONFLICT");
    expect(results[3]).toContain("first is ready");
    expect(results[4]).toContain("first is running");
    let held = b.runtime.boards.get(board.ref);
    // The five reports above wrote 5, 6, 7; the attempt settled when the run ended (8).
    expect(held.version).toBe(8);
    expect(held.nodes[0]?.reports.map((one) => one.note)).toEqual(["", "blocked", "ready", "running"]);
    expect(held.nodes[1]?.state).toBe("not-started");
    // The same session holds `first` again in its next run: a new attempt (9), bound (10).
    b.stage([report("f", "second", 10, "running"), report("g", "first", 10, "succeeded"), report("h", "first", 11, "ready"), say("done")]);
    const ended = await b.run(undefined, holding);
    expect(ended[0]).toContain("TASKBOARD_NOT_ASSIGNED");
    expect(ended[2]).toContain("TASKBOARD_CONFLICT");
    held = b.runtime.boards.get(board.ref);
    expect(held.nodes[0]?.state).toBe("succeeded");
    expect(held.nodes[1]?.state).toBe("ready");
    expect(held.version).toBe(11);
    await b.runtime.shutdown();
  });

  it("**两条 Run 读写的是同一张板**：一条拆的图，另一条在上面报进展", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const planned = await it_.run(it_.characters.planner);
    const board = boardIdIn(planned.join("\n"));

    /*
     * 第二条 Run 换了角色、换了会话，手上只有那个 id。
     *
     * **这一条是「共享工作区」的全部意思**：板归执行层而不是某一次
     * Run，所以另一个角色读得到别人拆的图，也报得上自己干到哪。板要
     * 是跟着 Run 走的，这里第一句 `board-read` 就该找不到它。
     */
    // Bound to that board and holding nothing yet: it takes up `read` (claimed, then started), then reports on it.
    it_.stage([
      call("c2", "board-read", { board }),
      call("c3", "board-open", { node: "read" }),
      call("c4", "board-report", {
        board,
        version: PLANNED + 2,
        node: "read",
        note: "found two callers of the old helper",
      }),
      say("reported"),
    ]);
    const worked = await it_.run(it_.characters.worker, await it_.on(board));
    expect(worked[0]).toContain("read [ready]");
    // 负责人在图上看得见，而且看得见的是**另一条 Run 派的**那一个。
    expect(worked[0]).toContain("owner worker");
    expect(worked[0]).toContain("waits on read");
    expect(worked[1]).toContain("you hold read");
    expect(worked[2]).toContain("read is running");

    // 落定的真相在图上，不在那句回答里。
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.state).toBe("running");
    expect(read?.reports.at(-1)?.note).toBe("found two callers of the old helper");
    // **谁报的由引擎填**，不是模型说了算——它连这个字段都点不到。
    expect(read?.reports.at(-1)?.by?.id).toBe("worker");
    await it_.runtime.shutdown();
  });

  it("**指名哪张板就加在哪张上**，不长第二张", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }), say("planned")]);
    const first = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    /*
     * 第二条 Run 绑的是它自己那张板；指名 `board` 就加在原来那张上——
     * 两个角色于是照着同一份计划往下拆，而不是各拿半份。
     */
    it_.stage([
      call("c2", "board-plan", {
        board: first,
        version: PLANNED,
        nodes: [{ id: "test", title: "run the tests", dependsOn: ["fix"], onFailure: "block-for-human" }],
      }),
      say("again"),
    ]);
    const again = (await it_.run(it_.characters.planner)).join("\n");
    expect(boardIdIn(again)).toBe(first);
    const held = it_.runtime.boards.get(mintRef("task-board", first));
    expect(held.nodes.map((node) => node.id)).toEqual(["read", "fix", "test"]);
    expect(held.version).toBe(PLANNED + 1);
    await it_.runtime.shutdown();
  });

  it("**不指名就加在这一跑绑的那张板上**，挂在它手上那一步底下", async () => {
    const it_ = await bench();
    it_.stage([call("c1", "board-plan", { nodes: twoSteps("worker") }), say("planned")]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    // 跑道给这一跑绑的那张板上只有它的根步骤；模型那一组加在它旁边，一张新板都没长。
    expect(held.nodes.map((node) => node.id)).toEqual(["root", "read", "fix"]);
    await it_.runtime.shutdown();
  });

  it("**同一组再加一遍：重名整组拒绝**，原来那张一个字节不动", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }), say("planned")]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    const before = it_.runtime.boards.get(mintRef("task-board", board));
    it_.stage([
      call("c2", "board-plan", {
        board,
        nodes: [{ id: "other", title: "something else", onFailure: "fail-dependents" }, ...twoSteps("worker")],
      }),
      say("tried"),
    ]);
    const refused = (await it_.run(it_.characters.planner)).join("\n");
    expect(refused).toContain("TASKBOARD_PROPOSAL_INVALID");
    expect(refused).toContain('already has a step called "read"');
    /*
     * **整组要么都加上、要么一个都不加**：前面那个不重名的 `other` 也没落下。
     */
    const after = it_.runtime.boards.get(mintRef("task-board", board));
    expect(after.version).toBe(before.version);
    expect(after.nodes.map((node) => node.id)).toEqual(["read", "fix"]);
    await it_.runtime.shutdown();
  });

  it("**报别人名下的活是明确失败**，板上不留那句话", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    /*
     * planner 去报 worker 名下那个节点。
     *
     * 不拦的话，「这活归谁」就只是一句备注：任何一跑都能在别人的节点
     * 上写进展，而别的角色读到的是一份看不出谁干的图。
     */
    it_.stage([
      call("c2", "board-report", { board, version: PLANNED, node: "fix", note: "I did it" }),
      say("tried"),
    ]);
    const denied = (await it_.run(it_.characters.planner)).join("\n");
    expect(denied).toContain("TASKBOARD_NOT_ASSIGNED");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "fix")?.reports).toHaveLength(0);
    expect(held.version).toBe(PLANNED);
    await it_.runtime.shutdown();
  });

  it("**没绑档案的那一跑报不了写着名字的节点**，没派人的还报得了", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    // 这一条不点角色：默认执行者**不是一份隐形档案**，它谁都不是。`fix` 写着 worker，它接不了；没派人的 `read` 接得了。
    it_.stage([
      call("c2", "board-open", { node: "fix" }),
      call("c3", "board-open", { node: "read" }),
      call("c4", "board-report", { board, version: PLANNED + 2, node: "read", note: "nobody owns this one" }),
      say("done"),
    ]);
    const results = await it_.run(undefined, await it_.on(board));
    expect(results[0]).toMatch(/TASKBOARD_(NOT_ASSIGNED|CONFLICT)/);
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "fix")?.reports).toHaveLength(0);
    const read = held.nodes.find((node) => node.id === "read");
    // 没有人报的那一条，**留的是「没有人」**，不是编一个名字。
    expect(read?.reports.at(-1)).toMatchObject({ note: "nobody owns this one" });
    expect(read?.reports.at(-1)?.by).toBeUndefined();
    await it_.runtime.shutdown();
  });

  it("**只有还没开工的改得动**：开工之后依赖和负责人都定住了", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    it_.stage([
      // worker 把 `read` 接过来开起来（它没派人，谁都接得了）：认领一版、开工一版。
      call("c2", "board-open", { node: "read" }),
      // 已经在跑的节点换负责人：等于说这活是另一个人干的，而那个人
      // 已经在外面留下副作用了。
      call("c3", "board-revise", {
        board,
        version: PLANNED + 2,
        node: "read",
        change: "assignee",
        assignee: "planner",
      }),
      // 换依赖同理：它的依赖是它开工那一刻满足的。
      call("c4", "board-revise", { board, version: PLANNED + 2, node: "read", change: "depends-on", dependsOn: [] }),
      say("tried"),
    ]);
    const binding = await it_.on(board);
    const results = await it_.run(it_.characters.worker, binding);
    await settled(it_.runtime, board);
    expect(results[0]).toContain("you hold read");
    expect(results[1]).toContain("TASKBOARD_CONFLICT");
    expect(results[2]).toContain("TASKBOARD_CONFLICT");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.assignee?.id).toBe(binding.session.ref.id);
    expect(read?.dependsOn).toEqual([]);
    // 两次被拒之后版本停在接过来那一次（跑完收掉尝试再一版）。**拒绝不动图。**
    expect(held.version).toBe(PLANNED + 3);
    await it_.runtime.shutdown();
  });

  it("**还没派人的节点派得动**，图上就多一个负责人", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    it_.stage([
      call("c2", "board-revise", {
        board,
        version: PLANNED,
        node: "read",
        change: "assignee",
        assignee: "worker",
      }),
      // 派给一个没登记的角色：**当场失败**，不是等派活那一刻才发现没人接。
      call("c3", "board-revise", {
        board,
        version: PLANNED + 1,
        node: "read",
        change: "assignee",
        assignee: "ghost",
      }),
      say("assigned"),
    ]);
    const results = await it_.run(it_.characters.planner);
    expect(results[1]).toContain("CHARACTER_NOT_FOUND");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "read")?.assignee?.id).toBe("worker");
    expect(held.version).toBe(PLANNED + 1);
    await it_.runtime.shutdown();
  });

  it("**一条规则都没有时写板照常做**：板工具归只读那一档，不造 Effect、不弹审批", async () => {
    const it_ = await bench([]);
    /*
     * 板由 App 这边先摆好——这一条要问的是「模型那条路过不过门」，
     * 而不是「有没有一张板」。
     */
    const held = await boardOf(it_.runtime.boards, {
      nodes: [{ id: "read", title: "read the auth code", dependsOn: [], onFailure: "fail-dependents" }],
    });
    it_.stage([
      call("c1", "board-report", {
        board: held.ref.id,
        version: held.version + 2,
        node: "read",
        note: "sneaking a note in",
      }),
      say("tried"),
    ]);
    const done = (await it_.run(undefined, await it_.on(held.ref.id, "read"))).join("\n");
    await settled(it_.runtime, held.ref.id);
    /*
     * 板工具只改这台 Runtime 自己的协作状态，不碰盘外、不出网（`T-02`）。谁能改板归 App 的权限层：
     * 要拦就写显式拒绝（下一条）。
     */
    expect(done).not.toContain("EFFECT_NOT_AUTHORIZED");
    const after = it_.runtime.boards.get(held.ref);
    expect(after.nodes[0]?.reports.at(-1)?.note).toBe("sneaking a note in");
    // Claimed and started (2), the note (1), the attempt settled when the run ended (1).
    expect(after.version).toBe(held.version + 4);
    await it_.runtime.shutdown();
  });

  it("**显式拒绝写板工具拦得住写板，拦不住读板**", async () => {
    /*
     * 板工具归只读那一档，但显式拒绝照样拦得住它们：App 写一条「这两样不许」，模型那条路就零写入。
     */
    const it_ = await bench([ALLOW_TOOLS, DENY_BOARD_REPORT, DENY_BOARD_PLAN]);
    const held = await boardOf(it_.runtime.boards, {
      nodes: [{ id: "read", title: "read the auth code", dependsOn: [], onFailure: "fail-dependents" }],
    });
    it_.stage([
      call("c1", "board-read", { board: held.ref.id }),
      call("c2", "board-report", { board: held.ref.id, version: held.version, node: "read", note: "writing" }),
      call("c3", "board-plan", {
        nodes: [{ id: "other", title: "another plan", onFailure: "fail-dependents" }],
      }),
      say("tried"),
    ]);
    const results = await it_.run();
    expect(results[0]).toContain("read [ready]");
    expect(results[1]).toContain("EFFECT_NOT_AUTHORIZED");
    expect(results[2]).toContain("EFFECT_NOT_AUTHORIZED");
    // 那张新板一个节点都没写：连引用都没回来。
    expect(results[2]).not.toContain("at version");
    expect(it_.runtime.boards.get(held.ref).nodes[0]?.reports).toHaveLength(0);
    await it_.runtime.shutdown();
  });

  it("**报进展和改状态是同一次**：状态挪不动就连那句话一起不留", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    await it_.runtime.boards.add({ ref: mintRef("task-board", board), expectedVersion: PLANNED,
      nodes: [{ id: "part", title: "part of read", dependsOn: [], onFailure: "fail-dependents", parent: "read" }] });
    it_.stage([
      /*
       * `read` 底下还有一步没做完，所以它报不成成功。
       *
       * 分两次写的话，这一句会留下一条谁也解释不了的进展：版本没加、
       * 盘上没有，只有这个进程里多出来一条。
       */
      call("c2", "board-report", {
        board,
        version: PLANNED + 3,
        node: "read",
        note: "finishing early",
        state: "succeeded",
      }),
      say("tried"),
    ]);
    const denied = (await it_.run(it_.characters.worker, await it_.on(board, "read"))).join("\n");
    await settled(it_.runtime, board);
    expect(denied).toContain("still has unfinished steps under it");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "read")?.reports.map((one) => one.note)).not.toContain("finishing early");
    // Claimed and started (2), the attempt settled when the run ended (1): the refused report wrote nothing.
    expect(held.version).toBe(PLANNED + 4);
    await it_.runtime.shutdown();
  });

  it("**一条进展超长截断、以 … 收尾**，进展和顺带的状态照样落下", async () => {
    const it_ = await bench(undefined, 4000);
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    it_.stage([
      call("c2", "board-report", { board, version: PLANNED + 2, node: "read", note: "x".repeat(4000 + 1), state: "blocked" }),
      say("tried"),
    ]);
    const said = (await it_.run(it_.characters.worker, await it_.on(board, "read"))).join("\n");
    expect(said).not.toContain("TASKBOARD_PROPOSAL_INVALID");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.state).toBe("blocked");
    expect(read?.reports.at(-1)?.note).toHaveLength(4000);
    expect(read?.reports.at(-1)?.note.endsWith("…")).toBe(true);
    await it_.runtime.shutdown();
  });

  it("uses block-for-human only for omitted policy on planning and adding a revision", async () => {
    const b = await bench();
    try {
      const board = await blank(b.runtime);
      b.stage([
        call("c1", "board-plan", { board, nodes: [
          { id: "read", title: "read it" },
          { id: "fix", title: "fix", dependsOn: ["read"], onFailure: "cancel-dependents" },
        ] }),
        call("c2", "board-revise", { board, version: PLANNED, change: "add", node: "test", title: "test", dependsOn: ["fix"] }),
        say("planned"),
      ]);
      await b.run(b.characters.planner);
      const held = b.runtime.boards.get(mintRef("task-board", board));
      expect(held.version).toBe(PLANNED + 1);
      expect(held.nodes.map(n => [n.id, n.onFailure])).toEqual([
        ["read", "block-for-human"], ["fix", "cancel-dependents"], ["test", "block-for-human"],
      ]);
    } finally { await b.runtime.shutdown(); }
  });

  it("rejects an invalid policy for the whole group and still requires board-open to be explicit", async () => {
    const b = await bench();
    try {
      const board = await blank(b.runtime);
      b.stage([
        call("c1", "board-plan", { board, nodes: [
          { id: "read", title: "read it" }, { id: "fix", title: "fix", onFailure: "go-on" },
        ] }),
        call("c2", "board-revise", { board, version: 1, change: "add", node: "test", title: "test", onFailure: null }),
        call("c3", "board-open", { id: "extra", title: "not a plan" }),
        say("done"),
      ]);
      const results = await b.run(b.characters.planner);
      expect(results).toHaveLength(3);
      for (const output of results) expect(output).toContain("onFailure");
      expect(b.runtime.boards.get(mintRef("task-board", board))).toMatchObject({ nodes: [], version: 1 });
    } finally { await b.runtime.shutdown(); }
  });

  it("**放下自己那一步底下失败的步骤**（abandon）：那一步报得成成功；别处的、别的板上的被拒，板不动", async () => {
    const it_ = await bench();
    const binding = await bound(it_.runtime);
    const ref = mintRef("task-board", binding.collaboration.board);
    const elsewhere = await blank(it_.runtime);
    await it_.runtime.boards.add({
      ref,
      expectedVersion: it_.runtime.boards.get(ref).version,
      nodes: [
        { id: "c", title: "c", dependsOn: [], onFailure: "block-for-human", parent: "root" },
        { id: "y", title: "y", dependsOn: [], onFailure: "block-for-human" },
      ],
    });
    for (const id of ["c", "y"]) {
      await it_.runtime.boards.transition({ ref, nodeId: id, to: "running" });
      await it_.runtime.boards.transition({ ref, nodeId: id, to: "failed" });
    }
    const version = it_.runtime.boards.get(ref).version;
    const board = binding.collaboration.board;
    it_.stage([
      call("c1", "board-revise", { board, version, node: "y", change: "abandon", note: "not mine" }),
      call("c2", "board-revise", { board: elsewhere, version: 1, node: "c", change: "abandon", note: "wrong board" }),
      call("c3", "board-revise", { board, version, node: "c", change: "abandon", note: "not needed" }),
      call("c4", "board-report", { board, version: version + 3, node: "root", note: "done", state: "succeeded" }),
      call("c5", "board-read", { board, node: "c" }),
      call("c6", "board-read", { board }),
      say("done"),
    ]);
    const results = await it_.run(it_.characters.planner, binding);
    expect(results[0]).toContain("TASKBOARD_NOT_ASSIGNED");
    expect(results[1]).toContain("TASKBOARD_NOT_ASSIGNED");
    expect(results[2]).toContain("at version");
    // What the model reads back: the step is still failed, marked put down, with who and why.
    expect(results[4]).toContain("c [failed, put down]");
    expect(results[4]).toMatch(/put down by you \(this session\) at \S+: not needed/);
    expect(results[5]).toContain("c [failed, put down] — c — unowned — under root");
    const held = it_.runtime.boards.get(ref);
    expect(held.nodes.find((node) => node.id === "y")?.abandoned).toBeUndefined();
    expect(held.nodes.find((node) => node.id === "c")).toMatchObject({ state: "failed", abandoned: {} });
    expect(held.nodes.find((node) => node.id === "c")?.reports.at(-1)?.note).toBe("not needed");
    expect(held.nodes.find((node) => node.id === "root")?.state).toBe("succeeded");
    await it_.runtime.shutdown();
  });
});

describe("绑在板上、持一步（任务板重构 T3）", () => {
  const STEP = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

  it("只绑板、没持步骤：开跑不开尝试；报进展、放下、等待报 TASKBOARD_NOT_BOUND；board-plan 加在板的顶层", async () => {
    const it_ = await bench();
    const board = await boardOf(it_.runtime.boards, { nodes: [{ id: "a", title: "a", ...STEP }] });
    const id = board.ref.id;
    it_.stage([
      call("c1", "board-report", { board: id, version: board.version, node: "a", note: "x" }),
      call("c2", "board-revise", { board: id, version: board.version, node: "a", change: "abandon", note: "x" }),
      call("c3", "board-wait", { on: [{ kind: "node", board: id, node: "a" }], reason: "x" }),
      call("c4", "board-plan", { nodes: [{ id: "c", title: "c", onFailure: "block-for-human" }] }),
      say("done"),
    ]);
    const results = await it_.run(undefined, await it_.on(id));
    expect(results[0]).toContain("TASKBOARD_NOT_BOUND");
    expect(results[0]).toContain("holds none");
    expect(results[1]).toContain("TASKBOARD_NOT_BOUND");
    expect(results[2]).toContain("TASKBOARD_NOT_BOUND");
    expect(results[3]).toContain(`board ${id} at version`);
    const held = it_.runtime.boards.get(board.ref);
    expect(held.nodes.flatMap((node) => node.attempts)).toEqual([]);
    expect(held.nodes.find((node) => node.id === "a")?.reports).toEqual([]);
    expect(held.nodes.find((node) => node.id === "c")?.parent).toBeUndefined();
    await it_.runtime.shutdown();
  });

  it("board-open 开一步新的并持住；报完再接板上一步现成的：前一次尝试收掉，两次尝试都是这一跑", async () => {
    const it_ = await bench();
    const board = await boardOf(it_.runtime.boards, { nodes: [{ id: "next", title: "next", ...STEP }] });
    const id = board.ref.id;
    const v = board.version;
    it_.stage([
      call("c1", "board-open", { id: "mine", title: "mine", onFailure: "block-for-human" }),
      // Added with its attempt opened in one write (v+1, T4), bound with the step running (v+2).
      call("c2", "board-report", { board: id, version: v + 2, node: "mine", note: "done", state: "succeeded" }),
      // The finished step's attempt settles (v+4); `next` is claimed with its attempt (v+5) and starts (v+6).
      call("c3", "board-open", { node: "next" }),
      call("c4", "board-report", { board: id, version: v + 6, node: "next", note: "on it" }),
      say("done"),
    ]);
    const binding = await it_.on(id);
    const results = await it_.run(undefined, binding);
    expect(results[0]).toContain("you hold mine");
    expect(results[1]).toContain("mine is succeeded");
    expect(results[2]).toContain("you hold next");
    expect(results[3]).toContain("next is running");
    await settled(it_.runtime, id);
    const held = it_.runtime.boards.get(board.ref);
    const mine = held.nodes.find((node) => node.id === "mine")!;
    const next = held.nodes.find((node) => node.id === "next")!;
    expect(mine.assignee?.id).toBe(binding.session.ref.id);
    expect(next.assignee?.id).toBe(binding.session.ref.id);
    expect(mine.attempts.map((one) => one.state)).toEqual(["settled"]);
    expect(next.attempts.map((one) => one.state)).toEqual(["settled"]);
    const run = mine.attempts[0]!.run!;
    expect(next.attempts[0]?.run?.id).toBe(run.id);
    // The run's attempt index answers with the step it held last.
    expect(it_.runtime.boards.attemptOf(run)?.node).toBe("next");
    await it_.runtime.shutdown();
  });

  it("board-open 的每一种拒绝都不写板：手上那一步没做完、两种参数一起给、依赖没成、编号重了、别人的、没就绪、版本旧", async () => {
    const it_ = await bench();
    const board = await boardOf(it_.runtime.boards, { nodes: [
      { id: "a", title: "a", ...STEP },
      { id: "b", title: "b", dependsOn: ["a"], onFailure: "block-for-human" },
      { id: "theirs", title: "theirs", ...STEP, assignee: mintRef("session", "someone-else") },
      { id: "pending", title: "pending", ...STEP },
      { id: "later", title: "later", dependsOn: ["pending"], onFailure: "block-for-human" },
    ] });
    const id = board.ref.id;
    const v = board.version;
    const make = { title: "n", onFailure: "block-for-human" };
    it_.stage([
      call("c1", "board-open", { node: "a" }),
      call("c2", "board-open", { node: "b" }),
      call("c3", "board-report", { board: id, version: v + 2, node: "a", note: "done", state: "succeeded" }),
      call("c4", "board-open", { node: "b", title: "both" }),
      call("c5", "board-open", { id: "n1", ...make, dependsOn: ["pending"] }),
      call("c6", "board-open", { id: "a", ...make }),
      call("c7", "board-open", { node: "theirs" }),
      call("c8", "board-open", { node: "later" }),
      call("c9", "board-open", { id: "n2", ...make, parent: "b", version: v }),
      call("c10", "board-open", { node: "b" }),
      say("done"),
    ]);
    const results = await it_.run(undefined, await it_.on(id));
    expect(results[0]).toContain("you hold a");
    expect(results[1]).toMatch(/TASKBOARD_CONFLICT: You still hold "a"/);
    expect(results[3]).toContain("TOOL_ARGUMENTS_INVALID");
    expect(results[4]).toMatch(/TASKBOARD_CONFLICT: "n1" still depends on pending; it cannot start/);
    expect(results[5]).toMatch(/TASKBOARD_/);
    expect(results[6]).toContain("TASKBOARD_NOT_ASSIGNED");
    expect(results[7]).toContain("TASKBOARD_CONFLICT");
    expect(results[8]).toMatch(/TASKBOARD_CONFLICT: Step "b" changed after version/);
    expect(results[9]).toContain("you hold b");
    await settled(it_.runtime, id);
    const held = it_.runtime.boards.get(board.ref);
    expect(held.nodes.map((node) => node.id)).toEqual(["a", "b", "theirs", "pending", "later"]);
    expect(held.nodes.find((node) => node.id === "theirs")?.attempts).toEqual([]);
    expect(held.nodes.find((node) => node.id === "later")?.attempts).toEqual([]);
    // Held `a` (2), its report (1), its attempt settled at the next take-up (1), held `b` (2), b's attempt settled at the end (1).
    expect(held.version).toBe(v + 7);
    await it_.runtime.shutdown();
  });
});
