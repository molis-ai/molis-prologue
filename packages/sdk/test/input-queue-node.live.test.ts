import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime, projectInputReceipts, isTerminalEventType, type ExactRef, type ModelEvent, type PrologueHost,
  type Run, type Runtime,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";
import { boardOf } from "./support/boards.js";

describe("input-queue-node", () => {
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
      start: { protocol: "openai-compatible" as const, endpoint, credentialRef, model: "scripted", messages: [{ role: "user" as const, text }] },
    };
  }

  it("claims only the submitted selection and reports acceptance once, before actual dispatch", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-intake-")); dirs.push(home);
    const model = await modelServer(false);
    const runtime = await openRuntime(APP, join(home, "store"));
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const at = await bound(runtime);
    const a = await at.session.queueInput({ text: "SELECTED-A", key: "first" });
    const b = await at.session.queueInput({ text: "UNSELECTED-B", key: "second" });
    const queued = [a.inputId], accepted: [string, number][] = [];
    const request = { ...at, ...plainStart(model.endpoint, credential.ref, "work"), queued,
      agent: { idempotencyKey: "snapshot-selection", toolNames: [] as string[] },
      onAccepted: (ref: ExactRef<"run">) => { accepted.push([ref.id, model.bodies.length]); throw Error("observer failed"); } };
    const foreign = await openRuntime(APP, join(home, "other"));
    await expect(foreign.startAgentRun(request)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(accepted).toEqual([]);
    const started = runtime.startAgentRun(request);
    queued[0] = b.inputId;
    const { run } = await started;
    expect((await ended(run)).at(-1)?.type).toBe("completed");
    expect(accepted).toEqual([[run.ref.id, 0]]);
    expect(model.bodies).toHaveLength(1);
    expect(model.bodies[0]).toContain("SELECTED-A");
    expect(model.bodies[0]).not.toContain("UNSELECTED-B");
    expect((await at.session.inputQueue()).queued.map(i => i.inputId)).toEqual([b.inputId]);
  }, 20_000);

  it.each(["handle", "runtime"])("revokes a pending start while awaiting application storage clearance without consuming its input (%s)", async mode => {
    const home = mkdtempSync(join(tmpdir(), "prologue-intake-")); dirs.push(home);
    const model = await modelServer(false), storageRoot = join(home, "store");
    const waiting = Promise.withResolvers<void>(), allow = Promise.withResolvers<void>();
    const runtime = await createRuntime({ app: APP, network: { model: true, loopback: true }, preset: "local-agent",
      host: createNodeHost({ storageRoot }), storageGuard: { async beforeWrite({ entries }) {
        if (entries.some(e => e.kind === "runs") && entries.some(e => e.kind === "inputs")) {
          waiting.resolve(); await allow.promise;
        }
      } },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const peer = mode === "runtime" ? await openRuntime(APP, storageRoot) : runtime;
    const session = await runtime.sessions.create(), other = (await peer.sessions.open(session.ref))!;
    const a = await session.queueInput({ text: "RETAINED", key: "first" });
    let accepted = 0;
    const refused = expect(runtime.startAgentRun({ session, ...plainStart(model.endpoint, credential.ref, "carry"),
      queued: [a.inputId], agent: { toolNames: [] }, onAccepted: () => { accepted++; } })).rejects.toMatchObject({ code: mode === "runtime" ? "STORAGE_CONFLICT" : "SESSION_NOT_ACTIVE" });
    await waiting.promise;
    const archiving = other.archive();
    if (mode === "runtime") await archiving;
    allow.resolve();
    await Promise.all([refused, archiving]);
    expect(model.bodies).toEqual([]); expect(accepted).toBe(0);
    await runtime.shutdown();
    const reopened = await openRuntime(APP, storageRoot), again = (await reopened.sessions.open(session.ref))!;
    expect(again.state).toBe("archived");
    expect(await again.locateInput(a.inputId)).toMatchObject({ state: "queued" });
    await again.restore();
    expect((await reopened.sessions.inspectRecovery(session.ref)).runs).toEqual([]);
  }, 20_000);

  it.each(["before", "lost", "unknown"])("keeps an input paired with its Run through a Host failure (%s)", async mode => {
    const home = mkdtempSync(join(tmpdir(), "prologue-intake-")); dirs.push(home);
    const model = await modelServer(false), storageRoot = join(home, "store");
    const host = createNodeHost({ storageRoot });
    let armed = false, lost = 0;
    const runtime = await createRuntime({ app: APP, network: { model: true, loopback: true }, preset: "local-agent",
      host: { ...host, storage: new Proxy(host.storage, { get(target, key) {
        if (key === "commitBatch") return async (inputs: Parameters<typeof target.commitBatch>[0]) => {
          if (!armed || !inputs.some(i => i.kind.endsWith("~inputs"))) return target.commitBatch(inputs);
          armed = false; lost++;
          if (mode === "before") throw new Error("not written");
          await target.commitBatch(inputs);
          throw new Error("lost ack");
        };
        if (key === "get") return async (input: Parameters<typeof target.get>[0]) => {
          if (lost && mode === "unknown" && input.kind.endsWith("~runs")) throw new Error("read unavailable");
          return target.get(input);
        };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      } }) },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create();
    const a = await session.queueInput({ text: "PAIR-KEPT", key: "first" });
    armed = true;
    const accepted: string[] = [];
    const starting = runtime.startAgentRun({ session, ...plainStart(model.endpoint, credential.ref, "carry"),
      queued: [a.inputId], agent: { toolNames: [] }, onAccepted: ref => { accepted.push(ref.id); } });
    if (mode !== "lost") {
      const error = await starting.then(() => { throw Error("Should not start"); }, (e: { code: string; subject?: ExactRef<"run"> }) => e);
      expect(error.code).toBe(mode === "before" ? "SESSION_LEDGER_COMMIT_FAILED" : "STORAGE_RECONCILE_REQUIRED");
      expect(lost).toBe(1); expect(accepted).toEqual([]); expect(model.bodies).toEqual([]);
      await runtime.shutdown();
      const reopened = await openRuntime(APP, storageRoot);
      const again = (await reopened.sessions.open(session.ref))!;
      const recovery = await reopened.sessions.inspectRecovery(session.ref);
      if (mode === "before") {
        expect(recovery.runs).toEqual([]);
        expect(await again.locateInput(a.inputId)).toMatchObject({ state: "queued" });
      } else {
        expect(error.subject?.kind).toBe("run");
        expect(recovery.runs.map(r => r.ref)).toEqual([error.subject]);
        expect(await again.locateInput(a.inputId)).toMatchObject({ state: "run", run: error.subject });
        expect((await again.readRunProgress(error.subject!)).some(e => e.type === "prompt" && e.text === "PAIR-KEPT")).toBe(true);
      }
      expect(model.bodies).toEqual([]);
      return;
    }
    const { run } = await starting;
    expect((await ended(run)).at(-1)?.type).toBe("completed");
    expect(lost).toBe(1);
    expect(accepted).toEqual([run.ref.id]);
    expect(model.bodies).toHaveLength(1);
    expect(model.bodies[0]).toContain("PAIR-KEPT");
    await runtime.shutdown();
    const reopened = await openRuntime(APP, storageRoot);
    const again = (await reopened.sessions.open(session.ref))!;
    expect(await again.locateInput(a.inputId)).toMatchObject({ state: "run", run: run.ref });
    expect(await again.terminalRuns()).toEqual([run.ref]);
  }, 20_000);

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
});

describe("input-queue-location-node", () => {
  const closers: (() => Promise<void> | void)[] = [];
  afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
  const reply = 'data: {"choices":[{"index":0,"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n';
  function terminal(run: Run): Promise<ModelEvent[]> {
    return new Promise(resolve => {
      const events: ModelEvent[] = [];
      run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
    });
  }
  async function model() {
    const reached = Promise.withResolvers<ServerResponse>();
    const requests: string[] = [], responses: ServerResponse[] = [];
    const server = createServer(async (request, response) => {
      let text = ""; for await (const chunk of request) text += chunk;
      requests.push(text); responses.push(response);
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (requests.length === 1) { response.flushHeaders(); reached.resolve(response); }
      else response.end(reply);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    closers.push(async () => { for (const response of responses) response.destroy(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No loopback address");
    return { endpoint: `http://127.0.0.1:${address.port}/chat`, reached: reached.promise, requests };
  }
  async function disk(maxInputRecords = 1000) {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-location-"));
    closers.push(() => rmSync(home, { recursive: true, force: true }));
    const open = async () => {
      const host = createNodeHost({ storageRoot: home });
      const runtime = await createRuntime({ app: { appId: "prologue.input-location", appVersion: "1.0.0" }, host,
        preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords } } });
      closers.push(async () => { await runtime.shutdown(); });
      const credentialRef = (await runtime.credentials.write({ label: "probe", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      return { runtime, host, credentialRef };
    };
    return { open };
  }
  function watchStorage(host: ReturnType<typeof createNodeHost>) {
    const seen: { operation: string; kind: string; id?: string }[] = [];
    for (const operation of ["get", "readSecure", "list", "commit", "remove", "purge"] as const) {
      const original = host.storage[operation].bind(host.storage);
      Object.assign(host.storage, { [operation]: (input: { kind: string; id?: string }) => {
        seen.push({ operation, kind: input.kind, ...(input.id === undefined ? {} : { id: input.id }) });
        return (original as (input: unknown) => unknown)(input);
      } });
    }
    const commitBatch = host.storage.commitBatch.bind(host.storage);
    host.storage.commitBatch = inputs => {
      seen.push({ operation: "commitBatch", kind: "batch" });
      return commitBatch(inputs);
    };
    return seen;
  }

  /** One addressed row, no scan of unrelated inputs or Runs. */
  function locationReads(sessionId: string, id = "", body = true) {
    const kind = "prologue.input-location~inputs." + sessionId;
    return [
      { operation: "get", kind: "prologue.input-location~sessions", id: sessionId },
      { operation: "get", kind, id },
      ...(body ? [{ operation: "readSecure", kind, id }] : []),
      { operation: "get", kind: "prologue.input-location~sessions", id: sessionId },
    ];
  }

  describe("exact Session input location (real Node + HTTP)", () => {
    it("locates completed keyed direct inputs after restart without reading any Run or writing", async () => {
      const rig = await disk(), peer = await model(), opened = await rig.open();
      const session = await opened.runtime.sessions.create();
      const started = await opened.runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "direct", toolNames: [] } });
      const ended = terminal(started.run), response = await peer.reached;
      const kept = await started.control.steer({ text: "ORIGINAL_DIRECT", key: "direct" });
      const withdrawn = await started.control.steer({ text: "WITHDRAWN_DIRECT", key: "withdrawn" });
      const unkeyed = await started.control.steer({ text: "UNKEYED_DIRECT" });
      await started.control.withdrawSteer(withdrawn.steerId);
      expect(await session.locateInput(kept.steerId)).toBeUndefined();
      const committing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      const commit = opened.host.storage.commitBatch.bind(opened.host.storage);
      opened.host.storage.commitBatch = async inputs => {
        if (inputs.some(input => input.kind.endsWith("~inputs"))) { committing.resolve(); await release.promise; }
        return commit(inputs);
      };
      // An empty first response takes the real retry boundary, where the pending input is consumed.
      response.end("data: [DONE]\n\n");
      await committing.promise;
      let located = false;
      const pending = session.locateInput(kept.steerId).then(value => { located = true; return value; });
      try {
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(located).toBe(false);
      } finally { release.resolve(); }
      expect((await ended).at(-1)?.type).toBe("completed");
      expect(peer.requests).toHaveLength(2);
      expect(peer.requests[1]).toContain("ORIGINAL_DIRECT");
      expect(peer.requests[1]).not.toContain("WITHDRAWN_DIRECT");
      const wanted = { state: "run", inputId: kept.steerId, run: started.run.ref };
      expect(await pending).toEqual(wanted);
      await opened.runtime.shutdown();
      const reopened = await rig.open(), restored = (await reopened.runtime.sessions.open(session.ref))!;
      const seen = watchStorage(reopened.host);
      expect(await restored.locateInput(kept.steerId)).toEqual(wanted);
      expect(await restored.locateInput(withdrawn.steerId)).toEqual({ ...wanted, inputId: withdrawn.steerId });
      expect(await restored.locateInput(unkeyed.steerId)).toBeUndefined();
      expect(await restored.locateInput("absent")).toBeUndefined();
      expect(seen).toEqual([kept.steerId, withdrawn.steerId, unkeyed.steerId, "absent"].flatMap((id, index) => locationReads(session.ref.id, id, index < 2)));
      const receipts = projectInputReceipts(await restored.replay(started.run.ref));
      expect(receipts.find(row => row.steerId === kept.steerId)).toMatchObject({ state: "read", source: "person", acceptedAtMs: expect.any(Number) });
      expect(receipts.find(row => row.steerId === withdrawn.steerId)?.state).toBe("withdrawn");
    });

    it("retains only current rows after zero-history withdrawals", async () => {
      const { runtime, host } = await (await disk(0)).open(), session = await runtime.sessions.create();
      for (let i = 0; i < 25; i++) {
        const row = await session.queueInput({ text: String(i) });
        await session.withdrawQueuedInput(row.inputId);
      }
      const live = await session.queueInput({ text: "still queued" });
      const rows = await host.storage.list({ kind: "prologue.input-location~inputs." + session.ref.id });
      expect(rows.records.map(r => r.id)).toEqual([live.inputId]);
    });

    it.each(["carry", "leave"] as const)("keeps the terminal in the Session after response loss (%s)", async selection => {
      const rig = await disk(0), peer = await model(), opened = await rig.open();
      const session = await opened.runtime.sessions.create();
      const queued = await session.queueInput({ text: "unread", key: "q" });
      const started = await opened.runtime.startAgentRun({ session, queued: selection,
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "return", toolNames: [] } });
      const ended = terminal(started.run);
      await peer.reached;
      const store = opened.host.storage, commit = store.commit.bind(store), batch = store.commitBatch.bind(store);
      let sent = 0;
      const lose = (r: { kind: string; metadata: Readonly<Record<string, unknown>> }) => {
        if (r.kind.endsWith("~runs") && r.metadata.state === "cancelled") {
          sent++; throw Error("lost acknowledgement");
        }
      };
      store.commit = async row => { const saved = await commit(row); lose(row); return saved; };
      store.commitBatch = async rows => { const saved = await batch(rows); rows.forEach(lose); return saved; };
      started.control.stop("cancelled");
      const outcome = (await ended).at(-1);
      await opened.runtime.shutdown();
      const next = await rig.open(), restored = (await next.runtime.sessions.open(session.ref))!;
      expect(sent).toBe(1);
      expect((await restored.replay(started.run.ref)).at(-1)?.type).toBe("cancelled");
      expect(await restored.terminalRuns()).toEqual([started.run.ref]);
      expect((await restored.inputQueue()).queued.map(i => i.inputId)).toEqual([queued.inputId]);
      expect((await next.runtime.sessions.inspectRecovery(session.ref)).runs).toEqual([]);
      expect(outcome?.type).toBe("cancelled");
    });

    it("does not expose a withdrawable return before the Run terminal commits, even with zero history", async () => {
      const rig = await disk(0), peer = await model(), opened = await rig.open();
      const session = await opened.runtime.sessions.create();
      const queued = await session.queueInput({ text: "unread", key: "q" });
      const started = await opened.runtime.startAgentRun({ session, queued: "carry",
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "return", toolNames: [] } });
      const ended = terminal(started.run);
      await peer.reached;
      const store = opened.host.storage, commit = store.commit.bind(store), batch = store.commitBatch.bind(store);
      let failed = false;
      const guard = (r: { kind: string; metadata: Readonly<Record<string, unknown>> }) => {
        if (r.kind.endsWith("~runs") && r.metadata.state === "cancelled") {
          failed = true;
          throw Error("terminal not written");
        }
      };
      store.commit = row => { guard(row); return commit(row); };
      store.commitBatch = rows => { rows.forEach(guard); return batch(rows); };
      started.control.stop("cancelled");
      expect((await ended).at(-1)).toMatchObject({ type: "failed", error: { code: "SESSION_LEDGER_COMMIT_FAILED" } });
      await opened.runtime.shutdown();
      expect(failed).toBe(true);
      const next = await rig.open(), restored = (await next.runtime.sessions.open(session.ref))!;
      await expect(restored.withdrawQueuedInput(queued.inputId)).rejects.toMatchObject({ code: "SESSION_INPUT_NOT_QUEUED" });
      const pending = (await next.runtime.sessions.inspectRecovery(session.ref)).runs[0]!;
      await next.runtime.sessions.recoverRun(session.ref, started.run.ref, pending.version);
      expect((await restored.inputQueue()).queued.map(i => i.inputId)).toEqual([queued.inputId]);
      await restored.withdrawQueuedInput(queued.inputId);
      await next.runtime.shutdown();
      const last = await rig.open();
      const original = (await last.runtime.sessions.open(session.ref))!;
      expect((await original.inputQueue()).queued).toEqual([]);
      expect((await last.runtime.sessions.inspectRecovery(session.ref)).runs).toEqual([]);
    });

    it("tracks queued, carried, cancelled-back-to-queue and withdrawn states without changing origin", async () => {
      const rig = await disk(), peer = await model(), opened = await rig.open();
      const session = await opened.runtime.sessions.create();
      const queued = await session.queueInput({ text: "ORIGINAL_QUEUE", source: "app", key: "queued" });
      const original = (await session.inputQueue()).queued[0]!;
      expect(await session.locateInput(queued.inputId)).toEqual({ state: "queued", input: original });
      const started = await opened.runtime.startAgentRun({ session, queued: "carry",
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "carry", toolNames: [] } });
      const ended = terminal(started.run); await peer.reached;
      expect(await session.locateInput(queued.inputId)).toEqual({ state: "run", inputId: queued.inputId, run: started.run.ref });
      started.control.stop("cancelled"); expect((await ended).at(-1)?.type).toBe("cancelled");
      const returned = await session.locateInput(queued.inputId);
      expect(returned).toMatchObject({ state: "queued", input: { ...original, from: { run: started.run.ref.id } } });
      await opened.runtime.shutdown(); const next = await rig.open();
      const restored = (await next.runtime.sessions.open(session.ref))!;
      expect(await restored.locateInput(queued.inputId)).toEqual(returned);
      await restored.withdrawQueuedInput(queued.inputId);
      expect(await restored.locateInput(queued.inputId)).toEqual({ state: "withdrawn", inputId: queued.inputId });
      await next.runtime.shutdown(); const last = await rig.open();
      expect(await (await last.runtime.sessions.open(session.ref))!.locateInput(queued.inputId)).toEqual({ state: "withdrawn", inputId: queued.inputId });
    });

    it("keeps trimmed and foreign identities unknown, validates input and refuses a purged Session", async () => {
      const { runtime, host } = await (await disk(1)).open();
      const session = await runtime.sessions.create(), foreign = await runtime.sessions.create();
      const old = await session.queueInput({ text: "old" }); await session.withdrawQueuedInput(old.inputId);
      const current = await session.queueInput({ text: "current" }); await session.withdrawQueuedInput(current.inputId);
      const other = await foreign.queueInput({ text: "foreign" });
      const seen = watchStorage(host);
      for (const invalid of ["", null, undefined, 3, {}]) {
        await expect(session.locateInput(invalid as string)).rejects.toMatchObject({ code: "SESSION_INPUT_INVALID" });
      }
      expect(seen).toEqual([]);
      expect(await session.locateInput(old.inputId)).toBeUndefined();
      expect(await session.locateInput(other.inputId)).toBeUndefined();
      expect(await session.locateInput("missing")).toBeUndefined();
      expect(seen).toEqual([old.inputId, other.inputId, "missing"].flatMap(id => locationReads(session.ref.id, id, false)));
      const stale = (await runtime.sessions.open(session.ref))!;
      await session.archive(); seen.length = 0;
      await expect(stale.knownInputKeys()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      expect(seen).toEqual(locationReads(session.ref.id).slice(0, 1));
      seen.length = 0;
      expect(await session.locateInput(current.inputId)).toEqual({ state: "withdrawn", inputId: current.inputId });
      expect(seen).toEqual(locationReads(session.ref.id, current.inputId));
      await session.purge(await session.previewPurge()); seen.length = 0;
      await expect(session.locateInput(current.inputId)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(session.inputQueue()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(session.knownInputKeys()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      expect(seen).toEqual([]);
    });

    it("refreshes an archived handle after another handle restores the Session before reading known keys", async () => {
      const { runtime, host } = await (await disk()).open();
      const session = await runtime.sessions.create();
      await session.queueInput({ text: "kept original", key: "kept-key" });
      const expected = await session.knownInputKeys();
      expect(expected.has("kept-key")).toBe(true);
      await session.archive();
      const other = (await runtime.sessions.open(session.ref))!;
      await other.restore();
      const seen = watchStorage(host);
      expect(await session.knownInputKeys()).toEqual(expected);
      expect(seen.map(row => [row.operation, row.kind])).toEqual(["sessions", "inputs", "inputs", "sessions"]
        .map(kind => ["get", "prologue.input-location~" + kind]));
    });

    it("propagates an InputBook read failure without writes or a history fallback", async () => {
      const { runtime, host } = await (await disk()).open();
      const session = await runtime.sessions.create(), queued = await session.queueInput({ text: "held" });
      const get = host.storage.get.bind(host.storage);
      host.storage.get = input => input.kind.endsWith("~inputs." + session.ref.id) ? Promise.reject(new Error("storage read failed")) : get(input);
      const seen = watchStorage(host);
      await expect(session.locateInput(queued.inputId)).rejects.toThrow("storage read failed");
      expect(seen).toEqual(locationReads(session.ref.id, queued.inputId).slice(0, 2));
    });

    it("keeps an old carried record with no Run identity unknown", async () => {
      const rig = await disk(), opened = await rig.open(), session = await opened.runtime.sessions.create();
      const commit = opened.host.storage.commit.bind(opened.host.storage);
      const queued = await session.queueInput({ text: "old input" });
      await session.withdrawQueuedInput(queued.inputId); await opened.runtime.shutdown();
      const key = { kind: "prologue.input-location~inputs." + session.ref.id, id: queued.inputId };
      const row = (await opened.host.storage.get(key))!;
      const body = JSON.parse(new TextDecoder().decode(await opened.host.storage.readSecure(key)));
      body.state = "carried";
      await commit({ ...key, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      const next = await rig.open(), restored = (await next.runtime.sessions.open(session.ref))!;
      const seen = watchStorage(next.host);
      expect(await restored.locateInput(queued.inputId)).toBeUndefined();
      expect(seen).toEqual(locationReads(session.ref.id, queued.inputId));
    });
  });
});

describe("input-board-refs-node", () => {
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

  const closers: (() => Promise<void> | void)[] = [];
  const dirs: string[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** 回环上的真实模型服务：第一次请求流出一句后挂住，等测试放行；其余按 `script` 回帧。 */
  async function modelServer(script: (call: { n: number }) => string) {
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
      response.end(`${script({ n })}data: [DONE]\n\n`);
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
    it("**真实 tool_use 帧：板上 revise 的 forInputs、待办编号、带 about 的提问被回答——都落在真实磁盘上，同盘重开读回一致**", async () => {
      const home = mkdtempSync(join(tmpdir(), "prologue-input-board-refs-"));
      dirs.push(home);
      mkdirSync(join(home, "project"));
      const storageRoot = join(home, "store");
      let boardId = "";
      let pendingId = "";
      // 绑定的跑开跑时板上已记了这一次尝试：版本在请求那一刻现取。
      let currentVersion = (): number => 1;
      // 模型认得的输入编号由 App 交给它（请求体里没有编号）：补充收下之后、放行模型之前记在这里。
      let a = "";
      const model = await modelServer(({ n }) => {
        if (n === 1) {
          return toolFrame("revise-live", "board-revise", { board: boardId, version: currentVersion(), node: "b", change: "add", title: "cover signup", dependsOn: ["a"], onFailure: "block-for-human", forInputs: [a] });
        }
        if (n === 2) return toolFrame("todo-live", "update-todo", { items: [{ id: "t1", text: "write the signup test" }] });
        if (n === 3) return toolFrame("ask-live", "ask-user", { why: "Which signup route?", about: a });
        return frame("all done");
      });
      const runtime = await openRuntime(storageRoot);
      const root = (await runtime.workspace.authorize({ path: join(home, "project") })).ref;
      const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      const session = await runtime.sessions.create();
      // 板工具只给绑定了节点的跑用：根节点归这条会话，再加节点 a。
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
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
          void runtime.readClock().then((now) => runtime.effects.answer(event.pendingRef, { kind: "text", text: "the signup page" }));
        }
      });
      await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "first"), "the first reply to stream");
      const { steerId } = await control.steer({ text: "LIVE-STEER also cover the signup route" });
      a = steerId;
      model.release();
      await waitFor(() => events.find(isTerminal), "the run to end");
      expect(events.at(-1)?.type).toBe("completed");
      const outcomes = events.flatMap((e) => (e.type === "tool-result" ? [`${e.callId}:${e.outcome}`] : []));
      expect(outcomes).toEqual(["revise-live:returned", "todo-live:returned", "ask-live:returned"]);
      // 请求体里只有人的原话，没有编号说明，也没有说明工具。
      expect(model.bodies.some((body) => body.includes("LIVE-STEER also cover the signup route"))).toBe(true);
      expect(model.bodies.join("\n")).not.toContain("[input id]");
      expect(model.bodies.join("\n")).not.toContain("acknowledge-inputs");

      const stamp = { session: session.ref.id, input: steerId };
      expect(runtime.boards.get(board.ref).nodes.find((n) => n.id === "b")?.origins).toEqual([stamp]);
      const closed = events.filter((e) => e.type === "pending-settled");
      expect(closed).toEqual([{ type: "pending-settled", pendingRef: expect.objectContaining({ id: pendingId }), about: stamp }]);
      const receipts = projectInputReceipts(events);
      expect(receipts).toMatchObject([{ steerId, state: "read", questions: [{ pending: pendingId, state: "settled" }] }]);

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
});
