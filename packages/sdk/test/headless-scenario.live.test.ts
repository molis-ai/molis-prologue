import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type Runtime, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 场景验收：无界面 / 后台。
 *
 * 没有新功能项。消费者是**真实的、没有窗口的 Node 进程**（`fixtures/headless-child.mjs`，读构建出来的
 * `dist`）：一个跑完 Agent 并把终态和回执写进日志，一个往本机队列排任务后退出，另一个之后起来、
 * 从盘上把队列读回来、到点触发；队列里正在跑的那一条被强杀后，重开进对账而不是重跑。
 * 周期任务与「能不能宣称关窗口还在跑」在进程内验。对应 `docs/product/requirements/scenarios/headless.md`
 * 和 `docs/slices/headless-scenario.md`。
 *
 * 这些验的是**无界面形态**，不用它证明桌面沙箱，也不用周期任务冒充进程能力。
 */

const APP = { appId: "prologue.headless.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/headless-child.mjs", import.meta.url));
const KEY = "synthetic-model-key-0123456789";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 15_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

function say(response: ServerResponse, text: string): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}

function call(response: ServerResponse, name: string, args: object): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(
    `data: ${JSON.stringify({
      usage: { prompt_tokens: 7, completion_tokens: 3 },
      choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }],
    })}\n\ndata: [DONE]\n\n`,
  );
}

interface Body {
  messages: { role: string; content: unknown }[];
}

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 无状态的脚本：这一轮还没有工具结果就读文件，有了就收口。哪个进程来问都一样。 */
async function startModel() {
  const requests: Body[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as Body;
    requests.push(body);
    const seen = body.messages.some((message) => message.role === "tool");
    if (!seen && (body as { tools?: unknown[] }).tools?.length) return call(response, "read", { path: "NOTES.md" });
    return say(response, "The notes say the nightly report is ready.");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { port: address.port, requests };
}

function scratch() {
  const temp = mkdtempSync(join(tmpdir(), "prologue-headless-live-"));
  dirs.push(temp);
  mkdirSync(join(temp, "project"));
  mkdirSync(join(temp, "store"));
  writeFileSync(join(temp, "project", "NOTES.md"), "HEADLESS-FACT: the nightly report is ready.\n");
  return temp;
}

interface Row {
  readonly [key: string]: unknown;
}

/** 起一个没有窗口的消费者进程，收它在 stdout 上说的每一行 JSON。 */
function spawnChild(temp: string, mode: string, port: number, delayMs = 1500) {
  const child: ChildProcess = spawn(process.execPath, [CHILD, temp, mode, String(port), String(delayMs)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PROLOGUE_MODEL_KEY: KEY },
  });
  const rows: Row[] = [];
  let err = "";
  let out = "";
  child.stdout?.on("data", (chunk) => {
    out += chunk;
    for (let end = out.indexOf("\n"); end >= 0; end = out.indexOf("\n")) {
      const line = out.slice(0, end);
      out = out.slice(end + 1);
      try {
        rows.push(JSON.parse(line) as Row);
      } catch {
        // 不是 JSON 的行忽略
      }
    }
  });
  child.stderr?.on("data", (chunk) => (err += chunk));
  closers.push(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
  });
  return {
    child,
    rows,
    stderr: () => err.slice(-800),
    event: (name: string) => waitFor(() => rows.find((row) => row["event"] === name), `the "${name}" event (stderr: ${err.slice(-300)})`),
    exited: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
      const [code] = (await once(child, "exit")) as [number | null];
      return code;
    },
    kill: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGKILL");
        await exited;
      }
    },
  };
}

