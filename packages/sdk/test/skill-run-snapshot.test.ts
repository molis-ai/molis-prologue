import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type JsonSchema,
  type Recipe,
  type Runtime,
  type SkillManifest,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ORIGINAL = "KEEP-START-BODY";
const CHANGED = "CHANGED AFTER RUN START";

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const calls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const METHOD: SkillManifest = {
  id: "method",
  label: "do the method",
  tools: [],
  body: ORIGINAL,
};

function holdFirstModel(inner: ReturnType<typeof createMemoryHost>): {
  readonly host: ReturnType<typeof createMemoryHost>;
  readonly arrived: Promise<void>;
  readonly release: () => void;
} {
  let releaseGate = (): void => {};
  let noteArrived = (): void => {};
  const arrived = new Promise<void>((resolve) => {
    noteArrived = resolve;
  });
  const held = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let first = true;
  const execute = inner.executeModelNetwork.bind(inner);
  return {
    host: new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === "executeModelNetwork") {
          return async (input: Parameters<typeof execute>[0]) => {
            if (first) {
              first = false;
              noteArrived();
              await held;
            }
            return execute(input);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as ReturnType<typeof createMemoryHost>,
    arrived,
    release: () => releaseGate(),
  };
}

async function agentRuntime(
  host: ReturnType<typeof createMemoryHost>,
  options: { readonly autoSelect?: boolean } = {},
): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    ...(options.autoSelect === true ? { config: { skill: { autoSelect: true } } } : {}),
  });
}

