import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, projectInputReceipts, type ExactRef, type ModelEvent, type Run, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { mintRef } from "../src/kernel/core/index.js";

/**
 * 输入回执第四刀：任务图、待办与问题引用输入（[合同](../../../docs/slices/input-board-refs.md)）的真实 Host 证据：
 * 真实 Node Host、本机回环的真实 HTTP 流、真实磁盘；强杀用真实子进程。
 */

const APP = { appId: "prologue.input-board-refs.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/input-board-refs-child.mjs", import.meta.url));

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

const frame = (text: string) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const toolFrame = (id: string, name: string, args: unknown) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const idsIn = (body: string): string[] => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map((one) => one[1]!);

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 回环上的真实模型服务：第一次请求流出一句后挂住，等测试放行；其余按 `script` 回帧。 */
async function modelServer(script: (call: { n: number; ids: string[] }) => string) {
  const bodies: string[] = [];
  let held: ServerResponse | undefined;
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const n = bodies.length;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (n === 0) {
      response.write(frame("first"));
      held = response;
      return;
    }
    response.end(`${script({ n, ids: idsIn(raw) })}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    held?.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { bodies, endpoint: `http://127.0.0.1:${address.port}/chat`, release: () => held?.end("data: [DONE]\n\n") };
}

async function openRuntime(storageRoot: string): Promise<Runtime> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot }),
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  return runtime;
}

describe("✅ 输入引用：真实 HTTP 流与真实磁盘", () => {
  it("**真实 tool_use 帧：板上 revise 的 forInputs、待办编号、带 about 的提问被回答、说明指向问题与节点——都落在真实磁盘上，同盘重开读回一致**", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-board-refs-"));
    dirs.push(home);
    mkdirSync(join(home, "project"));
    const storageRoot = join(home, "store");
    let boardId = "";
    let pendingId = "";
    // 绑定的跑开跑时板上已记了这一次尝试：版本在请求那一刻现取。
    let currentVersion = (): number => 1;
    const model = await modelServer(({ n, ids }) => {
      const a = ids[0]!;
      if (n === 1) {
        return toolFrame("revise-live", "board-revise", { board: boardId, version: currentVersion(), node: "b", change: "add", title: "cover signup", dependsOn: ["a"], onFailure: "block-for-human", forInputs: [a] });
      }
      if (n === 2) return toolFrame("todo-live", "update-todo", { items: [{ id: "t1", text: "write the signup test" }] });
      if (n === 3) return toolFrame("ask-live", "ask-user", { why: "Which signup route?", about: a });
      if (n === 4) {
        return toolFrame("ack-live", "acknowledge-inputs", { items: [{ input: a, treatment: "later-step", kind: "request", targets: [
          { kind: "board-node", board: boardId, id: "b" }, { kind: "todo", id: "t1" }, { kind: "pending", id: pendingId },
        ] }] });
      }
      return frame("all done");
    });
    const runtime = await openRuntime(storageRoot);
    const root = (await runtime.workspace.authorize({ path: join(home, "project") })).ref;
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    // 板工具只给绑定了节点的跑用：根节点归这条会话，再加节点 a。
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
      { id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
      { id: "a", title: "a", dependsOn: [], onFailure: "block-for-human" },
    ] });
    boardId = board.ref.id;
    currentVersion = () => runtime.boards.get(board.ref).version;
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: root,
      collaboration: { board: boardId, node: "root" },
      start: { protocol: "openai-compatible", endpoint: model.endpoint, credentialRef, model: "scripted", messages: [{ role: "user", text: "go" }] },
      agent: { mode: "build", idempotencyKey: "board-refs-live-1" },
    });
    const events: ModelEvent[] = [];
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "awaiting-input") {
        pendingId = event.pendingRef.id;
        void runtime.readClock().then((now) => runtime.effects.pendings.answer(event.pendingRef, { kind: "text", text: "the signup page" }, now));
      }
    });
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "first"), "the first reply to stream");
    const { steerId } = await control.steer({ text: "LIVE-STEER also cover the signup route" });
    model.release();
    await waitFor(() => events.find(isTerminal), "the run to end");
    expect(events.at(-1)?.type).toBe("completed");
    const outcomes = events.flatMap((e) => (e.type === "tool-result" ? [`${e.callId}:${e.outcome}`] : []));
    expect(outcomes).toEqual(["revise-live:returned", "todo-live:returned", "ask-live:returned", "ack-live:returned"]);

    const stamp = { session: session.ref.id, input: steerId };
    expect(runtime.boards.get(board.ref).nodes.find((n) => n.id === "b")?.origins).toEqual([stamp]);
    const closed = events.filter((e) => e.type === "pending-settled");
    expect(closed).toEqual([{ type: "pending-settled", pendingRef: expect.objectContaining({ id: pendingId }), about: stamp }]);
    const receipts = projectInputReceipts(events);
    expect(receipts).toMatchObject([{
      steerId, state: "read",
      handling: { treatment: "later-step", targets: [{ kind: "board-node", board: boardId, id: "b" }, { kind: "todo", id: "t1" }, { kind: "pending", id: pendingId }] },
      questions: [{ pending: pendingId, state: "settled" }],
    }]);

    // 同一块盘、新的 Runtime：板上的 origins、问题上的 about、账与投影都原样读回。
    await runtime.shutdown();
    const reopened = await openRuntime(storageRoot);
    expect(reopened.boards.get(board.ref).nodes.find((n) => n.id === "b")?.origins).toEqual([stamp]);
    expect((await reopened.effects.pendings.read(mintRef("pending", pendingId)))?.about).toEqual(stamp);
    const again = (await reopened.sessions.open(session.ref))!;
    expect(projectInputReceipts(await again.replay(run.ref))).toEqual(receipts);
  }, 40_000);
});

