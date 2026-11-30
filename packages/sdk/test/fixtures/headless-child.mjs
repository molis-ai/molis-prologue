import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 没有窗口的消费者：一个普通 Node 进程，没有 UI、没有聊天壳，只有无界面 Host。
 *
 * 用法：node headless-child.mjs <临时目录> <模式> <模型端口> [延迟毫秒]
 *
 *   run-once     起一个 Agent 跑到终态，把终态和工具回执写到日志（CI 的样子），然后退出。
 *   enqueue      往本机队列排一条「到点唤醒原 Session」的任务，说一句能不能宣称关窗口还在跑，然后退出。
 *   serve        带着队列执行器常驻；到点的任务在这里被触发，跑完一条就退出。
 *   serve-hang   同上，但执行器开始之后一直不返回——给父进程留出强杀的时机。
 *   inspect      只把队列读回来、打印出来就退出（不挂执行器，也就不会触发任何东西）。
 *
 * 日志在 <临时目录>/receipts.jsonl，每行一个 JSON；控制信息走 stdout，每行一个 JSON。
 * 模型钥匙从环境变量进来（无界面 Host 的唯一凭证入口），读不回明文。
 */
const [temp, mode, modelPort, delayMs = "1500"] = process.argv.slice(2);
const project = join(temp, "project");
const logFile = join(temp, "receipts.jsonl");
const log = (row) => appendFileSync(logFile, JSON.stringify({ at: Date.now(), pid: process.pid, mode, ...row }) + "\n");
const say = (row) => process.stdout.write(JSON.stringify(row) + "\n");

const host = createNodeHost({
  detached: true,
  storageRoot: join(temp, "store"),
  allowedRoots: [project],
  envCredentials: { model: "PROLOGUE_MODEL_KEY" },
});
let runtime;
const finished = [];

async function runAgent(session, rootRef, key, text) {
  const credentialRef = host.envCredentials.get("model");
  const { run } = await runtime.startAgentRun({
    session,
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: `http://127.0.0.1:${modelPort}/chat`,
      credentialRef,
      model: "scripted",
      messages: [{ role: "user", text }],
    },
    agent: { idempotencyKey: key, mode: "build", toolNames: ["read"] },
    history: "session",
  });
  return new Promise((resolve) => {
    const events = [];
    run.subscribe((event) => {
      events.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve(events);
    });
  });
}

const receiptOf = (events) => ({
  terminal: events.at(-1)?.type,
  tools: events.filter((e) => e.type === "tool-result").map((e) => ({ name: e.name, outcome: e.outcome, text: String(e.text).slice(0, 120) })),
});

runtime = await createRuntime({
  app: { appId: "prologue.headless.live", appVersion: "0.1.0" },
  host,
  preset: "local-agent",
  network: { model: true, loopback: true },
  posture: { sandbox: "read-only" },
  ...(mode === "serve" || mode === "serve-hang"
    ? {
        onQueuedWork: async (task) => {
          log({ event: "started", key: task.key, runs: task.runs, attempts: task.attempts });
          if (mode === "serve-hang") {
            // 开始了、没结束：就在这一刻被杀。
            await new Promise(() => {});
          }
          const session = await runtime.sessions.open(task.sessionRef);
          const grant = await runtime.workspace.authorize({ path: project, posture: "read-only" });
          const events = await runAgent(session, grant.ref, `queued-${task.key}`, String(task.work.payload.prompt));
          log({ event: "terminal", key: task.key, ...receiptOf(events) });
          finished.push(task.key);
        },
      }
    : {}),
});

const manifest = (await host.handshake({ app: { appId: "prologue.headless.live", appVersion: "0.1.0" } })).manifest;
say({ event: "ready", detached: manifest.detached, capabilities: manifest.capabilities });

if (mode === "run-once") {
  const session = await runtime.sessions.create();
  const grant = await runtime.workspace.authorize({ path: project, posture: "read-only" });
  const events = await runAgent(session, grant.ref, "run-once", "Read NOTES.md and report what it says.");
  log({ event: "terminal", ...receiptOf(events) });
  say({ event: "done", ...receiptOf(events) });
  await runtime.shutdown();
  process.exit(0);
} else if (mode === "enqueue") {
  const session = await runtime.sessions.create();
  const task = await runtime.queue.enqueue({
    key: "nightly-report",
    sessionRef: session.ref,
    work: { kind: "agent-run", payload: { prompt: "Read NOTES.md and report what it says." } },
    dueAtMs: Date.now() + Number(delayMs),
  });
  const again = await runtime.queue.enqueue({ key: "nightly-report", sessionRef: session.ref, work: task.work, dueAtMs: Date.now() + 999_999 });
  log({ event: "enqueued", key: task.key });
  say({ event: "enqueued", key: task.key, state: task.state, sameTask: again.ref.id === task.ref.id, claim: runtime.queue.claim() });
  await runtime.shutdown();
  process.exit(0);
} else if (mode === "inspect") {
  say({ event: "queue", tasks: runtime.queue.list().map((t) => ({ key: t.key, state: t.state, runs: t.runs, attempts: t.attempts })) });
  await runtime.shutdown();
  process.exit(0);
} else {
  // serve / serve-hang：常驻，等到点的任务被触发。
  setInterval(() => {
    if (finished.length > 0 && mode === "serve") {
      say({ event: "served", keys: finished, tasks: runtime.queue.list().map((t) => ({ key: t.key, state: t.state, runs: t.runs })) });
      runtime.shutdown().then(() => process.exit(0));
    }
  }, 50);
}
