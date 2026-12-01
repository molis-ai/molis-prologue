import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, projectInputReceipts, type ExactRef, type ModelEvent, type Run, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * 等人回答的那一跑活过正常关机（[切片](../../../docs/slices/ask-user-parked-restart.md)）的真实 Host 证据：真实 Node Host、
 * 真实磁盘、本机回环的真实 HTTP 模型流；两次写之间的崩溃用写盘失败注入，崩溃孤儿用真实子进程强杀。
 */

const APP = { appId: "prologue.ask-user-parked.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));
const QUESTION = "Should the tests run before the release?";
const ANSWER = "Yes, run them on staging first.";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const frame = (text: string) => `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }] })}\n\n`;
const toolFrame = (id: string, name: string, args: unknown) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\n`;

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 回环上的模型：第一次请求问一道题（`ask-user`），之后的请求说一句就结束。请求体都留着。 */
async function modelServer() {
  const bodies: string[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const n = bodies.length;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`${n === 0 ? toolFrame("ask-1", "ask-user", { why: QUESTION }) : frame("Understood.")}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { bodies, endpoint: `http://127.0.0.1:${address.port}/chat` };
}

/** 一个 Home：真实盘。`writes` 数这个 Runtime 往盘上写了几次；`failBatch` 让下一笔多条的写失败一次（崩在两次写之间，或那一笔写到一半）。 */
function home() {
  const dir = mkdtempSync(join(tmpdir(), "prologue-ask-parked-"));
  dirs.push(dir);
  mkdirSync(join(dir, "project"));
  return { dir, storageRoot: join(dir, "store"), project: join(dir, "project") };
}

async function openRuntime(storageRoot: string, options: { readonly ttlMs?: number; readonly app?: typeof APP } = {}) {
  const actual = createNodeHost({ storageRoot });
  const probe = { writes: 0, log: [] as string[][], failBatch: false as false | "before" | "partway" };
  const storage = actual.storage;
  const writes = new Set<PropertyKey>(["commit", "commitBatch", "remove", "purge", "discard"]);
  const counted = new Proxy(storage, {
    get(target, name) {
      const value = Reflect.get(target, name, target) as unknown;
      if (typeof value !== "function") return value;
      const bound = (value as (...args: unknown[]) => unknown).bind(target);
      if (!writes.has(name)) return bound;
      return async (...args: unknown[]) => {
        probe.writes += 1;
        const batch = name === "commitBatch" ? (args[0] as readonly { kind: string }[]) : [args[0] as { kind: string }];
        probe.log.push(batch.map((one) => one.kind));
        if (name === "commitBatch" && probe.failBatch !== false && (args[0] as readonly unknown[]).length > 1) {
          const mode = probe.failBatch;
          probe.failBatch = false;
          // "partway": the process dies after the batch's first write, as an in-order Host can between its writes.
          if (mode === "partway") await target.commit((args[0] as Parameters<typeof target.commit>[0][])[0]!);
          throw new Error("injected: the process went down during this write");
        }
        return bound(...args);
      };
    },
  });
  const host = { ...actual, storage: counted };
  const runtime = await createRuntime({
    app: options.app ?? APP,
    host,
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(options.ttlMs === undefined ? {} : { config: { tool: { inputWaitTtlMs: options.ttlMs } } }),
  });
  let down = false;
  const shutdown = async () => {
    if (down) return;
    down = true;
    await runtime.shutdown();
  };
  closers.push(shutdown);
  return { runtime, probe, shutdown };
}

