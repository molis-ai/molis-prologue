import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime, type MemoryRecord } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { bound } from "./support/bound.js";

/**
 * 记忆配方的范围单（`memory.filter`）：这一跑只读哪些 namespace。开场召回的三条路都按它筛，常驻引用点到名单外的
 * 静默拿不到；派出的孩子原样继承；续跑只能再收窄。跑中按引用展开的那条路在 `memory-run.live.test.ts`。
 */
describe("memory-recipe-filter", () => {
  const APP = { appId: "prologue.memory-recipe-filter", appVersion: "0.1.0" };
  const SCENE = { consumer: "test-agent", currentScene: "coding" } as const;
  const SCOPES = [{ scope: "app" as const, owner: APP.appId }];
  const ASK = "corepack installs";
  const says = (text: string) => ({ frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const dispatch = (args: Record<string, unknown>) => ({ frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c-${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const terminal = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event); });
  });
  /** Which of the three saved memories a request carries. */
  const carried = (body: string | undefined) => ["SECRET-A", "SECRET-B", "SECRET-SHARED"].filter((one) => body?.includes(one) === true);

  async function setup(turns: readonly { frames: readonly string[] }[]) {
    const fixture = memoryFixture(APP.appId, SCOPES, ["write", "read"]);
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: turns.map((one) => ({ frames: [...one.frames] })) } }, probe),
      preset: "local-agent", network: { model: true },
      // Resident reads are opt-in in the policy matrix; this test reads all three modes.
      config: { memory: { ...fixture.config.memory, matrix: { ...fixture.config.memory.matrix,
        default: { ...fixture.config.memory.matrix.default, read: { modes: ["resident", "task", "explicit"] } } } } },
      memoryAuthority: fixture.memoryAuthority,
    });
    const write = (text: string, namespace?: string) => runtime.memory.write({ scope: "app", owner: APP.appId, text: `${text} ${ASK}`, origin: "user instruction",
      ...(namespace === undefined ? {} : { meta: { namespace } }) });
    const a = await write("SECRET-A", "plug-a");
    const b = await write("SECRET-B", "plug-b");
    const shared = await write("SECRET-SHARED");
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
    return { runtime, probe, root, model, entries: { a, b, shared } };
  }
  const reference = (entry: MemoryRecord) => ({ scope: "app" as const, owner: APP.appId, ref: entry.ref, version: entry.version });

  async function settledAll(runtime: Runtime, count: number) {
    for (let i = 0; i < 400 && (runtime.subagents.list().length < count || runtime.subagents.list().some((one) => one.state === "running")); i += 1) {
      await new Promise((r) => setTimeout(r, 5));
    }
    return runtime.subagents.list();
  }

  it("开场任务召回只读名单里的 namespace（null 指没有 namespace 的）；不给名单照旧全读", { timeout: 30_000 }, async () => {
    const { runtime, probe, model } = await setup([says("narrowed"), says("plain")]);
    try {
      const { session } = await bound(runtime);
      const narrowed = await runtime.startAgentRun({ session, start: { ...model, messages: [{ role: "user", text: ASK }] },
        agent: { idempotencyKey: "narrowed", mode: "build", memory: { ...SCENE, scopes: SCOPES, filter: { namespace: ["plug-a", null] } } } });
      expect((await terminal(narrowed.run)).type).toBe("completed");
      expect(carried(probe.bodies?.[0])).toEqual(["SECRET-A", "SECRET-SHARED"]);
      const plain = await runtime.startAgentRun({ session, start: { ...model, messages: [{ role: "user", text: ASK }] },
        agent: { idempotencyKey: "plain", mode: "build", memory: { ...SCENE, scopes: SCOPES } } });
      expect((await terminal(plain.run)).type).toBe("completed");
      expect(carried(probe.bodies?.[1])).toEqual(["SECRET-A", "SECRET-B", "SECRET-SHARED"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("组合配方：常驻引用点到名单外的静默拿不到、跑照常完成，任务召回同样按名单；单个值等于一项的名单", { timeout: 30_000 }, async () => {
    const { runtime, probe, model, entries } = await setup([says("composed")]);
    try {
      const { session } = await bound(runtime);
      const events: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({ session, start: { ...model, messages: [{ role: "user", text: ASK }] },
        agent: { idempotencyKey: "composed", mode: "build", memory: { ...SCENE, scopes: SCOPES, filter: { namespace: "plug-a" },
          resident: [reference(entries.a), reference(entries.b)], task: true } } });
      run.subscribe((event) => events.push(event));
      expect((await terminal(run)).type).toBe("completed");
      expect(carried(probe.bodies?.[0])).toEqual(["SECRET-A"]);
      expect(events.some((event) => event.type === "failed")).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("名单同时收窄点名读取。额外键、错误元素类型被拒，空名单不读", { timeout: 30_000 }, async () => {
    const { runtime, probe, model, entries } = await setup([says("empty"), says("selected")]);
    try {
      const { session } = await bound(runtime);
      const start = (filter: unknown, extra: Record<string, unknown> = {}) => runtime.startAgentRun({ session,
        start: { ...model, messages: [{ role: "user", text: ASK }] },
        agent: { idempotencyKey: `bad-${JSON.stringify(filter)}-${Object.keys(extra).join()}`, mode: "build",
          memory: { ...SCENE, scopes: SCOPES, filter: filter as { namespace: string }, ...extra } } });
      await expect(start({ namespace: ["plug-a"], kinds: ["convention"] })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
      await expect(start({ namespace: [7] })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
      await expect(start({})).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
      expect(probe.bodies ?? []).toHaveLength(0);

      const { run } = await start({ namespace: [] });
      expect((await terminal(run)).type).toBe("completed");
      const pinned = await start({namespace:["unrelated"]}, {pinned:[entries.a.ref]});
      expect((await terminal(pinned.run)).type).toBe("completed");
      expect(carried(probe.bodies?.[1])).toEqual([]);
      expect(carried(probe.bodies?.[0])).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("孩子原样继承名单；续跑给 memory 不给名单仍按派发时的，名单放宽报 SUBAGENT_ESCALATION，收窄可以", { timeout: 30_000 }, async () => {
    const { runtime, probe, root, model } = await setup([
      dispatch({ instruction: ASK, idempotencyKey: "kid" }), says("child done"), says("parent done"), says("kept"), says("narrower"),
    ]);
    try {
      const { session, collaboration } = await bound(runtime);
      const filter = { namespace: ["plug-a", null] };
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
        start: { ...model, messages: [{ role: "user", text: ASK }] },
        agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"], memory: { ...SCENE, scopes: SCOPES, filter } } });
      expect((await terminal(run)).type).toBe("completed");
      const [child] = await settledAll(runtime, 1);
      expect(child!.state).toBe("completed");
      expect(child!.envelope?.memory).toMatchObject({ recall: true, write: false, filter });
      // 孩子自己的那次请求（只有它摆着 `board-report`）。
      const childRequests = (probe.bodies ?? []).filter((body) => body.includes('"name":"board-report"'));
      expect(childRequests).toHaveLength(1);
      expect(carried(childRequests[0])).toEqual(["SECRET-A", "SECRET-SHARED"]);

      const continued = { child: child!.ref, start: { ...model, messages: [{ role: "user" as const, text: ASK }] } };
      await expect(runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-wider", mode: "build",
        memory: { ...SCENE, filter: { namespace: ["plug-a", "plug-b"] } } } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });

      const before = probe.bodies?.length ?? 0;
      const kept = await runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-kept", mode: "build", memory: { ...SCENE } } });
      expect((await terminal(kept.run)).type).toBe("completed");
      expect(carried(probe.bodies?.[before])).toEqual(["SECRET-A", "SECRET-SHARED"]);
      await settledAll(runtime, 1);

      const narrower = await runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-narrower", mode: "build",
        memory: { ...SCENE, filter: { namespace: [null] } } } });
      expect((await terminal(narrower.run)).type).toBe("completed");
      expect(carried(probe.bodies?.[before + 1])).toEqual(["SECRET-SHARED"]);
    } finally {
      await runtime.shutdown();
    }
  });
});
