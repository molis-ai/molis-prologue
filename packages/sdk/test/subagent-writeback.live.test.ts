import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type CollaborationHost,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
} from "../src/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];

afterEach(async () => {
  while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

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

/** 模型那条路按请求体分发脚本；Session、登记表、注入区都在真磁盘上。 */
function scriptedNodeHost(
  storageRoot: string,
  script: Readonly<Record<Who, readonly (readonly string[])[]>>,
  hold?: (who: Who) => Promise<void> | undefined,
) {
  const node = createNodeHost({ storageRoot });
  const counters: Record<Who, number> = { parent: 0, child: 0, woken: 0 };
  const bodyOf = new Map<string, string>();
  const bodies: { who: Who; body: string }[] = [];
  let next = 0;
  const classify = (body: string): Who => {
    const parsed = JSON.parse(body) as { messages?: { role: string; content?: unknown }[] };
    const users = (parsed.messages ?? []).filter((one) => one.role === "user").map((one) => JSON.stringify(one.content));
    if (users.some((one) => !one.includes("[peer note, not the person's words]") && one.includes("resume: subagent"))) return "woken";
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
      await hold?.(who);
      const frames = script[who][nth];
      if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${nth} for ${who}`);
      for (const frame of frames) exec.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return { host, bodies };
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitUntil(check: () => boolean, ms = 15_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function boot(host: PrologueHost, extra: { readonly collaborationHost?: CollaborationHost } = {}) {
  const runtime = await createRuntime({
    app: APP,
    host,
    ...extra,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
  });
  runtimes.push(runtime);
  const grant = await runtime.workspace.authorize({ path: temp("wb-proj-") });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const session = await runtime.sessions.create();
  const start = {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef: cred.ref,
    messages: [{ role: "user" as const, text: "派活" }],
  };
  return { runtime, rootRef: grant.ref, session, start };
}

const dispatchChild = (extra: Record<string, unknown>) =>
  calls("c1", "dispatch-subagent", { instruction: "CHILD: look around", tools: [], idempotencyKey: "kid", ...extra });

describe("子任务后台化与父亲让出（真实 Node Host、真磁盘 Session）", () => {
  it.each([false, true])("并发开跑只消费一次注入（跨 Runtime：%s）", async (across) => {
    const { host, bodies } = scriptedNodeHost(temp("wb-consume-"), { parent: [says("one"), says("two")], child: [], woken: [] });
    const { runtime, session, start } = await boot(host);
    await session.acceptInjected({ envelope: mintRef("envelope", "once"), from: session.ref, text: "ONCE_REPORT" });
    const other = across ? await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true } }) : runtime;
    if (across) runtimes.push(other);
    const secondSession = across ? await other.sessions.open(session.ref) : session;
    if (secondSession === undefined) throw new Error("persisted Session must reopen");
    const reached = deferred();
    const release = deferred();
    const originalCommit = host.storage.commit.bind(host.storage);
    let first = true;
    host.storage.commit = async (input) => {
      if (first && input.metadata.state === "prepared") {
        first = false;
        reached.resolve();
        await release.promise;
      }
      return originalCommit(input);
    };
    const one = session.startRun(start);
    await reached.promise;
    const two = secondSession.startRun(start);
    void two.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 30));
    release.resolve();
    const results = await Promise.allSettled([one, two]);
    for (const result of results) {
      if (result.status === "fulfilled") expect((await terminal(result.value)).type).toBe("completed");
      // In one Runtime the second start meets the one-round rule first; across Runtimes the storage claim refuses it.
      else expect(result.reason).toMatchObject({ code: across ? "STORAGE_CONFLICT" : "SESSION_RUN_ACTIVE" });
    }
    expect(bodies.filter((one) => one.body.includes("ONCE_REPORT"))).toHaveLength(1);
    expect(await session.pendingInjections()).toEqual([]);
    expect((await runtime.sessions.inspectRecovery(session.ref)).runs).toEqual([]);
  });

  it("让出：父跑收工，孩子一结束，App 用接续的请求键在同一条 Session 上起下一跑，孩子的回报与等待结束都在那一轮里", async () => {
    const parentDone = deferred();
    const { host, bodies } = scriptedNodeHost(
      temp("wb-store-"),
      {
        parent: [dispatchChild({ yield: true })],
        child: [says("CHILD result: found two callers")],
        woken: [says("continuing with the callers")],
      },
      (who) => (who === "child" ? parentDone.promise : undefined),
    );
    const started: Run[] = [];
    let app!: { runtime: Runtime; rootRef: ExactRef<"authorized-root">; start: Awaited<ReturnType<typeof boot>>["start"] };
    const collaborationHost: CollaborationHost = {
      admitDispatch: async () => ({ admit: true }),
      startContinuation: async ({ continuation, scope }) => {
        const target = await app.runtime.sessions.open(continuation.target.session);
        const next = await app.runtime.startAgentRun({ session: target!, collaboration: { board: scope.board, node: scope.node }, rootRef: app.rootRef,
          start: { ...app.start, messages: [{ role: "user", text: "go on" }] }, agent: { idempotencyKey: continuation.requestKey, mode: "build" }, history: "session" });
        started.push(next.run);
        return { run: next.run.ref };
      },
    };
    const { runtime, rootRef, session, start } = await boot(host, { collaborationHost });
    app = { runtime, rootRef, start };
    const at = await bound(runtime, session);
    const { run } = await runtime.startAgentRun({ ...at, rootRef, start, agent: { idempotencyKey: "live-yield", mode: "build" } });
    const end = await terminal(run);
    expect(end.type).toBe("completed");
    const yielded = (end as { yielded?: readonly ExactRef<"subagent">[] }).yielded ?? [];
    expect(yielded).toHaveLength(1);
    parentDone.resolve();
    await waitUntil(() => started.length === 1);
    expect((await terminal(started[0]!)).type).toBe("completed");
    expect(runtime.ledgerFailures).toEqual([]);
    const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
    expect(wokenBody).toContain("subagent completed: CHILD result: found two callers");
    expect(wokenBody).toContain(`resume: subagent ${yielded[0]!.id}`);
    expect(wokenBody).toContain("the wait on your step is over");
    const step = runtime.boards.get(mintRef("task-board", at.collaboration.board)).nodes.find((one) => one.id === at.collaboration.node);
    expect([step?.continuation?.state, step?.continuation?.run?.id]).toEqual(["started", started[0]!.ref.id]);
    // 真磁盘上同一条 Session 现在有两跑——目录里数得出来。
    const listed = (await runtime.sessions.list()).sessions.find((one) => one.ref.id === session.ref.id);
    expect(listed?.runs).toBe(2);
  }, 40_000);

  it("父跑先收工：孩子的回报写进父 Session 的注入区，换一个 Runtime 读回来还在", async () => {
    const storageRoot = temp("wb-store2-");
    const parentDone = deferred();
    const { host } = scriptedNodeHost(
      storageRoot,
      {
        parent: [dispatchChild({ background: true }), says("parent done for now")],
        child: [says("CHILD finished later")],
        woken: [],
      },
      (who) => (who === "child" ? parentDone.promise : undefined),
    );
    const { runtime, rootRef, session, start } = await boot(host);
    const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "live-bg", mode: "build" } });
    let child: ExactRef<"subagent"> | undefined;
    run.subscribe((event) => {
      if (event.type === "subagent-started") child = event.ref;
    });
    expect((await terminal(run)).type).toBe("completed");
    parentDone.resolve();
    await waitUntil(() => child !== undefined && runtime.subagents.get(child)?.state === "completed");
    await waitUntil(() => runtime.ledgerFailures.length > 0 || false, 300).catch(() => undefined);
    expect(runtime.ledgerFailures).toEqual([]);
    const injected = await session.pendingInjections();
    // The report once, and the wait's word after it: the step waited on its background child (结果回流).
    expect(injected).toHaveLength(2);
    expect(injected[0]?.text).toContain("subagent completed: CHILD finished later");
    expect(injected[1]?.text).toContain("the wait on your step is over");
    await runtime.shutdown();
    runtimes.pop();

    // 换一个 Runtime、同一块磁盘：注入区里的回报还在。
    const again = await createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    runtimes.push(again);
    const back = await again.sessions.open(session.ref);
    expect(back).toBeDefined();
    const still = await back!.pendingInjections();
    expect(still).toHaveLength(2);
    expect(still[0]?.text).toContain(`resume: subagent ${child?.id}`);
  }, 40_000);

  it("同一个 Session 实例上并发收信：串成一条写链，没有版本冲突、一封不丢", async () => {
    /*
     * 写回撞出来的根因：两笔 `commitPersisted` 各读一次版本再各提交一次，
     * 后到的那笔是 `STORAGE_CONFLICT`——而 Run 收工那笔一失败，终态事件
     * 就永远发不出来。这里直接并发打同一实例的写入口，真磁盘上核。
     */
    const { host } = scriptedNodeHost(temp("wb-store3-"), { parent: [], child: [], woken: [] });
    const { session } = await boot(host);
    const from = session.ref;
    await Promise.all(
      ["e1", "e2", "e3", "e4"].map((id) =>
        session.acceptInjected({ envelope: { kind: "envelope", id, revision: 0 } as ExactRef<"envelope">, from, text: `letter ${id}` }),
      ),
    );
    const held = await session.pendingInjections();
    expect(held.map((one) => one.envelope.id).sort()).toEqual(["e1", "e2", "e3", "e4"]);
  }, 20_000);

  it("子任务回报接受后落盘失败：下一跑补交，消费后重开重试不再注入", async () => {
    const storageRoot = temp("wb-recovery-");
    const childGate = deferred();
    const { host, bodies } = scriptedNodeHost(storageRoot, {
      parent: [dispatchChild({ background: true }), says("parent done")],
      child: [says("CHILD recovered report")],
      woken: [says("report received")],
    }, (who) => who === "child" ? childGate.promise : undefined);
    const { runtime, rootRef, session, start } = await boot(host);
    const first = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, start, agent: { idempotencyKey: "recovery-first", mode: "build" } });
    expect((await terminal(first.run)).type).toBe("completed");
    const commit = host.storage.commit.bind(host.storage);
    let fail = true;
    host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~sessions") && Array.isArray(input.metadata.injected) && input.metadata.injected.length > 0) {
        fail = false;
        throw new Error("injected Session commit failed");
      }
      return commit(input);
    };
    childGate.resolve();
    await waitUntil(() => runtime.ledgerFailures.some((one) => one.kind === "subagent-writeback-failed"));
    const envelope = runtime.delivery.list({ to: session.ref }).find((one) => one.kind === "inject")!;
    expect(envelope.state).toBe("accepted");
    // The report's write failed, so it is not held yet; only the wait's word (the step waited on its child) is.
    expect((await session.pendingInjections()).map((one) => one.text.includes("the wait on your step is over"))).toEqual([true]);

    const next = await runtime.startAgentRun({
      ...(await bound(runtime, session)), rootRef,
      start: { ...start, messages: [{ role: "user", text: "resume: subagent recovery" }] },
      agent: { idempotencyKey: "recovery-next", mode: "build" },
    });
    expect((await terminal(next.run)).type).toBe("completed");
    expect(bodies.find((one) => one.who === "woken")?.body).toContain("CHILD recovered report");
    expect(runtime.delivery.get(envelope.ref).state).toBe("completed");
    expect(await session.pendingInjections()).toEqual([]);
    const receipt = await runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
    expect(receipt?.envelope).toEqual(envelope.ref);
    expect(await session.pendingInjections()).toEqual([]);
    await runtime.shutdown();
    runtimes.pop();
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    runtimes.push(reopened);
    expect(await reopened.acceptInjection({ envelope: envelope.ref, accepted: true })).toEqual(receipt);
    expect(await (await reopened.sessions.open(session.ref))!.pendingInjections()).toEqual([]);
  }, 20_000);

  it("公开接受失败可原信补交；不合法的开始输入不消费注入", async () => {
    const { host } = scriptedNodeHost(temp("wb-direct-"), { parent: [], child: [], woken: [] });
    const { runtime, session, start } = await boot(host);
    const from = await runtime.sessions.create();
    const envelope = runtime.delivery.send({ to: session.ref, from: from.ref, kind: "inject", body: "keep this report", idempotencyKey: "direct-recovery" }, Date.now());
    runtime.delivery.markDelivered(envelope.ref, Date.now());
    const commit = host.storage.commit.bind(host.storage);
    let fail = true;
    host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~sessions") && Array.isArray(input.metadata.injected) && input.metadata.injected.length > 0) {
        fail = false;
        throw new Error("injection failed");
      }
      return commit(input);
    };
    await expect(runtime.acceptInjection({ envelope: envelope.ref, accepted: true })).rejects.toThrow("injection failed");
    expect(runtime.delivery.get(envelope.ref).state).toBe("accepted");
    await runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
    expect(runtime.delivery.get(envelope.ref).state).toBe("completed");
    await expect(session.startRun({ ...start, protocol: "missing" })).rejects.toBeDefined();
    expect((await session.pendingInjections()).map((one) => one.text)).toEqual(["keep this report"]);
  });
});
