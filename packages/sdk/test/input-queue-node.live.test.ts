import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  projectInputReceipts,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

/**
 * 输入回执第二刀：会话级持久排队（[合同](../../../docs/slices/input-queue.md)）的真实 Host 证据：
 * 真实 Node Host、本机回环的真实 HTTP 流、真实磁盘；强杀用真实子进程（复用 Run 恢复的生产者）；
 * 子任务唤醒走真磁盘 Session。
 */

const APP = { appId: "prologue.input-queue.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));
/** 生产者子进程的身份：Session 按 App 隔离，读它留下的会话要用同一个。 */
const CHILD_APP = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isTerminal = (event: ModelEvent) => event.type === "completed" || event.type === "failed" || event.type === "cancelled";

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

function ended(run: Run): Promise<ModelEvent[]> {
  const events: ModelEvent[] = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (isTerminal(event)) resolve(events);
    });
  });
}

const frame = (text: string) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 回环上的真实模型服务：第一次请求流出一句后挂住（`holdFirst`），其余回一句就完。 */
async function modelServer(holdFirst: boolean) {
  const bodies: string[] = [];
  let held: ServerResponse | undefined;
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const n = bodies.length;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (holdFirst && n === 0) {
      response.write(frame("working on it"));
      held = response;
      return;
    }
    response.end(`${frame(`reply ${String(n)}`)}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    held?.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { bodies, endpoint: `http://127.0.0.1:${address.port}/chat` };
}

async function openRuntime(app: typeof APP, storageRoot: string): Promise<Runtime> {
  const runtime = await createRuntime({
    app,
    host: createNodeHost({ storageRoot }),
    preset: "local-agent",
    network: { model: true, loopback: true },
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  return runtime;
}

/** 无工作区的一跑：真实 HTTP 流，只说话。 */
function plainStart(endpoint: string, credentialRef: ExactRef<"credential">, text: string) {
  return {
    workspace: "none" as const,
    start: { protocol: "openai-compatible" as const, endpoint, credentialRef, model: "scripted", messages: [{ role: "user" as const, text }] },
  };
}

describe("✅ 会话排队：真实磁盘与真实 HTTP 流", () => {
  it("**没读到的补充和 App 交来的一句落盘；关掉重开，队列、设置、键表一致；`auto` 下开跑带上，真实请求体里有原话，账上同编号、读到**", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-queue-"));
    dirs.push(home);
    const storageRoot = join(home, "store");
    const model = await modelServer(true);
    const runtime = await openRuntime(APP, storageRoot);
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();

    const first = await runtime.startAgentRun({ session, ...plainStart(model.endpoint, credentialRef, "go"),
      agent: { idempotencyKey: "queue-live-1", toolNames: [] } });
    const events: ModelEvent[] = [];
    first.run.subscribe((event) => events.push(event));
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "working on it"), "the first reply to stream");
    const person = await first.control.steer({ text: "QUEUE-LIVE keep the fixtures", key: "live-1" });
    const note = await first.control.steer({ text: "QUEUE-LIVE board updated", source: "app" });
    first.control.stop("cancelled");
    await waitFor(() => events.find(isTerminal), "the run to end");
    expect(events.at(-1)?.type).toBe("cancelled");
    const direct = await session.queueInput({ text: "QUEUE-LIVE then write the changelog", key: "live-2" });
    await session.setQueuedInputCarry("auto");
    const before = await session.inputQueue();
    expect(before.queued.map((one) => [one.inputId, one.source, one.from?.run])).toEqual([
      [person.steerId, "person", first.run.ref.id],
      [note.steerId, "app", first.run.ref.id],
      [direct.inputId, "person", undefined],
    ]);
    expect(model.bodies).toHaveLength(1);

    // 同一块盘、新的 Runtime：队列、设置、键表都还在。
    await runtime.shutdown();
    const reopened = await openRuntime(APP, storageRoot);
    const again = (await reopened.sessions.open(session.ref))!;
    expect(await again.inputQueue()).toEqual(before);
    expect(await again.queueInput({ text: "QUEUE-LIVE keep the fixtures", key: "live-1" })).toEqual({ inputId: person.steerId, replayed: true });
    expect((await again.queueInput({ text: "QUEUE-LIVE other", key: "live-2" }).catch((error: unknown) => error)) as { code?: string })
      .toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });

    // 会话设成 auto：App 开的这一跑不说也全带上。凭据归 Host，这里在新 Runtime 上再写一份。
    const credentialAgain = (await reopened.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const second = await reopened.startAgentRun({ session: again, ...plainStart(model.endpoint, credentialAgain, "carry on"),
      agent: { idempotencyKey: "queue-live-2", toolNames: [] }, history: "session" });
    const secondEvents = await ended(second.run);
    const last = secondEvents.at(-1);
    expect(last?.type === "failed" ? last.error.code : last?.type).toBe("completed");
    const body = model.bodies.at(-1)!;
    expect(body).toContain("QUEUE-LIVE keep the fixtures");
    expect(body).toContain("QUEUE-LIVE then write the changelog");
    expect(body).toContain("[app note, not the person's words]");
    // 原话只在带进来的那一处出现：上一跑的历史里是不带正文的说明。
    expect(body.split("QUEUE-LIVE keep the fixtures")).toHaveLength(2);
    const replayed = await again.replay(second.run.ref);
    const usage = replayed.flatMap((e) => (e.type === "usage-recorded" ? [e.callId] : []));
    expect(projectInputReceipts(replayed).map((r) => [r.steerId, r.state, r.readBy, r.carried])).toEqual([
      [person.steerId, "read", usage[0], { from: first.run.ref.id }],
      [note.steerId, "read", usage[0], { from: first.run.ref.id }],
      [direct.inputId, "read", usage[0], {}],
    ]);
    const after = await again.inputQueue();
    expect(after.queued).toEqual([]);
    expect(after.settled.map((one) => [one.inputId, one.outcome, one.run])).toEqual([
      [person.steerId, "carried", second.run.ref.id],
      [note.steerId, "carried", second.run.ref.id],
      [direct.inputId, "carried", second.run.ref.id],
    ]);
  }, 30_000);
});

