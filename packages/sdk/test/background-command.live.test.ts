import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createReminderFeed } from "../src/context/core/index.js";
import { scriptedNodeHost } from "./support/node-fixture.js";
import { boardOf } from "./support/boards.js";
import { createNodeHost } from "../src/node.js";
import { createRuntime, createPrologueError, type PrologueError, type Runtime, type AgentLoop, type ModelEvent } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "bg-"));
  store = mkdtempSync(join(tmpdir(), "bg-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(allowCommands = true, host = createNodeHost({ storageRoot: store })) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: allowCommands
      ? [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }]
      : [],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }) };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("后台命令", () => {
  it("**循环不等它**：起完立刻回来", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "sleep 5; echo late"],
    });
    const started = Date.now();
    const handle = await mutator.startBackground(plan, await runtime.readClock());
    // 五秒的命令，起完这里就回来了。
    expect(Date.now() - started).toBeLessThan(3000);
    expect(handle.commandId).toBeDefined();
    await mutator.cancelCommand(handle.commandId);
  }, 20_000);

  it("按句柄取输出，游标能续取", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "echo one; while [ ! -f continue-output ]; do sleep 0.01; done; echo two"],
    });
    const handle = await mutator.startBackground(plan, await runtime.readClock());

    try {
      let first = await mutator.backgroundOutput(handle.commandId);
      const deadline = Date.now() + 5000;
      while (!first.stdout.includes("one") && Date.now() < deadline) {
        await settle(20);
        first = await mutator.backgroundOutput(handle.commandId);
      }
      expect(first.stdout).toContain("one");
      expect(first.stdout).not.toContain("two");
      // 先取得第一段游标，再释放真实子进程；机器负载不能让第二段抢跑。
      writeFileSync(join(project, "continue-output"), "continue\n");
      await mutator.waitBackground(handle.commandId);
      const second = await mutator.backgroundOutput(handle.commandId, first.cursor);
      expect(second.stdout).toContain("two");
      expect(second.stdout).not.toContain("one");
      expect(second.done).toBe(true);
    } finally {
      await mutator.cancelCommand(handle.commandId);
      await runtime.shutdown();
    }
  }, 20_000);

  it("能显式等它结束，**已经结束的立刻返回**", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo hi"] });
    const handle = await mutator.startBackground(plan, await runtime.readClock());

    const receipt = await mutator.waitBackground(handle.commandId);
    expect(receipt.exitCode).toBe(0);
    expect(receipt.stdout).toContain("hi");

    const again = Date.now();
    await mutator.waitBackground(handle.commandId);
    expect(Date.now() - again).toBeLessThan(2000);
  }, 20_000);

  it("**放后台不降低门槛**：策略不放行就起不来", async () => {
    // 后台和前台过同一道门。绕过去的话，「放后台」就成了一条绕开
    // 审批的路。
    const { runtime, mutator } = await ready(false);
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo nope"] });
    const now = await runtime.readClock();
    expect((await failure(() => mutator.startBackground(plan, now))).code).toBe(
      "EFFECT_NOT_AUTHORIZED",
    );
  }, 20_000);

  it("起不来就是起不来，**句柄不发**", async () => {
    // 发一个指向不存在进程的句柄，调用方会一直等一个永远不来的结束。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "definitely-not-a-real-binary", argv: [] });
    const now = await runtime.readClock();
    await failure(() => mutator.startBackground(plan, now));
  }, 20_000);

  it("取消掐整棵进程树", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] });
    const handle = await mutator.startBackground(plan, await runtime.readClock());
    await settle(200);
    expect(await mutator.cancelCommand(handle.commandId)).toBe(true);

    const started = Date.now();
    await mutator.waitBackground(handle.commandId);
    // 真的被掐了：等的不是三十秒。
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 25_000);

  it("**Run 结束时还活着的一起收掉**", async () => {
    // 不收的话，一次跑完的会话会留下一堆还在占端口的进程，而没有
    // 任何地方记着它们。
    const { runtime, mutator } = await ready();
    const one = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] }),
      await runtime.readClock(),
    );
    await settle(200);
    const killed = await mutator.reapBackground();
    expect(killed).toContain(one.commandId);
    // 收过一次就没了——再收是空的，不是又杀一遍。
    expect(await mutator.reapBackground()).toEqual([]);
  }, 25_000);

  it("已经结束的不在收场名单里", async () => {
    const { runtime, mutator } = await ready();
    const done = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo quick"] }),
      await runtime.readClock(),
    );
    await mutator.waitBackground(done.commandId);
    expect(await mutator.reapBackground()).toEqual([]);
  }, 20_000);

  it("**重启之后不自动复活**", async () => {
    // 进程退出后后台命令就是没了。重启后它是「未知」——句柄查不到，
    // 而不是悄悄重开一条：重开的那条跑的是旧命令、旧参数，而人以为
    // 那是这次会话起的。
    const { runtime, mutator } = await ready();
    const handle = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] }),
      await runtime.readClock(),
    );
    await settle(200);
    await runtime.shutdown();

    // 换一个 Runtime，同一个落盘位置。
    const again = await ready();
    expect((await failure(() => again.mutator.backgroundOutput(handle.commandId))).code).toBe(
      "COMMAND_FAILED",
    );
    // 也没有谁替它重开一条。
    expect(await again.mutator.reapBackground()).toEqual([]);
  }, 25_000);

  it("没见过的句柄取输出直接拒", async () => {
    const { mutator } = await ready();
    expect((await failure(() => mutator.backgroundOutput("bg-never"))).code).toBe("COMMAND_FAILED");
  });
});

