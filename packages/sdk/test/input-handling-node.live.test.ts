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

/**
 * 输入回执第三刀：处理说明与有界提醒（[合同](../../../docs/slices/input-handling.md)）的真实 Host 证据：
 * 真实 Node Host、本机回环的真实 HTTP 流、真实磁盘；强杀用真实子进程。
 */

const APP = { appId: "prologue.input-handling.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/input-handling-child.mjs", import.meta.url));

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
const toolFrame = (id: string, name: string, args: unknown) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const idsIn = (body: string): string[] => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map((one) => one[1]!);

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * 回环上的真实模型服务。第一次请求流出一句后挂住（等测试放行——补充要在这一段里送进来）；
 * 其余请求交给 `script`，它按请求体里出现的输入编号回帧。
 */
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

async function openRuntime(app: typeof APP, storageRoot: string, config?: Parameters<typeof createRuntime>[0]["config"]): Promise<Runtime> {
  const runtime = await createRuntime({
    app,
    host: createNodeHost({ storageRoot }),
    preset: "local-agent",
    network: { model: true, loopback: true },
    ...(config === undefined ? {} : { config }),
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  return runtime;
}

/** App-tools 模式的一跑：只有说明工具，不碰工作区；真实 HTTP 流。 */
function appStart(endpoint: string, credentialRef: ExactRef<"credential">, text: string) {
  return {
    workspace: "app" as const,
    start: { protocol: "openai-compatible" as const, endpoint, credentialRef, model: "scripted", messages: [{ role: "user" as const, text }] },
    agent: { toolNames: ["acknowledge-inputs"] },
  };
}

describe("✅ 处理说明：真实 HTTP 流与真实磁盘", () => {
  it("**真实请求体里补充后跟着编号说明；真实 tool_use 帧调 acknowledge-inputs，账与投影一致、callId 对得上真实那次调用；关掉 Runtime 同盘重开，投影一致**", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-handling-"));
    dirs.push(home);
    const storageRoot = join(home, "store");
    const model = await modelServer(({ n, ids }) =>
      n === 1 ? toolFrame("ack-live", "acknowledge-inputs", { items: [{ input: ids[0], treatment: "apply-now", kind: "correction", impacts: ["approach"], note: "use the new fixture" }] })
        : frame("all done"));
    const runtime = await openRuntime(APP, storageRoot);
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    const parts = appStart(model.endpoint, credentialRef, "go");
    const { run, control } = await runtime.startAgentRun({ session, ...parts, agent: { ...parts.agent, idempotencyKey: "handling-live-1" } });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "first"), "the first reply to stream");
    const { steerId } = await control.steer({ text: "LIVE-STEER actually use the new fixture" });
    model.release();
    await waitFor(() => events.find(isTerminal), "the run to end");
    expect(events.at(-1)?.type).toBe("completed");

    // 真实请求体：原文之后紧跟编号说明（说明里没有正文）；每次请求都带着说明工具。
    expect(model.bodies).toHaveLength(3);
    const second = JSON.parse(model.bodies[1]!) as { messages: { content: string }[]; tools: { function: { name: string } }[] };
    const at = second.messages.findIndex((m) => m.content === "LIVE-STEER actually use the new fixture");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(second.messages[at + 1]!.content).toContain(`has the id ${steerId}.`);
    expect(second.messages[at + 1]!.content).not.toContain("LIVE-STEER");
    for (const body of model.bodies) expect((JSON.parse(body) as { tools: { function: { name: string } }[] }).tools.map((t) => t.function.name)).toEqual(["acknowledge-inputs"]);

    const usage = events.flatMap((e) => (e.type === "usage-recorded" ? [e.callId] : []));
    expect(events.filter((e) => e.type === "inputs-acknowledged")).toEqual([{
      type: "inputs-acknowledged",
      callId: usage[1],
      toolCallId: "ack-live",
      items: [{ steerId, treatment: "apply-now", kind: "correction", targets: [], impacts: ["approach"], note: "use the new fixture" }],
    }]);
    const receipts = projectInputReceipts(events);
    expect(receipts).toMatchObject([{ steerId, state: "read", readBy: usage[1], handlingRevisions: 1, handling: { treatment: "apply-now", callId: usage[1] } }]);

    // 同一块盘、新的 Runtime：账原样回放，投影推出来一样。
    await runtime.shutdown();
    const reopened = await openRuntime(APP, storageRoot);
    const again = (await reopened.sessions.open(session.ref))!;
    expect(projectInputReceipts(await again.replay(run.ref))).toEqual(receipts);
  }, 30_000);

  it("**holdFinish 打开：真实 HTTP 上第一次想收工被挡，第二次请求体里有只写编号的提醒，说明之后完成**", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-handling-hold-"));
    dirs.push(home);
    const model = await modelServer(({ n, ids }) =>
      n === 1 ? frame("here is my answer")
        : n === 2 ? toolFrame("ack-hold", "acknowledge-inputs", { items: [{ input: ids[0], treatment: "noted" }] })
        : frame("final"));
    const runtime = await openRuntime(APP, join(home, "store"), { agent: { inputReminders: { holdFinish: true } } });
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    const parts = appStart(model.endpoint, credentialRef, "go");
    const { run, control } = await runtime.startAgentRun({ session, ...parts, agent: { ...parts.agent, idempotencyKey: "handling-live-hold" } });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "first"), "the first reply to stream");
    const { steerId } = await control.steer({ text: "HOLD-PRIVATE please note this" });
    model.release();
    await waitFor(() => events.find(isTerminal), "the run to end");
    expect(events.at(-1)?.type).toBe("completed");
    expect(events.filter((e) => e.type === "model-response-repair" && e.reason === "input-unacknowledged")).toHaveLength(1);
    expect(model.bodies).toHaveLength(4);
    expect(model.bodies[1]).not.toContain("not been acknowledged");
    const reminder = (JSON.parse(model.bodies[2]!) as { messages: { content: string }[] }).messages.map((m) => m.content).find((c) => c.includes("not been acknowledged"))!;
    expect(reminder).toContain(steerId);
    expect(reminder).not.toContain("HOLD-PRIVATE");
    expect(projectInputReceipts(events)[0]).toMatchObject({ steerId, state: "read", handling: { treatment: "noted" } });
  }, 30_000);
});

