import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createDeliveryBox,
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
} from "../src/index.js";
import { createContinuationMaterial, acceptSessionInjection } from "../src/delivery/core/session-injection.js";
import { createSubagentWriteback, subagentResultMaterial } from "../src/orchestration/core/subagent-writeback.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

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
 * 被叫醒的父亲的用户消息带 `resume: subagent`。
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
    if (users.some((one) => !one.includes("[peer note, not the person's words]") && (one.includes("resume: subagent") || one.includes("the wait on your step is over")))) return "woken";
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

async function waitUntil(check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function boot(host: PrologueHost, extra: { readonly collaborationHost?: CollaborationHost; readonly allowTools?: true } = {}) {
  const { allowTools, ...rest } = extra;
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
  const session = await runtime.sessions.create();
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
    expect(last).toContain("[peer note, not the person's words]");
    expect(last).toContain("subagent completed: CHILD looked around and found nothing");
    expect(last).toContain("resume: subagent");
    // 提醒过的不再写进下一轮：一份结果只回一次。
    expect(await session.pendingInjections()).toHaveLength(0);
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
    await settleTick();
    expect(runtime.ledgerFailures).toEqual([]);
    const injected = await session.pendingInjections();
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
    await settleTick();
    expect(runtime.ledgerFailures).toEqual([]);
    const injected = await session.pendingInjections();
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
    expect(await session.pendingInjections()).toHaveLength(0);
    await runtime.shutdown();
  });

  /** The parent's step on its board, read now. */
  const stepOf = (runtime: Runtime, at: { readonly board: string; readonly node: string }) =>
    runtime.boards.get(mintRef("task-board", at.board)).nodes.find((one) => one.id === at.node)!;

  it("让出：父跑在模型边界收工，它那一步等孩子那一步结束；孩子一结束，App 的起跑口用请求键起跑，那一跑看得见孩子的回报与等待结束；Runtime 自己不起跑", async () => {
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
    const { runtime, rootRef, session, start } = await boot(host, { collaborationHost });
    app = { runtime, rootRef, start };
    const at = await bound(runtime, session);
    const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p3", mode: "build" } });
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
    expect(await session.pendingInjections()).toHaveLength(0);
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
    expect([wait.mode, wait.until, wait.onFailure, wait.on.length, wait.on[0]?.kind === "node" && wait.on[0].asks !== undefined]).toEqual(["any", "settled", "continue", 1, true]);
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

  it("RR-07 后台的孩子问了一个问题：父亲那一步不必等孩子做完，问题一开就被叫醒，那一跑看得见是哪个问题", async () => {
    const parentDone = deferred();
    const { host, bodies } = routedHost({
      script: {
        parent: [dispatchChild({ background: true, tools: ["ask-user"] }), says("parent is done for now")],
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

  it("RR-06 两个后台孩子、只有一个结束：第一个一结束就叫醒，不等另一个；那一跑只带结束那个的回报", async () => {
    const parentDone = deferred();
    const never = deferred();
    const { host, bodies } = routedHost({
      script: {
        parent: [dispatchChild({ background: true, idempotencyKey: "kid-a", instruction: "CHILD: A" }),
          dispatchChild({ background: true, idempotencyKey: "kid-b", instruction: "CHILD: B" }), says("parent is done for now")],
        child: [says("CHILD result: the first one done"), says("CHILD result: the second one done")],
        woken: [says("one is in")],
      },
      hold: (who, nth) => (who !== "child" ? undefined : nth === 0 ? parentDone.promise : never.promise),
    });
    const { runtime, rootRef, start, started, at } = await bootWithApp(host);
    const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "p-two", mode: "build" } });
    expect((await terminal(run)).type).toBe("completed");
    await waitUntil(() => stepOf(runtime, at.collaboration).continuation?.state === "armed");
    expect(runtime.waits.get(stepOf(runtime, at.collaboration).wait!.ref.id)?.on).toHaveLength(2);
    parentDone.resolve();
    await waitUntil(() => started.length === 1);
    expect((await terminal(started[0]!)).type).toBe("completed");
    const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
    expect(wokenBody).toContain("CHILD result: the first one done");
    expect(wokenBody).not.toContain("CHILD result: the second one done");
    expect(runtime.subagents.list().filter((one) => one.state === "running")).toHaveLength(1);
    never.resolve();
    await runtime.shutdown();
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

  it("RR-07 孩子在父跑期间问的、到收工时还开着的问题：收工后照样叫醒（since 取这一跑开始的时刻）", async () => {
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
    await runtime.boards.addNode({ ref, expectedVersion: runtime.boards.get(ref).version, node: { id: "kid", title: "kid", dependsOn: [], onFailure: "block-for-human", parent: "root", assignee: session.ref } });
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
        // The router names any request carrying a report "woken": here that is the round the App starts itself.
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
    await settleTick();
    expect(runtime.ledgerFailures).toEqual([]);
    expect(bodies.filter((one) => one.who === "woken")).toHaveLength(0);
    // The child's report and the wait's word, each once (they land off the run's path).
    for (let tries = 0; tries < 80 && (await session.pendingInjections()).length < 2; tries += 1) await settleTick();
    expect(await session.pendingInjections()).toHaveLength(2);
    const continuation = stepOf(runtime, at.collaboration).continuation!;
    // The App starts the continuation itself, under its request key; the report reaches that round once.
    const next = await runtime.startAgentRun({ session, collaboration: at.collaboration, rootRef, start: { ...start, messages: [{ role: "user", text: "children are back" }] },
      agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
    expect((await terminal(next.run)).type).toBe("completed");
    const carried = bodies.filter((one) => one.who === "woken");
    expect(carried).toHaveLength(1);
    expect(carried[0]!.body).toContain("CHILD result: two checks passed");
    expect(carried[0]!.body).toContain("the wait on your step is over");
    expect(carried[0]!.body).toContain("children are back");
    expect(await session.pendingInjections()).toHaveLength(0);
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

  it.each([false, true])("SAI-07: writeback and continuation retain one envelope across restart; continuation first=%s", async continuationFirst => {
    const host = createMemoryHost();
    let runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    const parent = (await bound(runtime)).session, child = (await bound(runtime)).session;
    const handle = { ...handleOf(), parentSession: parent.ref, session: child.ref };
    const original = { ...report, sessionRef: child.ref };
    const payload = subagentResultMaterial(handle, original);
    const senders = (owner: Runtime, target: Session) => {
      const wb = createSubagentWriteback({ delivery: owner.delivery, parentSession: parent.ref, readClock: async () => ({ wallTimeMs: 1 }),
        acceptInjection: envelope => acceptSessionInjection({ delivery: owner.delivery, session: target, envelope, nowMs: 1 }),
        onFailure: (_, error) => { throw error; } });
      const material = createContinuationMaterial({ delivery: owner.delivery, sessions: owner.sessions,
        access: { authorize: async () => () => {}, effect: async (_session, write) => write(() => {}) }, clockMs: async () => 1 });
      return [() => wb.onChildSettled(handle, original), () => material(parent.ref, payload.key, payload.text, payload.from, payload.attachments)];
    };
    const paths = senders(runtime, parent);
    for (const i of continuationFirst ? [1, 0] : [0, 1]) await paths[i]!();
    expect(runtime.delivery.list()).toHaveLength(1);
    expect((await parent.pendingInjections())).toHaveLength(1);
    const accepted = runtime.delivery.list()[0]!;
    expect(accepted.attachments).toContainEqual({ kind: "subagent-result", id: "r2", version: 1, summary: "did it" });
    await runtime.shutdown();
    runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const reopened = (await runtime.sessions.open(parent.ref))!;
      for (const send of senders(runtime, reopened)) await send();
      expect(runtime.delivery.list()).toHaveLength(1);
      expect(runtime.delivery.get(accepted.ref).attachments).toEqual(accepted.attachments);
      expect(await reopened.pendingInjections()).toHaveLength(1);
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