const receipts = (temp: string): Row[] => {
  const file = join(temp, "receipts.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Row);
};

describe("✅ 无界面：没有窗口的消费者跑完一次 Agent，拿到终态", () => {
  it("**真实的无窗口进程：Agent 读真文件、跑到 completed，终态和回执写进日志，钥匙一个字没出现**", async () => {
    const temp = scratch();
    const model = await startModel();
    const c = spawnChild(temp, "run-once", model.port);

    const ready = await c.event("ready");
    // 握手回执照实：没有窗口，所以没有原生选择器；脱离前台是真的，隔离按实际探测。
    expect(ready["detached"]).toBe(true);
    const capabilities = ready["capabilities"] as Record<string, string>;
    expect(capabilities["resource.intake"]).toBe("present");
    expect(["present", "absent"]).toContain(capabilities["sandbox"]);
    expect(capabilities["workspace.read"]).toBe("present");

    const done = await c.event("done");
    expect(done["terminal"]).toBe("completed");
    expect(await c.exited()).toBe(0);

    const tools = done["tools"] as { name: string; outcome: string; text: string }[];
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ name: "read", outcome: "returned" });
    expect(tools[0]?.text).toContain("HEADLESS-FACT");

    // 日志里有同一份终态回执。
    const logged = receipts(temp).find((row) => row["event"] === "terminal");
    expect(logged).toMatchObject({ mode: "run-once", terminal: "completed" });
    expect(model.requests.length).toBeGreaterThanOrEqual(2);

    // 钥匙从环境进去，哪儿都没读回明文：日志、stdout 都没有。
    expect(JSON.stringify(c.rows)).not.toContain(KEY);
    expect(readFileSync(join(temp, "receipts.jsonl"), "utf8")).not.toContain(KEY);
  }, 40_000);

  it("无窗口场景按真实命令隔离能力建 Runtime，不触发模型", async () => {
    const temp = scratch();
    const model = await startModel();
    const host = createNodeHost({ detached: true, storageRoot: join(temp, "store"), allowedRoots: [join(temp, "project")] });
    const present = (await host.handshake({ app: APP })).manifest.capabilities.sandbox === "present";
    const creating = createRuntime({ app: APP, host, preset: "local-agent", require: ["sandbox"] });
    if (present) {
      const runtime = await creating;
      expect(runtime.capabilities.sandbox).toBe("present");
      await runtime.shutdown();
    } else {
      await expect(creating).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    }
    expect(model.requests).toHaveLength(0);
  }, 30_000);
});

describe("✅ 无界面：一次任务排进本机队列，在无窗口下被触发", () => {
  it("**一个进程排完就退出，另一个无窗口进程之后起来、从盘上读回队列、到点触发，只跑一次**", async () => {
    const temp = scratch();
    const model = await startModel();
    const DELAY = 1500;

    const a = spawnChild(temp, "enqueue", model.port, DELAY);
    const enqueued = await a.event("enqueued");
    expect(enqueued["state"]).toBe("queued");
    // 同一个幂等键再排一次，回的是原来那一条，不新排。
    expect(enqueued["sameTask"]).toBe(true);
    // 无界面 Host 可以说「关窗口仍在跑」，而且说得出为什么。
    const claim = enqueued["claim"] as { survivesWindowClose: boolean; why: string };
    expect(claim.survivesWindowClose).toBe(true);
    expect(claim.why).toMatch(/keeps running after the window closes/);
    expect(await a.exited()).toBe(0);
    // 排任务的进程已经不在了；到点之前，没有任何人在跑它。
    expect(receipts(temp).some((row) => row["event"] === "started")).toBe(false);

    const b = spawnChild(temp, "serve", model.port);
    const served = await b.event("served");
    expect(served["tasks"]).toEqual([{ key: "nightly-report", state: "done", runs: 1 }]);
    expect(await b.exited()).toBe(0);

    const log = receipts(temp);
    const queuedAt = log.find((row) => row["event"] === "enqueued")!;
    const started = log.filter((row) => row["event"] === "started");
    expect(started).toHaveLength(1);
    // 被触发的是另一个进程，而且没有早于到点时间。
    expect(started[0]?.["pid"]).not.toBe(queuedAt["pid"]);
    expect(Number(started[0]?.["at"])).toBeGreaterThanOrEqual(Number(queuedAt["at"]) + DELAY - 200);
    // 被唤醒的是原来那条 Session，跑到终态，回执在日志里。
    const terminal = log.find((row) => row["event"] === "terminal" && row["key"] === "nightly-report");
    expect(terminal).toMatchObject({ terminal: "completed" });
    expect((terminal?.["tools"] as { text: string }[])[0]?.text).toContain("HEADLESS-FACT");

    // 再起一个进程：任务是 done，没有再触发一次。
    const c = spawnChild(temp, "inspect", model.port);
    expect((await c.event("queue"))["tasks"]).toEqual([{ key: "nightly-report", state: "done", runs: 1, attempts: 1 }]);
    await c.exited();
    expect(receipts(temp).filter((row) => row["event"] === "started")).toHaveLength(1);
  }, 60_000);

  it("**进程在任务进行中被强杀：重开后那一条进对账，不自动重跑**", async () => {
    const temp = scratch();
    const model = await startModel();

    const a = spawnChild(temp, "enqueue", model.port, 300);
    await a.event("enqueued");
    await a.exited();

    // 无窗口进程到点开始跑它，然后在执行器里停住——就在这一刻被杀。
    const b = spawnChild(temp, "serve-hang", model.port);
    await waitFor(() => receipts(temp).find((row) => row["event"] === "started" && row["mode"] === "serve-hang"), "the queued task to start");
    await b.kill();

    // 新进程把队列读回来：正在跑的那一条是结果未知，既不是排着，也不是失败。
    const c = spawnChild(temp, "inspect", model.port);
    expect((await c.event("queue"))["tasks"]).toEqual([{ key: "nightly-report", state: "reconcile-required", runs: 1, attempts: 1 }]);
    await c.exited();

    // 一个带执行器的无窗口进程再起来，等过了到点时间：不会把它再跑一遍。
    const d = spawnChild(temp, "serve", model.port);
    await d.event("ready");
    await sleep(1500);
    await d.kill();
    expect(receipts(temp).filter((row) => row["event"] === "started")).toHaveLength(1);
    expect(receipts(temp).some((row) => row["event"] === "terminal")).toBe(false);
    expect(model.requests).toHaveLength(0);

    // 状态一点没变，还在等人对账。
    const e = spawnChild(temp, "inspect", model.port);
    expect((await e.event("queue"))["tasks"]).toEqual([{ key: "nightly-report", state: "reconcile-required", runs: 1, attempts: 1 }]);
    await e.exited();
  }, 60_000);
});

