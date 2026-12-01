import { describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_BOARD_LIMITS,
  type ExactRef,
  type ModelEvent,
  type PolicyRule,
  type Runtime,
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

interface Bench {
  readonly runtime: Runtime;
  /**
   * 排下一条 Run 要走的那几轮。
   *
   * **数组是可变的、按引用拿的**：板的 id 是存储铸的，开跑之前谁也
   * 说不出来——所以脚本得在拿到 id 之后才排得出来。
   */
  readonly stage: (turns: readonly { readonly frames: readonly string[] }[]) => void;
  /** 起一条 Run，等它收场，回工具结果那几行。 */
  readonly run: (characterRef?: ExactRef<"character">) => Promise<readonly string[]>;
  readonly characters: Readonly<Record<string, ExactRef<"character">>>;
}

/**
 * 一台 Runtime、两个角色、一条能反复起 Run 的跑道。
 *
 * @param rules 这台 Runtime 的规则。默认放行工具那一类；给空数组就是
 * **一条规则都没有**，于是每一次调用都撞默认拒绝。
 */
async function bench(rules: readonly PolicyRule[] = [ALLOW_TOOLS]): Promise<Bench> {
  const turns: { readonly frames: readonly string[] }[] = [];
  const host = createMemoryHost({
    network: { model: true },
    // 同一台 Host 的轮次跨 Run 顺着往下走，所以后排的那几轮归后起的 Run。
    script: { turns },
  });
  const runtime = await createRuntime({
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
    stage(next) {
      turns.push(...next);
    },
    async run(characterRef) {
      seq += 1;
      const { run } = await runtime.startAgentRun({
        ...(await bound(runtime)),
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
    // 开板是第 1 版，加上这两步是第 2 版。
    b.stage([report("a", "second", 2, "ready"), report("b", "first", 2, "running"), report("c", "first", 3, "blocked"),
      report("d", "first", 3, "ready"), report("e", "first", 4, "ready"), report("f", "first", 5, "running"), say("resumed")]);
    const results = await b.run();
    expect(results[0]).toContain("TASKBOARD_CONFLICT");
    expect(results[3]).toContain("TASKBOARD_CONFLICT");
    expect(results[4]).toContain("first is ready");
    expect(results[5]).toContain("first is running");
    let held = b.runtime.boards.get(board.ref);
    expect(held.version).toBe(6);
    expect(held.nodes[0]?.reports).toHaveLength(4);
    expect(held.nodes[1]?.state).toBe("not-started");
    b.stage([report("g", "second", 6, "running"), report("h", "first", 6, "succeeded"), report("i", "first", 7, "ready"), say("done")]);
    const ended = await b.run();
    expect(ended[0]).toContain("TASKBOARD_CONFLICT");
    expect(ended[2]).toContain("TASKBOARD_CONFLICT");
    held = b.runtime.boards.get(board.ref);
    expect(held.nodes[0]?.state).toBe("succeeded");
    expect(held.nodes[1]?.state).toBe("ready");
    expect(held.version).toBe(7);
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
    it_.stage([
      call("c2", "board-read", { board }),
      call("c3", "board-report", {
        board,
        version: PLANNED,
        node: "read",
        note: "found two callers of the old helper",
        state: "running",
      }),
      say("reported"),
    ]);
    const worked = await it_.run(it_.characters.worker);
    expect(worked[0]).toContain("read [ready]");
    // 负责人在图上看得见，而且看得见的是**另一条 Run 派的**那一个。
    expect(worked[0]).toContain("owner worker");
    expect(worked[0]).toContain("waits on read");
    expect(worked[1]).toContain("read is running");

    // 落定的真相在图上，不在那句回答里。
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.state).toBe("running");
    expect(read?.reports).toHaveLength(1);
    expect(read?.reports[0]?.note).toBe("found two callers of the old helper");
    // **谁报的由引擎填**，不是模型说了算——它连这个字段都点不到。
    expect(read?.reports[0]?.by?.id).toBe("worker");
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
    // 这一条不点角色：默认执行者**不是一份隐形档案**，它谁都不是。
    it_.stage([
      call("c2", "board-report", { board, version: PLANNED, node: "fix", note: "anonymous" }),
      call("c3", "board-report", { board, version: PLANNED, node: "read", note: "nobody owns this one" }),
      say("done"),
    ]);
    const results = (await it_.run()).join("\n");
    expect(results).toContain("TASKBOARD_NOT_ASSIGNED");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "fix")?.reports).toHaveLength(0);
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.reports).toHaveLength(1);
    // 没有人报的那一条，**留的是「没有人」**，不是编一个名字。
    expect(read?.reports[0]?.by).toBeUndefined();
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
      // worker 把 `read` 开起来（它没派人，谁都报得了）。
      call("c2", "board-report", { board, version: PLANNED, node: "read", note: "starting", state: "running" }),
      // 已经在跑的节点换负责人：等于说这活是另一个人干的，而那个人
      // 已经在外面留下副作用了。
      call("c3", "board-revise", {
        board,
        version: PLANNED + 1,
        node: "read",
        change: "assignee",
        assignee: "planner",
      }),
      // 换依赖同理：它的依赖是它开工那一刻满足的。
      call("c4", "board-revise", { board, version: PLANNED + 1, node: "read", change: "depends-on", dependsOn: [] }),
      say("tried"),
    ]);
    const results = await it_.run(it_.characters.worker);
    expect(results[0]).toContain("read is running");
    expect(results[1]).toContain("TASKBOARD_CONFLICT");
    expect(results[2]).toContain("TASKBOARD_CONFLICT");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.assignee).toBeUndefined();
    expect(read?.dependsOn).toEqual([]);
    // 两次被拒之后版本停在报进展那一次。**拒绝不动图。**
    expect(held.version).toBe(PLANNED + 1);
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
        version: held.version,
        node: "read",
        note: "sneaking a note in",
      }),
      say("tried"),
    ]);
    const done = (await it_.run()).join("\n");
    /*
     * 板工具只改这台 Runtime 自己的协作状态，不碰盘外、不出网（`T-02`）。谁能改板归 App 的权限层：
     * 要拦就写显式拒绝（下一条）。
     */
    expect(done).not.toContain("EFFECT_NOT_AUTHORIZED");
    const after = it_.runtime.boards.get(held.ref);
    expect(after.nodes[0]?.reports).toHaveLength(1);
    expect(after.version).toBe(held.version + 1);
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
    it_.stage([
      /*
       * `fix` 还等着 `read`，所以它开不了工。
       *
       * 分两次写的话，这一句会留下一条谁也解释不了的进展：版本没加、
       * 盘上没有，只有这个进程里多出来一条。
       */
      call("c2", "board-report", {
        board,
        version: PLANNED,
        node: "fix",
        note: "starting early",
        state: "running",
      }),
      say("tried"),
    ]);
    const denied = (await it_.run(it_.characters.worker)).join("\n");
    expect(denied).toContain("still depends on read");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    expect(held.nodes.find((node) => node.id === "fix")?.reports).toHaveLength(0);
    expect(held.version).toBe(PLANNED);
    await it_.runtime.shutdown();
  });

  it("**一条进展超长截断、以 … 收尾**，进展和顺带的状态照样落下", async () => {
    const it_ = await bench();
    const shared = await blank(it_.runtime);
    it_.stage([
      call("c1", "board-plan", { board: shared, nodes: twoSteps("worker") }),
      say("planned"),
    ]);
    const board = boardIdIn((await it_.run(it_.characters.planner)).join("\n"));
    it_.stage([
      call("c2", "board-report", { board, version: PLANNED, node: "read", note: "x".repeat(DEFAULT_BOARD_LIMITS.maxReportChars + 1), state: "running" }),
      say("tried"),
    ]);
    const said = (await it_.run(it_.characters.worker)).join("\n");
    expect(said).not.toContain("TASKBOARD_PROPOSAL_INVALID");
    const held = it_.runtime.boards.get(mintRef("task-board", board));
    const read = held.nodes.find((node) => node.id === "read");
    expect(read?.state).toBe("running");
    expect(read?.reports).toHaveLength(1);
    expect(read?.reports[0]?.note).toHaveLength(DEFAULT_BOARD_LIMITS.maxReportChars);
    expect(read?.reports[0]?.note.endsWith("…")).toBe(true);
    await it_.runtime.shutdown();
  });

  it("**缺失败策略整张拒绝**，一个节点都不写", async () => {
    const it_ = await bench();
    it_.stage([
      call("c1", "board-plan", { nodes: [{ id: "read", title: "read it" }] }),
      say("tried"),
    ]);
    const denied = (await it_.run(it_.characters.planner)).join("\n");
    /*
     * 替它挑一个默认的话，「这张图会怎么收场」就成了 SDK 悄悄替它
     * 决定的事——而那正是进图时要冻住、之后不许改口的那一栏。
     */
    expect(denied).toContain('"onFailure" is required');
    expect(denied).not.toContain("at version");
    await it_.runtime.shutdown();
  });
});