async function killedWhileAsking(): Promise<{ temp: string; session: ExactRef<"session">; run: ExactRef<"run">; pending: string; steerId: string }> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-input-board-refs-kill-"));
  dirs.push(temp);
  mkdirSync(join(temp, "project"));
  const child: ChildProcess = spawn(process.execPath, [CHILD, temp], { stdio: ["ignore", "pipe", "pipe"] });
  const before = await new Promise<{ session: ExactRef<"session">; run: ExactRef<"run">; pending: string; steerId: string }>((resolve, reject) => {
    let out = "";
    let err = "";
    const timer = setTimeout(() => reject(new Error("producer did not reach its question: " + err.slice(-600))), 20_000);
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
      reject(new Error("producer exited before its question: " + String(code) + " " + err.slice(-600)));
    });
  });
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
  return { temp, ...before };
}

describe("✅ 输入引用：强杀之后", () => {
  it("**真实子进程里带 about 的问题还在等人回答时被 SIGKILL：同盘重开，问题上的 about 还在；账上没有落定事件，投影是 unresolved（不猜成取消），零模型调用**", async () => {
    const { temp, session: sessionRef, run: runRef, pending, steerId } = await killedWhileAsking();
    let modelCalls = 0;
    const runtime = await createRuntime({
      app: APP,
      preset: "local-agent",
      network: { model: true, loopback: true },
      host: {
        ...createNodeHost({ storageRoot: join(temp, "store") }),
        prepareModelNetwork: async () => {
          modelCalls += 1;
          throw new Error("no model during recovery");
        },
      },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const session = (await runtime.sessions.open(sessionRef))!;

    // 问题在盘上：about 指着那条补充。
    const stored = await runtime.effects.pendings.read(mintRef("pending", pending));
    expect(stored?.about).toEqual({ session: sessionRef.id, input: steerId });

    // 收口前后：账上有「问了」、没有「落定」；这一跑没有终态时它还是 open，收口之后是 unresolved。
    const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
    expect(projectInputReceipts(await session.readRunProgress(runRef))[0]).toMatchObject({ steerId, questions: [{ pending, state: "open" }] });
    await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
    expect(modelCalls).toBe(0);
    const reopened = (await runtime.sessions.open(sessionRef))!;
    const closed = await reopened.replay(runRef);
    expect(closed.at(-1)).toMatchObject({ type: "failed", error: { code: "RUN_INTERRUPTED" } });
    expect(closed.some((e) => e.type === "pending-settled" || e.type === "pending-expired" || e.type === "pending-cancelled")).toBe(false);
    expect(projectInputReceipts(closed)[0]).toMatchObject({ steerId, questions: [{ pending, state: "unresolved" }] });
  }, 50_000);
});