async function killedAfterRead(): Promise<{ temp: string; session: ExactRef<"session">; run: ExactRef<"run"> }> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-input-handling-kill-"));
  dirs.push(temp);
  mkdirSync(join(temp, "project"));
  const child: ChildProcess = spawn(process.execPath, [CHILD, temp], { stdio: ["ignore", "pipe", "pipe"] });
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

describe("✅ 处理说明：强杀之后", () => {
  it("**真实子进程里补充已读到、说明之前被 SIGKILL：收口前后投影都是「读到、没说明」，收口后 endedBy 是 RUN_INTERRUPTED，零模型调用、不提醒、不开新跑；读到了的不进会话队列；之后的续跑请求体里没有提醒**", async () => {
    const { temp, session: sessionRef, run: runRef } = await killedAfterRead();
    let modelCalls = 0;
    const bodies: string[] = [];
    const runtime = await createRuntime({
      app: { appId: "prologue.input-handling.live", appVersion: "0.1.0" },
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
    const prefix = projectInputReceipts(await session.readRunProgress(runRef));
    expect(prefix).toMatchObject([{ text: "Keep the existing tests unchanged.", state: "read" }]);
    expect(prefix[0]!.handling).toBeUndefined();

    const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
    await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
    expect(modelCalls).toBe(0);
    const reopened = (await runtime.sessions.open(sessionRef))!;
    const closed = await reopened.replay(runRef);
    const receipts = projectInputReceipts(closed);
    expect(receipts).toMatchObject([{ state: "read" }]);
    expect(receipts[0]!.handling).toBeUndefined();
    expect(receipts[0]!.endedBy).toBeUndefined();
    expect(closed.at(-1)).toMatchObject({ type: "failed", error: { code: "RUN_INTERRUPTED" } });
    expect(closed.some((e) => e.type === "inputs-acknowledged")).toBe(false);
    expect((await reopened.inputQueue()).queued).toEqual([]);
    expect((await reopened.conversation()).turns.map((turn) => turn.runRef.id)).toEqual([runRef.id]);

    // 续跑（换一个能出网的新 Runtime，同一块盘）：上一跑读到没说明的，这一跑不提醒、也不能在这一跑说明。
    await runtime.shutdown();
    const model = await modelServer(() => frame("continued"));
    const online = await openRuntime(APP, join(temp, "store"));
    const sessionAgain = (await online.sessions.open(sessionRef))!;
    const credentialRef = (await online.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const parts = appStart(model.endpoint, credentialRef, "continue please");
    const next = await online.startAgentRun({ session: sessionAgain, ...parts, agent: { ...parts.agent, idempotencyKey: "handling-live-after" }, history: "session" });
    // 这台模型服务的第一次请求会流出一句后挂住等放行：等它收到请求再放。
    await waitFor(() => (model.bodies.length > 0 ? true : undefined), "the continued request");
    model.release();
    const events = await ended(next.run);
    expect(events.at(-1)?.type).toBe("completed");
    bodies.push(...model.bodies);
    expect(bodies.join("\n")).not.toContain("[unacknowledged-input]");
    expect(bodies.join("\n")).not.toContain("not been acknowledged");
    expect(projectInputReceipts(events)).toEqual([]);
  }, 40_000);
});
