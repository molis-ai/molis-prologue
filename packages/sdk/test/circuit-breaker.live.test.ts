import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PolicyRule, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

/**
 * 熔断在真实 Node Host 上的终态。
 *
 * 熔断单元测试和循环里那一条用的是内存 Host。分册和[收口修复合同](../../../docs/slices/agent-control-settlement.md)
 * 要的是另一件事：**熔断之后，Run 是持久的独立终态**，重开 Runtime 后仍读得到、不被列成未结束；
 * 它不占着会话和活动槽，同一条会话能在明确的新指示下再起一个 Run；熔断是在发出之前判的，之后零请求。
 */

const APP = { appId: "prologue.circuit.live", appVersion: "0.1.0" };
const LIMITS = { maxConsecutiveErrors: 3, maxRepeatedCalls: 3, maxRepeatedText: 3 };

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isTerminal = (event: ModelEvent) =>
  event.type === "completed" || event.type === "failed" || event.type === "cancelled" || event.type === "circuit-tripped";

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 8000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Body = { messages: { role: string; content: unknown }[] };
type Script = (body: Body, response: ServerResponse) => void;

async function fixture(custom?: Script, extraConfig: Record<string, unknown> = {}, rules: readonly PolicyRule[] = []) {
  const home = mkdtempSync(join(tmpdir(), "prologue-circuit-live-"));
  dirs.push(home);
  mkdirSync(join(home, "project"));
  writeFileSync(join(home, "project", "NOTES.md"), "circuit breaker workspace\n");
  let spinning = true;
  const requests: unknown[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as Body;
    requests.push(body);
    if (custom !== undefined) return custom(body, response);
    // 原地打转：同一个工具、同一个输入、一直读一份不存在的文件。
    if (spinning) return call(response, "read", { path: "missing.txt" });
    return say(response, "Understood, I will stop reading that file.");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const open = async (): Promise<Runtime> => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(home, "store") }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "read-only" },
      rules,
      config: { agent: { breaker: LIMITS }, ...extraConfig },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    return runtime;
  };
  const runtime = await open();
  const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const grant = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const start = (text: string) => ({
    protocol: "openai-compatible" as const,
    endpoint: `http://127.0.0.1:${address.port}/chat`,
    credentialRef,
    model: "scripted",
    messages: [{ role: "user" as const, text }],
  });
  return { home, runtime, open, grant, start, requests, stopSpinning: () => (spinning = false) };
}

