import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
  type Session,
  type SubagentHandle,
  type SubagentReport,
} from "../src/index.js";
import { createSubagentWriteback } from "../src/composition/core/subagent-writeback.js";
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
    if (users.some((one) => one.includes("resume: subagent"))) return "woken";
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

async function boot(host: PrologueHost) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["mutate-local", "mutate-external"] }],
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
    expect(last).toContain("[background]");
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
    expect(injected).toHaveLength(1);
    expect(injected[0]?.text).toContain("subagent completed: CHILD wrapped up early");
    expect(injected[0]?.text).toContain(`resume: subagent ${child?.id}`);
    await runtime.shutdown();
  });

  it("父跑先收工：孩子的回报进父 Session 的下一轮上下文，下一跑看得见", async () => {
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
    expect(injected).toHaveLength(1);
    expect(injected[0]?.text).toContain("subagent completed: CHILD finished later");
    expect(injected[0]?.text).toContain(`resume: subagent ${child?.id}`);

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

  it("让出：父跑在模型边界收工并标着让给了谁；孩子一结束就叫醒父亲，回报是那一轮的任务", async () => {
    const parentDone = deferred();
    const { host, bodies } = routedHost({
      script: {
        parent: [dispatchChild({ yield: true })],
        child: [says("CHILD result: three files touched")],
        woken: [says("thanks, continuing")],
      },
      hold: (who) => (who === "child" ? parentDone.promise : undefined),
    });
    const { runtime, rootRef, session, start } = await boot(host);
    const woke: { child: SubagentHandle; run: Run }[] = [];
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime, session)),
      rootRef,
      start,
      agent: { idempotencyKey: "p3", mode: "build" },
      subagents: { onWake: (input) => void woke.push({ child: input.child, run: input.run }) },
    });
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
    expect(runtime.subagents.get(yielded[0]!)?.wake?.state).toBe("pending");

    parentDone.resolve();
    await waitUntil(() => runtime.subagents.get(yielded[0]!)?.state === "completed");
    await settleTick();
    expect(runtime.ledgerFailures).toEqual([]);
    expect(runtime.subagents.get(yielded[0]!)?.wake?.state).toBe("started");
    await waitUntil(() => woke.length === 1);
    const wokenEnd = await terminal(woke[0]!.run);
    if (wokenEnd.type === "failed") throw new Error(`woken failed: ${wokenEnd.error.code} ${wokenEnd.error.message}`);
    expect(wokenEnd.type).toBe("completed");
    const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
    expect(wokenBody).toContain("subagent completed: CHILD result: three files touched");
    expect(wokenBody).toContain(`resume: subagent ${yielded[0]!.id}`);
    // 续跑：父亲第一轮的话在历史里，不是从零起跑。
    expect(wokenBody).toContain("派活");
    const handle = runtime.subagents.get(yielded[0]!);
    expect(handle?.wake).toEqual({ state: "started", run: woke[0]!.run.ref });
    // 叫醒了就不再往下一轮塞第二份。
    expect(await session.pendingInjections()).toHaveLength(0);
    await runtime.shutdown();
  });

  it("续跑归 App：让给的孩子回来时 Runtime 不自己起那一跑，报告进下一轮，把手上记 handed，App 起的下一跑看得见", async () => {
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
    const handed: { child: SubagentHandle; text: string }[] = [];
    const woke: unknown[] = [];
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime, session)),
      rootRef,
      start,
      agent: { idempotencyKey: "p-app", mode: "build" },
      subagents: {
        onWake: (input) => void woke.push(input),
        onYieldSettled: (input) => void handed.push({ child: input.child, text: input.report.summary }),
      },
    });
    const end = await terminal(run);
    const yielded = (end as { yielded?: readonly ExactRef<"subagent">[] }).yielded ?? [];
    expect(yielded).toHaveLength(1);
    parentDone.resolve();
    await waitUntil(() => handed.length === 1);
    await settleTick();
    expect(runtime.ledgerFailures).toEqual([]);
    expect(woke).toEqual([]);
    expect(bodies.filter((one) => one.who === "woken")).toHaveLength(0);
    expect(runtime.subagents.get(yielded[0]!)?.wake).toEqual({ state: "handed" });
    expect(handed[0]!.child.ref.id).toBe(yielded[0]!.id);
    expect(handed[0]!.text).toContain("CHILD result: two checks passed");
    expect(await session.pendingInjections()).toHaveLength(1);
    // The App starts the continuation itself, through its own start; the report reaches that round once.
    const next = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start: { ...start, messages: [{ role: "user", text: "children are back" }] },
      agent: { idempotencyKey: "p-app-next", mode: "build" }, history: "session" });
    expect((await terminal(next.run)).type).toBe("completed");
    const carried = bodies.filter((one) => one.who === "woken");
    expect(carried).toHaveLength(1);
    expect(carried[0]!.body).toContain("CHILD result: two checks passed");
    expect(carried[0]!.body).toContain("children are back");
    expect(await session.pendingInjections()).toHaveLength(0);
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
  const handleOf = (wake?: SubagentHandle["wake"]): SubagentHandle => ({
    ref: mintRef("subagent", "s1"),
    key: "p.k",
    parent: "p",
    parentSession: mintRef("session", "parent"),
    parentRun: mintRef("run", "r1"),
    session: mintRef("session", "child"),
    run: mintRef("run", "r2"),
    state: "completed",
    startedAtMs: 0,
    ...(wake === undefined ? {} : { wake }),
  });
  const report: SubagentReport = {
    sessionRef: mintRef("session", "child"),
    state: "completed",
    summary: "did it",
    refs: [],
    terminal: true,
  };
  function harness(input: { outcome: "running" | "completed" | "other"; wakeFails?: boolean; failFirstWrite?: boolean }) {
    const sent: string[] = [];
    const accepted: string[] = [];
    const notes: SubagentHandle["wake"][] = [];
    const failures: string[] = [];
    const wb = createSubagentWriteback({
      registry: {
        list: () => [],
        reportOf: () => report,
        noteWake: (_ref, wake) => void notes.push(wake),
      },
      delivery: {
        send: (env) => {
          sent.push(env.body);
          return { ref: mintRef("envelope", `e${sent.length}`), state: "queued" } as never;
        },
        markDelivered: (ref) => ({ ref, state: "delivered" }) as never,
      },
      parentSession: mintRef("session", "parent"),
      readClock: async () => ({ wallTimeMs: 1 }),
      acceptInjection: async (envelope) => {
        if (input.failFirstWrite && failures.length === 0) throw new Error("temporary write failure");
        accepted.push(envelope.id);
      },
      parentOutcome: () => input.outcome,
      wakeRun: async () => {
        if (input.wakeFails === true) throw new Error("no session");
        return { run: { ref: mintRef("run", "woken") } as Run, control: {} as never };
      },
      onFailure: (what) => void failures.push(what),
    });
    return { wb, sent, accepted, notes, failures };
  }

  it("父跑还在跑：什么都不做，留给提醒", async () => {
    const h = harness({ outcome: "running" });
    await h.wb.onChildSettled(handleOf(), report);
    expect(h.sent).toHaveLength(0);
  });

  it("父跑不是让出收的工：不叫，报告照进下一轮，把手上记 skipped", async () => {
    const h = harness({ outcome: "other" });
    await h.wb.onChildSettled(handleOf({ state: "pending" }), report);
    expect(h.notes).toEqual([{ state: "skipped" }]);
    expect(h.sent).toHaveLength(1);
    expect(h.accepted).toHaveLength(1);
  });

  it("叫不醒：记 failed，报告不丢，失败有人知道", async () => {
    const h = harness({ outcome: "completed", wakeFails: true });
    await h.wb.onChildSettled(handleOf({ state: "pending" }), report);
    expect(h.notes[0]?.state).toBe("failed");
    expect(h.sent).toHaveLength(1);
    expect(h.failures).toEqual(["subagent-wake"]);
  });

  it("续跑归 App：先写回再交给它；写回失败不交，它炸了只记一条", async () => {
    const told: string[] = [];
    const build = (fail: { write?: boolean; observer?: boolean }) => {
      const failures: string[] = [];
      const notes: SubagentHandle["wake"][] = [];
      const order: string[] = [];
      const wb = createSubagentWriteback({
        registry: { list: () => [], reportOf: () => report, noteWake: (_ref, wake) => void notes.push(wake) },
        delivery: {
          send: () => ({ ref: mintRef("envelope", "e1"), state: "queued" }) as never,
          markDelivered: (ref) => ({ ref, state: "delivered" }) as never,
        },
        parentSession: mintRef("session", "parent"),
        readClock: async () => ({ wallTimeMs: 1 }),
        acceptInjection: async () => { if (fail.write) throw new Error("disk"); order.push("written"); },
        parentOutcome: () => "completed",
        wakeRun: async () => { throw new Error("must not wake"); },
        onYieldSettled: async ({ child }) => { order.push("told"); told.push(child.ref.id); if (fail.observer) throw new Error("observer"); },
        onFailure: (what) => void failures.push(what),
      });
      return { wb, failures, notes, order };
    };
    const ok = build({});
    await ok.wb.onChildSettled(handleOf({ state: "pending" }), report);
    expect(ok.order).toEqual(["written", "told"]);
    expect(ok.notes).toEqual([{ state: "handed" }]);
    const broken = build({ write: true });
    await broken.wb.onChildSettled(handleOf({ state: "pending" }), report);
    expect(broken.order).toEqual([]);
    expect(broken.failures).toEqual(["subagent-writeback"]);
    const loud = build({ observer: true });
    await loud.wb.onChildSettled(handleOf({ state: "pending" }), report);
    expect(loud.failures).toEqual(["subagent-yield-observer"]);
    expect(told).toHaveLength(2);
  });

  it("同一个孩子只写回一次", async () => {
    const h = harness({ outcome: "completed" });
    await h.wb.onChildSettled(handleOf(), report);
    await h.wb.onChildSettled(handleOf(), report);
    expect(h.sent).toHaveLength(1);
  });

  it("同一个写回器失败后可补投，成功后再次通知不重复写", async () => {
    const h = harness({ outcome: "completed", failFirstWrite: true });
    await h.wb.onChildSettled(handleOf(), report);
    expect(h.failures).toEqual(["subagent-writeback"]);
    expect(h.accepted).toEqual([]);
    await h.wb.onChildSettled(handleOf(), report);
    await h.wb.onChildSettled(handleOf(), report);
    expect(h.accepted).toHaveLength(1);
    expect(h.sent).toHaveLength(2);
  });
});