it.each(["interactive", "background", "mixed"] as const)("retains cleanup after an unconfirmed %s stop", async mode => {
  const host = createNodeHost({ storageRoot: store });
  const close = host.closeInteractive.bind(host), cancel = host.cancelCommand.bind(host);
  let fail = true;
  host.closeInteractive = async id => {
    if (fail) { fail = false; throw new Error("close not confirmed"); }
    return close(id);
  };
  host.cancelCommand = async id => {
    if (mode === "background" && fail) { fail = false; throw new Error("stop not confirmed"); }
    return cancel(id);
  };
  const { runtime, mutator } = await ready(true, host);
  let job: string | undefined, shell: string | undefined;
  try {
    const now = await runtime.readClock();
    if (mode !== "background") shell = (await mutator.openInteractive(mutator.prepareCommand({ executable: "sh" }), now)).sessionId;
    if (mode !== "interactive") job = (await mutator.startBackground(mutator.prepareCommand({
      executable: "node", argv: ["-e", "setTimeout(() => {}, 30000)"],
    }), now)).commandId;
    if (mode === "mixed") await expect(mutator.reapBackground()).rejects.toThrow();
    else if (shell) await expect(mutator.closeInteractive(shell)).rejects.toThrow();
    else await expect(mutator.cancelCommand(job!)).rejects.toThrow();
    if (shell) await expect(mutator.writeInteractive({ sessionId: shell, text: "echo late\n" }, now))
      .rejects.toMatchObject({ code: "CANCELLED" });
    expect(await mutator.reapBackground()).toEqual([shell ?? job]);
    if (shell) await expect(host.readInteractive({ sessionId: shell })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    if (job) expect(await mutator.waitBackground(job)).toMatchObject({ cancelled: true });
    expect(await mutator.reapBackground()).toEqual([]);
  } finally {
    if (shell) await close(shell);
    if (job) await cancel(job);
    await runtime.shutdown();
  }
}, 15000);

it.each(["background", "outliving", "interactive"] as const)("reclaims an undisclosed %s handle if the dispatch receipt fails", async mode => {
  const host = createNodeHost({ storageRoot: store });
  const close = host.closeDispatch.bind(host);
  let launches = 0;
  host.closeDispatch = async input => {
    if (input.ok) {
      launches++;
      throw new Error("Host acknowledgement unavailable");
    }
    return close(input);
  };
  const { runtime, mutator } = await ready(true, host);
  const plan = mutator.prepareCommand({ executable: "node", argv: ["-e",
    "setTimeout(() => require('node:fs').writeFileSync('after-failure', '1'), 600)"] });
  try {
    const now = await runtime.readClock();
    const start = mode === "interactive" ? mutator.openInteractive(plan, now)
      : mutator.startBackground(plan, now, { outlive: mode === "outliving" });
    await expect(start).rejects.toThrow();
    expect(launches).toBe(1);
    await settle(1000);
    expect(existsSync(join(project, "after-failure"))).toBe(false);
    expect(await mutator.reapBackground()).toEqual([]);
  } finally {
    await host.cancelCommand(plan.commandId);
    await runtime.shutdown();
  }
}, 15000);

it.each(["background", "outliving", "interactive"] as const)("stops a real %s launch if the Host loses its first acknowledgement", async mode => {
  const host = createNodeHost({ storageRoot: store });
  const start = host.startBackgroundCommand.bind(host), open = host.openInteractive.bind(host);
  const lost = (): never => { throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "launch receipt unavailable"); };
  host.startBackgroundCommand = async req => { await start(req); return lost(); };
  host.openInteractive = async req => { await open(req); return lost(); };
  const { runtime, mutator } = await ready(true, host);
  const plan = mutator.prepareCommand({ executable: "node", argv: ["-e",
    "setTimeout(() => require('node:fs').writeFileSync('after-loss', '1'), 600)"] });
  try {
    const now = await runtime.readClock();
    const attempt = mode === "interactive" ? mutator.openInteractive(plan, now)
      : mutator.startBackground(plan, now, { outlive: mode === "outliving" });
    await expect(attempt).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    await settle(1000);
    expect(existsSync(join(project, "after-loss"))).toBe(false);
    if (mode !== "interactive") expect(await host.waitBackgroundCommand(plan.commandId)).toMatchObject({ cancelled: true });
    expect((await runtime.effects.readRecovery()).effects.some(e => e.state === "reconcile-required")).toBe(true);
  } finally {
    await host.cancelCommand(plan.commandId);
    await runtime.shutdown();
  }
}, 15000);