const terminalOf = (run: { subscribe: (listener: (event: ModelEvent) => void) => unknown }) =>
  new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });

describe("✅ 无界面：周期队列只在进程存活期间执行", () => {
  it("**进程内存活时按节奏续上原来那条 Session；Runtime 一关，次数为零**", async () => {
    const temp = scratch();
    const model = await startModel();
    const host = createNodeHost({
      detached: true,
      storageRoot: join(temp, "store"),
      allowedRoots: [join(temp, "project")],
      envCredentials: { model: "BEAT_KEY" },
      env: { BEAT_KEY: KEY },
    });
    const credentialRef = host.envCredentials.get("model");
    if (credentialRef === undefined || credentialRef === "missing") throw new Error("expected a credential reference");

    let beats = 0;
    let finished = 0;
    const runtime: Runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true, loopback: true },
      onQueuedWork: async task => {
        const one = await runtime.sessions.open(task.sessionRef);
        if (!one) return { outcome: "refused" };
        beats += 1;
        const turn = beats;
        const started = await runtime.startAgentRun({
          session: one,
          start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${model.port}/chat`, credentialRef, model: "scripted", messages: [{ role: "user", text: `beat ${String(turn)}` }] },
          agent: { idempotencyKey: `${task.ref.id}-${task.occurrence}`, toolNames: [] },
          history: "session",
        });
        const result = await terminalOf(started.run);
        if (result.type !== "completed") throw new Error("Periodic run did not finish");
        finished += 1;
      },
    });

    const session = await runtime.sessions.create();
    await runtime.queue.enqueue({ key: "report", sessionRef: session.ref, everyMs: 40,
      dueAtMs: (await runtime.readClock()).wallTimeMs + 40, work: { kind: "report", payload: {} } });

    // 进程活着：它自己按节奏续跑，每一拍都落在原来那一条 Session 上。
    await waitFor(() => (finished >= 2 ? true : undefined), "two beats to finish", 8000);
    // 周期任务拿到的是重新打开的同一条 Session，所以从盘上按引用重新打开来读这条会话。
    const reopened = (await runtime.sessions.open(session.ref))!;
    expect((await reopened.conversation()).turns.length).toBeGreaterThanOrEqual(2);
    expect(runtime.queue.list()).toHaveLength(1);
    // 没有为续跑另开一条会话；第二拍带着第一拍的回答继续。
    expect(JSON.stringify(model.requests[1]?.messages)).toContain("nightly report is ready");

    // Runtime 一关，周期任务次数为零。
    await runtime.shutdown();
    await sleep(150);
    const beatsAtClose = beats;
    const requestsAtClose = model.requests.length;
    await sleep(400);
    expect(beats).toBe(beatsAtClose);
    expect(model.requests.length).toBe(requestsAtClose);
  }, 30_000);

  it("**周期任务不改变「能不能宣称关窗口仍在跑」的回答；只有无界面 Host 说得出「能」**", async () => {
    const temp = scratch();
    const headless = await createRuntime({
      app: APP,
      host: createNodeHost({ detached: true, storageRoot: join(temp, "store"), allowedRoots: [join(temp, "project")] }),
      preset: "local-agent",
      onQueuedWork: async () => undefined,
    });
    const desktop = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "desk") }),
      preset: "local-agent",
      onQueuedWork: async () => undefined,
    });
    try {
      expect(headless.queue.claim().survivesWindowClose).toBe(true);
      const before = desktop.queue.claim();
      expect(before.survivesWindowClose).toBe(false);
      expect(before.why).toMatch(/headless Host is needed/);
      // 桌面那台排一个周期任务，不能改变 Host 进程能力。
      const session = await desktop.sessions.create();
      await desktop.queue.enqueue({ key: "periodic", sessionRef: session.ref, everyMs: 1000,
        work: { kind: "report", payload: {} }, dueAtMs: (await desktop.readClock()).wallTimeMs + 1000 });
      expect(desktop.queue.claim().survivesWindowClose).toBe(false);
    } finally {
      await headless.shutdown();
      await desktop.shutdown();
    }
  }, 30_000);
});
