import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
} from "../src/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";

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

async function boot(host: PrologueHost) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["mutate-local", "mutate-external"] }],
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
  it("让出：父跑收工，孩子一结束就在同一条 Session 上叫醒父亲，回报是那一轮的任务", async () => {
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
    const { runtime, rootRef, session, start } = await boot(host);
    const woke: Run[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start,
      agent: { idempotencyKey: "live-yield", mode: "build" },
      subagents: { onWake: (input) => void woke.push(input.run) },
    });
    const end = await terminal(run);
    expect(end.type).toBe("completed");
    const yielded = (end as { yielded?: readonly ExactRef<"subagent">[] }).yielded ?? [];
    expect(yielded).toHaveLength(1);
    parentDone.resolve();
    await waitUntil(() => woke.length === 1);
    expect((await terminal(woke[0]!)).type).toBe("completed");
    expect(runtime.ledgerFailures).toEqual([]);
    const wokenBody = bodies.find((one) => one.who === "woken")?.body ?? "";
    expect(wokenBody).toContain("subagent completed: CHILD result: found two callers");
    expect(wokenBody).toContain(`resume: subagent ${yielded[0]!.id}`);
    expect(runtime.subagents.get(yielded[0]!)?.wake).toEqual({ state: "started", run: woke[0]!.ref });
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
    const { run } = await runtime.startAgentRun({ session, rootRef, start, agent: { idempotencyKey: "live-bg", mode: "build" } });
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
    expect(injected).toHaveLength(1);
    expect(injected[0]?.text).toContain("subagent completed: CHILD finished later");
    await runtime.shutdown();
    runtimes.pop();

    // 换一个 Runtime、同一块磁盘：注入区里的回报还在。
    const again = await createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    runtimes.push(again);
    const back = await again.sessions.open(session.ref);
    expect(back).toBeDefined();
    const still = await back!.pendingInjections();
    expect(still).toHaveLength(1);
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
});