it("真实后台进程的同一条输出供 Agent 等待与应用查看，匹配不会消耗退出状态", async () => {
  let handle = "";
  let waiting = "", resumed = "", empty = "", short = "";
  const runLoop: AgentLoop = async loop => {
    const invoke = async (name: string, args: Record<string, unknown>) => loop.work.invoker.invoke({
      request: { name, args }, now: await loop.run.now(), recheck: () => true, run: loop.work.runTool,
    });
    await invoke("start-command", { executable: "node", argv: ["-e", `
      process.stderr.write(Buffer.from([255]));
      console.log('begin');
      process.stdout.write('rea');
      const wait = setInterval(() => {
        if (!require('node:fs').existsSync('continue.txt')) return;
        clearInterval(wait);
        process.stderr.write('回');
        console.log('dy12ready34');
      }, 10);
    `] });
    const task = runtime.background.list()[0];
    if (task) {
      handle = task.id;
      const result = await invoke("await-commands", {
        handles: [handle], until: "output", match: "^(?:ready\\d+)+$", timeoutMs: 5000,
      });
      const again = await invoke("await-commands", {
        handles: [handle], until: "output", positions: [{ handle, cursor: 21, stderrCursor: 1 }], timeoutMs: 5000,
      });
      resumed = again.text;
      empty = (await invoke("command-output", { handle, cursor: 21, stderrCursor: 4 })).text;
      short = (await invoke("await-commands", { handles: [handle], until: "output", timeoutMs: 5000 })).text;
      waiting = result.text;
    }
    loop.run.emit({ type: "completed" });
  };
  const node = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    // The last assertion waits after Run completion. Explicitly give the
    // process to the Session, even if the launcher is still draining output.
    config: { background: { outliveRun: true } },
    app: APP, host: { ...node, async readBackgroundOutput(request) {
      const output = await node.readBackgroundOutput(request);
      // The process may finish the line only after a real read has delivered the prefix.
      if (output.stdout.endsWith("rea")) writeFileSync(join(project, "continue.txt"), "continue");
      return output;
    } }, preset: "local-agent",
    posture: { sandbox: "workspace-write" }, network: { model: true },
    slots: { "agent-loop": { version: "1", impl: runLoop } },
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
    ],
  });
  try {
    const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create({ pack: { id: "acme.short", config: { background: { maxWaitOutputChars: 14 } } } }), rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "probe", credentialRef: credential.ref,
        messages: [{ role: "user", text: "Run a check and wait for output." }] },
      agent: { idempotencyKey: "live-output", mode: "build", toolNames: ["start-command", "await-commands", "command-output"] },
    });
    const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    }));
    expect(terminal.type).toBe("completed");
    expect(handle).not.toBe("");
    expect(existsSync(join(project, "continue.txt"))).toBe(true);
    expect(waiting).toContain("cursor 21 stderrCursor 4");
    expect(resumed).toContain("cursor 21 stderrCursor 4 droppedBytes 0 stderrDroppedBytes 0 done");
    expect(resumed).toContain("output:\n回");
    expect(resumed).not.toContain("\uFFFD");
    expect(empty).toContain("cursor 21 stderrCursor 4");
    expect(empty).not.toContain("stderr:");
    expect(empty).not.toContain("stdout:");
    expect(waiting).toContain("matched: ready12ready34");
    expect(short).toContain("output:\n…");
    expect(short).not.toContain("begin\nready");
    expect(await runtime.background.peek(handle, 0, /^(?:READY\d+)+$/i)).toMatchObject({ matched: "ready12ready34" });
    expect(await runtime.background.wait({ ids: [handle], until: "exit", timeoutMs: 5000 })).toMatchObject({
      changed: [{ task: { id: handle, state: "succeeded", exitCode: 0 } }],
    });
    expect(runtime.background.list()).toHaveLength(1);
  } finally { await runtime.shutdown(); }
});