describe("✅ 熔断：真实 Node Host 上的持久终态", () => {
  it("**熔断是独立的持久终态：不是 failed、不是 completed；发出之前判所以之后零请求；重开后仍读得到，也不被列成未结束**", async () => {
    const f = await fixture();
    const session = await f.runtime.sessions.create();
    const started = await f.runtime.startAgentRun({
      session,
      rootRef: f.grant.ref,
      start: f.start("Read missing.txt and tell me what it says."),
      agent: { idempotencyKey: "spin-1", mode: "build", toolNames: ["read"], budget: { maxTurns: 20 } },
    });
    const events: ModelEvent[] = [];
    started.run.subscribe((event) => events.push(event));
    const tripped = await waitFor(() => events.find((e): e is Extract<ModelEvent, { type: "circuit-tripped" }> => e.type === "circuit-tripped"), "the circuit to trip");
    expect(tripped.reason).toBe("repeated-calls");
    // 真失败是某件事出错了，熔断是「没有任何新东西发生」。
    expect(events.some((e) => e.type === "failed" || e.type === "completed")).toBe(false);
    expect(started.control.state).toBe("stopped");
    expect(started.run.state).toBe("circuit-tripped");

    // 发出之前判：到上限就停，之后零请求。
    const askedAtTrip = f.requests.length;
    expect(askedAtTrip).toBe(LIMITS.maxRepeatedCalls);
    await sleep(200);
    expect(f.requests.length).toBe(askedAtTrip);

    // 同进程里：没有未结束的活，也没有谁还占着这条会话。
    expect((await f.runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
    expect((await f.runtime.sessions.inspectRecovery(session.ref)).runs).toEqual([]);

    // 重开：同一块盘上的新 Runtime。熔断那一次按原引用读得回来，终态还是熔断。
    const sessionRef = session.ref;
    const runRef = started.run.ref;
    await f.runtime.shutdown();
    const second = await f.open();
    const reopened = (await second.sessions.open(sessionRef))!;
    const replayed = await reopened.replay(runRef);
    expect(replayed.at(-1)?.type).toBe("circuit-tripped");
    expect(replayed.some((e) => e.type === "failed" || e.type === "completed")).toBe(false);
    expect((await second.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
    expect((await second.sessions.inspectRecovery(sessionRef)).runs).toEqual([]);
    expect(f.requests.length).toBe(askedAtTrip);
  }, 30_000);

  it("**熔断不占着会话和活动槽：同一条会话能在明确的新指示下再起一个 Run，计数从头来，跑完 completed**", async () => {
    const f = await fixture();
    const session = await f.runtime.sessions.create();
    const first = await f.runtime.startAgentRun({
      session,
      rootRef: f.grant.ref,
      start: f.start("Read missing.txt and tell me what it says."),
      agent: { idempotencyKey: "spin-2", mode: "build", toolNames: ["read"], budget: { maxTurns: 20 } },
    });
    const firstEvents: ModelEvent[] = [];
    first.run.subscribe((event) => firstEvents.push(event));
    await waitFor(() => firstEvents.find(isTerminal), "the first run to end");
    expect(first.run.state).toBe("circuit-tripped");

    // 人给了明确的新指示：不要再读那个文件。模型这回不再打转。
    f.stopSpinning();
    const next = await f.runtime.startAgentRun({
      session,
      rootRef: f.grant.ref,
      start: f.start("Stop reading that file; just answer in one sentence."),
      agent: { idempotencyKey: "after-trip", mode: "build", toolNames: ["read"] },
      history: "session",
    });
    const nextEvents: ModelEvent[] = [];
    next.run.subscribe((event) => nextEvents.push(event));
    await waitFor(() => nextEvents.find(isTerminal), "the second run to end");
    expect(nextEvents.at(-1)?.type).toBe("completed");
    expect(nextEvents.some((e) => e.type === "circuit-tripped")).toBe(false);

    // 两次 Run 都是各自的终态，会话读得回来。
    const reopened = (await f.runtime.sessions.open(session.ref))!;
    expect((await reopened.replay(first.run.ref)).at(-1)?.type).toBe("circuit-tripped");
    expect((await reopened.replay(next.run.ref)).at(-1)?.type).toBe("completed");

    // 关 Runtime 不挂：没有谁还占着东西。
    const started = Date.now();
    await f.runtime.shutdown();
    expect(Date.now() - started).toBeLessThan(3000);
  }, 30_000);
});

const firstUser = (body: Body): string => {
  const first = body.messages.find((message) => message.role === "user");
  return typeof first?.content === "string" ? first.content : JSON.stringify(first?.content);
};

describe("✅ 熔断：子任务里熔断，槽也放得开", () => {
  it("**子任务在自己的循环里熔断，终态独立；它占的并发名额放开，父亲接着派下一个子任务**", async () => {
    // 并发名额只有一个：第一个子任务要是没放开，第二个就派不出去。
    const f = await fixture(
      (body, response) => {
        const first = firstUser(body);
        if (first.includes("CHILD-SPIN")) return call(response, "read", { path: "missing.txt" });
        if (first.includes("CHILD-OK")) return say(response, "child finished cleanly");
        // 父亲：按已经收到几个工具结果往下走。
        const results = body.messages.filter((message) => message.role === "tool").length;
        if (results === 0) return call(response, "dispatch-subagent", { instruction: "CHILD-SPIN read the missing file", tools: ["read"], idempotencyKey: "child-spin" });
        if (results === 1) return call(response, "dispatch-subagent", { instruction: "CHILD-OK answer in one sentence", tools: ["read"], idempotencyKey: "child-ok" });
        return say(response, "Both children are done.");
      },
      { orchestration: { subagent: { maxConcurrent: 1 } } },
      [{ source: "user", effect: "allow", match: { what: "tool", name: "dispatch-subagent" } }],
    );
    const session = await f.runtime.sessions.create();
    const started = await f.runtime.startAgentRun({
      ...(await bound(f.runtime, session)),
      rootRef: f.grant.ref,
      start: f.start("PARENT: run two children one after the other."),
      agent: { idempotencyKey: "parent-1", mode: "build", toolNames: ["dispatch-subagent", "read"] },
    });
    const events: ModelEvent[] = [];
    started.run.subscribe((event) => events.push(event));
    // 子任务的派出要问人就一路点头：这里验的是熔断与槽，不是审批。
    const until = Date.now() + 15_000;
    let answered = 0;
    while (!events.some(isTerminal)) {
      if (Date.now() > until) throw new Error(`the parent did not end: ${events.map((e) => e.type).join(",")}`);
      const asks = events.filter((e): e is Extract<ModelEvent, { type: "awaiting-approval" }> => e.type === "awaiting-approval");
      if (asks.length > answered) {
        await f.runtime.effects.pendings.answer(asks[answered]!.pendingRef, { kind: "effect-approval", answer: "allow" }, await f.runtime.readClock());
        answered += 1;
      }
      await sleep(10);
    }
    expect(events.at(-1)?.type).toBe("completed");

    const results = events.filter((e): e is Extract<ModelEvent, { type: "tool-result" }> => e.type === "tool-result" && e.name === "dispatch-subagent");
    expect(results).toHaveLength(2);
    // 第一个子任务熔断，回报里记成失败（子任务落盘只有完成 / 失败 / 取消）；第二个正常完成，说明名额放开了。
    expect(results[0]?.text).toMatch(/failed/i);
    expect(results[1]?.text).toContain("child finished cleanly");
    expect(results[1]?.outcome).not.toBe("failed");
    // 熔断的子任务也是发出之前判的：它自己的请求数恰好是上限。
    const spinRequests = f.requests.filter((body) => firstUser(body as Body).includes("CHILD-SPIN"));
    expect(spinRequests).toHaveLength(LIMITS.maxRepeatedCalls);
    // 没有留下谁还开着。
    expect((await f.runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
  }, 40_000);
});
