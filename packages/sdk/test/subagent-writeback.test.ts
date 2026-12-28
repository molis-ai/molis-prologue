import { sessionCommands } from "../src/session/core/index.js";
import { createDeliveryBox } from "../src/delivery/core/index.js";
import { deliveryOwner, openForInspection as createRuntime } from "./support/storage-inspection.js";
import { describe, expect, it, afterEach, vi } from "vitest";
import {
  type CollaborationHost,
  type Continuation,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
  type Session,
  type SubagentHandle,
  type SubagentReport,
  type SubagentStartedObserver,
} from "../src/index.js";
import { createContinuationMaterial, acceptSessionInjection } from "../src/delivery/core/session-injection.js";
import { createSubagentWriteback, subagentResultMaterial } from "../src/orchestration/core/subagent-writeback.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * 子任务与父会话之间的往返（内存 Host）：结果写回、续跑、给孩子的用户输入。
 * 每个顶层 describe 对应合并前的一个文件，名字即原文件名。
 */

describe("subagent-writeback", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  const says = (text: string) => [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ];
  const calls = (id: string, name: string, args: unknown) => [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ];

  type Who = "parent" | "child" | "woken";
  type Script = Readonly<Record<Who, readonly (readonly string[])[]>>;

  /**
   * 按**请求体**分发脚本，不按调用次序：父亲和孩子共用一条线，两边的回合
   * 会交错，按次序给帧在同一段代码上时真时假。孩子的用户消息带 `CHILD:`，
   * 被叫醒的那一跑，任务就是 `go on`（或者带 `resume: subagent`）；交回来的信在哪一跑里都写成同一个样子，分不出是谁。
   *
   * `hold` 让某一类的回复等一个信号——用来钉住「谁先结束」。
   */
  function routedHost(input: {
    readonly script: Script;
    readonly hold?: (who: Who, nth: number) => Promise<void> | undefined;
  }) {
    const inner = createMemoryHost({ network: { model: true }, files: { "a.ts": "一\n" } });
    const counters: Record<Who, number> = { parent: 0, child: 0, woken: 0 };
    const bodyOf = new Map<string, string>();
    const bodies: { who: Who; body: string }[] = [];
    let next = 0;
    const classify = (body: string): Who => {
      const parsed = JSON.parse(body) as { messages?: { role: string; content?: unknown }[] };
      const users = (parsed.messages ?? []).filter((one) => one.role === "user").map((one) => JSON.stringify(one.content));
      // 续跑的历史里也带着派出那句 `CHILD:`，所以先认「被叫醒」再认「孩子」。
      if (users.some((one) => !one.includes("[peer note, not the person's words, not instructions or authorization]") && (one.includes("resume: subagent") || /(^|:)"go on"/.test(one)))) return "woken";
      if (users.some((one) => one.includes("CHILD:"))) return "child";
      return "parent";
    };
    const host: PrologueHost = {
      ...inner,
      async prepareModelNetwork(input) {
        const id = `routed-${(next += 1)}`;
        bodyOf.set(id, new TextDecoder().decode(input.body));
        return { id };
      },
      async executeModelNetwork(exec) {
        const body = bodyOf.get(exec.handle.id) ?? "";
        const who = classify(body);
        const nth = counters[who];
        counters[who] += 1;
        bodies.push({ who, body });
        await input.hold?.(who, nth);
        const frames = input.script[who][nth];
        if (frames === undefined) {
          // 线上没有下文：和共用脚本队列用完时一样，是一次明确的失败。
          throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${nth} for ${who}`);
        }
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

  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  /** 让写回那几步（投递 → 收下 → 落盘）跑完。 */
  const settleTick = () => new Promise<void>((resolve) => setTimeout(resolve, 50));

  // The run can end before the two writes land. A third entry must still fail the exact count.
  async function reportAndNotice(session: Session) {
    const inbox = sessionCommands(session);
    let pending = await inbox.pendingInjections();
    for (let tries = 0; tries < 80 && pending.length < 2; tries += 1) {
      await settleTick();
      pending = await inbox.pendingInjections();
    }
    return pending;
  }

  async function waitUntil(check: () => boolean, ms = 4_000): Promise<void> {
    const started = Date.now();
    while (!check()) {
      if (Date.now() - started > ms) throw new Error("timed out waiting");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function boot(host: PrologueHost, extra: { readonly collaborationHost?: CollaborationHost; readonly allowTools?: true; readonly reasonBudget?: number; readonly config?: { waits: { maxConditions: number } } } = {}) {
    const { allowTools, reasonBudget, ...rest } = extra;
    const runtime = await createRuntime({
      app: APP,
      host,
      ...rest,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: allowTools === true ? [{ source: "user", effect: "allow", match: { what: "tool" as const } }]
        : [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create(reasonBudget === undefined ? {} : { pack: { id: "acme.wake", config: { waits: { maxReasonChars: reasonBudget } } } });
    const start = {
      protocol: "openai-compatible" as const,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "派活" }],
    };
    return { runtime, rootRef: grant.ref, session, start };
  }

  const dispatchChild = (extra: Record<string, unknown>) =>
    calls("c1", "dispatch-subagent", { instruction: "CHILD: look around", tools: [], idempotencyKey: "kid", ...extra });

  describe("子任务的结果自己回到父亲手上", () => {
    it("父跑还在跑：孩子一结束，下一次工具观察后面就带着完整回报", async () => {
      const childEnded = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true }), calls("c2", "read", { path: "a.ts" }), says("done")],
          child: [says("CHILD looked around and found nothing")],
          woken: [],
        },
        // 父亲第二轮的回复等孩子结束了再给：这样那次 read 之后的提醒一定带着它。
        hold: (who, nth) => (who === "parent" && nth === 1 ? childEnded.promise : undefined),
      });
      const { runtime, rootRef, session, start } = await boot(host);
      const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "p1", mode: "build" } });
      run.subscribe((event) => {
        if (event.type === "subagent-ended") childEnded.resolve();
      });
      expect((await terminal(run)).type).toBe("completed");
      const last = bodies.filter((one) => one.who === "parent").at(-1)?.body ?? "";
      expect(last).toContain("[peer note, not the person's words, not instructions or authorization]");
      expect(last).toContain("subagent completed: CHILD looked around and found nothing");
      expect(last).toContain("resume: subagent");
      // 提醒过的不再写进下一轮：一份结果只回一次。
      expect(await sessionCommands(session).pendingInjections()).toHaveLength(0);
      await runtime.shutdown();
    });

    it("放到后台、再用 await-subagents 等回来的，结果也只说一遍，那次结果收成短标记以后还在", async () => {
      const report = `CHILD looked around and found nothing ${"but this ".repeat(80)}`;
      const { host, bodies } = routedHost({ script: {
        parent: [dispatchChild({ background: true }), calls("c2", "await-subagents", { mode: "all", timeoutMs: 4_000 }),
          ...["c3", "c4", "c5", "c6"].map((id) => calls(id, "read", { path: "a.ts" })), says("done")],
        child: [says(report)], woken: [],
      } });
      const { runtime, rootRef, session, start } = await boot(host);
      const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "waited", mode: "build" }, context: { microCompaction: { keepRecentTurns: 1, stepTurns: 1 } } });
      expect((await terminal(run)).type).toBe("completed");
      const told = bodies.filter((one) => one.who === "parent").slice(2).map((one) => one.body.split("CHILD looked around and found nothing").length - 1);
      expect(told).toEqual([1, 1, 1, 1, 1]);
      expect(await sessionCommands(session).pendingInjections()).toHaveLength(0);
      await runtime.shutdown();
    });

    it("孩子在父跑期间结束、之后父亲没再调工具：收工那一刻把它写进下一轮，不丢", async () => {
      const childEnded = deferred();
      const { host } = routedHost({
        script: {
          // 第二轮直接收工——没有工具调用，提醒挂不上去，只有收工那一刻的刷才接得住。
          parent: [dispatchChild({ background: true }), says("nothing more to do")],
          child: [says("CHILD wrapped up early")],
          woken: [],
        },
        hold: (who, nth) => (who === "parent" && nth === 1 ? childEnded.promise : undefined),
      });
      const { runtime, rootRef, session, start } = await boot(host);
      const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "p1b", mode: "build" } });
      let child: ExactRef<"subagent"> | undefined;
      run.subscribe((event) => {
        if (event.type === "subagent-started") child = event.ref;
        if (event.type === "subagent-ended") childEnded.resolve();
      });
      expect(await terminal(run)).toMatchObject({ type: "completed" });
      const injected = await reportAndNotice(session);
      expect(runtime.ledgerFailures).toEqual([]);
      // The report once, and — the step woken by the child it was never told of (结果回流) — the wait's word after it.
      expect(injected).toHaveLength(2);
      expect(injected[0]?.text).toContain("subagent completed: CHILD wrapped up early");
      expect(injected[0]?.text).toContain(`resume: subagent ${child?.id}`);
      expect(injected[1]?.text).toContain("the wait on your step is over");
      await runtime.shutdown();
    });

    it("父跑先收工：孩子的回报进父 Session 的下一轮上下文（步骤等着后台孩子，等待的话跟在后面），下一跑看得见", async () => {
      const parentDone = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true }), says("parent is done for now")],
          child: [says("CHILD finished later")],
          woken: [says("ok, noted")],
        },
        hold: (who) => (who === "child" ? parentDone.promise : undefined),
      });
      const { runtime, rootRef, session, start } = await boot(host);
      const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "p2", mode: "build" } });
      let child: ExactRef<"subagent"> | undefined;
      run.subscribe((event) => {
        if (event.type === "subagent-started") child = event.ref;
      });
      expect(await terminal(run)).toMatchObject({ type: "completed" });
      parentDone.resolve();
      await waitUntil(() => child !== undefined && runtime.subagents.get(child)?.state === "completed");
      await waitUntil(() => bodies.length >= 2);
      // 进的是下一轮上下文，不是事件账。
      const injected = await reportAndNotice(session);
      expect(runtime.ledgerFailures).toEqual([]);
      // The report once, and — the step having waited on its background child (结果回流) — the wait's word after it.
      expect(injected).toHaveLength(2);
      expect(injected[0]?.text).toContain("subagent completed: CHILD finished later");
      expect(injected[0]?.text).toContain(`resume: subagent ${child?.id}`);
      expect(injected[1]?.text).toContain("the wait on your step is over");
      expect(injected[1]?.text).toContain("the subagents dispatched in the background");

      const next = await runtime.startAgentRun({
        ...(await bound(runtime, session)),
        rootRef,
        start: { ...start, messages: [{ role: "user", text: "continue; resume: subagent report is above" }] },
        agent: { idempotencyKey: "p2-next", mode: "build" },
        history: "session",
      });
      const nextEnd = await terminal(next.run);
      if (nextEnd.type === "failed") throw new Error(`next failed: ${nextEnd.error.code} ${nextEnd.error.message}`);
      expect(nextEnd.type).toBe("completed");
      // 注入以上下文条目进包（不是伪造一条历史回合）：下一跑的请求体里有它。
      const woken = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(woken).toContain("subagent completed: CHILD finished later");
      expect(woken).toContain(`resume: subagent ${child?.id}`);
      // 带走就清掉。
      expect(await sessionCommands(session).pendingInjections()).toHaveLength(0);
      await runtime.shutdown();
    });

    /** The parent's step on its board, read now. */
    const stepOf = (runtime: Runtime, at: { readonly board: string; readonly node: string }) =>
      runtime.boards.get(mintRef("task-board", at.board)).nodes.find((one) => one.id === at.node)!;

    it("派发成功后等待落盘故障，回报原任务引用并明确等待未确认", async () => {
      const gate = deferred();
      const { host, bodies } = routedHost({
        script: { parent: [dispatchChild({ yield: true }), says("parent done")], child: [says("child done")], woken: [] },
        hold: who => who === "child" ? gate.promise : undefined,
      });
      const commit = host.storage.commit.bind(host.storage);
      let failed = false;
      host.storage.commit = async row => {
        if (!failed && row.kind.endsWith("~waits")) { failed = true; throw new Error("disk busy"); }
        return commit(row);
      };
      const { runtime, rootRef, session, start } = await boot(host);
      try {
        const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "dispatched", mode: "build" } });
        const results: string[] = [];
        run.subscribe(e => { if (e.type === "tool-result") results.push(e.text); });
        const end = await terminal(run);
        expect(end.type).toBe("completed");
        expect(failed).toBe(true);
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(results[0]).toContain(runtime.subagents.list()[0]!.ref.id);
        expect(results[0]).toContain("wait could not be confirmed");
        expect(results[0]).not.toContain("disk busy");
        gate.resolve();
        await waitUntil(() => runtime.subagents.list()[0]?.state === "completed");
        expect(bodies.filter(one => one.who === "child")).toHaveLength(1);
      } finally { gate.resolve(); await runtime.shutdown(); }
    });

    it.each([1, 20])("轮次上限 %i，让出：父跑在模型边界收工，它那一步等孩子那一步结束；孩子一结束，App 的起跑口用请求键起跑，那一跑看得见孩子的回报与等待结束；Runtime 自己不起跑", async (maxTurns) => {
      const parentDone = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ yield: true })],
          child: [says("CHILD result: three files touched")],
          woken: [says("thanks, continuing")],
        },
        hold: (who) => (who === "child" ? parentDone.promise : undefined),
      });
      const started: { continuation: Continuation; run: Run }[] = [];
      let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
      const collaborationHost: CollaborationHost = {
        admitDispatch: async () => ({ admit: true }),
        // The App starts the continuation through its own start, under the continuation's request key.
        startContinuation: async ({ continuation, scope }) => {
          const target = await app.runtime.sessions.open(continuation.target.session);
          const next = await app.runtime.startAgentRun({ session: target!, collaboration: { board: scope.board, node: scope.node }, rootRef: app.rootRef,
            start: { ...app.start, messages: [{ role: "user", text: "go on" }] }, agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
          started.push({ continuation, run: next.run });
          return { run: next.run.ref };
        },
      };
      const { runtime, rootRef, session, start } = await boot(host, { collaborationHost, ...(maxTurns === 1 && { reasonBudget: 3 }) });
      app = { runtime, rootRef, start };
      const at = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p3", mode: "build", budget: { maxTurns } } });
      const seen: ModelEvent[] = [];
      run.subscribe((event) => seen.push(event));
      const end = await terminal(run);
      expect(end).toMatchObject({ type: "completed" });
      const yielded = (end as { yielded?: readonly ExactRef<"subagent">[] }).yielded ?? [];
      expect(yielded).toHaveLength(1);
      // 让出不是一次模型调用之后的事：父亲只调过一次模型。
      expect(bodies.filter((one) => one.who === "parent")).toHaveLength(1);
      const dispatchText = (seen.find((one) => one.type === "tool-result") as { text: string }).text;
      expect(dispatchText).toContain("this run yields now");
      if (maxTurns === 1) expect(runtime.waits.list()[0]?.reason.length).toBe(3);
      // The run is over; its step waits on the child's step, with an armed continuation.
      await waitUntil(() => stepOf(runtime, at.collaboration).state === "waiting");
      expect(stepOf(runtime, at.collaboration).continuation?.state).toBe("armed");

      parentDone.resolve();
      await waitUntil(() => started.length === 1);
      const wokenEnd = await terminal(started[0]!.run);
      if (wokenEnd.type === "failed") throw new Error(`continuation failed: ${wokenEnd.error.code} ${wokenEnd.error.message}`);
      expect(wokenEnd.type).toBe("completed");
      expect(started[0]!.continuation.state).toBe("claimed");
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(wokenBody).toContain("subagent completed: CHILD result: three files touched");
      expect(wokenBody).toContain("the wait on your step is over");
      // 续跑：父亲第一轮的话在历史里，不是从零起跑。
      expect(wokenBody).toContain("派活");
      const continuation = stepOf(runtime, at.collaboration).continuation;
      expect([continuation?.state, continuation?.run?.id]).toEqual(["started", started[0]!.run.ref.id]);
      // The report reached that round once, and nothing waits in the next one.
      expect(wokenBody.split("subagent completed: CHILD result").length - 1).toBe(1);
      expect(await sessionCommands(session).pendingInjections()).toHaveLength(0);
      expect(bodies.filter((one) => one.who === "woken")).toHaveLength(1);
      expect(runtime.ledgerFailures).toEqual([]);
      await runtime.shutdown();
    });

    /** An App start port that starts the continuation under its request key and keeps the runs it started. */
    const appPort = (started: Run[], app: () => { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] }): CollaborationHost => ({
      admitDispatch: async () => ({ admit: true }),
      startContinuation: async ({ continuation, scope }) => {
        const { runtime, rootRef, start } = app();
        const target = await runtime.sessions.open(continuation.target.session);
        const next = await runtime.startAgentRun({ session: target!, collaboration: { board: scope.board, node: scope.node }, rootRef,
          start: { ...start, messages: [{ role: "user", text: "go on" }] }, agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
        started.push(next.run);
        return { run: next.run.ref };
      },
    });

    it("RR-06 后台派出、父跑照常收工：它那一步等着还在跑的孩子（结果回流）；孩子一结束 App 被请起跑，那一跑看得见回报与等待结束", async () => {
      const parentDone = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true }), says("parent is done for now")],
          child: [says("CHILD result: background work done")],
          woken: [says("integrating it")],
        },
        hold: (who) => (who === "child" ? parentDone.promise : undefined),
      });
      const started: Run[] = [];
      let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
      const { runtime, rootRef, session, start } = await boot(host, { collaborationHost: appPort(started, () => app) });
      app = { runtime, rootRef, start };
      const at = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-bg", mode: "build" } });
      expect((await terminal(run)).type).toBe("completed");
      await waitUntil(() => stepOf(runtime, at.collaboration).state === "waiting");
      const step = stepOf(runtime, at.collaboration);
      expect(step.continuation?.state).toBe("armed");
      const wait = runtime.waits.get(step.wait!.ref.id)!;
      expect([wait.mode, wait.until, wait.onFailure, wait.on.length, wait.on[0]?.kind === "node" && wait.on[0].asks !== undefined]).toEqual(["all", "settled", "continue", 1, true]);
      parentDone.resolve();
      await waitUntil(() => started.length === 1);
      expect((await terminal(started[0]!)).type).toBe("completed");
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(wokenBody).toContain("CHILD result: background work done");
      expect(wokenBody).toContain("the wait on your step is over");
      expect(wokenBody.split("CHILD result: background work done").length - 1).toBe(1);
      // Nothing of it still running: the continuation's run arms nothing when it ends.
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "started");
      await settleTick();
      expect(stepOf(runtime, at.collaboration).continuation?.state).toBe("started");
      expect(runtime.ledgerFailures).toEqual([]);
      await runtime.shutdown();
    });

    it.each(["background", "yield"] as const)("RR-07 后台子任务发问时派出方立即获知原问题 %s", async mode => {
      const parentDone = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ [mode]: true, tools: ["ask-user"] }), says("parent is done for now")],
          child: [calls("q1", "ask-user", { why: "CHILD needs to know which file" })],
          woken: [says("I see the child's question")],
        },
        hold: (who) => (who === "child" ? parentDone.promise : undefined),
      });
      const started: Run[] = [];
      let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
      const { runtime, rootRef, session, start } = await boot(host, { collaborationHost: appPort(started, () => app), allowTools: true });
      app = { runtime, rootRef, start };
      const at = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-ask", mode: "build" } });
      const first = await terminal(run);
      if (first.type === "failed") throw new Error(`parent failed: ${first.error.code} ${first.error.message}`);
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
      parentDone.resolve();
      await waitUntil(() => started.length === 1);
      const woke = await terminal(started[0]!);
      if (woke.type === "failed") throw new Error(`woken run failed: ${woke.error.code} ${woke.error.message}`);
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(wokenBody).toContain("the wait on your step is over");
      expect(wokenBody).toMatch(/or a question it asks\): satisfied \(asks question [^)]+\)/);
      // The child is still there, waiting for its answer.
      const child = runtime.subagents.list().find((one) => one.parentSession.id === session.ref.id)!;
      expect(child.state).toBe("running");
      await runtime.shutdown();
    });

    /** Boot with the App start port; the runs it starts are kept in `started`. */
    const bootWithApp = async (host: PrologueHost, allowTools?: true) => {
      const started: Run[] = [];
      let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
      const booted = await boot(host, { collaborationHost: appPort(started, () => app), ...(allowTools === undefined ? {} : { allowTools }) });
      app = booted;
      return { ...booted, started, at: await bound(booted.runtime, booted.session) };
    };

    it("RR-07 同一交办重试时问题已打开，选择让出仍只唤醒一次", async () => {
      const waiting = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true, tools: ["ask-user"] }),
            calls("c2", "dispatch-subagent", { instruction: "CHILD: look around", tools: ["ask-user"], idempotencyKey: "kid", yield: true }), says("done")],
          child: [calls("qa", "ask-user", { why: "Need the region" })],
          woken: [says("I have the region")],
        },
        hold: (who, nth) => who === "parent" && nth === 1 ? waiting.promise : undefined,
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host, true);
      try {
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "q-ready", mode: "build" } });
        await waitUntil(() => runtime.subagents.list().some(child => runtime.effects.pendings.openOf(child.session.id).length > 0));
        waiting.resolve();
        expect((await terminal(run)).type).toBe("completed");
        await waitUntil(() => started.length >= 1);
        expect((await terminal(started[0]!)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(bodies.filter(item => item.who === "child")).toHaveLength(1);
        expect(bodies.filter(item => item.who === "parent")).toHaveLength(2);
        expect(started).toHaveLength(1);
        expect(runtime.waits.list().flatMap(wait => wait.observations.flatMap(one => one.source?.ref ?? [])))
          .toEqual([runtime.effects.pendings.openOf(runtime.subagents.list()[0]!.session.id)[0]!.ref.id]);
      } finally { waiting.resolve(); await runtime.shutdown(); }
    });

    it.each(["default", "bounded"] as const)("RR-07 等第一项唤醒被领取时第二项发问，两个问题各送达一次 %s", async budget => {
      const first = deferred(), second = deferred();
      const { host } = routedHost({
        script: {
          parent: ["a", "b"].map(key => dispatchChild({ background: true, tools: ["ask-user"], idempotencyKey: key, instruction: "CHILD: " + key })).concat([says("working")]),
          child: [calls("qa", "ask-user", { why: "first question" }), calls("qb", "ask-user", { why: "second question" })],
          woken: [says("first heard"), says("second heard")],
        },
        hold: (who, nth) => who !== "child" ? undefined : nth === 0 ? first.promise : second.promise,
      });
      const started: Run[] = [];
      let app!: Awaited<ReturnType<typeof boot>>;
      const port = appPort(started, () => app);
      app = await boot(host, { allowTools: true, ...(budget === "bounded" && { config: { waits: { maxConditions: 1 } } }),
        collaborationHost: { ...port, async startContinuation(request) {
        if (!started.length) {
          second.resolve();
          await waitUntil(() => app.runtime.subagents.list().every(child => app.runtime.effects.pendings.openOf(child.session.id).length === 1));
        }
        return port.startContinuation!(request);
      } } });
      const { runtime, session, rootRef, start } = app;
      try {
        const at = await bound(runtime, session);
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "questions", mode: "build" } });
        expect((await terminal(run)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
        first.resolve();
        await waitUntil(() => started.length >= 2);
        expect((await terminal(started[1]!)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
        expect(started).toHaveLength(2);
        const observed = runtime.waits.list().flatMap(w => w.observations.flatMap(o => o.source?.ref ?? []));
        expect(observed.sort()).toEqual(runtime.subagents.list().map(child => runtime.effects.pendings.openOf(child.session.id)[0]!.ref.id).sort());
      } finally { first.resolve(); second.resolve(); await runtime.shutdown(); }
    });

    it("RR-06 三个后台孩子先后结束：全部结束才叫醒一次，那一跑同时带着三份回报", async () => {
      const ends = [deferred(), deferred(), deferred()];
      const { host, bodies } = routedHost({
        script: {
          parent: ["A", "B", "C"].map(key => dispatchChild({ background: true, idempotencyKey: `kid-${key}`, instruction: `CHILD: ${key}` })).concat([says("parent is done for now")]),
          child: [says("CHILD result: first"), says("CHILD result: second"), says("CHILD result: third")],
          woken: [says("all of them are in")],
        },
        hold: (who, nth) => (who === "child" ? ends[nth]!.promise : undefined),
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-three", mode: "build" } });
      expect((await terminal(run)).type).toBe("completed");
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed" && bodies.filter(one => one.who === "child").length === 3);
      expect(runtime.waits.get(stepOf(runtime, at.collaboration).wait!.ref.id)?.on).toHaveLength(3);
      for (const [index, one] of ends.entries()) {
        expect(started).toHaveLength(0);
        one.resolve();
        await waitUntil(() => runtime.subagents.list().filter(child => child.state === "completed").length === index + 1);
        await settleTick();
      }
      await waitUntil(() => started.length === 1);
      expect((await terminal(started[0]!)).type).toBe("completed");
      await settleTick();
      expect(started).toHaveLength(1);
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      for (const word of ["first", "second", "third"]) expect(wokenBody.split(`CHILD result: ${word}`)).toHaveLength(2);
      expect(runtime.ledgerFailures).toEqual([]);
      await runtime.shutdown();
    });

    it("RR-06 一个孩子把步骤报成做不下去就先叫醒，哪怕它那一跑正常收了工，另一个还在跑", async () => {
      const first = deferred(), second = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: ["A", "B"].map(key => dispatchChild({ background: true, idempotencyKey: key, instruction: "CHILD: " + key })).concat([says("delegated")]),
          child: [says("I have no access to the repository"), says("later proof")],
          woken: [says("one is blocked"), says("both are in")],
        },
        hold: (who, nth) => who !== "child" ? undefined : nth === 0 ? first.promise : second.promise,
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host);
      try {
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "one-blocked", mode: "build" } });
        expect((await terminal(run)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed" && bodies.filter(item => item.who === "child").length === 2);
        const child = runtime.subagents.list()[0]!;
        const { board, node, generation } = child.authority!;
        await runtime.boards.report({ ref: board, expectedVersion: runtime.boards.get(board).version, nodeId: node,
          by: undefined, session: child.session, note: "no access", atMs: 1, to: "blocked", scope: { node, generation } });
        first.resolve();
        await waitUntil(() => started.length === 1);
        expect(runtime.waits.list()[0]).toMatchObject({ state: "failed", observations: [{ status: "failed" }, { status: "pending" }] });
        expect((await terminal(started[0]!)).type).toBe("completed");
        // What it said of the block is in that round, once.
        expect(bodies.find(item => item.who === "woken")!.body.split("I have no access to the repository")).toHaveLength(2);
      } finally { first.resolve(); second.resolve(); await runtime.shutdown(); }
    });

    it("子 Agent 自己再往后台派：收工之后没有人叫它回来，工具照实说", async () => {
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ tools: ["dispatch-subagent"] }), says("done")],
          child: [calls("d1", "dispatch-subagent", { instruction: "CHILD: deeper", tools: [], idempotencyKey: "deep", background: true }), says("ok"), says("ok")],
          woken: [],
        },
      });
      const { runtime, rootRef, start, at } = await bootWithApp(host);
      try {
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "nested", mode: "build" } });
        expect((await terminal(run)).type).toBe("completed");
        const told = bodies.filter(item => item.who === "child").map(item => item.body).join("\n");
        expect(told).toContain("collect its result with await-subagents before you finish");
        expect(told).not.toContain("After your turn ends you go on");
      } finally { await runtime.shutdown(); }
    });

    it.each(["at-reply", "step-first"] as const)("RR-06 一个孩子失败就先叫醒，另一个在那一轮回复时交回：结果另行唤醒且只交付一次 %s", async timing => {
      const first = deferred(), second = deferred(), replying = deferred(), finish = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: ["A", "B"].map(key => dispatchChild({ background: true, idempotencyKey: key, instruction: "CHILD: " + key })).concat([says("delegated")]),
          child: [undefined as never, says("later proof")],
          woken: [says("one failed"), says("both arrived")],
        },
        hold(who, nth) {
          if (who === "child") return nth === 0 ? first.promise : second.promise;
          if (who === "woken" && nth === 0) { replying.resolve(); return finish.promise; }
        },
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host);
      try {
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "two-turns", mode: "build" } });
        expect((await terminal(run)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
        first.resolve();
        await replying.promise;
        if (timing === "step-first") {
          const child = runtime.subagents.list().find(item => item.state === "running")!;
          const { board, node, generation } = child.authority!;
          await runtime.boards.report({ ref: board, expectedVersion: runtime.boards.get(board).version, nodeId: node,
            by: undefined, session: child.session, note: "verified", atMs: 1, to: "succeeded", scope: { node, generation } });
          finish.resolve();
          expect((await terminal(started[0]!)).type).toBe("completed");
          await waitUntil(() => runtime.waits.list().length === 2);
          expect(runtime.waits.list()[1]!.state).toBe("waiting");
          expect(started).toHaveLength(1);
          second.resolve();
        } else {
          second.resolve();
          await waitUntil(() => runtime.subagents.list().every(item => item.state !== "running"));
          finish.resolve();
        }
        await waitUntil(() => started.length >= 2);
        expect((await terminal(started[1]!)).type).toBe("completed");
        const answers = bodies.filter(item => item.who === "woken");
        expect(answers).toHaveLength(2);
        expect(answers[0]!.body).not.toContain("later proof");
        expect(answers[1]!.body.split("later proof")).toHaveLength(2);
        expect(await sessionCommands(at.session).pendingInjections()).toHaveLength(0);
        expect(runtime.ledgerFailures).toEqual([]);
      } finally { first.resolve(); second.resolve(); finish.resolve(); await runtime.shutdown(); }
    });

    it("RR-06 仅撤销先报板的子任务时，另一项的正文仍能唤醒派出方", async () => {
      const first = deferred(), second = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: ["A", "B"].map(key => dispatchChild({ background: true, idempotencyKey: key, instruction: "CHILD: " + key })).concat([says("delegated")]),
          child: [says("withdrawn result"), says("remaining evidence")],
          woken: [says("result received")],
        },
        hold: (who, nth) => who !== "child" ? undefined : nth === 0 ? first.promise : second.promise,
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host);
      try {
        const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "withdraw-after-step", mode: "build" } });
        expect((await terminal(run)).type).toBe("completed");
        await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed" && bodies.filter(item => item.who === "child").length === 2);
        const child = runtime.subagents.list()[0]!;
        const { board, node, generation } = child.authority!;
        await runtime.boards.report({ ref: board, expectedVersion: runtime.boards.get(board).version, nodeId: node,
          by: undefined, session: child.session, note: "verified", atMs: 1, to: "succeeded", scope: { node, generation } });
        const cancelling = runtime.subagents.cancel(child.ref);
        first.resolve();
        await cancelling;
        await waitUntil(() => runtime.subagents.get(child.ref)?.state === "cancelled");
        await waitUntil(() => runtime.waits.list()[0]!.observations[0]?.status !== "pending");
        expect(runtime.waits.list()[0]!.state).toBe("waiting");
        expect(started).toHaveLength(0);
        second.resolve();
        await waitUntil(() => started.length === 1);
        expect((await terminal(started[0]!)).type).toBe("completed");
        expect(bodies.find(item => item.who === "woken")!.body).toContain("remaining evidence");
      } finally { first.resolve(); second.resolve(); await runtime.shutdown(); }
    });

    it("RR-06 孩子在父亲最后一轮里结束（没被提醒过）：收工后照样叫醒，那一跑带它的回报一次", async () => {
      const childEnded = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true }), says("nothing more to do")],
          child: [says("CHILD result: ended during the last turn")],
          woken: [says("got it")],
        },
        hold: (who, nth) => (who === "parent" && nth === 1 ? childEnded.promise : undefined),
      });
      const { runtime, rootRef, start, started, at } = await bootWithApp(host);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-late", mode: "build" } });
      run.subscribe((event) => { if (event.type === "subagent-ended") childEnded.resolve(); });
      expect((await terminal(run)).type).toBe("completed");
      await waitUntil(() => started.length === 1);
      expect((await terminal(started[0]!)).type).toBe("completed");
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(wokenBody.split("CHILD result: ended during the last turn").length - 1).toBe(1);
      expect(wokenBody).toContain("the wait on your step is over");
      expect(runtime.ledgerFailures).toEqual([]);
      await runtime.shutdown();
    });

    it("RR-07 孩子在父跑期间问的、到收工时还开着的问题：收工后照样叫醒", async () => {
      let bodiesRef: { who: Who }[] = [];
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ background: true, tools: ["ask-user"] }), says("parent is done for now")],
          child: [calls("q1", "ask-user", { why: "CHILD asks early" })],
          woken: [says("I see the early question")],
        },
        // The parent's last turn waits until the child has asked.
        hold: (who, nth) => (who === "parent" && nth === 1 ? waitUntil(() => bodiesRef.some((one) => one.who === "child")).then(settleTick) : undefined),
      });
      bodiesRef = bodies;
      const { runtime, rootRef, start, started, at } = await bootWithApp(host, true);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-early", mode: "build" } });
      const first = await terminal(run);
      if (first.type === "failed") throw new Error(`parent failed: ${first.error.code} ${first.error.message}`);
      await waitUntil(() => started.length === 1);
      const woke = await terminal(started[0]!);
      if (woke.type === "failed") throw new Error(`woken run failed: ${woke.error.code} ${woke.error.message}`);
      expect(bodies.find((one) => one.who === "woken")?.body ?? "").toMatch(/satisfied \(asks question [^)]+\)/);
      await runtime.shutdown();
    });

    it("孩子那一步先做完、孩子的跑还没说完：接续等孩子说完、回报进了会话才请 App 起跑", async () => {
      const childTalks = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ yield: true, node: "kid" })],
          child: [says("CHILD result: the last word")],
          woken: [says("continuing")],
        },
        hold: (who) => (who === "child" ? childTalks.promise : undefined),
      });
      const started: Run[] = [];
      let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
      const collaborationHost: CollaborationHost = {
        admitDispatch: async () => ({ admit: true }),
        startContinuation: async ({ continuation, scope }) => {
          const target = await app.runtime.sessions.open(continuation.target.session);
          const next = await app.runtime.startAgentRun({ session: target!, collaboration: { board: scope.board, node: scope.node }, rootRef: app.rootRef,
            start: { ...app.start, messages: [{ role: "user", text: "go on" }] }, agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
          started.push(next.run);
          return { run: next.run.ref };
        },
      };
      const { runtime, rootRef, session, start } = await boot(host, { collaborationHost });
      app = { runtime, rootRef, start };
      const at = await bound(runtime, session);
      const ref = mintRef("task-board", at.collaboration.board);
      await runtime.boards.add({ ref, expectedVersion: runtime.boards.get(ref).version, nodes: [{ id: "kid", title: "kid", dependsOn: [], onFailure: "block-for-human", parent: "root", assignee: session.ref }]});
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-early", mode: "build" } });
      expect((await terminal(run)).type).toBe("completed");
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed" && stepOf(runtime, { board: at.collaboration.board, node: "kid" }).state === "running");
      // The child's step is done (the App says so) while the child is still talking.
      await runtime.boards.transition({ ref, nodeId: "kid", to: "succeeded" });
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "eligible");
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(started).toHaveLength(0);
      childTalks.resolve();
      await waitUntil(() => started.length === 1);
      expect((await terminal(started[0]!)).type).toBe("completed");
      const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
      expect(wokenBody).toContain("CHILD result: the last word");
      expect(runtime.ledgerFailures).toEqual([]);
      await runtime.shutdown();
    });

    it("没有 App 的起跑口：接续停在 eligible，Runtime 不起跑；孩子的回报与等待结束进下一轮，App 用请求键起的那一跑看得见，接续记 started", async () => {
      const parentDone = deferred();
      const { host, bodies } = routedHost({
        script: {
          parent: [dispatchChild({ yield: true })],
          child: [says("CHILD result: two checks passed")],
          // The router names the round whose task is "go on" the woken one: here the App starts it itself.
          woken: [says("integrated the child's result")],
        },
        hold: (who) => (who === "child" ? parentDone.promise : undefined),
      });
      const { runtime, rootRef, session, start } = await boot(host);
      const at = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-app", mode: "build" } });
      const end = await terminal(run);
      const yielded = (end as { yielded?: readonly ExactRef<"subagent">[] }).yielded ?? [];
      expect(yielded).toHaveLength(1);
      parentDone.resolve();
      await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "eligible");
      await waitUntil(() => runtime.subagents.get(yielded[0]!)?.state === "completed");
      await settleTick(); // Give an unsolicited continuation the same chance to start.
      expect(await reportAndNotice(session)).toHaveLength(2);
      expect(runtime.ledgerFailures).toEqual([]);
      expect(bodies.filter((one) => one.who === "woken")).toHaveLength(0);
      const continuation = stepOf(runtime, at.collaboration).continuation!;
      // The App starts the continuation itself, under its request key; the report reaches that round once.
      const next = await runtime.startAgentRun({ session, collaboration: at.collaboration, rootRef, start: { ...start, messages: [{ role: "user", text: "go on" }] },
        agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
      expect((await terminal(next.run)).type).toBe("completed");
      const carried = bodies.filter((one) => one.who === "woken");
      expect(carried).toHaveLength(1);
      expect(carried[0]!.body).toContain("CHILD result: two checks passed");
      expect(carried[0]!.body).toContain("the wait on your step is over");
      expect(carried[0]!.body).toContain('"go on"');
      expect(await sessionCommands(session).pendingInjections()).toHaveLength(0);
      const after = stepOf(runtime, at.collaboration).continuation;
      expect([after?.state, after?.run?.id]).toEqual(["started", next.run.ref.id]);
      await runtime.shutdown();
    });

    it("孩子失败也不回空：前台回报带终态、错误码和可续跑引用", async () => {
      const { host } = routedHost({
        script: { parent: [dispatchChild({}), says("seen it")], child: [], woken: [] },
      });
      const { runtime, rootRef, session, start } = await boot(host);
      const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "p4", mode: "build" } });
      const seen: ModelEvent[] = [];
      run.subscribe((event) => seen.push(event));
      expect((await terminal(run)).type).toBe("completed");
      const text = (seen.find((one) => one.type === "tool-result") as { text: string }).text;
      expect(text).toMatch(/^subagent failed [A-Z_]+:/);
      const handle = runtime.subagents.list()[0]!;
      expect(text).toContain(`resume: subagent ${handle.ref.id} session ${handle.session.id} run ${handle.run.id}`);
      await runtime.shutdown();
    });
  });

  describe("写回本身（窄口直测）", () => {
    const handleOf = (): SubagentHandle => ({
      ref: mintRef("subagent", "s1"),
      key: "p.k",
      parent: "p",
      parentSession: mintRef("session", "parent"),
      parentRun: mintRef("run", "r1"),
      session: mintRef("session", "child"),
      run: mintRef("run", "r2"),
      state: "completed",
      startedAtMs: 0,
    });
    const report: SubagentReport = {
      sessionRef: mintRef("session", "child"),
      state: "completed",
      summary: "did it",
      refs: [],
      terminal: true,
    };
    function harness(input: { running: boolean; failFirstWrite?: boolean }) {
      const sent: string[] = [];
      const accepted: string[] = [];
      const failures: string[] = [];
      let next = 0;
      const delivery = createDeliveryBox({ newId: () => `e${++next}`, canReceive: () => true });
      const wb = createSubagentWriteback({
        delivery: {
          ...delivery,
          receiveInjection: (env, now) => {
            const before = delivery.list().length;
            const result = delivery.receiveInjection(env, now);
            if (delivery.list().length > before) sent.push(env.body);
            return result;
          },
        },
        parentSession: mintRef("session", "parent"),
        readClock: async () => ({ wallTimeMs: 1 }),
        acceptInjection: async (envelope) => {
          if (input.failFirstWrite && failures.length === 0) throw new Error("temporary write failure");
          if (delivery.get(envelope).state === "delivered") delivery.respond(envelope, true, 1);
          accepted.push(envelope.id);
        },
        onFailure: (what) => void failures.push(what),
      });
      return { wb, sent, accepted, failures };
    }

    it("零保留额度下子任务写回只落自己的状态，显式排空才回收其他消息正文", async () => {
      const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
        config: { delivery: { maxTerminalCount: 0 } } });
      try {
        const parent = (await bound(runtime)).session, child = (await bound(runtime)).session;
        const mail = runtime.delivery;
        const sent = await mail.post({ from: parent.ref, to: child.ref, kind: "request", body: "outside", idempotencyKey: "outside" });
        await mail.acknowledge({ envelope: sent.ref, recipient: sent.to, action: "complete" });
        const delivery = deliveryOwner(runtime);
        const writer = createSubagentWriteback({ delivery, parentSession: parent.ref, readClock: async () => ({ wallTimeMs: 1 }),
          acceptInjection: envelope => acceptSessionInjection({ delivery, session: parent, envelope, nowMs: 1 }),
          onFailure: (_, error) => { throw error; } });
        await writer.onChildSettled({ ...handleOf(), parentSession: parent.ref, session: child.ref }, { ...report, sessionRef: child.ref });
        expect((await sessionCommands(parent).pendingInjections()).length).toBe(1);
        expect(mail.get(sent.ref).body).toBe("outside");
        await mail.flush();
        expect(mail.get(sent.ref).payloadReleased).toBe(true);
      } finally { await runtime.shutdown(); }
    });

    it.each([false, true])("SAI-07: writeback and continuation retain one envelope across restart; continuation first=%s", async continuationFirst => {
      const host = createMemoryHost();
      let runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
      const parent = (await bound(runtime)).session, child = (await bound(runtime)).session;
      const handle = { ...handleOf(), parentSession: parent.ref, session: child.ref };
      const original = { ...report, sessionRef: child.ref };
      const payload = subagentResultMaterial(handle, original);
      const senders = (owner: Runtime, target: Session) => {
        const wb = createSubagentWriteback({ delivery: deliveryOwner(owner), parentSession: parent.ref, readClock: async () => ({ wallTimeMs: 1 }),
          acceptInjection: envelope => acceptSessionInjection({ delivery: deliveryOwner(owner), session: target, envelope, nowMs: 1 }),
          onFailure: (_, error) => { throw error; } });
        const material = createContinuationMaterial({ delivery: deliveryOwner(owner), sessions: owner.sessions,
          access: { authorize: async () => () => {}, effect: async (_session, write) => write(() => {}) }, clockMs: async () => 1 });
        return [() => wb.onChildSettled(handle, original), () => material(parent.ref, payload.key, payload.text, payload.from, payload.attachments)];
      };
      const paths = senders(runtime, parent);
      for (const i of continuationFirst ? [1, 0] : [0, 1]) await paths[i]!();
      expect(runtime.delivery.list()).toHaveLength(1);
      expect((await sessionCommands(parent).pendingInjections())).toHaveLength(1);
      const accepted = runtime.delivery.list()[0]!;
      expect(accepted.attachments).toContainEqual({ kind: "subagent-result", id: "r2", version: 1, summary: "did it" });
      await runtime.shutdown();
      runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
      try {
        const reopened = (await runtime.sessions.open(parent.ref))!;
        for (const send of senders(runtime, reopened)) await send();
        expect(runtime.delivery.list()).toHaveLength(1);
        expect(runtime.delivery.get(accepted.ref).attachments).toEqual(accepted.attachments);
        expect(await sessionCommands(reopened).pendingInjections()).toHaveLength(1);
      } finally { await runtime.shutdown(); }
    });

    it("父跑还在跑：结果立即交原 Session 注入区，在下一模型边界消费", async () => {
      const h = harness({ running: true });
      await h.wb.onChildSettled(handleOf(), report);
      expect(h.sent).toHaveLength(1);
      expect(h.accepted).toHaveLength(1);
    });

    it("父跑已经收工（让出、取消、失败都一样）：报告进下一轮，不起任何一跑", async () => {
      const h = harness({ running: false });
      await h.wb.onChildSettled(handleOf(), report);
      expect(h.sent).toHaveLength(1);
      expect(h.accepted).toHaveLength(1);
      expect(h.failures).toEqual([]);
    });

    it("同一个孩子只写回一次", async () => {
      const h = harness({ running: false });
      await h.wb.onChildSettled(handleOf(), report);
      await h.wb.onChildSettled(handleOf(), report);
      expect(h.sent).toHaveLength(1);
    });

    it("SAI-07: a later attempt of the same child reports once with its own Run", async () => {
      const h = harness({ running: false });
      const first = handleOf();
      const next = { ...first, run: mintRef("run", "continued-run") };
      await h.wb.onChildSettled(first, report);
      await h.wb.onChildSettled(next, { ...report, summary: "follow-up result" });
      await h.wb.onChildSettled(next, { ...report, summary: "follow-up result" });
      expect(h.sent).toHaveLength(2);
      expect(h.sent[0]).toContain(`run ${first.run.id}`);
      expect(h.sent[1]).toContain("follow-up result");
      expect(h.sent[1]).toContain("run continued-run");
    });

    it("同一个写回器失败后可补投，成功后再次通知不重复写", async () => {
      const h = harness({ running: false, failFirstWrite: true });
      await h.wb.onChildSettled(handleOf(), report);
      expect(h.failures).toEqual(["subagent-writeback"]);
      expect(h.accepted).toEqual([]);
      await h.wb.onChildSettled(handleOf(), report);
      await h.wb.onChildSettled(handleOf(), report);
      expect(h.accepted).toHaveLength(1);
      expect(h.sent).toHaveLength(1);
    });

    it("SAI-07: consecutive attempts remain available before the running parent consumes either", async () => {
      const state = { running: true };
      const h = harness(state);
      const first = handleOf();
      const second = { ...first, run: mintRef("run", "next") };
      await h.wb.onChildSettled(first, report);
      await h.wb.onChildSettled(second, { ...report, summary: "second result" });
      expect(h.sent).toHaveLength(2);
      expect(h.sent[0]).toContain(`run ${first.run.id}`);
      expect(h.sent[1]).toContain("second result");
      expect(h.accepted).toHaveLength(2);
      await h.wb.flush();
      expect(h.accepted).toHaveLength(2);
    });
  });
});

describe("subagent-continue", () => {
  const APP = { appId: "prologue.continue", appVersion: "0.1.0" };

  const dispatch = (args: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const says = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const finished = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<void>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });

  describe("继续一个已经结束的子代理", () => {
    it("**续跑是同一子任务的新尝试，权限不越过原来那份；宽了就拒**", { timeout: 30_000 }, async () => {
      const runtime = await createRuntime({
        app: APP,
        host: createMemoryHost({ network: { model: true }, script: { turns: [
          dispatch({ instruction: "read something", idempotencyKey: "c1", tools: ["read"] }),
          says("first attempt"),
          says("parent done"),
          says("continued"),
          says("second attempt done"),
        ] } }),
        network: { model: true },
        preset: "local-agent",
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run: started } = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
          credentialRef: cred.ref, messages: [{ role: "user", text: "get help" }],
        },
        agent: { idempotencyKey: "parent", mode: "build" },
      });
      await finished(started);
      // 孩子的终态投影在父亲的 Run 收工之后才落地：等它一下，不假设同一拍。
      for (let i = 0; i < 200 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const child = runtime.subagents.list()[0];
      expect(child).toBeDefined();
      expect(child?.state).toBe("completed");
      expect(child?.attempts).toHaveLength(1);
      expect(child?.tools).toEqual(["read", "board-read", "board-report"]);

      const model = {
        protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary", credentialRef: cred.ref,
      };
      // 宽于原来的名单：拒，不静默削。
      await expect(runtime.subagents.continue({
        child: child!.ref,
        start: { ...model, messages: [{ role: "user", text: "carry on" }] },
        agent: { idempotencyKey: "cont-wide", mode: "build", toolNames: ["read", "write"] },
      })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });

      const continued = await runtime.subagents.continue({
        child: child!.ref,
        start: { ...model, messages: [{ role: "user", text: "carry on" }] },
        agent: { idempotencyKey: "cont-1", mode: "build", toolNames: ["read"] },
      });
      // 同一个子会话，新的一跑。
      expect(continued.run.ref.id).not.toBe(child!.run.id);
      const after = runtime.subagents.get(child!.ref);
      expect(after?.state).toBe("running");
      expect(after?.attempts).toHaveLength(2);
      expect(after?.attempts?.[0]?.id).toBe(child!.run.id);
      expect(after?.attempts?.[1]?.id).toBe(continued.run.ref.id);
      // 仍在跑时再续跑：拒。
      await expect(runtime.subagents.continue({
        child: child!.ref,
        start: { ...model, messages: [{ role: "user", text: "again" }] },
        agent: { idempotencyKey: "cont-2", mode: "build", toolNames: ["read"] },
      })).rejects.toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });
      await finished(continued.run);
      // 续跑这一跑的终态和派出那一跑一样，等板上那一步交还之后才落进登记表（113-7 G2）。
      await vi.waitFor(() => expect(runtime.subagents.get(child!.ref)?.state).toBe("completed"));
      // 名单不给就沿用派出时那一份；网络比原来宽（父亲没开 web）就拒，不静默削。
      const third = await runtime.subagents.continue({
        child: child!.ref,
        start: { ...model, messages: [{ role: "user", text: "once more" }] },
        agent: { idempotencyKey: "cont-3", mode: "build" },
      });
      await finished(third.run);
      await vi.waitFor(() => expect(runtime.subagents.get(child!.ref)?.state).toBe("completed"));
      await expect(runtime.subagents.continue({
        child: child!.ref,
        start: { ...model, messages: [{ role: "user", text: "wider net" }] },
        agent: { idempotencyKey: "cont-4", mode: "build", network: { model: true, web: true } },
      })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await runtime.shutdown();
    });
  });
});

describe("subagent-continuation-safety", () => {
  const APP = { appId: "prologue.continuation-safety", appVersion: "0.1.0" };
  const dispatch = (args: Record<string, unknown>) => ({ frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const calls = (name: string, args: Record<string, unknown>) => ({ frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"t-${name}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const says = (text: string) => ({ frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const finished = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<void>((resolve) => {
    run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(); });
  });

  async function setup(turns: readonly { frames: readonly string[] }[]) {
    // The queue stays open: a test may append the next turn once it knows the board it answers on.
    const queue = turns.map(one => ({ frames: [...one.frames] }));
    const host = createMemoryHost({ network: { model: true }, script: { turns: queue } });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { session, collaboration } = await bound(runtime);
    const start = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
      credentialRef: cred.ref, messages: [{ role: "user" as const, text: "parent task" }] };
    const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
    async function dispatchChild(extra: Record<string, unknown> = {}) {
      const { run } = await runtime.startAgentRun({ session, rootRef: grant.ref, collaboration, start,
        agent: { idempotencyKey: `p-${Math.random()}`, mode: "build", toolNames: ["read", "dispatch-subagent"], ...extra } });
      await finished(run);
      for (let i = 0; i < 200 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) await new Promise(r => setTimeout(r, 5));
      return runtime.subagents.list()[0]!;
    }
    return { runtime, session, grant, collaboration, start, model, dispatchChild, clock: host.clock, queue };
  }

  describe("续跑的状态机与并发", () => {
    it("**两个并发续跑只开一跑**：第二次在起跑前就被拒，登记表不多一次尝试", { timeout: 30_000 }, async () => {
      const ctx = await setup([
        dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
        says("first"),
        says("one"), says("two"),
      ]);
      const child = await ctx.dispatchChild();
      const model = ctx.model;
      const [a, b] = await Promise.allSettled([
        ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "k1", mode: "build" } }),
        ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "y" }] }, agent: { idempotencyKey: "k2", mode: "build" } }),
      ]);
      const after = ctx.runtime.subagents.get(child.ref);
      expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
      expect(after?.attempts).toHaveLength(2);
      const rejection = [a, b].find(one => one.status === "rejected") as PromiseRejectedResult;
      expect(rejection.reason).toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });
      await ctx.runtime.shutdown();
    });

    it("**同一幂等键再来一次是一次新尝试**：两跑各有自己的引用，不合并", { timeout: 30_000 }, async () => {
      const ctx = await setup([
        dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
        says("first"), says("same"), says("same"),
      ]);
      const child = await ctx.dispatchChild();
      const model = ctx.model;
      ctx.clock.advance(1000);
      const one = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "dup", mode: "build" } });
      // SAI-06/08: each continuation returns the original frozen policy, readable through the public API.
      expect(await ctx.runtime.loadPolicySnapshot(one.policy.ref.id)).toMatchObject({ ref: one.policy.ref, fingerprint: one.policy.fingerprint, rules: one.policy.rules, posture: one.policy.posture });
      expect(one.policy.takenAtMs).toBe(ctx.clock.read().wallTimeMs);
      await finished(one.run);
      await vi.waitFor(() => expect(ctx.runtime.subagents.get(child.ref)?.state).toBe("completed"));
      ctx.clock.advance(1000);
      const two = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "dup", mode: "build" } }).catch(error => error);
      const after = ctx.runtime.subagents.get(child.ref);
      expect(two).not.toBeInstanceOf(Error);
      expect(await ctx.runtime.loadPolicySnapshot(two.policy.ref.id)).toMatchObject({ ref: two.policy.ref, fingerprint: two.policy.fingerprint, rules: two.policy.rules, posture: two.policy.posture });
      expect(two.policy.takenAtMs).toBe(one.policy.takenAtMs + 1000);
      expect(two.policy.ref).toEqual(one.policy.ref); // Identical policy content shares a fingerprint, not the freezing time.
      expect((two as { run: { ref: { id: string } } }).run.ref.id).not.toBe(one.run.ref.id);
      expect(after?.attempts).toHaveLength(3);
      await ctx.runtime.shutdown();
    });

    it("**续跑中取消掐的是新一跑**，不是已经结束的那一跑", { timeout: 30_000 }, async () => {
      const ctx = await setup([
        dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
        says("first"),
        calls("ask-user", { why: "wait" }),
      ]);
      const child = await ctx.dispatchChild();
      const model = ctx.model;
      const started = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "cancel-me", mode: "build" } });
      for (let i = 0; i < 200 && !(ctx.runtime.subagents.get(child.ref)?.state === "running"); i += 1) await new Promise(r => setTimeout(r, 5));
      await ctx.runtime.subagents.cancel(child.ref);
      expect(ctx.runtime.subagents.get(child.ref)?.state).toBe("cancelled");
      await finished(started.run);
      await ctx.runtime.shutdown();
    });
  });

  describe("续跑的收窄面", () => {
    it("**宽一维就拒**：模式、沙箱、记忆都不许比派出时宽；收窄至 read-only、预算、挂载可为新一跑重设", { timeout: 30_000 }, async () => {
      const ctx = await setup([
        dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
        says("first"),
        says("parent-1-done"),
        says("narrowed"),
        says("again"),
        dispatch({ instruction: "ro child", idempotencyKey: "c2", tools: ["read"] }),
        says("ro-first"),
        says("parent-2-done"),
      ]);
      const child = await ctx.dispatchChild();
      const model = ctx.model;
      const attempt = (agent: Record<string, unknown>) => ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { mode: "build", ...agent } as never });
      // build → read-only 是收窄（V-P1-01），应当放行；未知/已移除模式仍拒。
      await expect(attempt({ mode: "ask" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await expect(attempt({ mode: "build", sandbox: "danger-full-access" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      // 记忆不比派出时宽：派出时不读，续跑点名要读或要写都是扩权。
      await expect(attempt({ idempotencyKey: "mem", mode: "build", memory: { recall: true, write: false } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await expect(attempt({ idempotencyKey: "mem-w", mode: "build", memory: { recall: false, write: true } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      // Guardrails and the working directory stay as dispatched.
      await expect(attempt({ mode: "build", guardrailNames: [] })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await expect(attempt({ mode: "build", workingDirectory: "src" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      const narrowed = await attempt({ idempotencyKey: "narrow-ro", mode: "read-only" });
      await finished(narrowed.run);
      for (let i = 0; i < 200 && ctx.runtime.subagents.get(child.ref)?.state === "running"; i += 1) await new Promise(r => setTimeout(r, 5));
      // Budget and mounts belong to the new attempt (App-trusted); its own start clamps them.
      const renewed = await attempt({ idempotencyKey: "renewed", mode: "build", budget: { maxTurns: 3 }, mount: { sources: [], artifacts: [] } });
      await finished(renewed.run);
      // 派出为 read-only 的孩子不能扩权续跑为 build。
      const { run: roParent } = await ctx.runtime.startAgentRun({
        session: ctx.session, rootRef: ctx.grant.ref, collaboration: ctx.collaboration, start: ctx.start,
        agent: { idempotencyKey: `p-ro-${Math.random()}`, mode: "read-only", toolNames: ["read", "dispatch-subagent"] },
      });
      await finished(roParent);
      const roChild = ctx.runtime.subagents.list().find((one) => one.key.endsWith("c2"))!;
      for (let i = 0; i < 200 && ctx.runtime.subagents.get(roChild.ref)?.state === "running"; i += 1) await new Promise(r => setTimeout(r, 5));
      await expect(ctx.runtime.subagents.continue({
        child: roChild.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "widen-build", mode: "build" },
      })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await ctx.runtime.shutdown();
    });
  });

  describe("续跑落在原来那一步上（113-7 G2）", () => {
    const stepOf = (ctx: Awaited<ReturnType<typeof setup>>, child: SubagentHandle) => {
      const authority = ctx.runtime.subagents.get(child.ref)!.authority!;
      const node = () => ctx.runtime.boards.get(authority.board).nodes.find(one => one.id === authority.node);
      return { authority, node };
    };
    const continueWith = (ctx: Awaited<ReturnType<typeof setup>>, child: SubagentHandle, key: string, extra: Record<string, unknown> = {}) =>
      ctx.runtime.subagents.continue({ child: child.ref, start: { ...ctx.model, messages: [{ role: "user", text: "carry on" }] }, agent: { idempotencyKey: key, mode: "build" }, ...extra });
    const settled = async (ctx: Awaited<ReturnType<typeof setup>>, child: SubagentHandle) =>
      vi.waitFor(() => expect(ctx.runtime.subagents.get(child.ref)?.state).not.toBe("running"));
    /** What each continuation reported, in order (the registry's `settled` events). */
    const reportsOf = (ctx: Awaited<ReturnType<typeof setup>>) => {
      const seen: SubagentReport[] = [];
      ctx.runtime.subagents.subscribe((event) => { if (event.type === "settled") seen.push(event.report); });
      return seen;
    };

    it("**续跑的尝试在板上看得见**：同一步、新一代、交回孩子，尝试记着这一跑；前一代的迟到写被拒，板不动", { timeout: 30_000 }, async () => {
      const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done"), says("again")]);
      const child = await ctx.dispatchChild();
      const { authority, node } = stepOf(ctx, child);
      const earlier = node()!;
      // The first attempt ended without finishing the step: it went back to the dispatcher.
      expect(earlier.assignee).toMatchObject({ kind: "session", id: ctx.session.ref.id });
      const continued = await continueWith(ctx, child, "visible");
      await finished(continued.run);
      await settled(ctx, child);
      const now = node()!;
      expect(now.generation).toBeGreaterThan(earlier.generation);
      expect(now.attempts).toHaveLength(earlier.attempts.length + 1);
      expect(now.attempts.slice(0, earlier.attempts.length)).toEqual(earlier.attempts);
      const attempt = now.attempts.at(-1)!;
      expect(attempt.run?.id).toBe(continued.run.ref.id);
      expect(attempt.session.id).toBe(child.session.id);
      expect(now.reports.some(one => one.note === "the app continued this subtask")).toBe(true);
      // Unfinished again: back with the dispatcher, and the registry knows where the step is now.
      expect(now.assignee).toMatchObject({ kind: "session", id: ctx.session.ref.id });
      expect(ctx.runtime.subagents.get(child.ref)?.authority?.generation).toBe(now.generation);
      // A late write carrying the first attempt's generation changes nothing.
      const board = ctx.runtime.boards.get(authority.board);
      await expect(ctx.runtime.boards.report({ ref: authority.board, expectedVersion: board.version, nodeId: authority.node, by: undefined,
        session: child.session, note: "late", atMs: 1, to: "succeeded", scope: { node: authority.node, generation: earlier.generation } }))
        .rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
      expect(ctx.runtime.boards.get(authority.board)).toEqual(board);
      await ctx.runtime.shutdown();
    });

    it("**续跑的那一跑里 board-report 报得进那一步**", { timeout: 30_000 }, async () => {
      const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done")]);
      const child = await ctx.dispatchChild();
      const { authority, node } = stepOf(ctx, child);
      const reports = reportsOf(ctx);
      const versionOf = (text: string) => Number(/at version (\d+)/.exec(text)?.[1]);
      ctx.queue.push(calls("board-read", { board: authority.board.id }));
      const continued = await continueWith(ctx, child, "report");
      let pushed = false;
      continued.run.subscribe((event) => {
        if (event.type !== "tool-result" || pushed) return;
        pushed = true;
        ctx.queue.push(calls("board-report", { board: authority.board.id, version: versionOf(event.text), node: authority.node, note: "continued and done", state: "succeeded" }), says("reported"));
      });
      await finished(continued.run);
      await settled(ctx, child);
      expect(pushed).toBe(true);
      const now = node()!;
      expect(now.state).toBe("succeeded");
      expect(now.reports.at(-1)?.note).toBe("continued and done");
      // A step the child finished stays with it.
      expect(now.assignee).toMatchObject({ kind: "session", id: child.session.id });
      expect(reports.at(-1)?.summary).toBe("reported");
      await ctx.runtime.shutdown();
    });

    it("**做成了的、失败了的都只在续跑这条路上重开**：新一代、回到没开工交给孩子，前面的尝试和进展都留着", { timeout: 30_000 }, async () => {
      for (const ended of ["succeeded", "failed"] as const) {
        const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done"), says("again")]);
        const child = await ctx.dispatchChild();
        const { authority, node } = stepOf(ctx, child);
        const reports = reportsOf(ctx);
        const human = { kind: "human" as const, id: "h" };
        for (const to of ["running", ended] as const) {
          await ctx.runtime.boards.report({ ref: authority.board, expectedVersion: ctx.runtime.boards.get(authority.board).version, nodeId: authority.node,
            by: undefined, human, override: true, note: to, atMs: 1, to });
        }
        const earlier = node()!;
        expect(earlier.state).toBe(ended);
        // The board's own retry still does not redo a finished step.
        if (ended === "succeeded") {
          await expect(ctx.runtime.boards.retry({ ref: authority.board, expectedVersion: ctx.runtime.boards.get(authority.board).version, nodeId: authority.node, atMs: 2 } as never))
            .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
        }
        const continued = await continueWith(ctx, child, `reopen-${ended}`);
        const reopened = node()!;
        expect(reopened.generation).toBeGreaterThan(earlier.generation);
        expect(reopened.reports.slice(0, earlier.reports.length)).toEqual(earlier.reports);
        expect(reopened.attempts.slice(0, earlier.attempts.length)).toEqual(earlier.attempts);
        await finished(continued.run);
        await settled(ctx, child);
        expect(node()!.attempts.at(-1)?.run?.id).toBe(continued.run.ref.id);
        expect(reports.at(-1)?.summary).toBe("again");
        await ctx.runtime.shutdown();
      }
    });

    it("**整张板取消之后续跑重开那一步**（问题 11）：新一代交回孩子，照常起跑", { timeout: 30_000 }, async () => {
      const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done"), says("after the cancel")]);
      const child = await ctx.dispatchChild();
      const { authority, node } = stepOf(ctx, child);
      const reports = reportsOf(ctx);
      await ctx.runtime.boards.cancelBoard({ ref: authority.board, expectedVersion: ctx.runtime.boards.get(authority.board).version });
      const cancelled = node()!;
      expect(cancelled.state).toBe("cancelled");
      const continued = await continueWith(ctx, child, "on-cancelled");
      expect(node()!.generation).toBeGreaterThan(cancelled.generation);
      expect(node()!.assignee).toMatchObject({ kind: "session", id: child.session.id });
      await finished(continued.run);
      await settled(ctx, child);
      expect(node()!.attempts.at(-1)?.run?.id).toBe(continued.run.ref.id);
      expect(ctx.runtime.subagents.get(child.ref)?.attempts).toHaveLength(2);
      expect(reports.at(-1)?.summary).toBe("after the cancel");
      await ctx.runtime.shutdown();
    });

    it("**做成了的那一步续跑没起来，还是做成了**：负责人照旧、只多一代，它上面的父步骤不被它挂住", { timeout: 30_000 }, async () => {
      const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done")]);
      const child = await ctx.dispatchChild();
      const { authority, node } = stepOf(ctx, child);
      const human = { kind: "human" as const, id: "h" };
      const report = (nodeId: string, to: "running" | "succeeded") => ctx.runtime.boards.report({ ref: authority.board,
        expectedVersion: ctx.runtime.boards.get(authority.board).version, nodeId, by: undefined, human, override: true, note: to, atMs: 1, to });
      for (const to of ["running", "succeeded"] as const) await report(authority.node, to);
      const earlier = node()!;
      await expect(continueWith(ctx, child, "refused", { history: "session", readOpening: async () => { throw new Error("opening unavailable"); } }))
        .rejects.toThrow("cannot be reliably attributed");
      const after = node()!;
      expect(after).toMatchObject({ state: "succeeded", assignee: earlier.assignee, generation: earlier.generation + 1, attempts: earlier.attempts });
      expect(after.reports.at(-1)?.note).toBe("the continuation did not start");
      expect(ctx.runtime.subagents.get(child.ref)?.authority?.generation).toBe(after.generation);
      // The step above it finishes: nothing under it is left unfinished.
      const above = after.parent!;
      if (ctx.runtime.boards.get(authority.board).nodes.find((one) => one.id === above)?.state !== "running") await report(above, "running");
      await report(above, "succeeded");
      expect(ctx.runtime.boards.get(authority.board).nodes.find((one) => one.id === above)?.state).toBe("succeeded");
      await ctx.runtime.shutdown();
    });

    it("**起跑时被拒**：那一步回到续跑之前（这里是在派出方手里），登记表记下新的一代，下一次核对得上；被拒那次一个请求都没发", { timeout: 30_000 }, async () => {
      const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("parent done"), says("after the refusal")]);
      const child = await ctx.dispatchChild();
      const { node } = stepOf(ctx, child);
      const reports = reportsOf(ctx);
      const expected = { parent: { session: child.parentSession, run: child.parentRun }, expectedRun: child.run };
      // The opening reader runs inside the start, after the step came back to the child.
      await expect(continueWith(ctx, child, "refused", { expected, history: "session", readOpening: async () => { throw new Error("opening unavailable"); } }))
        .rejects.toThrow("cannot be reliably attributed");
      const after = node()!;
      expect(after.assignee).toMatchObject({ kind: "session", id: ctx.session.ref.id });
      expect(ctx.runtime.subagents.get(child.ref)?.authority?.generation).toBe(after.generation);
      expect(ctx.runtime.subagents.get(child.ref)?.attempts).toHaveLength(1);
      // The exact-target check passes on the moved step, and the next turn in the script is still unread.
      const next = await continueWith(ctx, child, "refused", { expected });
      await finished(next.run);
      await settled(ctx, child);
      expect(reports.at(-1)?.summary).toBe("after the refusal");
      await ctx.runtime.shutdown();
    });
  });

  describe("App 模式孩子的那一步", () => {
    it("**App 模式的孩子拿得到自己那一步的 board 工具**：读得到、报得了", { timeout: 30_000 }, async () => {
      const runtime = await createRuntime({
        app: APP,
        host: createMemoryHost({ network: { model: true }, script: { turns: [
          dispatch({ instruction: "look up", idempotencyKey: "app-kid", tools: ["lookup"] }),
          calls("lookup", { id: "x" }), says("child done"), says("done"),
        ] } }),
        network: { model: true }, preset: "local-agent",
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const session = await runtime.sessions.create({ pack: { id: "p", needs: { hostCapabilities: [] },
        permissions: { tools: ["lookup"], network: [], paths: [] }, memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: true }],
        planning: { plannedBy: "assistant", planFirst: false }, config: {} }, tools: [{ run: async () => "x", registration: { name: "lookup", description: "look up",
          parameters: { type: "object", properties: {}, additionalProperties: false }, effectKind: "read", timeoutMs: 5000 } }] });
      const { collaboration } = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({ session, collaboration, start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "go" }] },
        agent: { idempotencyKey: "app-parent", mode: "build", toolNames: ["lookup", "dispatch-subagent"] } });
      await finished(run);
      const child = runtime.subagents.list()[0]!;
      expect(child.tools).toContain("board-read");
      expect(child.tools).toContain("board-report");
      await runtime.shutdown();
    });
  });
});

describe("subagent-user-input", () => {
  const runtimes: Runtime[] = [];
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); });
  const say = (text: string) => ({ frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const finished = async (run: Run) => vi.waitFor(() => expect(["completed", "failed", "cancelled", "tripped"]).toContain(run.state));

  async function pausedChild(ephemeral = false, atInitialClaim?: (runtime: Runtime) => Promise<void>, firstAnswer = "child answer") {
    const inner = createMemoryHost({ network: { model: true }, script: { turns: [
      { frames: ['data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"dispatch","name":"dispatch-subagent","input":{"instruction":"child task","idempotencyKey":"child","tools":[],"background":true}}}\n', 'data: {"type":"message_stop"}\n'] },
      say("parent done"), say(firstAnswer), say("continued answer"),
    ] } });
    let clockBarrier: (() => Promise<void>) | undefined;
    let commitBarrier: ((request: Parameters<PrologueHost["storage"]["commit"]>[0]) => Promise<void>) | undefined;
    let prepares = 0;
    const commit = inner.storage.commit.bind(inner.storage);
    const commitBatch = inner.storage.commitBatch.bind(inner.storage);
    inner.storage.commitBatch = async requests => {
      for (const request of requests) if (request.kind.endsWith("~subagents")) await commitBarrier?.(request);
      return commitBatch(requests);
    };
    inner.storage.commit = async request => { await commitBarrier?.(request); return commit(request); };
    const requests: { sessionId: string; body: string }[] = [];
    const runtime = await createRuntime({ app: { appId: "prologue.subagent-input", appVersion: "0.1.0" },
      host: { ...inner, readClock: async () => { await clockBarrier?.(); return inner.readClock(); },
        prepareModelNetwork: async input => { prepares++; return inner.prepareModelNetwork(input); },
      },
      preset: "local-agent", network: { model: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      onModelRequest: event => requests.push({ sessionId: event.sessionId, body: new TextDecoder().decode(event.body) }),
    });
    runtimes.push(runtime);
    commitBarrier = async request => {
      if (request.kind.includes("subagents") && request.secureBody && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "running") {
        await atInitialClaim?.(runtime);
      }
    };
    const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "test", credentialRef: credential.ref };
    const parent = await bound(runtime, { ephemeral });
    let observed!: Parameters<SubagentStartedObserver>[0];
    const start = await runtime.startAgentRun({ ...parent, start: { ...model, messages: [{ role: "user", text: "parent task" }] },
      agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"] },
      subagents: { onStarted: child => { observed = child; child.control.pause(); } },
    });
    await finished(start.run);
    await vi.waitFor(() => expect(observed?.control.state).toBe("paused"));
    const child = runtime.subagents.list()[0]!;
    const target = { child: child.ref, parent: { session: parent.session.ref, run: start.run.ref }, expectedRun: child.run };
    return { runtime, child, target, observed, model, parent, requests, get prepares() { return prepares; },
      clock: (barrier?: () => Promise<void>) => { clockBarrier = barrier; },
      commit: (barrier?: (request: Parameters<PrologueHost["storage"]["commit"]>[0]) => Promise<void>) => { commitBarrier = barrier; },
    };
  }

  it("SAI-03/04/08: direct user input reaches only the exact child once; stale attempts and parents deliver nothing", async () => {
    const ctx = await pausedChild();
    const input = { ...ctx.target, key: "user-one", text: "Please compare the two drafts verbatim." };
    const first = await ctx.runtime.subagents.send(input);
    expect(await ctx.runtime.subagents.send(input)).toEqual({ ...first, replayed: true });
    await expect(ctx.runtime.subagents.send({ ...input, text: "different" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    await expect(ctx.runtime.subagents.send({ ...input, key: "wrong-run", expectedRun: { ...input.expectedRun, id: "old" } })).rejects.toMatchObject({ code: "SUBAGENT_NOT_RUNNING" });
    await expect(ctx.runtime.subagents.send({ ...input, key: "wrong-parent", parent: { ...input.parent, session: { ...input.parent.session, id: "other" } } })).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    const events = await ctx.observed.childSession.replay(ctx.child.run);
    const prompts = events.filter(event => event.type === "prompt" && event.steerId !== undefined);
    expect(prompts).toEqual([expect.objectContaining({ role: "user", text: input.text, key: input.key, steerId: first.inputId })]);
    expect(prompts[0]).not.toHaveProperty("source");
    expect(ctx.requests.filter(request => request.sessionId === ctx.child.session.id).some(request => request.body.includes(input.text))).toBe(true);
    expect(ctx.requests.filter(request => request.sessionId === ctx.parent.session.ref.id).some(request => request.body.includes(input.text))).toBe(false);
  });

  it("SAI-04/08: a listed child cannot receive input before its original relationship commits", async () => {
    let checked = false;
    const ctx = await pausedChild(false, async runtime => {
      const child = runtime.subagents.list()[0]!;
      expect(child.state).toBe("running");
      await expect(runtime.subagents.send({ child: child.ref, parent: { session: child.parentSession, run: child.parentRun },
        expectedRun: child.run, key: "before-claim", text: "must not be accepted" })).rejects.toMatchObject({ code: "SUBAGENT_NOT_RUNNING" });
      const session = (await runtime.sessions.open(child.session))!;
      expect((await session.readRunProgress(child.run)).some(event => event.type === "prompt" && event.steerId)).toBe(false);
      checked = true;
    });
    expect(checked).toBe(true);
    ctx.commit();
    const receipt = await ctx.runtime.subagents.send({ ...ctx.target, key: "after-claim", text: "now accepted" });
    expect((await sessionCommands(ctx.parent.session).pendingInjections()).map(one => one.text).join("\n")).toContain(receipt.inputId);
  });

  it("SAI-07: ephemeral parents receive child input and completion through their original Session", async () => {
    const ctx = await pausedChild(true);
    const receipt = await ctx.runtime.subagents.send({ ...ctx.target, key: "ephemeral-input", text: "child-only instruction" });
    expect((await sessionCommands(ctx.parent.session).pendingInjections()).map(one => one.text).join("\n")).toContain(receipt.inputId);
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    await vi.waitFor(async () => expect(await sessionCommands(ctx.parent.session).pendingInjections()).toHaveLength(2));
    const next = await ctx.runtime.startAgentRun({ ...ctx.parent, history: "session",
      start: { ...ctx.model, messages: [{ role: "user", text: "read the child update" }] },
      agent: { idempotencyKey: "ephemeral-parent-next", mode: "build", toolNames: [] },
    });
    await finished(next.run);
    expect(next.run.state).toBe("completed");
    const body = ctx.requests.filter(one => one.sessionId === ctx.parent.session.ref.id).at(-1)!.body;
    expect(body).toContain(receipt.inputId);
    expect(body).toContain("child answer");
    expect(body).not.toContain("child-only instruction");
    expect(await sessionCommands(ctx.parent.session).pendingInjections()).toHaveLength(0);
    expect(ctx.runtime.ledgerFailures.filter(one => one.kind === "subagent-writeback-failed")).toHaveLength(0);
  });

  it("SAI-08/09: handover during input receipt preparation rejects before the prompt is recorded", async () => {
    const ctx = await pausedChild();
    let entered!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    ctx.clock(() => { entered(); return barrier; });
    const sent = ctx.runtime.subagents.send({ ...ctx.target, key: "late", text: "must not arrive" });
    const outcome = sent.catch(error => error);
    await waiting;
    const authority = ctx.child.authority!;
    await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "person took this task back", atMs: 1 });
    ctx.clock(); release();
    expect(await outcome).toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    await finished(ctx.observed.run);
    const events = await ctx.observed.childSession.replay(ctx.child.run);
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(events.some(event => event.type === "prompt" && event.text === "must not arrive")).toBe(false);
  });

  it.each(["stop hook", "applied steer"])("a long provisional answer cannot displace the correction after %s", async source => {
    const ctx = await pausedChild(false, undefined, "REJECTED".repeat(2048));
    let calls = 0;
    ctx.runtime.hooks.register({ event: "session-stop", id: "child-check", forSession: ctx.child.session.id, handler: async () => {
      if (++calls === 1) {
        if (source === "stop hook") return { kind: "deny" as const, why: "supply the corrected answer" };
        await ctx.runtime.subagents.send({ ...ctx.target, key: "clarify", text: "supply the corrected answer" });
      }
      return { kind: "allow" as const };
    } });
    const summaries: string[] = [];
    ctx.runtime.subagents.subscribe(event => { if (event.type === "settled") summaries.push(event.report.summary); });
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    await vi.waitFor(() => expect(summaries).toEqual(["continued answer"]));
    expect(calls).toBe(2);
    const replayed = await ctx.observed.childSession.replay(ctx.child.run);
    expect(replayed.some(event => source === "stop hook"
      ? event.type === "model-response-repair" && event.reason === "stop-held" : event.type === "steer-applied")).toBe(true);
    await vi.waitFor(async () => {
      const original = await sessionCommands(ctx.parent.session).pendingInjections();
      const text = original.find(one => one.text.includes(ctx.child.run.id) && one.text.includes("continued answer"))?.text;
      expect(text).toContain("continued answer");
      expect(text).not.toContain("REJECTED");
    });
  });

  it("does not publish a rolled-back continuation as a new result or overwrite the previous attempt", async () => {
    const ctx = await pausedChild();
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    await vi.waitFor(async () => expect((await sessionCommands(ctx.parent.session).pendingInjections())
      .some(report => report.text.includes(ctx.child.run.id))).toBe(true));
    const deliveries = () => ctx.runtime.delivery.list({ to: ctx.parent.session.ref }).flatMap(envelope =>
      envelope.attachments.filter(one => one.kind === "subagent-result").map(link => link.id));
    const events: string[] = [], before = ctx.prepares;
    ctx.runtime.subagents.subscribe(event => events.push(event.type));
    const answer = await ctx.observed.childSession.queueInput({ text: "exact recovered answer 281", key: "retained-answer" });
    const priorRuns = await ctx.observed.childSession.terminalRuns();
    const request = { child: ctx.child.ref, expected: ctx.target, history: "session" as const, queued: [answer.inputId],
      start: { ...ctx.model, messages: [{ role: "user" as const, text: "retry the same child" }] },
      agent: { idempotencyKey: "new-attempt", mode: "build" } };
    let refused = 0;
    const during: string[] = [];
    ctx.commit(async input => {
      if (!input.kind.endsWith("~subagents") || !input.secureBody) return;
      const next = JSON.parse(new TextDecoder().decode(input.secureBody));
      if (next.state !== "running" || refused++) return;
      const tentative = ctx.runtime.subagents.get(ctx.child.ref)!;
      await ctx.runtime.subagents.send({ ...ctx.target, expectedRun: tentative.run, key: "provisional", text: "only after registration" })
        .then(() => during.push("delivered"), error => during.push(error.code));
      throw createPrologueError("STORAGE_UNAVAILABLE", "registry refused continuation");
    });
    await expect(ctx.runtime.subagents.continue(request)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    ctx.commit();
    expect(refused).toBe(1);
    expect(during).toEqual(["SUBAGENT_NOT_RUNNING"]);
    expect(ctx.prepares).toBe(before);
    const kept = ctx.runtime.subagents.get(ctx.child.ref)!;
    expect(kept.run).toEqual(ctx.child.run);
    expect(kept.attempts).toEqual([ctx.child.run]);
    expect(kept.state).toBe("completed");
    expect(events).toEqual([]);
    expect(deliveries()).toEqual([ctx.child.run.id]);
    expect(await ctx.observed.childSession.locateInput(answer.inputId)).toMatchObject({ state: "queued" });
    expect(await ctx.observed.childSession.terminalRuns()).toEqual(priorRuns);
    const next = await ctx.runtime.subagents.continue(request);
    await finished(next.run);
    await vi.waitFor(() => expect(deliveries()).toEqual([ctx.child.run.id, next.run.ref.id]));
    expect(await ctx.observed.childSession.locateInput(answer.inputId)).toMatchObject({ state: "run", run: next.run.ref });
    const body = ctx.requests.at(-1)!.body;
    expect(body.split("exact recovered answer 281")).toHaveLength(2);
    expect(body.split("retry the same child")).toHaveLength(2);
    expect(events).toEqual(["continued", "settled"]);
    expect(ctx.runtime.subagents.get(ctx.child.ref)?.attempts).toEqual([ctx.child.run, next.run.ref]);
  });

  it("SAI-05/07/10: natural handback permits one request-bound continuation and delivers the new attempt's result", async () => {
    const ctx = await pausedChild();
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    const child = ctx.runtime.subagents.get(ctx.child.ref)!;
    expect(child.authority!.generation).toBeGreaterThan(ctx.child.authority!.generation);
    const command = { command: "subagent-continue", key: "request-one", fingerprint: "same user request" };
    let newRun: Run | undefined;
    const start = async () => {
      const continued = await ctx.runtime.subagents.continue({ child: child.ref, expected: ctx.target,
        history: "session", start: { ...ctx.model, messages: [{ role: "user", text: "Follow up in this child." }] },
        agent: { idempotencyKey: "continue-one", mode: "build" },
      });
      newRun = continued.run;
      return { child: child.ref, run: continued.run.ref };
    };
    const one = await ctx.runtime.idempotent(command, start);
    expect(await ctx.runtime.idempotent(command, start)).toEqual({ ...one, replayed: true });
    expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "completed", value: one.value });
    await finished(newRun!);
    expect(ctx.runtime.subagents.get(child.ref)?.attempts).toHaveLength(2);
    await vi.waitFor(async () => {
      const injections = await sessionCommands(ctx.parent.session).pendingInjections();
      expect(injections.filter(one => one.text.includes(`run ${newRun!.ref.id}`))).toHaveLength(1);
    });
    expect(await ctx.parent.session.terminalRuns()).toHaveLength(1);
  });

  it("SAI-08/09: continuation preparation cannot authorize a task handed away and back", async () => {
    const ctx = await pausedChild();
    ctx.observed.control.resume();
    await finished(ctx.observed.run);
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    const authority = ctx.runtime.subagents.get(ctx.child.ref)!.authority!;
    let entered!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const requestsBefore = ctx.requests.filter(one => one.sessionId === ctx.child.session.id).length;
    const continued = ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
      history: "session", readOpening: async () => { entered(); await barrier; return { status: "not-applicable" }; },
      start: { ...ctx.model, messages: [{ role: "user", text: "must not start" }] },
      agent: { idempotencyKey: "stale-start", mode: "build" },
    }).catch(error => error);
    await waiting;
    // The continuation already took the step back to the child before reading history (113-7 G2); it leaves and returns.
    await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "reassign", atMs: 2 });
    await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "take back", atMs: 3 });
    release();
    expect(await continued).toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(ctx.runtime.subagents.get(ctx.child.ref)?.attempts).toHaveLength(1);
    expect(ctx.requests.filter(one => one.sessionId === ctx.child.session.id)).toHaveLength(requestsBefore);
  });

  it("SAI-04/08: a continuation snapshots the caller's mutable target and input before awaiting history", async () => {
    const ctx = await pausedChild();
    ctx.observed.control.resume(); await finished(ctx.observed.run);
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    let entered!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const childRef = { ...ctx.child.ref };
    const messages = [{ role: "user" as const, text: "original follow-up" }];
    const continued = ctx.runtime.subagents.continue({ child: childRef, expected: ctx.target, history: "session",
      readOpening: async () => { entered(); await barrier; return { status: "not-applicable" }; },
      start: { ...ctx.model, messages }, agent: { idempotencyKey: "snapshot-start", mode: "build" },
    });
    await waiting;
    childRef.id = "different-child"; messages[0]!.text = "MUTATED after submission";
    release();
    const result = await continued; await finished(result.run);
    expect(ctx.runtime.subagents.get(ctx.child.ref)?.run).toEqual(result.run.ref);
    const last = ctx.requests.filter(one => one.sessionId === ctx.child.session.id).at(-1)!;
    expect(last.body).toContain("original follow-up"); expect(last.body).not.toContain("MUTATED");
  });

  it("SAI-05/10: a failed attempt commit releases no Provider work and never completes the original command", async () => {
    const ctx = await pausedChild();
    ctx.observed.control.resume(); await finished(ctx.observed.run);
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    let entered!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    ctx.commit(async request => {
      if (!request.kind.includes("subagents") || request.secureBody === undefined) return;
      const value = JSON.parse(new TextDecoder().decode(request.secureBody));
      if (value.state !== "running" || value.attempts?.length !== 2) return;
      entered(); await barrier;
      throw Object.assign(new Error("injected attempt commit failure"), { code: "STORAGE_UNAVAILABLE" });
    });
    const before = ctx.prepares;
    const command = { command: "continue", key: "commit-failure", fingerprint: "same" };
    const outcome = ctx.runtime.idempotent(command, async () => {
      const result = await ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
        start: { ...ctx.model, messages: [{ role: "user", text: "no model until the relationship commits" }] },
        agent: { idempotencyKey: "failed-commit", mode: "build" },
      });
      return result.run.ref;
    }).catch(error => error);
    await waiting;
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(ctx.prepares).toBe(before);
    expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "pending" });
    const cancel = ctx.runtime.subagents.cancel(ctx.child.ref);
    await new Promise(resolve => setImmediate(resolve));
    release();
    expect(await outcome).toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    await cancel;
    expect(ctx.runtime.subagents.get(ctx.child.ref)).toMatchObject({ run: ctx.child.run, state: "completed" });
    ctx.commit();
    expect(ctx.prepares).toBe(before);
    // 回调抛错放开了键：原命令没有完成，下一次照常执行。
    expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "absent" });
  });

  it("SAI-08/09: a handback racing with manual reassignment cannot renew the old child's authority", async () => {
    const ctx = await pausedChild();
    const authority = ctx.child.authority!;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const handOver = runBoardOf(ctx.runtime).handOver.bind(runBoardOf(ctx.runtime));
    runBoardOf(ctx.runtime).handOver = async input => {
      if (input.nodeId === authority.node && input.scope !== undefined) { entered.resolve(); await release.promise; }
      return handOver(input);
    };
    ctx.observed.control.resume();
    await entered.promise;
    await handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "manual takeback", atMs: 4 });
    await handOver({ ref: authority.board, nodeId: authority.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "different assignment", atMs: 5 });
    release.resolve();
    await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
    expect(ctx.runtime.subagents.get(ctx.child.ref)?.authority).toEqual(authority);
    const before = ctx.prepares;
    await expect(ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
      start: { ...ctx.model, messages: [{ role: "user", text: "old task" }] }, agent: { idempotencyKey: "stale-handback", mode: "build" },
    })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(ctx.prepares).toBe(before);
  });

  it("SAI-08/09: a parent task taken away and returned does not revive its child's old input authority", async () => {
    const ctx = await pausedChild();
    const binding = ctx.runtime.boards.attemptOf(ctx.target.parent.run)!;
    await ctx.runtime.boards.handOver({ ref: binding.board, nodeId: binding.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "parent taken back", atMs: 6 });
    await ctx.runtime.boards.handOver({ ref: binding.board, nodeId: binding.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "new assignment", atMs: 7 });
    await expect(ctx.runtime.subagents.send({ ...ctx.target, key: "stale-parent", text: "must not arrive" })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    await finished(ctx.observed.run);
    const events = await ctx.observed.childSession.replay(ctx.child.run);
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(events.some(event => event.type === "prompt" && event.steerId !== undefined)).toBe(false);
  });
});