it.each([undefined, 2])("并发启动服从会话配置，应用可覆盖场景包，额度外不启动真实进程 %s", async appLimit => {
  const node = createNodeHost({ storageRoot: store });
  let dispatched = 0;
  const denied: unknown[] = [];
  const runLoop: AgentLoop = async loop => {
    const results = await Promise.allSettled(["one", "two", "three"].map(async label => loop.work.invoker.invoke({
      request: { name: "start-command", args: { executable: "node", argv: ["-e", "setInterval(() => {}, 5000)", label] } },
      now: await loop.run.now(), recheck: () => true, run: loop.work.runTool,
    })));
    for (const result of results) if (result.status === "rejected") denied.push(result.reason);
    loop.run.emit({ type: "completed" });
  };
  const runtime = await createRuntime({
    app: APP, host: { ...node, async startBackgroundCommand(request) {
      dispatched++;
      const receipt = await node.startBackgroundCommand(request);
      // All contenders start together. Keep the real handle in transit until the next turn.
      await new Promise<void>(resolve => setImmediate(resolve));
      return receipt;
    } }, preset: "local-agent",
    config: { background: { outliveRun: true, ...(appLimit && { maxPerSession: appLimit }) } },
    posture: { sandbox: "workspace-write" }, network: { model: true },
    slots: { "agent-loop": { version: "1", impl: runLoop } },
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
    ],
  });
  try {
    const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create({ pack: { id: "acme.commands", config: { background: { maxPerSession: 1 } } } });
    const { run } = await runtime.startAgentRun({
      session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "probe", credentialRef: credential.ref,
        messages: [{ role: "user", text: "Start the workers." }] },
      agent: { idempotencyKey: "parallel-workers", mode: "build", toolNames: ["start-command"] },
    });
    const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    }));
    expect(terminal.type).toBe("completed");
    expect(denied).toHaveLength(3 - (appLimit ?? 1));
    for (const reason of denied) expect(reason).toMatchObject({ code: "BACKGROUND_LIMIT" });
    expect(dispatched).toBe(appLimit ?? 1);
    const tasks = runtime.background.list({ running: true });
    expect(tasks).toHaveLength(appLimit ?? 1);
    for (const task of tasks) {
      expect(await runtime.background.stop(task.id)).toBe(true);
      const result = await runtime.background.wait({ ids: [task.id], until: "exit", timeoutMs: 5000 });
      expect(result.changed[0]?.task.state).toBe("stopped");
    }
  } finally { await runtime.shutdown(); }
}, 15000);

