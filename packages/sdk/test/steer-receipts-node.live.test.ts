import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, projectInputReceipts, type ModelEvent, type PrologueError, type Runtime, type SteerReceipt } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 输入回执第一刀（[合同](../../../docs/slices/steer-receipts.md)）的真实 Host 证据：
 * 真实 Node Host、本机回环的真实 HTTP 流、真实磁盘；强杀用真实子进程（复用 Run 恢复的生产者）。
 */

const APP = { appId: "prologue.steer-receipts.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));
/** 生产者子进程的身份：Session 按 App 隔离，读它留下的会话要用同一个。 */
const CHILD_APP = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isTerminal = (event: ModelEvent) => event.type === "completed" || event.type === "failed" || event.type === "cancelled";

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 8000): Promise<T> {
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

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture() {
  const home = mkdtempSync(join(tmpdir(), "prologue-steer-receipts-"));
  dirs.push(home);
  const bodies: string[] = [];
  let held: ServerResponse | undefined;
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const n = bodies.length;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (n === 0) {
      // 第一次回复：先流出一句，然后挂住，等测试放行——补充要在这一段里送进来。
      response.write(frame("working on it"));
      held = response;
      return;
    }
    response.end(`${frame("done with your notes")}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const storageRoot = join(home, "store");
  const open = async (): Promise<Runtime> => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    return runtime;
  };
  const runtime = await open();
  const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  return {
    runtime,
    open,
    bodies,
    release: () => held?.end("data: [DONE]\n\n"),
    start: {
      protocol: "openai-compatible" as const,
      endpoint: `http://127.0.0.1:${address.port}/chat`,
      credentialRef,
      model: "scripted",
      messages: [{ role: "user" as const, text: "go" }],
    },
  };
}

describe("✅ 输入回执：真实 HTTP 流", () => {
  it("**补充有身份、撤回不入模、同键只算一次；读到点名的是真实那一次调用；重开 Runtime 后同一本账推出同样的回执**", async () => {
    const f = await fixture();
    const session = await f.runtime.sessions.create();
    const { run, control } = await f.runtime.startAgentRun({
      session,
      workspace: "none",
      start: f.start,
      agent: { idempotencyKey: "steer-receipts-live", toolNames: [] },
    });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "working on it"), "the first reply to stream");

    const kept = await control.steer({ text: "keep the existing tests", key: "note-1" });
    const again = await control.steer({ text: "keep the existing tests", key: "note-1" });
    let conflict: PrologueError | undefined;
    try {
      void control.steer({ text: "something else", key: "note-1" });
    } catch (error) {
      conflict = error as PrologueError;
    }
    const dropped = await control.steer({ text: "actually rename the module" });
    await control.withdrawSteer(dropped.steerId);
    const note = await control.steer({ text: "board updated: step 2 done", source: "app" });
    f.release();
    await waitFor(() => events.find(isTerminal), "the run to end");

    expect(events.at(-1)?.type).toBe("completed");
    expect(again).toEqual({ steerId: kept.steerId, replayed: true } satisfies SteerReceipt);
    expect(conflict?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
    expect(f.bodies).toHaveLength(2);
    // 真实请求体：留下的补充在，撤回的不在，应用的通知以数据包裹。
    expect(f.bodies[1]).toContain("keep the existing tests");
    expect(f.bodies[1]).not.toContain("actually rename the module");
    expect(f.bodies[1]).toContain("[app note, not the person's words]");
    expect(events.filter((e) => e.type === "prompt" && e.steerId !== undefined)).toHaveLength(3);

    const usage = events.flatMap((e) => (e.type === "usage-recorded" ? [e.callId] : []));
    expect(usage).toHaveLength(2);
    expect(events.filter((e) => e.type === "steer-read")).toEqual([
      { type: "steer-read", steerIds: [kept.steerId, note.steerId], callId: usage[1] },
    ]);
    const receipts = projectInputReceipts(events);
    expect(receipts.map((r) => [r.steerId, r.state, r.source])).toEqual([
      [kept.steerId, "read", "person"],
      [dropped.steerId, "withdrawn", "person"],
      [note.steerId, "read", "app"],
    ]);

    // 重开：同一块盘、新的 Runtime，账原样回放，回执推出来一样。
    await f.runtime.shutdown();
    const reopened = await f.open();
    const again2 = (await reopened.sessions.open(session.ref))!;
    const replayed = await again2.replay(run.ref);
    expect(projectInputReceipts(replayed)).toEqual(receipts);
  }, 30_000);
});

async function killedWithSteers(): Promise<{ temp: string; session: { kind: "session"; id: string; revision: number }; run: { kind: "run"; id: string; revision: number } }> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-steer-receipts-kill-"));
  dirs.push(temp);
  mkdirSync(join(temp, "project"));
  const child: ChildProcess = spawn(process.execPath, [CHILD, temp, "steer"], { stdio: ["ignore", "pipe", "pipe"] });
  const before = await new Promise<{ session: { kind: "session"; id: string; revision: number }; run: { kind: "run"; id: string; revision: number } }>((resolve, reject) => {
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

describe("✅ 输入回执：强杀之后", () => {
  it("**真实子进程收下两条补充后被 SIGKILL；新 Runtime 收口后，两条都是「没读到」，原因带着 RUN_INTERRUPTED，零模型调用**", async () => {
    const { temp, session: sessionRef, run: runRef } = await killedWithSteers();
    let modelCalls = 0;
    const runtime = await createRuntime({
      app: CHILD_APP,
      preset: "local-agent",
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
    const prefix = await session.readRunProgress(runRef);
    // 收口之前：账停在「收下了」——还没有终态，回执就不说「没读到」。
    expect(projectInputReceipts(prefix).map((r) => r.state)).toEqual(["accepted", "accepted"]);
    const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
    await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
    const closed = await (await runtime.sessions.open(sessionRef))!.replay(runRef);
    const receipts = projectInputReceipts(closed);
    expect(receipts.map((r) => [r.text, r.state, r.applied, r.endedBy])).toEqual([
      ["Keep the existing tests unchanged.", "unread", false, { state: "failed", code: "RUN_INTERRUPTED" }],
      ["This supplement is not my answer to the question.", "unread", false, { state: "failed", code: "RUN_INTERRUPTED" }],
    ]);
    expect(modelCalls).toBe(0);
  }, 30_000);
});
