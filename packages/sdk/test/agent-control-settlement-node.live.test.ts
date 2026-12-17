import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 真实打断与未知副作用收口——**真实传输、真实命令**。
 *
 * `agent-control-settlement.test.ts` 用的是内存 Host：脚本化的帧、内存里的文件。
 * [收口修复合同](../../../docs/slices/agent-control-settlement.md) 要的是另一层证据：
 * 打断落在**真实的 HTTP 流**上（连接真的被掐断），未知副作用来自**真实跑过的命令**。
 * 这里是那一层：真实 Node Host、本机回环的 HTTP 模型、真实的 `node` 子进程。
 */

const APP = { appId: "prologue.control-settlement.live", appVersion: "0.1.0" };
const HALF = "go this half should not be replayed";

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

interface Recorded {
  readonly body: { messages: { role: string; content: unknown }[] };
  /** 客户端把这条连接掐了（响应还没写完就关了）。 */
  closed: boolean;
}

type Plan = (n: number, response: ServerResponse) => void;

function say(response: ServerResponse, text: string): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}

/** 一条回复里带两个工具调用（同一批）。 */
function twoCalls(response: ServerResponse, first: object, second: object): void {
  const entry = (index: number, id: string, args: object) => ({ index, id, type: "function", function: { name: "run-command", arguments: JSON.stringify(args) } });
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [entry(0, "c1", first), entry(1, "c2", second)] } }] })}\n\ndata: [DONE]\n\n`);
}

/** 一条回复里带一个工具调用。 */
function oneCall(response: ServerResponse, args: object): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "run-command", arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`);
}

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture(plan: Plan, hostWrap: (host: ReturnType<typeof createNodeHost>) => ReturnType<typeof createNodeHost> = (host) => host) {
  const home = mkdtempSync(join(tmpdir(), "prologue-control-node-"));
  dirs.push(home);
  mkdirSync(join(home, "project"));
  writeFileSync(join(home, "project", "a.ts"), "export const a = 1;\n");
  const requests: Recorded[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const record: Recorded = { body: JSON.parse(raw) as Recorded["body"], closed: false };
    response.on("close", () => {
      if (!response.writableEnded) record.closed = true;
    });
    const n = requests.length;
    requests.push(record);
    plan(n, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const runtime: Runtime = await createRuntime({
    app: APP,
    host: hostWrap(createNodeHost({ storageRoot: join(home, "store") })),
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const start = (text: string) => ({
    protocol: "openai-compatible" as const,
    endpoint: `http://127.0.0.1:${address.port}/chat`,
    credentialRef,
    model: "scripted",
    messages: [{ role: "user" as const, text }],
  });
  return { home, runtime, requests, start };
}

describe("✅ 打断：真实 HTTP 流上，同 Run 继续，取消优先", () => {
  it("**正文流到一半时打断：连接真的被掐断，纠正进下一次请求，半句不回放，同一个 Run 跑到 completed**", async () => {
    const f = await fixture((n, response) => {
      if (n > 0) return say(response, "after steer");
      // 第一次回复：流出半句话，然后一直不结束。
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(`data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: HALF } }] })}\n\n`);
    });
    const session = await f.runtime.sessions.create();
    const { run, control } = await f.runtime.startAgentRun({
      session,
      start: f.start("go"),
      agent: { idempotencyKey: "interrupt-half", toolNames: [] },
    });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    // 半句话已经流到客户端了。
    await waitFor(() => events.find((e) => e.type === "text-delta" && e.text.includes("go this half")), "the half sentence to arrive");
    const runId = run.ref.id;

    await control.steer({ text: "go the other way", mode: "interrupt" });
    await waitFor(() => events.find(isTerminal), "the run to end");

    expect(events.at(-1)?.type).toBe("completed");
    expect(run.ref.id).toBe(runId);
    expect(control.state).toBe("completed");
    expect(events.some((e) => e.type === "cancelled")).toBe(false);
    // 真实连接被掐断：服务端看到第一次请求的连接在回复写完之前就关了。
    await waitFor(() => (f.requests[0]?.closed ? true : undefined), "the first connection to be dropped");
    expect(f.requests.length).toBeGreaterThanOrEqual(2);
    const later = f.requests.slice(1).map((one) => JSON.stringify(one.body.messages)).join("\n");
    expect(later).toContain("go the other way");
    expect(later).not.toContain(HALF);
  }, 30_000);

  it("**静默流上打断：不等下一帧，连接掐断，纠正进下一次请求**", async () => {
    const f = await fixture((n, response) => {
      if (n > 0) return say(response, "after steer");
      // 第一次回复：什么都不写，连响应头都没有。
    });
    const session = await f.runtime.sessions.create();
    const { run, control } = await f.runtime.startAgentRun({
      session,
      start: f.start("go"),
      agent: { idempotencyKey: "interrupt-silent", toolNames: [] },
    });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    await waitFor(() => (f.requests.length >= 1 ? true : undefined), "the silent request to arrive");

    const interruptedAt = Date.now();
    await control.steer({ text: "go the other way", interrupt: true });
    await waitFor(() => events.find(isTerminal), "the run to end", 6000);
    // 没有等任何一帧：很快就结束了，不是等到连接超时。
    expect(Date.now() - interruptedAt).toBeLessThan(5000);
    expect(events.at(-1)?.type).toBe("completed");
    await waitFor(() => (f.requests[0]?.closed ? true : undefined), "the silent connection to be dropped");
    expect(f.requests.slice(1).map((one) => JSON.stringify(one.body.messages)).join("\n")).toContain("go the other way");
  }, 30_000);

  it("**取消优先于打断：一次终态 cancelled，连接掐断，之后零请求**", async () => {
    const f = await fixture(() => {
      // 一直不回。
    });
    const session = await f.runtime.sessions.create();
    const { run, control } = await f.runtime.startAgentRun({
      session,
      start: f.start("go"),
      agent: { idempotencyKey: "interrupt-cancel", toolNames: [] },
    });
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    await waitFor(() => (f.requests.length >= 1 ? true : undefined), "the request to arrive");

    void control.steer({ text: "redirect", interrupt: true }).catch(() => undefined);
    await run.cancel();
    await waitFor(() => events.find(isTerminal), "the run to end");
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(events.filter(isTerminal)).toHaveLength(1);
    await waitFor(() => (f.requests[0]?.closed ? true : undefined), "the connection to be dropped");
    await sleep(300);
    expect(f.requests).toHaveLength(1);
  }, 30_000);
});

describe("✅ 未知副作用：真实跑过的命令，回执丢了，同批止步、不重复执行、续跑时写停住", () => {
  it.each([false, true])("**命令真的跑了一次、Host 回执丢了：Run 以 EFFECT_RECONCILE_REQUIRED 收口，同批下一条命令没跑，不可重试，模型不再被问；同会话下一次照常起跑，写停住、不重做，对账后照常写**（Run 授权 %s）", async (scoped) => {
    const count = (home: string) => (existsSync(join(home, "project", "count.txt")) ? readFileSync(join(home, "project", "count.txt"), "utf8") : "");
    const bump = { executable: "node", argv: ["-e", "require('fs').appendFileSync('count.txt','x')"] };
    let lost = 0;
    const f = await fixture(
      (n, response) => {
        if (n === 0) return twoCalls(response, bump, bump);
        // 之后每一跑：先再试一次同一条命令，再回答。
        return n % 2 === 1 ? oneCall(response, bump) : say(response, "the counter may or may not have been bumped");
      },
      (host) => ({
        ...host,
        // 第一次：命令真的跑完了，然后回执在回来的路上丢了。之后照常回。
        runCommand: async (request: Parameters<typeof host.runCommand>[0]) => {
          const result = await host.runCommand(request);
          if ((lost += 1) === 1) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command ran but its receipt was lost.");
          return result;
        },
      }),
    );
    const grant = await f.runtime.workspace.authorize({ path: join(f.home, "project") });
    const session = await f.runtime.sessions.create();
    const started = await f.runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: f.start("bump the counter twice"),
      agent: { idempotencyKey: "unknown-real", mode: "build" },
      ...(scoped ? { grants: { toolNames: ["run-command"], paths: [] } } : {}),
    });
    const events: ModelEvent[] = [];
    started.run.subscribe((event) => events.push(event));
    const ended = await waitFor(() => events.find(isTerminal), "the run to end");

    expect(ended.type).toBe("failed");
    expect((ended as Extract<ModelEvent, { type: "failed" }>).error.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(started.control.state).toBe("reconcile-required");
    expect(started.control.canRetry).toBe(false);
    // 真的跑过的那一次：恰好一次。同批的第二条命令没有跑。
    expect(count(f.home)).toBe("x");
    // 同批没跑的那一条是占位，不是回执；也没有任何一条被当成成功回给模型。
    expect(events.filter((e) => e.type === "tool-result" && e.errorCode === "TOOL_INTERRUPTED")).toHaveLength(1);
    expect(events.some((e) => e.type === "tool-result" && e.outcome === "returned")).toBe(false);
    // 未知之后模型一次都没再被问。
    expect(f.requests).toHaveLength(1);

    const again = async (key: string, history?: "session") => {
      const next = await f.runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: f.start("what happened? try again"),
        agent: { idempotencyKey: key, mode: "build" },
        ...(history === undefined ? {} : { history }),
      });
      const seen: ModelEvent[] = [];
      next.run.subscribe((event) => seen.push(event));
      return { end: await waitFor(() => seen.find(isTerminal), "the next run to end"), seen };
    };
    // 同一条会话在对账之前照常起跑（传不传 history 都一样）：模型再要那条命令，停在门口，真实命令一次都没再跑。
    for (const history of [undefined, "session" as const]) {
      const { end, seen } = await again(`again-${String(history)}`, history);
      expect(end.type).toBe("completed");
      expect(seen.find((e) => e.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
      expect(count(f.home)).toBe("x");
    }
    expect(lost).toBe(1);

    // 人确认那一次已经发生，收口；之后同一条会话照常写。
    const [unknown] = f.runtime.effects.openEffects();
    await f.runtime.effects.reconcile(unknown!.ref, { kind: "person-confirmed-happened" });
    const { end, seen } = await again("after-reconcile");
    expect(end.type).toBe("completed");
    expect(seen.find((e) => e.type === "tool-result")).toMatchObject({ outcome: "returned" });
    expect(count(f.home)).toBe("xx");
  }, 40_000);
});

it("交接只带待查引用，重启后继任者仍停写，原执行器的迟到回执只收一次", async () => {
  const bump = { executable: "node", argv: ["-e", "require('fs').appendFileSync('count.txt','x')"] };
  let deliver!: () => ReturnType<Runtime["effects"]["inspectDispatch"]>;
  const f = await fixture((n, response) => n < 2 ? oneCall(response, bump) : say(response, "check first"), host => ({
    ...host,
    async closeDispatch(input) {
      // Hold only the original close. The process, SQLite fence and eventual receipt are real.
      deliver = () => host.closeDispatch(input);
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The executor's receipt is delayed.");
    },
  }));
  const project = join(f.home, "project");
  const count = () => readFileSync(join(project, "count.txt"), "utf8");
  const session = await f.runtime.sessions.create();
  const { run } = await f.runtime.startAgentRun({
    session, rootRef: (await f.runtime.workspace.authorize({ path: project })).ref,
    start: f.start("bump once"), agent: { idempotencyKey: "original", mode: "build" },
  });
  const events: ModelEvent[] = [];
  run.subscribe(event => events.push(event));
  expect(await waitFor(() => events.find(isTerminal), "lost receipt")).toMatchObject({
    type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" },
  });
  const history = await session.replay(run.ref);
  const effect = f.runtime.effects.openEffects()[0]!.ref;
  const dispatch = await f.runtime.effects.inspectDispatch(effect);
  expect(dispatch.state).toBe("unknown");
  const item = { run: run.ref, effect, dispatchFingerprint: dispatch.fingerprint };
  const request = { from: session.ref, idempotencyKey: "handoff", acknowledgeUnknown: [item] };
  const first = await f.runtime.handoffSession(request);
  expect(first.checkFirst).toEqual([item]);
  expect(f.runtime.effects.get(effect)?.state).toBe("reconcile-required");
  expect(await f.runtime.effects.inspectDispatch(effect)).toEqual(dispatch);
  expect(count()).toBe("x");
  expect(f.requests).toHaveLength(1);
  await f.runtime.shutdown();

  const reopen = async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(f.home, "store") }),
      preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec"] }] });
    closers.push(() => runtime.shutdown().then(() => undefined));
    return runtime;
  };
  const next = await reopen();
  const receipt = await next.handoffSession({ from: session.ref, idempotencyKey: "handoff" });
  expect(receipt).toEqual({ ...first, replayed: true });
  const original = receipt.checkFirst[0]!.effect;
  expect(next.effects.get(original)?.state).toBe("reconcile-required");
  expect((await next.effects.inspectDispatch(original)).state).toBe("unknown");
  const successor = (await next.sessions.open(first.sessionSuccessor))!;
  const credentialRef = (await next.credentials.write({ label: "next", secret: { plaintext: new TextEncoder().encode("local") } })).ref;
  const attempt = await next.startAgentRun({
    session: successor, rootRef: (await next.workspace.authorize({ path: project })).ref,
    start: { ...f.start("try again"), credentialRef }, agent: { idempotencyKey: "new-key", mode: "build" },
  });
  const seen: ModelEvent[] = [];
  attempt.run.subscribe(event => seen.push(event));
  await waitFor(() => seen.find(isTerminal), "successor to finish");
  expect(seen.find(event => event.type === "tool-result")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
  expect(count()).toBe("x");

  const late = await deliver();
  expect(late).toMatchObject({ state: "dispatched", ok: true, receiptId: expect.any(String) });
  await expect(deliver()).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_SPENT" });
  const proof = { kind: "host-receipt", receiptId: late.receiptId! } as const;
  expect(await next.effects.inspectDispatch(original)).toEqual({ ...late, fingerprint: item.dispatchFingerprint });
  expect(await next.effects.reconcile(original, proof)).toMatchObject({ state: "completed", ref: original });
  await expect(next.effects.reconcile(original, proof)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
  await next.shutdown();

  const after = await reopen();
  expect(await after.handoffSession(request)).toEqual(receipt);
  expect(after.effects.get(original)).toMatchObject({ state: "completed", proposal: { origin: { run: run.ref.id, session: session.ref.id } } });
  expect(await after.effects.inspectDispatch(original)).toEqual({ ...late, fingerprint: item.dispatchFingerprint });
  expect(await (await after.sessions.open(session.ref))!.replay(run.ref)).toEqual(history);
  expect(await (await after.sessions.open(successor.ref))!.terminalRuns()).toEqual([attempt.run.ref]);
  expect(count()).toBe("x");
  expect(f.requests).toHaveLength(3);
}, 30_000);