it.each([undefined, "  why\n  "])("停泊真实进程保留显式等待原因，只有自动说明按预算缩短 %j", async reason => {
  const runLoop: AgentLoop = async loop => {
    const invoke = async (name: string, args: Record<string, unknown>) => loop.work.invoker.invoke({
      request: { name, args }, now: await loop.run.now(), recheck: () => true, run: loop.work.runTool,
    });
    await invoke("start-command", { executable: "node", argv: ["-e", "setInterval(() => {}, 5000)"] });
    const handles = runtime.background.list().map(task => task.id);
    await invoke("await-commands", { handles, park: true, ...(reason === undefined ? {} : { reason }) });
    loop.run.emit({ type: "completed" });
  };
  const runtime = await createRuntime({
    app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent",
    config: { background: { outliveRun: true }, waits: { maxReasonChars: 12 } },
    posture: { sandbox: "workspace-write" }, network: { model: true },
    slots: { "agent-loop": { version: "1", impl: runLoop } },
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
    ],
  });
  try {
    const session = await runtime.sessions.create();
    const board = await boardOf(runtime.boards, { nodes: [
      { id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
    ] });
    const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      session, rootRef: root.ref, collaboration: { board: board.ref.id, node: "root" },
      start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "probe", credentialRef: credential.ref,
        messages: [{ role: "user", text: "Wait until the job is done." }] },
      agent: { idempotencyKey: "park-command", mode: "build", toolNames: ["start-command", "await-commands"] },
    });
    const end = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    }));
    expect(end).toMatchObject({ type: "completed" });
    const [task] = runtime.background.list({ running: true });
    expect(runtime.waits.list()).toMatchObject([{
      state: "waiting", reason: reason ?? "background …", on: [{ kind: "command", task: task!.id }],
    }]);
    expect(await runtime.background.stop(task!.id)).toBe(true);
  } finally { await runtime.shutdown(); }
}, 15000);