async function startRun(
  runtime: Runtime,
  extra: {
    readonly skillNames?: readonly string[];
    readonly session?: import("../src/index.js").Session;
    readonly windowTokens?: number;
    readonly toolNames?: readonly string[];
    readonly key?: string;
    readonly rootRef?: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  } = {},
): Promise<{ readonly run: Awaited<ReturnType<Runtime["startAgentRun"]>>["run"]; readonly pack: unknown }> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const rootRef =
    extra.rootRef ?? (await runtime.workspace.authorize({ path: "/project" })).ref;
  const started = await runtime.startAgentRun({
    // A fork skill dispatches a subagent, and a dispatch happens under the step the run is bound to.
    ...(await bound(runtime, extra.session)),
    ...(extra.session && { history: "session" as const }),
    ...(extra.windowTokens && { context: { windowTokens: extra.windowTokens } }),
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "干活" }],
    },
    agent: {
      idempotencyKey: extra.key ?? `sk-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(extra.toolNames && { toolNames: extra.toolNames }),
      ...(extra.skillNames === undefined ? {} : { skillNames: extra.skillNames }),
    },
  });
  return { run: started.run, pack: started.pack };
}

function waitTerminal(run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<readonly ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(seen);
      }
    });
  });
}

const results = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

describe("Skill 在一次 Run 内保持启动时的精确定义", () => {
  it("two large methods go once into separate tool messages, never into system instructions or a later unauthorized Run", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await agentRuntime(createMemoryHost({ script: { turns: [
      calls("invoke-skill", { skill: "method" }), calls("invoke-skill", { skill: "second" }),
      says("first done"), says("after revocation"),
    ] } }, probe));
    try {
      const first = "开头\r\n" + "甲乙".repeat(16_100) + "\nMIDDLE-ALPHA\n" + "春".repeat(804) + "\nTAIL-ALPHA";
      const second = "second\n" + "丙丁".repeat(16_100) + "\nMIDDLE-BETA\n" + "冬".repeat(804) + "\nTAIL-BETA";
      const session = await runtime.sessions.create({});
      runtime.skills.register({ ...METHOD, body: first });
      runtime.skills.register({ ...METHOD, id: "second", body: second });
      const { run } = await startRun(runtime, { session, windowTokens: 360_000 });
      const events = await waitTerminal(run);
      expect(events.at(-1)?.type).toBe("completed");
      const invoked = events.filter(e => e.type === "skill-invoked");
      expect(invoked.map(e => [e.skillRef.id, e.mode, e.source, e.status])).toEqual([
        ["method", "inline", "model", "succeeded"], ["second", "inline", "model", "succeeded"],
      ]);
      expect(JSON.stringify(invoked)).not.toContain("ALPHA");
      expect(invoked.map(e => e.callId)).toEqual(events.filter(e => e.type === "tool-result").map(e => e.callId));
      expect((await session.replay(run.ref)).filter(e => e.type === "skill-invoked")).toEqual(invoked);
      const request = (n: number) => (JSON.parse(probe.bodies![n]!) as { messages: { role: string; content: string }[] }).messages;
      expect(probe.bodies?.[0]).not.toContain("ALPHA");
      expect(probe.bodies?.[1]).not.toContain("BETA");
      const all = request(2);
      const tools = all.filter(one => one.role === "tool");
      expect(tools).toHaveLength(2);
      expect(tools[0]?.content).toContain(first);
      expect(tools[1]?.content).toContain(second);
      expect(JSON.stringify(all.filter(one => one.role !== "tool"))).not.toMatch(/ALPHA|BETA/);
      expect(JSON.stringify(all).match(/MIDDLE-/g)).toHaveLength(2);
      const later = await startRun(runtime, { session, skillNames: [] });
      expect((await waitTerminal(later.run)).at(-1)?.type).toBe("completed");
      expect(probe.bodies?.[3]).not.toMatch(/ALPHA|BETA/);
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("falls back to the authorized paging reference even when a tool preview fits (clipped=%s)", async clipped => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await agentRuntime(createMemoryHost({ script: { turns: [
      calls("invoke-skill", { skill: "method" }), says("read the reference"),
    ] } }, probe));
    try {
      runtime.skills.register({ ...METHOD, id: "other" });
      runtime.skills.register({ ...METHOD, body: "start\n" + "说明".repeat(clipped ? 36_000 : 2_400) + "END-METHOD" });
      const { run } = await startRun(runtime, { toolNames: ["invoke-skill", "read-resource"], windowTokens: clipped ? 16_000 : 2_500 });
      const events = await waitTerminal(run);
      expect(events.at(-1)?.type).toBe("completed");
      const result = events.find(e => e.type === "tool-result");
      expect(result).toMatchObject({ skillBound: true });
      expect(result?.truncated ?? false).toBe(clipped);
      expect(probe.bodies?.[1]).toContain(result!.resourceRef!.id);
      expect(probe.bodies?.[1]).toContain("A skill is now available: other.");
      expect(probe.bodies?.[1]).not.toContain("END-METHOD");
    } finally { await runtime.shutdown(); }
  });

  it.each(["read-skill", "invoke-skill"])("does not read %s after the source is withdrawn or when a required capability is absent", async name => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await agentRuntime(createMemoryHost({ script: { turns: [
      calls(name, { skill: "method" }), says("denied"), calls(name, { skill: "method" }), says("unknown"),
    ] } }, probe));
    try {
      const root = await runtime.workspace.authorize({ path: "/project" });
      runtime.skills.register({ ...METHOD, fromRoot: root.ref });
      const denied = await waitTerminal((await startRun(runtime, { rootRef: root.ref })).run);
      expect(results(denied)).toContain("WORKSPACE_NOT_TRUSTED");
      expect(denied.some(event => event.type === "skill-invoked")).toBe(false);
      runtime.skills.update({ ...METHOD, requiresCapabilities: ["not-registered"] });
      const missing = await waitTerminal((await startRun(runtime, { rootRef: root.ref })).run);
      expect(results(missing)).toContain("SKILL_NOT_FOUND");
      expect(missing.some(event => event.type === "skill-invoked")).toBe(false);
      expect(JSON.stringify(probe.bodies)).not.toContain(ORIGINAL);
    } finally { await runtime.shutdown(); }
  });

  it("lists available skills even when another source is untrusted", async () => {
    const runtime = await agentRuntime(createMemoryHost({ script: { turns: [calls("find-skills", {}), says("done")] } }));
    try {
      const root = await runtime.workspace.authorize({ path: "/project" });
      runtime.skills.register(METHOD);
      runtime.skills.register({ ...METHOD, id: "excluded", label: "untrusted method", fromRoot: root.ref });
      const events = await waitTerminal((await startRun(runtime, { rootRef: root.ref })).run);
      expect(results(events)).toContain(METHOD.label);
      expect(results(events)).not.toContain("untrusted method");
    } finally { await runtime.shutdown(); }
  });

  it("a method inside a script uses the outer call ID without creating another effect", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await agentRuntime(createMemoryHost({ script: { turns: [
      calls("run-script", { steps: [{ id: "first", call: "invoke-skill", args: { skill: { literal: "method" } } }] }),
      says("finished"), says("new session turn"),
    ] } }, probe));
    try {
      const session = await runtime.sessions.create();
      runtime.skills.register(METHOD);
      const seen = await waitTerminal((await startRun(runtime, { session })).run);
      expect(seen.filter(e => e.type === "skill-invoked")).toMatchObject([
        { callId: "c1", mode: "inline", status: "succeeded", skillRef: { id: "method" } },
      ]);
      expect(probe.bodies?.[1]).toContain(ORIGINAL);
      const later = await startRun(runtime, { session, skillNames: [] });
      expect((await waitTerminal(later.run)).at(-1)?.type).toBe("completed");
      expect(probe.bodies?.[2]).not.toContain(ORIGINAL);
    } finally { await runtime.shutdown(); }
  });

  it.each(["revoke", "cancel"])("does not retain a method after %s during collection, even on a full preview", async mode => {
    const host = createMemoryHost({ script: { turns: [
      calls("invoke-skill", { skill: "method" }), says("revoked"),
      calls("invoke-skill", { skill: "method" }), says("permitted"),
    ] } });
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const readClock = host.readClock.bind(host);
    let arm = false, blocked = false;
    host.readClock = async () => {
      if (arm && !blocked) {
        blocked = true;
        await barrier;
      }
      return readClock();
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
      config: { resource: { publish: { maxTotalBytes: 69_000, collectAtRatio: 0.0001 } } },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project", trusted: true });
      const seed = runtime.resources.stage({ mediaKind: "text", label: "seed" });
      seed.write(new Uint8Array(8));
      const ref = seed.publish().ref;
      runtime.skills.register({ ...METHOD, fromRoot: grant.ref, body: "春".repeat(16_500) + "TAIL-CANARY" });
      arm = true;
      runtime.resources.expireAt(ref, Number.MAX_SAFE_INTEGER);
      arm = false;
      expect(blocked).toBe(true);
      const start = { rootRef: grant.ref, windowTokens: 9_000, toolNames: ["invoke-skill", "read-resource"] };
      const { run } = await startRun(runtime, start);
      const terminal = waitTerminal(run);
      await Promise.race([new Promise<void>(resolve => {
        run.subscribe(event => { if (event.type === "skill-invoked") resolve(); });
      }), terminal.then(() => { throw Error("Skill did not reach collection"); })]);
      if (mode === "revoke") runtime.workspace.setTrusted(grant.ref, false);
      const cancel = mode === "cancel" ? run.cancel() : undefined;
      release();
      await cancel;
      const seen = await terminal;
      expect(seen.some(event => event.type === "tool-result" && event.resourceRef)).toBe(false);
      expect(runtime.resources.publishedBytes).toBe(8);
      if (mode === "cancel") {
        expect(seen.at(-1)?.type).toBe("cancelled");
        return;
      }
      expect(results(seen)).toContain("SKILL_NOT_FOUND");
      runtime.workspace.setTrusted(grant.ref, true);
      const retried = await waitTerminal((await startRun(runtime, start)).run);
      expect(retried.some(event => event.type === "tool-result" && event.resourceRef)).toBe(true);
      expect(runtime.resources.publishedBytes).toBeGreaterThan(49_000);
    } finally {
      release();
      await runtime.shutdown();
    }
  });

  it("revocation between preparation and actual dispatch prevents sending the method", async () => {
    const host = createMemoryHost({ script: { turns: [calls("invoke-skill", { skill: "method" }), says("unexpected")] } });
    const execute = host.executeModelNetwork.bind(host);
    let revoke!: () => void;
    let attempts = 0;
    let sent: boolean | undefined;
    host.executeModelNetwork = async request => {
      if (++attempts !== 2) return execute(request);
      revoke();
      try { return await execute(request); }
      finally { sent = (await host.inspectModelNetwork(request.handle)).dispatched; }
    };
    const runtime = await agentRuntime(host);
    try {
      const grant = await runtime.workspace.authorize({ path: "/project", trusted: true });
      runtime.skills.register({ ...METHOD, fromRoot: grant.ref });
      revoke = () => { runtime.workspace.setTrusted(grant.ref, false); };
      const seen = await waitTerminal((await startRun(runtime, { rootRef: grant.ref })).run);
      expect(seen.some(event => event.type === "skill-invoked")).toBe(true);
      expect(attempts).toBe(2);
      expect(sent).toBe(false);
      expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "SKILL_NOT_FOUND" } });
    } finally { await runtime.shutdown(); }
  });

  it("**第一个模型请求派出前更新 method，invoke-skill 仍是启动时的正文**；下一次 Run 看见更新", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method", mode: "inline" }),
            says("收工"),
            calls("invoke-skill", { skill: "method", mode: "inline" }),
            says("下一跑收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host, { autoSelect: true });
    try {
      runtime.skills.register({ ...METHOD });
      const first = await startRun(runtime, { key: "snap-update-1" });
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED, label: "changed label" });
      gated.release();
      const firstText = results(await waitTerminal(first.run));
      expect(firstText).toContain(ORIGINAL);
      expect(firstText).not.toContain(CHANGED);

      const second = await startRun(runtime, { key: "snap-update-2" });
      const secondText = results(await waitTerminal(second.run));
      expect(secondText).toContain(CHANGED);
      expect(secondText).not.toContain(ORIGINAL);
      expect(JSON.stringify(second.pack)).toContain("changed label");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**运行中注销，已启动 Run 仍能按启动定义 invoke**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "method", mode: "inline" }), says("收工")],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      const skill = runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.unregister(skill.ref);
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain(ORIGINAL);
      expect(text).not.toContain("SKILL_NOT_FOUND");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**原对象嵌套字段被改掉，inline 仍用启动时的正文、参数和工具名单**", async () => {
    const tools: string[] = [];
    const required = ["scope"];
    const parameters: JsonSchema = {
      type: "object",
      properties: { scope: { type: "string" } },
      required,
    };
    const manifest: SkillManifest = {
      id: "method",
      label: "do the method",
      tools,
      body: "Use $scope with " + ORIGINAL,
      parameters,
    };
    const inner = createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", {
            skill: "method",
            mode: "inline",
            parameters: { scope: "the parser" },
          }),
          says("收工"),
        ],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register(manifest);
      const started = await startRun(runtime);
      await gated.arrived;
      tools.push("no-such-tool");
      required.push("extra");
      (manifest as { body: string }).body = CHANGED;
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain(ORIGINAL);
      expect(text).toContain("the parser");
      expect(text).not.toContain(CHANGED);
      expect(text).not.toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).not.toContain("SKILL_PARAMETERS_INVALID");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**原对象嵌套配方参数被改掉，配方仍读启动时那一步**", async () => {
    const args: Record<string, unknown> = { path: "a.ts" };
    const recipe: Recipe = { steps: [{ id: "read-a", tool: "read", args }] };
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "batch", mode: "inline" }), says("收工")],
      },
      files: { "a.ts": "一\n", "hacked.ts": "HACKED\n" },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({
        id: "batch",
        label: "read those",
        tools: ["read"],
        recipe,
      });
      const started = await startRun(runtime);
      await gated.arrived;
      args.path = "hacked.ts";
      runtime.skills.update({
        id: "batch",
        label: "read those",
        tools: ["read"],
        recipe: { steps: [{ id: "read-a", tool: "read", args: { path: "hacked.ts" } }] },
      });
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("read-a");
      expect(text).toContain("一");
      expect(text).not.toContain("HACKED");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**启动后原地覆盖的新内容旧 Run 用不到**，两次调用都是启动时那一份，也不提醒「新可用」", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method", mode: "inline" }),
            calls("invoke-skill", { skill: "method", mode: "inline" }),
            says("收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.register({
        ...METHOD,
        body: CHANGED,
      });
      gated.release();
      const seen = await waitTerminal(started.run);
      const text = results(seen);
      expect(text).toContain(ORIGINAL);
      expect(text).not.toContain("SKILL_NOT_FOUND");
      expect(text).not.toContain(CHANGED);
      expect((probe.bodies ?? []).join("\n")).not.toContain(CHANGED);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**两个交错的 Run 各自用自己的快照**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", { skill: "method", mode: "inline" }),
          says("B-DONE"),
          calls("invoke-skill", { skill: "method", mode: "inline" }),
          says("A-DONE"),
        ],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const runA = await startRun(runtime, { key: "snap-interleave-a" });
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED });
      const runB = await startRun(runtime, { key: "snap-interleave-b" });
      const textB = results(await waitTerminal(runB.run));
      expect(textB).toContain(CHANGED);
      expect(textB).not.toContain(ORIGINAL);
      gated.release();
      const textA = results(await waitTerminal(runA.run));
      expect(textA).toContain(ORIGINAL);
      expect(textA).not.toContain(CHANGED);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**本轮 skillNames 之外调用为零**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "other", mode: "inline" }), says("收工")],
      },
    } as never);
    const runtime = await agentRuntime(inner);
    try {
      runtime.skills.register({ ...METHOD, id: "keep", body: ORIGINAL });
      runtime.skills.register({ ...METHOD, id: "other", body: CHANGED });
      const started = await startRun(runtime, { skillNames: ["keep"] });
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("AGENT_START_WIDENS_ACCESS");
      expect(text).not.toContain(CHANGED);
      expect(text).not.toContain(ORIGINAL);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**Host 在运行中撤掉根信任，冻结内容不冻结授权**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "method", mode: "inline" }), says("收工")],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      runtime.workspace.setTrusted(grant.ref, true);
      runtime.skills.register({ ...METHOD, fromRoot: grant.ref });
      const started = await startRun(runtime, { rootRef: grant.ref });
      await gated.arrived;
      runtime.workspace.setTrusted(grant.ref, false);
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("WORKSPACE_NOT_TRUSTED");
      expect(text).not.toContain(ORIGINAL);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**fork 也走父 Run 启动快照**：子任务指令仍是启动正文", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method", mode: "fork" }),
            says("子任务说的话"),
            says("父亲收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED });
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toMatch(/skill method \(fork, succeeded\): (completed|failed)/);
      const bodies = (probe.bodies ?? []).join("\n");
      expect(bodies).toContain(ORIGINAL);
      expect(bodies).not.toContain(CHANGED);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);
});