async function killedWithSteers(): Promise<{ temp: string; session: ExactRef<"session">; run: ExactRef<"run"> }> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-input-queue-kill-"));
  dirs.push(temp);
  mkdirSync(join(temp, "project"));
  const child: ChildProcess = spawn(process.execPath, [CHILD, temp, "steer"], { stdio: ["ignore", "pipe", "pipe"] });
  const before = await new Promise<{ session: ExactRef<"session">; run: ExactRef<"run"> }>((resolve, reject) => {
    let out = "";
    let err = "";
    const timer = setTimeout(() => reject(new Error("producer did not reach its boundary: " + err.slice(-600))), 15_000);
    child.stderr?.on("data", (chunk) => { err += chunk; });
    child.stdout?.on("data", (chunk) => {
      out += chunk;
      const end = out.indexOf("\n");
      if (end >= 0) {
        clearTimeout(timer);
        resolve(JSON.parse(out.slice(0, end)) as never);
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("producer exited before its boundary: " + String(code) + " " + err.slice(-600)));
    });
  });
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
  return { temp, ...before };
}

describe("✅ 会话排队：强杀之后", () => {
  it("**真实子进程收下两条补充后被 SIGKILL；收口那一笔里它们进队列（RUN_INTERRUPTED），零模型调用、不开新跑；不说带的续跑看不见原话，说带的看得见、读到**", async () => {
    const { temp, session: sessionRef, run: runRef } = await killedWithSteers();
    const model = await modelServer(false);
    const runtime = await openRuntime(CHILD_APP, join(temp, "store"));
    const session = (await runtime.sessions.open(sessionRef))!;
    // 收口之前：那一跑在盘上是未结束的，队列里还没有它们。
    expect((await session.inputQueue()).queued).toEqual([]);
    const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
    await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
    expect(model.bodies).toHaveLength(0);
    const reopened = (await runtime.sessions.open(sessionRef))!;
    const queued = (await reopened.inputQueue()).queued;
    const accepted = new Map(projectInputReceipts(await reopened.replay(runRef)).map((one) => [one.steerId, one.acceptedAtMs]));
    expect([...accepted.values()].every(Number.isFinite)).toBe(true);
    expect(queued.map((one) => one.acceptedAtMs)).toEqual(queued.map((one) => accepted.get(one.inputId)));
    expect(queued[0]?.original).toEqual({ text: "PERSON_RAW_BEFORE_SIGKILL", source: "person" });
    expect(queued.map((one) => [one.text, one.from])).toEqual([
      ["Keep the existing tests unchanged.", { run: runRef.id, applied: false, endedBy: { state: "failed", code: "RUN_INTERRUPTED" } }],
      ["This supplement is not my answer to the question.", { run: runRef.id, applied: false, endedBy: { state: "failed", code: "RUN_INTERRUPTED" } }],
    ]);
    // 收口不开新跑：还是只有原来那一跑。
    expect((await reopened.conversation()).turns.map((turn) => turn.runRef.id)).toEqual([runRef.id]);

    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const plain = await runtime.startAgentRun({ session: reopened, ...plainStart(model.endpoint, credentialRef, "Explain the interruption."),
      agent: { idempotencyKey: "queue-kill-plain", toolNames: [] }, history: "session" });
    expect((await ended(plain.run)).at(-1)?.type).toBe("completed");
    expect(model.bodies[0]).not.toContain("Keep the existing tests unchanged.");
    expect(model.bodies[0]).toContain("input-unread");
    expect((await reopened.inputQueue()).queued).toHaveLength(2);

    const carried = await runtime.startAgentRun({ session: reopened, ...plainStart(model.endpoint, credentialRef, "Now continue."),
      agent: { idempotencyKey: "queue-kill-carry", toolNames: [] }, history: "session", queued: "carry" });
    const events = await ended(carried.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(model.bodies[1]).toContain("Keep the existing tests unchanged.");
    expect(model.bodies[1]).toContain("This supplement is not my answer to the question.");
    expect(model.bodies.every(body => !body.includes("PERSON_RAW_BEFORE_SIGKILL"))).toBe(true);
    expect(projectInputReceipts(events)[0]?.original).toEqual(queued[0]?.original);
    expect(projectInputReceipts(events).map((one) => one.acceptedAtMs)).toEqual(queued.map((one) => accepted.get(one.inputId)));
    expect(projectInputReceipts(events).map((r) => [r.text, r.state, r.carried])).toEqual([
      ["Keep the existing tests unchanged.", "read", { from: runRef.id }],
      ["This supplement is not my answer to the question.", "read", { from: runRef.id }],
    ]);
    expect((await reopened.inputQueue()).queued).toEqual([]);
  }, 40_000);
});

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

/** 子任务那条路：模型按请求体分发脚本；Session、登记表、注入区、输入记录都在真磁盘上。 */
function scriptedNodeHost(storageRoot: string, script: Readonly<Record<Who, readonly (readonly string[])[]>>, hold: (who: Who) => Promise<void> | undefined) {
  const node = createNodeHost({ storageRoot });
  const counters: Record<Who, number> = { parent: 0, child: 0, woken: 0 };
  const bodyOf = new Map<string, string>();
  const bodies: { who: Who; body: string }[] = [];
  let next = 0;
  const classify = (body: string): Who => {
    const parsed = JSON.parse(body) as { messages?: { role: string; content?: unknown }[] };
    const users = (parsed.messages ?? []).filter((one) => one.role === "user").map((one) => JSON.stringify(one.content));
    if (users.some((one) => one.includes("resume: subagent"))) return "woken";
    if (users.some((one) => one.includes("CHILD:"))) return "child";
    return "parent";
  };
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork(input) {
      const id = `scripted-${(next += 1)}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      const body = bodyOf.get(exec.handle.id) ?? "";
      const who = classify(body);
      const nth = counters[who];
      counters[who] += 1;
      bodies.push({ who, body });
      await hold(who);
      const frames = script[who][nth];
      if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${nth} for ${who}`);
      for (const one of frames) exec.onFrame(one);
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return { host, bodies };
}

describe("✅ 会话排队：子任务完成不等于获准消费", () => {
  it("**父跑让出、孩子完成后：SDK 不起任何一跑，排队的输入原样；会话设成 auto、父跑当初说 carry 也一样；App 用接续的请求键起的那一跑看得见孩子的回报，看不见排队的输入**", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-queue-wake-"));
    dirs.push(home);
    let parentDone!: () => void;
    const parentEnded = new Promise<void>((resolve) => { parentDone = resolve; });
    const { host, bodies } = scriptedNodeHost(join(home, "store"), {
      parent: [calls("c1", "dispatch-subagent", { instruction: "CHILD: look around", tools: [], idempotencyKey: "kid", yield: true })],
      child: [says("CHILD result: found two callers")],
      woken: [says("continuing with the callers")],
    }, (who) => (who === "child" ? parentEnded : undefined));
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const project = join(home, "project");
    mkdirSync(project);
    const rootRef = (await runtime.workspace.authorize({ path: project })).ref;
    const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
    const session = await runtime.sessions.create();
    await session.setQueuedInputCarry("auto");
    const at = await bound(runtime, session);
    const start = { protocol: "openai-compatible" as const, endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef };
    const { run } = await runtime.startAgentRun({
      ...at,
      rootRef,
      start: { ...start, messages: [{ role: "user", text: "派活" }] },
      agent: { idempotencyKey: "queue-wake", mode: "build" },
      queued: "carry",
    });
    const parentEvents = await ended(run);
    expect(parentEvents.at(-1)?.type).toBe("completed");
    // 父跑收工之后、孩子交回之前，App 交给会话一句话（等 App 决定）。
    const held = await session.queueInput({ text: "QUEUED-USER-NOTE rename the module", key: "wake-1" });
    parentDone();
    const stepOf = () => runtime.boards.get(mintRef("task-board", at.collaboration.board)).nodes.find((one) => one.id === at.collaboration.node);
    await waitFor(() => (stepOf()?.continuation?.state === "eligible" ? true : undefined), "the parent's step to be ready to go on", 20_000);
    // Nothing starts by itself: no App start port, so the step waits for the App.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(bodies.filter((one) => one.who === "woken")).toHaveLength(0);
    expect((await session.inputQueue()).queued.map((one) => one.inputId)).toEqual([held.inputId]);
    const next = await runtime.startAgentRun({ session, collaboration: at.collaboration, rootRef, start: { ...start, messages: [{ role: "user", text: "resume: go on" }] },
      agent: { idempotencyKey: stepOf()!.continuation!.requestKey, mode: "build" }, history: "session", queued: "leave" });
    expect((await ended(next.run)).at(-1)?.type).toBe("completed");
    const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
    expect(wokenBody).toContain("subagent completed: CHILD result: found two callers");
    expect(wokenBody).not.toContain("QUEUED-USER-NOTE");
    const view = await session.inputQueue();
    expect(view.carry).toBe("auto");
    expect(view.queued.map((one) => one.inputId)).toEqual([held.inputId]);
    expect(view.settled).toEqual([]);
    expect(runtime.ledgerFailures).toEqual([]);
  }, 40_000);
});