it.each(["continue", "await", "next-run"] as const)("a loop of the App's own hears of each command exit once, where it always has (%s)", async action => {
  const seen: string[] = [], ids: string[] = [], summaries: string[] = [];
  const runLoop: AgentLoop = async loop => {
    const invoke = async (name: string, args: Record<string, unknown>) => loop.work.invoker.invoke({
      request: { name, args }, now: await loop.run.now(), recheck: () => true, run: loop.work.runTool,
    });
    const remind = createReminderFeed(loop.work.reminders, loop.work.reminderLimits);
    // It asks at the boundary as well, and only says it was told once its request has gone out, as the SDK's own loop used to.
    const told = async () => {
      const said: (() => void)[] = [], text = remind("", true, acknowledge => { said.push(acknowledge); return () => true; });
      expect(await loop.recipe.receiveInjections!()).toEqual([]);
      for (const acknowledge of said) acknowledge();
      return text;
    };
    const firstRun = !ids.length;
    if (firstRun) {
      for (const message of ["one", "two"]) {
        await invoke("start-command", { executable: "node", argv: ["-e", "console.log(" + JSON.stringify(message) + ")"] });
        const task = runtime.background.list().find(item => !ids.includes(item.id))!;
        ids.push(task.id);
        summaries.push(task.summary);
        await runtime.background.wait({ ids: [task.id], until: "exit", timeoutMs: 5000 });
      }
      seen.push(await told());
      if (action === "await") await invoke("await-commands", { handles: [ids[1]], until: "exit", timeoutMs: 5000 });
    }
    if (action !== "next-run" || !firstRun) seen.push(await told());
    loop.run.emit({ type: "completed" });
  };
  const runtime = await createRuntime({
    app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent",
    posture: { sandbox: "workspace-write" }, network: { model: true },
    config: { context: { reminders: { maxCount: 1, maxTotalChars: Infinity } } },
    slots: { "agent-loop": { version: "1", impl: runLoop } },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
  });
  try {
    const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();
    for (const idempotencyKey of action === "next-run" ? ["a", "b"] : ["a"]) {
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
          model: "example", credentialRef: credential.ref, messages: [{ role: "user", text: "check" }] },
        agent: { idempotencyKey, mode: "build", toolNames: ["start-command", "await-commands"] },
      });
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
      }));
      expect(terminal.type).toBe("completed");
    }
    expect(ids).toHaveLength(2);
    // Word for word what the slot has always given, one exit at a time as this App's limit has it, and each of them once.
    const words = (at: number) => `Background command ${ids[at]!} (${summaries[at]!}) succeeded with exit 0.`;
    const given = (at: number) => `\n<system-reminder>\n[background] ${words(at)}\n${at === 0 ? "[1 more not shown]\n" : ""}</system-reminder>`;
    expect(seen).toEqual([given(0), action === "await" ? "" : given(1)]);
  } finally { await runtime.shutdown(); }
});

it("a last tool turn cannot consume an exit that no model request ever carried", async () => {
  const call = (id: string, name: string, args: object) => [
    "data: " + JSON.stringify({ choices: [{ index: 0, delta: {
      tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }],
    } }] }) + "\n", "data: [DONE]\n",
  ];
  const say = ['data: {"choices":[{"index":0,"delta":{"content":"end"}}]}\n', "data: [DONE]\n"];
  const sent: string[] = [];
  writeFileSync(join(project, "x.txt"), "example");
  const host = scriptedNodeHost(store, [
    call("start", "start-command", { executable: "node", argv: ["-e", "console.log(1)"] }),
    call("last", "read", { path: "x.txt" }),
    call("first", "read", { path: "x.txt" }), say, call("again", "read", { path: "x.txt" }), say,
  ]);
  let id = "";
  const runtime = await createRuntime({
    app: APP, host: { ...host, async prepareModelNetwork(request) {
      if (sent.length === 1) {
        id = runtime.background.list()[0]!.id;
        await runtime.background.wait({ ids: [id], until: "exit", timeoutMs: 5000 });
      }
      sent.push(new TextDecoder().decode(request.body));
      return host.prepareModelNetwork(request);
    } }, preset: "local-agent", posture: { sandbox: "workspace-write" }, network: { model: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
  });
  try {
    const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();
    for (const idempotencyKey of ["limited", "receive", "already-seen"]) {
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
          model: "example", credentialRef: credential.ref, messages: [{ role: "user", text: "check" }] },
        agent: { idempotencyKey, mode: "build", toolNames: ["start-command", "read"], budget: { maxTurns: 2 } },
      });
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
      }));
      if (idempotencyKey === "limited") expect(terminal).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
      else expect(terminal.type).toBe("completed");
    }
    expect(sent).toHaveLength(6);
    expect(id).not.toBe("");
    const notice = "Background command " + id + " (";
    expect(sent.map(body => body.split(notice).length - 1)).toEqual([0, 0, 1, 1, 0, 0]);
  } finally { await runtime.shutdown(); }
});