/** 凭据与目录先备好，这样「拒绝时什么都不写」数的只是开跑本身。 */
const prepared = new WeakMap<Runtime, Map<string, { credentialRef: ExactRef<"credential">; rootRef: ExactRef<"authorized-root"> }>>();
async function prepare(runtime: Runtime, project: string) {
  const mine = prepared.get(runtime) ?? new Map();
  prepared.set(runtime, mine);
  if (!mine.has(project)) {
    mine.set(project, {
      credentialRef: (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref,
      rootRef: (await runtime.workspace.authorize({ path: project })).ref,
    });
  }
  return mine.get(project)!;
}

async function start(runtime: Runtime, endpoint: string, project: string, session: ExactRef<"session">, key: string, queued?: "carry") {
  const { credentialRef, rootRef } = await prepare(runtime, project);
  const opened = await runtime.sessions.open(session);
  if (opened === undefined) throw new Error("the session is not on this Runtime");
  return runtime.startAgentRun({
    session: opened, rootRef,
    start: { protocol: "openai-compatible", endpoint, credentialRef, model: "scripted", messages: [{ role: "user", text: "Prepare the release." }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: ["ask-user"] },
    ...(queued === undefined ? {} : { queued, history: "session" as const }),
  });
}

function until(run: Run, type: ModelEvent["type"]): Promise<Extract<ModelEvent, { type: typeof type }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type}`)), 10_000);
    run.subscribe((event) => {
      if (event.type === type) { clearTimeout(timer); resolve(event as never); }
    });
  });
}

/** 第一个 Runtime 问出一道题，然后正常关机。`onBoard` 时这一跑是板上一步的尝试（App 在开跑后把它绑上）。 */
async function askThenShutDown(options: { readonly ttlMs?: number; readonly onBoard?: true } = {}) {
  const where = home();
  const model = await modelServer();
  const first = await openRuntime(where.storageRoot, options);
  const session = (await first.runtime.sessions.create()).ref;
  const { run } = await start(first.runtime, model.endpoint, where.project, session, "ask-once");
  const asked = await until(run, "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
  let board: ExactRef<"task-board"> | undefined;
  if (options.onBoard) {
    const boards = runBoardOf(first.runtime);
    board = (await boardOf(boards, { nodes: [{ id: "release", title: "prepare the release", dependsOn: [], onFailure: "block-for-human", assignee: session }] })).ref;
    await boards.beginAttempt({ ref: board, nodeId: "release", attempt: { session, run: run.ref, requestKey: "start:release" }, atMs: Date.now() });
    await boards.transition({ ref: board, nodeId: "release", to: "running" });
  }
  const seen: ModelEvent[] = [];
  run.subscribe((event) => seen.push(event));
  await first.shutdown();
  return { ...where, model, session, run: run.ref, pending: asked.pendingRef, oldRun: run, oldSeen: seen, old: first, board };
}

const releaseStep = (runtime: Runtime, board: ExactRef<"task-board">) => runtime.boards.get(board).nodes.find((one) => one.id === "release")!;

const parkedView = async (runtime: Runtime, session: ExactRef<"session">, run: ExactRef<"run">) =>
  (await runtime.sessions.inspectRecovery(session)).runs.find((one) => one.ref.id === run.id);

async function queuedOf(runtime: Runtime, session: ExactRef<"session">) {
  const opened = await runtime.sessions.open(session);
  return (await opened!.inputQueue()).queued;
}

describe("✅ 正常关机：等人回答的那一跑停放在题上，答案交给下一跑", () => {
  it("**关机不结束这道题；旧执行者之后什么都不写；重开后回答一次只排一条，下一跑的真实请求里有题和答案**", async () => {
    const parked = await askThenShutDown();
    // The old executor is sealed: its Run reports nothing more, and cancelling it after shutdown writes nothing.
    const writesAtShutdown = parked.old.probe.writes;
    await parked.oldRun.cancel();
    await sleep(100);
    expect(parked.old.probe.writes).toBe(writesAtShutdown);
    expect(parked.oldSeen.filter((one) => one.type === "cancelled" || one.type === "failed")).toEqual([]);

    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    expect(view).toMatchObject({ parked: { pending: { id: parked.pending.id } }, canAnswer: true, canClose: true });
    expect(view!.questions).toEqual([expect.objectContaining({ ref: expect.objectContaining({ id: parked.pending.id }), prompt: QUESTION })]);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");

    const report = await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(report.runs.find((one) => one.ref.id === parked.run.id)).toBeUndefined();
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(Number.isFinite(queued[0]!.acceptedAtMs)).toBe(true);
    expect(queued[0]).toMatchObject({ key: `answer.${parked.pending.id}`, source: "person", from: { run: parked.run.id, endedBy: { code: "RUN_INTERRUPTED" } } });
    // The answer goes over as ask-user would have returned it: the question's id under `answered`, no `pending` (BL-176).
    const [said, , data] = queued[0]!.text.split("\n");
    expect(said).toContain(`(question ${parked.pending.id})`);
    expect(JSON.parse(data!).answer).toEqual({ kind: "text", value: ANSWER, answered: parked.pending.id });

    // Answering again changes nothing.
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: "Something else." }))
      .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);

    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-answer", "carry");
    await until(run, "completed");
    const body = parked.model.bodies.at(-1)!;
    expect(body).toContain(QUESTION);
    expect(body).toContain(ANSWER);
    expect(body).toContain("answered-after-interruption");
    const session = (await next.runtime.sessions.open(parked.session))!;
    expect(projectInputReceipts(await session.replay(run.ref))[0]!.acceptedAtMs).toBe(queued[0]!.acceptedAtMs);
  }, 30_000);
});

describe("✅ 两次写之间崩溃：重开、查看或再答时只补一次，不重复排队", () => {
  it.each(["restart", "inspect", "answer"] as const)("**%s 补做交出那一笔，排队里只有一条**", async (repairBy) => {
    const parked = await askThenShutDown();
    const crashed = await openRuntime(parked.storageRoot);
    const view = await parkedView(crashed.runtime, parked.session, parked.run);
    crashed.probe.failBatch = "before";
    // Step 1 (the question is settled) lands; step 2 (the run's close with the queued answer) does not.
    await crashed.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(crashed.probe.failBatch).toBe(false);
    expect((await crashed.runtime.effects.pendings.readSettlement(parked.pending))?.pending.state).toBe("settled");
    expect(await queuedOf(crashed.runtime, parked.session)).toHaveLength(0);
    // Until it is handed over, the session refuses a new run, and the refusal writes nothing.
    await prepare(crashed.runtime, parked.project);
    const before = crashed.probe.writes;
    await expect(start(crashed.runtime, parked.model.endpoint, parked.project, parked.session, "too-early")).rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    expect(crashed.probe.writes).toBe(before);

    let runtime = crashed.runtime;
    if (repairBy === "restart") {
      await crashed.shutdown();
      runtime = (await openRuntime(parked.storageRoot)).runtime;
    } else if (repairBy === "inspect") {
      await runtime.sessions.inspectRecovery(parked.session);
    } else {
      await expect(runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }))
        .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    }
    const queued = await queuedOf(runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    // Every later repair finds nothing to do.
    await runtime.sessions.inspectRecovery(parked.session);
    expect(await queuedOf(runtime, parked.session)).toHaveLength(1);
    expect(await parkedView(runtime, parked.session, parked.run)).toBeUndefined();
    const { run } = await start(runtime, parked.model.endpoint, parked.project, parked.session, `after-${repairBy}`, "carry");
    await until(run, "completed");
    expect(parked.model.bodies.at(-1)).toContain(ANSWER);
  }, 30_000);
});

describe("✅ 交出那一笔写到一半崩溃", () => {
  it("**答案已进排队、这一跑还停放着：重开时收场，不再排第二条**", async () => {
    const parked = await askThenShutDown();
    const crashed = await openRuntime(parked.storageRoot);
    const view = await parkedView(crashed.runtime, parked.session, parked.run);
    crashed.probe.failBatch = "partway";
    await crashed.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(await queuedOf(crashed.runtime, parked.session)).toHaveLength(1);
    // The run is still parked (its close did not land), so the session still refuses a new run until the repair.
    await expect(start(crashed.runtime, parked.model.endpoint, parked.project, parked.session, "too-early")).rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    await crashed.shutdown();

    const next = await openRuntime(parked.storageRoot);
    expect(await parkedView(next.runtime, parked.session, parked.run)).toBeUndefined();
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-partway", "carry");
    await until(run, "completed");
    expect(parked.model.bodies.at(-1)).toContain(ANSWER);
  }, 30_000);
});

describe("✅ 身份与授权在回答那一刻现查；App 的最后一道核对同步、紧挨着第一笔写", () => {
  it("**`assertBeforeAnswer` 抛错：原样拒绝，题没结、没排队、什么都没写；同一道题之后照常答得了**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    const revoked = Object.assign(new Error("this person may no longer answer here"), { code: "APP_AUTHORITY_REVOKED" });
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { throw revoked; } })).rejects.toBe(revoked);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
    const still = await parkedView(next.runtime, parked.session, parked.run);
    expect(still).toMatchObject({ canAnswer: true, version: view!.version });
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, still!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => undefined });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);
  }, 30_000);

  it("**`assertBeforeAnswer` 与第一笔写之间不让出事件循环：在它里面排下的撤权，落地时那一笔已经发出**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    let checkedAt: number | undefined;
    let revokedAt: number | undefined;
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }, {
      assertBeforeAnswer: () => {
        checkedAt = next.probe.log.length;
        // A revocation arriving from outside (an HTTP request, an IPC message) lands on a later turn of the event loop.
        setImmediate(() => { revokedAt = next.probe.log.length; });
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(checkedAt).toBeDefined();
    expect(revokedAt).toBeDefined();
    // Between the check and that later turn, the first write (the question settled in the pending ledger) was already issued.
    expect(next.probe.log.slice(checkedAt, revokedAt).some((kinds) => kinds.some((kind) => kind.includes("pending")))).toBe(true);
  }, 30_000);

  it("**`assertBeforeAnswer` 返回 Promise 算违约：`RUN_NOT_REPLAYABLE`，什么都没写**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: (async () => undefined) as unknown as () => void })).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
  }, 30_000);

  it("**会话已归档：`SESSION_NOT_ACTIVE`，`assertBeforeAnswer` 没被调用，什么都没写**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    await (await next.runtime.sessions.open(parked.session))!.archive();
    const before = next.probe.writes;
    let asked = false;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { asked = true; } })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(asked).toBe(false);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
  }, 30_000);
});

describe("✅ 两个拒绝码各自的情形，拒绝时什么都不写", () => {
  it("**`SESSION_RUN_PARKED`：题还开着时这条会话不开新的一跑**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    await prepare(next.runtime, parked.project);
    const before = next.probe.writes;
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "while-parked")).rejects.toMatchObject({ code: "SESSION_RUN_PARKED" });
    expect(next.probe.writes).toBe(before);
    expect(parked.model.bodies).toHaveLength(1);
    // Another session is not held up.
    const other = (await next.runtime.sessions.create()).ref;
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, other, "other-session");
    await until(run, "completed");
  }, 30_000);

  it("**`SESSION_RECOVERY_BUSY`：两处同时回答，只有一处的答案被收下**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const answers = await Promise.allSettled([
      next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }),
      next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: "No." }),
    ]);
    expect(answers.map((one) => one.status)).toEqual(["fulfilled", "rejected"]);
    expect((answers[1] as PromiseRejectedResult).reason).toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    expect(queued[0]!.text).not.toContain("\"No.\"");
  }, 30_000);
});

describe("✅ 过期", () => {
  it("**停放的题过期后回答得 `PENDING_EXPIRED`，这条会话不再被挡**", async () => {
    const parked = await askThenShutDown({ ttlMs: 1_500 });
    await sleep(1_700);
    const next = await openRuntime(parked.storageRoot, { ttlMs: 1_500 });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }))
      .rejects.toMatchObject({ code: "PENDING_EXPIRED" });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry");
    await until(run, "completed");
  }, 30_000);
});

describe("✅ 停放的跑绑着板上一步", () => {
  it("**重开后那次尝试仍是 running，不被当成崩溃对账；回答交出后收成 settled**", async () => {
    const parked = await askThenShutDown({ onBoard: true });
    const next = await openRuntime(parked.storageRoot);
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "running", run: { id: parked.run.id } }] });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    // The marker names the step as it stood when the run was parked.
    expect(view!.parked).toMatchObject({ step: { board: { id: parked.board!.id }, node: "release", generation: releaseStep(next.runtime, parked.board!).generation } });
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "settled" }] });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);
  }, 30_000);

  it("**停机期间题过期：重开时那一步回 blocked（一道没人答的题不进对账），会话不再被挡**", async () => {
    const parked = await askThenShutDown({ onBoard: true, ttlMs: 1_500 });
    await sleep(1_700);
    const next = await openRuntime(parked.storageRoot, { ttlMs: 1_500 });
    const step = releaseStep(next.runtime, parked.board!);
    expect(step.state).toBe("blocked");
    expect(step.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, run: { id: parked.run.id } });
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry-down");
    await until(run, "completed");
  }, 30_000);

  it("**运行中题过期：下一次开跑前那一步回 blocked（一道没人答的题不进对账），会话不再被挡**", async () => {
    const parked = await askThenShutDown({ onBoard: true, ttlMs: 2_500 });
    const next = await openRuntime(parked.storageRoot, { ttlMs: 2_500 });
    // Still open right after the restart: the step is held, and the session is held up.
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "running" }] });
    await prepare(next.runtime, parked.project);
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "before-expiry")).rejects.toMatchObject({ code: "SESSION_RUN_PARKED" });
    await sleep(2_700);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry-running");
    await until(run, "completed");
    const step = releaseStep(next.runtime, parked.board!);
    expect(step.state).toBe("blocked");
    expect(step.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, run: { id: parked.run.id } });
  }, 30_000);

  it("**那一步已经换手（代次变了）：`TASKBOARD_STALE_GENERATION`，题没结、没排队，什么都没写**", async () => {
    const parked = await askThenShutDown({ onBoard: true });
    const next = await openRuntime(parked.storageRoot);
    const other = (await next.runtime.sessions.create()).ref;
    await next.runtime.boards.handOver({ ref: parked.board!, nodeId: "release", from: parked.session, to: other, note: "taken over while the run was parked", atMs: Date.now() });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    let asked = false;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { asked = true; } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(asked).toBe(false);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
  }, 30_000);
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

describe("✅ 没带停放标记的崩溃孤儿照旧", () => {
  it("**强杀时在等题的那一跑：不停放、不能回答、什么都不写，关掉照旧**", async () => {
    const where = home();
    const child = spawn(process.execPath, [CHILD, where.dir, "progress"], { stdio: ["ignore", "pipe", "pipe"] });
    let before: { session: ExactRef<"session">; run: ExactRef<"run"> };
    try {
      before = await new Promise((resolve, reject) => {
        let out = "";
        let err = "";
        const timer = setTimeout(() => reject(new Error("Producer did not reach its boundary: " + err.slice(-600))), 15_000);
        child.stderr?.on("data", (chunk) => { err += chunk; });
        child.stdout?.on("data", (chunk) => {
          out += chunk;
          const end = out.indexOf("\n");
          if (end >= 0) { clearTimeout(timer); resolve(JSON.parse(out.slice(0, end))); }
        });
        child.once("exit", (code) => { clearTimeout(timer); reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-600))); });
      });
    } finally {
      await stop(child);
    }
    const next = await openRuntime(where.storageRoot, { app: { appId: "prologue.run-recovery.live", appVersion: "0.1.0" } });
    const view = await parkedView(next.runtime, before.session, before.run);
    expect(view).toBeDefined();
    expect(view!.parked).toBeUndefined();
    expect(view!.canAnswer).toBe(false);
    expect(view!.questions).toHaveLength(1);
    const pending = view!.questions[0]!.ref;
    const writes = next.probe.writes;
    await expect(next.runtime.sessions.answerInterrupted(before.session, before.run, view!.version, pending, { kind: "text", text: ANSWER }))
      .rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    expect(next.probe.writes).toBe(writes);
    expect(next.runtime.effects.pendings.get(pending)?.state).toBe("open");
    const closed = await next.runtime.sessions.recoverRun(before.session, before.run, view!.version);
    expect(closed.runs.find((one) => one.ref.id === before.run.id)).toBeUndefined();
    expect(next.runtime.effects.pendings.get(pending)?.state).toBe("cancelled");
    expect(await queuedOf(next.runtime, before.session)).toHaveLength(0);
  }, 30_000);
});

describe("✅ 停放之后进程自己退出", () => {
  it("**关机停放了等题的那一跑：子进程不靠强杀几秒内退出，这一跑确实停放在题上**", async () => {
    const where = home();
    // NODE_USE_SYSTEM_CA makes Node load the system certificate store on a thread that its exit then waits for (seconds
    // under load, seen in a sample of a lingering child: CleanupCachedRootCertificates → uv_thread_join). That is Node's
    // own exit, not a handle of the run; this test is about the latter, so the child runs without it.
    const { NODE_USE_SYSTEM_CA: _systemCa, ...env } = process.env;
    const child = spawn(process.execPath, [CHILD, where.dir, "park"], { stdio: ["ignore", "pipe", "pipe"], env });
    let exit: { code: number | null; afterMs: number };
    const lines: string[] = [];
    let err = "";
    try {
      // Two phases, timed apart. Reaching the question is up to machine load (up to 30 s). After it the child shuts
      // down, which parks the run, and has to end on its own; the run's wall-clock budget is the default 15 minutes,
      // so a timer left armed would keep it alive that long.
      let askedAt: number | undefined;
      let shutDownAt: number | undefined;
      let pending = "";
      child.stdout?.on("data", (chunk) => {
        pending += chunk;
        for (let end = pending.indexOf("\n"); end >= 0; end = pending.indexOf("\n")) {
          const line = pending.slice(0, end);
          pending = pending.slice(end + 1);
          lines.push(line);
          if (line === "asked") askedAt = Date.now();
          else if (askedAt !== undefined && shutDownAt === undefined) shutDownAt = Date.now();
        }
      });
      child.stderr?.on("data", (chunk) => { err += chunk; });
      exit = await new Promise((resolve, reject) => {
        const toAsk = setTimeout(() => reject(new Error(`The child did not reach its question within 30 s: ${err.slice(-600)}`)), 30_000);
        let toExit: ReturnType<typeof setTimeout> | undefined;
        const asked = setInterval(() => {
          if (askedAt === undefined) return;
          clearInterval(asked);
          clearTimeout(toAsk);
          toExit = setTimeout(() => reject(new Error(`The child reached its question but was still alive 20 s later (${shutDownAt === undefined ? "it had not finished shutting down" : "after it parked and shut down"}): ${err.slice(-600)}`)), 20_000);
        }, 10);
        child.once("exit", (code) => {
          clearInterval(asked);
          clearTimeout(toAsk);
          clearTimeout(toExit);
          resolve({ code, afterMs: shutDownAt === undefined ? Number.POSITIVE_INFINITY : Date.now() - shutDownAt });
        });
      });
    } finally {
      await stop(child);
    }
    expect(lines[0], `the child ended before it reached its question: ${err.slice(-600)}`).toBe("asked");
    expect(exit.code, `the child did not shut down cleanly: ${err.slice(-600)}`).toBe(0);
    expect(exit.afterMs, "the child lingered after it parked and shut down").toBeLessThan(5_000);
    const before: { session: ExactRef<"session">; run: ExactRef<"run"> } = JSON.parse(lines[1]!);
    const next = await openRuntime(where.storageRoot, { app: { appId: "prologue.run-recovery.live", appVersion: "0.1.0" } });
    const view = await parkedView(next.runtime, before.session, before.run);
    expect(view?.parked).toBeDefined();
    expect(view?.canAnswer).toBe(true);
  }, 60_000);
});
