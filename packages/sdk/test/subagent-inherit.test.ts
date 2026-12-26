import { describe, expect, it } from "vitest";
import {
  createRuntime,
  CODING_TOOLS,
  isTerminalEventType,
  OFFICIAL_CODING_PACK,
  type ModelEvent,
  type ExactRef,
  type ContextCompactor,
  type Run,
  type Runtime,
  type SubagentHandle,
  type PolicyRule,
  type ToolRunner,
  type WriteCheckContext,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { sameSessionTree, type SessionTreeEdge } from "../src/orchestration/core/index.js";
import { childContextRecipe, childEnvelope, continuedContext } from "../src/agent/core/index.js";
import { freezeStart } from "../src/agent/core/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { bound } from "./support/bound.js";
import { boardOf } from "./support/boards.js";

/**
 * 孩子拿到什么（内存 Host）：承接父亲的授权与挂载、角色档案、冻结的压缩实现、写后检查。
 * 每个顶层 describe 对应合并前的一个文件，名字即原文件名。
 */

describe("subagent-inherit", () => {
  /**
   * 113-7 XC-P01..P04：子代理不点名工具就承接父亲这一跑授权的全部（含场景包工具、出网、执行器覆盖与受信授权），
   * 点名只收窄，永远不比父亲宽（C-11）。
   */
  const APP = { appId: "prologue.subagent-inherit", appVersion: "0.1.0" };
  const dispatch = (args: Record<string, unknown>) => ({ frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const calls = (name: string, args: Record<string, unknown>) => ({ frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"t-${name}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const says = (text: string) => ({ frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const terminal = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event); });
  });
  /** A pack tool that reaches outside: without a grant or a rule it would be asked about. */
  const LOOKUP = { registration: { name: "lookup", description: "look up", parameters: { type: "object", properties: {} },
    effectKind: "external_send" as const, timeoutMs: 5000 } };
  const pack = { id: "inherit-pack", needs: { hostCapabilities: [] }, permissions: { tools: ["lookup"], network: [], paths: [] },
    memory: { scope: "session" as const, write: "deny" as const }, roster: [{ role: "assistant", skills: [], writes: true }],
    planning: { plannedBy: "assistant", planFirst: false }, config: {} };

  async function setup(turns: readonly { frames: readonly string[] }[], options: { allowAll?: boolean; probe?: MemoryHostPrepareProbe; afterPrepare?: (credential: string | undefined) => void; admit?: (model: string) => void } = {}) {
    const host = createMemoryHost({ network: { model: true, web: true }, script: { turns: turns.map(one => ({ frames: [...one.frames] })) } }, options.probe);
    const runtime = await createRuntime({
      app: APP,
      host: !options.afterPrepare ? host : { ...host, async prepareModelNetwork(input) {
        const handle = await host.prepareModelNetwork(input);
        options.afterPrepare?.(input.credentialRef?.id);
        return handle;
      } },
      ...(options.admit && { collaborationHost: { admitDispatch: async ({ model }) => {
        options.admit?.(model);
        return { admit: true as const };
      } } }),
      network: { model: true, web: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      ...(options.allowAll === false ? {} : { rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }] }),
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const root = await runtime.workspace.authorize({ path: "/project", posture: "workspace-write" });
    const start = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
      credentialRef: cred.ref, messages: [{ role: "user" as const, text: "parent task" }] };
    return { runtime, root, start, host };
  }

  async function settledChild(runtime: Awaited<ReturnType<typeof setup>>["runtime"]) {
    for (let i = 0; i < 400 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) await new Promise((r) => setTimeout(r, 5));
    return runtime.subagents.list()[0]!;
  }

  describe("a continuation runs with the settings of its dispatch", () => {
    // About 150k tokens: more than the Runtime's assumed window (120k), well within the one this model has.
    const LONG = Array.from({ length: 75_000 }, (_, index) => `row${index % 1000}`).join(" ");
    const recipe = { idempotencyKey: "parent", mode: "build" as const, toolNames: ["dispatch-subagent"] };
    const task = dispatch({ instruction: "read it all", tools: [], idempotencyKey: "kid" });
    const window = { windowTokens: 1_000_000, compactAboveTokens: 900_000 };

    async function dispatched(turns: readonly { frames: readonly string[] }[], context: Parameters<Runtime["startAgentRun"]>[0]["context"], probe: MemoryHostPrepareProbe) {
      const made = await setup([task, says(LONG), says("parent"), ...turns], { probe });
      const { run } = await made.runtime.startAgentRun({ ...(await bound(made.runtime)), start: made.start, agent: recipe, ...(context && { context }) });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(made.runtime);
      expect(child.state).toBe("completed");
      return { ...made, child };
    }

    it("a history the dispatch's window holds is held by the continuation too, also after a restart", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, host, start, child } = await dispatched([says("went on"), says("went on again")], window, probe);
      const first = await runtime.subagents.continue({ child: child.ref, start, agent: { idempotencyKey: "next" }, history: "session" });
      expect((await terminal(first.run)).type).toBe("completed");
      expect(probe.bodies!.at(-1)).toContain(LONG.slice(0, 400));
      await runtime.shutdown();
      const reopened = await createRuntime({ app: APP, host, network: { model: true, web: true }, preset: "local-agent", posture: { sandbox: "workspace-write" } });
      try {
        const cred = await reopened.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
        const again = reopened.subagents.list()[0]!;
        expect(again.envelope?.context).toEqual(window);
        const second = await reopened.subagents.continue({ child: again.ref, start: { ...start, credentialRef: cred.ref }, agent: { idempotencyKey: "after" }, history: "session" });
        expect((await terminal(second.run)).type).toBe("completed");
      } finally { await reopened.shutdown(); }
    }, 30_000);

    it("the App gives its summariser again, and a history past the line is summed up instead of refused", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, start, child } = await dispatched([says("went on")], window, probe);
      try {
        const compactor: ContextCompactor = async () => "SUMMED-UP";
        // A model with a smaller window: the line of the dispatch belonged to the larger one, so it does not come along.
        const { run } = await runtime.subagents.continue({ child: child.ref, start, agent: { idempotencyKey: "next" }, history: "session",
          context: { windowTokens: 60_000 }, compactor });
        const types: string[] = []; run.subscribe(event => types.push(event.type));
        expect((await terminal(run)).type).toBe("completed");
        expect(types).toContain("compacted");
        expect(probe.bodies!.at(-1)).toContain("SUMMED-UP");
        expect(probe.bodies!.at(-1)).not.toContain(LONG.slice(0, 400));
      } finally { await runtime.shutdown(); }
    }, 30_000);
  });

  describe("a continuation's settings, field by field", () => {
    const held = { windowTokens: 1_000_000, compactAboveTokens: 900_000, keepTailRatio: 0.3, timeZone: "Asia/Shanghai" };

    it.each([
      ["nothing given", undefined, held],
      ["one setting given: the others stay", { timeZone: "UTC" }, { ...held, timeZone: "UTC" }],
      ["a new line: the window stays", { compactAboveTokens: 500_000 }, { ...held, compactAboveTokens: 500_000 }],
      ["a new window: the line drawn for the old one goes", { windowTokens: 60_000 }, { windowTokens: 60_000, keepTailRatio: 0.3, timeZone: "Asia/Shanghai" }],
      ["a setting given as undefined is not given", { windowTokens: undefined, timeZone: "UTC" } as never, { ...held, timeZone: "UTC" }],
    ])("%s", (_name, asked, expected) => {
      expect(continuedContext(held, asked)).toEqual(expected);
    });

    it("trust needs both: the dispatch had it, and the App says it again", () => {
      const trusted = { ...held, projectTrusted: true as const };
      expect(continuedContext(trusted, undefined)).toEqual(held);
      expect(continuedContext(trusted, { projectTrusted: true })).toEqual(trusted);
      expect(continuedContext(held, { projectTrusted: false })).toEqual({ ...held, projectTrusted: false });
      for (const dispatched of [held, undefined]) {
        expect(() => continuedContext(dispatched, { projectTrusted: true })).toThrow(expect.objectContaining({ code: "SUBAGENT_ESCALATION" }));
      }
    });

    it("what the App changes after handing it over changes nothing", () => {
      const asked = { homeInstructions: [{ path: "~/rules.md", text: "as handed over" }] };
      const context = continuedContext(held, asked)!;
      asked.homeInstructions[0]!.text = "changed";
      expect(context.homeInstructions).toEqual([{ path: "~/rules.md", text: "as handed over" }]);
    });

    const root = (id: string) => ({ kind: "authorized-root" as const, id, revision: 1 });
    it.each([["the same root", "a", true], ["another root", "b", undefined]] as const)("the record of a child on %s", (_name, child, expected) => {
      expect(childContextRecipe({ rootRef: root("a"), childRootRef: root(child), parentContext: { projectTrusted: true }, windowTokens: 10, compactAboveTokens: 5,
        continueWhenCompactionFails: undefined }).projectTrusted).toBe(expected);
    });
  });

  describe("角色偏好只在本次授权内路由", () => {
    const task = dispatch({ instruction: "inspect", character: "reader", tools: [], idempotencyKey: "kid" });
    const recipe = { idempotencyKey: "parent", mode: "build" as const, toolNames: ["dispatch-subagent"] };
    const profile = { id: "reader", role: "inspect this", name: "First", model: { protocol: "anthropic-compatible", model: "small" } };
    const sent = (probe: MemoryHostPrepareProbe) => (probe.bodies ?? []).map(body => JSON.parse(body) as { model: string; system: string });
    const registration = { name: "secondary", purposes: ["assist"], capabilities: { tools: true, promptCache: false, structuredOutput: false } };

    it.each([false, true])("主模型切换生效后，派发沿用新端点和账户（有偏好 %s）", async role => {
      const probe: MemoryHostPrepareProbe = {};
      const targets: { endpoint?: string | undefined; key: string | undefined }[] = [];
      const { runtime, root, start } = await setup([calls("find-skills", {}), role ? task :
        dispatch({ instruction: "inspect", idempotencyKey: "kid", tools: [] }), says("child"), says("parent")],
        { probe, afterPrepare(key) { targets.push({ endpoint: probe.endpoint, key }); } });
      try {
        if (role) runtime.characters.create(profile);
        const to = "https://second.example/v1/messages";
        const key = await runtime.credentials.write({ label: "B", secret: { plaintext: new TextEncoder().encode("test-B") } });
        const { run, control } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, start,
          agent: { ...recipe, toolNames: ["find-skills", "dispatch-subagent"] } });
        const done = terminal(run);
        await new Promise<void>(resolve => {
          const off = run.subscribe(event => {
            if (event.type === "tool-call") { off(); control.pause(); resolve(); }
          });
        });
        const target = { protocol: start.protocol, endpoint: to, model: "new-primary", credentialRef: { ...key.ref } };
        const switched = control.switchModel(target);
        target.endpoint = start.endpoint;
        target.credentialRef.id = start.credentialRef.id;
        await switched;
        control.resume();
        expect((await done).type).toBe("completed");
        expect((await settledChild(runtime)).state).toBe("completed");
        const second = { endpoint: to, key: key.ref.id };
        expect(targets).toEqual([{ endpoint: start.endpoint, key: start.credentialRef.id }, second, second, second]);
        expect(sent(probe).map(body => body.model)).toEqual(["primary", "new-primary", role ? "small" : "new-primary", "new-primary"]);
      } finally { await runtime.shutdown(); }
    });

    it("只读角色可派出，放宽角色后续跑不能增加工具或沙箱，仍能读和报告本步", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, root, start } = await setup([dispatch({ instruction: "look", character: "reader", idempotencyKey: "kid" }),
        says("child"), says("parent"), says("continued")], { probe });
      try {
        runtime.characters.create({ ...profile, tools: ["read"], posture: { sandbox: "read-only" } });
        const { run } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, start,
          agent: { ...recipe, toolNames: ["read", "write", "dispatch-subagent"] } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.state).toBe("completed");
        expect(child.envelope?.sandbox).toBe("read-only");
        const expected = ["board-read", "board-report", "read"];
        expect([...(child.tools ?? [])].sort()).toEqual(expected);
        runtime.characters.create({ ...profile, tools: ["read", "write"], posture: { sandbox: "workspace-write" } });
        const resume = { child: child.ref, start };
        for (const agent of [{ toolNames: ["write"] }, { sandbox: "workspace-write" as const }]) {
          await expect(runtime.subagents.continue({ ...resume, agent })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
        }
        const next = await runtime.subagents.continue({ ...resume, agent: {} });
        expect((await terminal(next.run)).type).toBe("completed");
        for (const index of [1, 3]) {
          const body = JSON.parse(probe.bodies![index]!) as { tools: { name: string }[] };
          expect(body.tools.map(one => one.name).sort()).toEqual(expected);
        }
      } finally { await runtime.shutdown(); }
    });

    it("派发准入期间改角色，旧提示和模型一起保留，续跑再一起换", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const admitted: string[] = [];
      const { runtime, root, start } = await setup([task, says("child"), says("parent"), says("continued")], {
        probe, admit(model) {
          admitted.push(model);
          runtime.characters.create({ ...profile, name: "Next", model: { ...profile.model, model: "alternate" } });
        },
      });
      try {
        runtime.characters.create(profile);
        const { run } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, start, agent: recipe });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.state).toBe("completed");
        const next = await runtime.subagents.continue({ child: child.ref, start, agent: { idempotencyKey: "next", mode: "build" } });
        expect((await terminal(next.run)).type).toBe("completed");
        expect(admitted).toEqual(["small"]);
        expect(sent(probe).map(body => body.model)).toEqual(["primary", "small", "primary", "alternate"]);
        expect(sent(probe)[1]?.system).toContain("You are First.");
        expect(sent(probe)[3]?.system).toContain("You are Next.");
      } finally { await runtime.shutdown(); }
    });

    it.each(["unknown-protocol", "disabled", "another-credential", "another-endpoint"] as const)(
      "偏好不可用，保留本轮主模型和授权 (%s)", async reason => {
        const probe: MemoryHostPrepareProbe = {};
        const { runtime, root, start } = await setup([task, says("child"), says("parent")], { probe });
        try {
          runtime.characters.create(reason === "unknown-protocol" ? { ...profile, model: { protocol: "not-installed", model: "small" } } : profile);
          const foreign = await runtime.credentials.write({ label: "other", secret: { plaintext: new TextEncoder().encode("test-secondary") } });
          if (reason === "disabled") {
            const entry = runtime.models.register({ ...registration, ...profile.model, endpoint: start.endpoint });
            runtime.models.setDisabled(entry.ref, true);
          }
          const fallback = reason === "another-credential" ? [{ ...profile.model, endpoint: start.endpoint, credentialRef: foreign.ref }] :
            reason === "another-endpoint" ? [{ ...profile.model, endpoint: "https://another.example/v1/messages" }] : [];
          const { run } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, start: { ...start, fallback }, agent: recipe });
          expect((await terminal(run)).type).toBe("completed");
          expect((await settledChild(runtime)).state).toBe("completed");
          expect(sent(probe).map(body => body.model)).toEqual(["primary", "primary", "primary"]);
          expect(sent(probe)[1]?.system).toContain("You are First.");
        } finally { await runtime.shutdown(); }
      });

    it.each(["explicit-param", "requires-cache", "needs-tools"] as const)("偏好缺本轮必需能力时不删参数或丢工具 (%s)", async reason => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, root, start } = await setup([task, says("child"), says("parent")], { probe });
      try {
        const model = { ...profile.model, protocol: reason === "needs-tools" ? start.protocol : "openai-compatible" };
        runtime.characters.create({ ...profile, model });
        if (reason === "needs-tools") runtime.models.register({ ...registration, ...model, endpoint: start.endpoint,
          capabilities: { ...registration.capabilities, tools: false } });
        const { run } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, agent: recipe,
          start: { ...start, fallback: [{ ...model, endpoint: start.endpoint }],
            ...(reason === "explicit-param" && { params: { thinking: "adaptive" as const } }),
            ...(reason === "requires-cache" && { promptCache: "required" as const }) } });
        expect((await terminal(run)).type).toBe("completed");
        expect((await settledChild(runtime)).state).toBe("completed");
        expect(sent(probe).map(body => body.model)).toEqual(["primary", "primary", "primary"]);
        if (reason === "explicit-param") expect(sent(probe)[1]).toMatchObject({ thinking: { type: "adaptive" } });
      } finally { await runtime.shutdown(); }
    });

    it.each([false, true])("准备后停用偏好，只换合法备选，全部停用则真正报无模型 (%s)", async disableAll => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, root, start } = await setup([task, says("answer"), says("parent")], { probe,
        afterPrepare: () => {
          if (probe.bodies?.length === 2) for (const item of runtime.models.list()) {
            if (item.model === "small" || disableAll) runtime.models.setDisabled(item.ref, true);
          }
        },
      });
      try {
        runtime.characters.create(profile);
        runtime.models.register({ ...registration, ...profile.model, endpoint: start.endpoint });
        runtime.models.register({ ...registration, model: start.model, endpoint: start.endpoint, protocol: start.protocol });
        const swaps: string[] = [];
        const errors: string[] = [];
        const { run } = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, start, agent: recipe,
          subagents: { onStarted: ({ run: child }) => {
            child.subscribe(event => { if (event.type === "failed") errors.push(event.error.code); });
            child.subscribe(event => { if (event.type === "fallback") swaps.push(event.to); });
          } } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(swaps).toEqual(["primary"]);
        expect(errors).toEqual(disableAll ? ["MODEL_NOT_FOUND"] : []);
        expect(child.state).toBe(disableAll ? "failed" : "completed");
        expect(sent(probe).map(body => body.model)).toEqual(disableAll ?
          ["primary", "small", "primary"] : ["primary", "small", "primary", "primary"]);
        if (!disableAll) return;
        await expect(runtime.subagents.continue({ child: child.ref, start, agent: { idempotencyKey: "unavailable", mode: "build" } }))
          .rejects.toMatchObject({ code: "MODEL_NOT_FOUND" });
        expect(probe.bodies).toHaveLength(3);
      } finally { await runtime.shutdown(); }
    });
  });

  it.each([[false, false], [true, false], [true, true]])("restores child preset after restart (same-name App profile %s, explicit role %s)", async (collision, explicit) => {
    const { runtime, host, start } = await setup([
      dispatch({ character: "inherit-pack:assistant", instruction: "use lookup", idempotencyKey: "first" }),
      calls("lookup", {}), says("finished"), says("done"),
      calls("lookup", {}), says("continued"), calls("lookup", {}), says("restored"),
    ]);
    const preset = { ...pack, roster: [{ role: "assistant", skills: [], writes: false }] };
    const seen: string[] = [];
    const local = (who: string) => ({ ...LOOKUP, run: async () => { seen.push(who); return who; } });
    let reopened: typeof runtime | undefined;
    try {
      const session = await runtime.sessions.create({ pack: preset, tools: [local("session")] });
      const { collaboration } = await bound(runtime, session);
      const { run } = await runtime.startAgentRun({
        session, collaboration, start, tools: [local("once")],
        agent: { mode: "build", toolNames: ["lookup", "dispatch-subagent"] },
      });
      expect((await terminal(run)).type).toBe("completed");
      const child = await settledChild(runtime);
      expect(child.character).toEqual(runtime.sessions.rosterOf(session.ref)?.byRole.get("assistant"));
      expect(seen).toEqual(["once"]);
      const next = await runtime.subagents.continue({ child: child.ref, start, agent: { mode: "build" } });
      expect((await terminal(next.run)).type).toBe("completed");
      expect(seen).toEqual(["once", "session"]);
      await runtime.shutdown();
      const restored: string[] = [];
      let available = !collision;
      reopened = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, web: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
        posture: { sandbox: "workspace-write" },
        packResolver: id => { if (!available) return; restored.push(id); return { pack: preset, tools: [local("restored")] }; },
      });
      const appProfile = collision ? reopened.characters.create({
        id: child.character!.id, name: "App writer", role: "edit", tools: [],
      }) : undefined;
      if (!available) {
        await expect(reopened.subagents.continue({ child: child.ref, start, agent: { mode: "build" } }))
          .rejects.toMatchObject({ code: "CHARACTER_NOT_FOUND" });
        expect(seen).toEqual(["once", "session"]);
        available = true;
      }
      let characterRef;
      if (explicit) {
        await reopened.sessions.open(child.session);
        characterRef = reopened.sessions.rosterOf(child.session)?.byRole.get("assistant");
        expect(characterRef).toBeDefined();
        await expect(reopened.subagents.continue({
          child: child.ref, start, agent: { mode: "build", characterRef: appProfile!.ref },
        })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
        expect(seen).toEqual(["once", "session"]);
        expect(characterRef).not.toEqual(appProfile!.ref);
      }
      const resumed = await reopened.subagents.continue({
        child: child.ref, start, agent: { mode: "build", ...(characterRef && { characterRef }) },
      });
      expect((await terminal(resumed.run)).type).toBe("completed");
      expect(restored).toEqual([pack.id]);
      const boundRole = reopened.sessions.rosterOf(child.session)?.byRole.get("assistant");
      const resumedHandle = reopened.subagents.get(child.ref);
      expect(resumedHandle?.packRole).toEqual({ packId: pack.id, role: "assistant" });
      expect(resumedHandle?.character).toEqual(boundRole);
      if (appProfile) {
        expect(boundRole).not.toEqual(appProfile.ref);
        expect(reopened.characters.resolve(appProfile.ref)).toEqual(appProfile);
      } else expect(boundRole).toEqual(child.character);
      expect(seen).toEqual(["once", "session", "restored"]);
    } finally { await (reopened ?? runtime).shutdown(); }
  });

  describe("子代理默认承接父亲授权的全部", () => {
    it("有根的父亲不点名工具派出：孩子拿到场景包工具、系统工具与本步 board 工具，并能调场景包工具；出网跟父亲走", { timeout: 30_000 }, async () => {
      let lookups = 0;
      const { runtime, root, start } = await setup([
        dispatch({ instruction: "use the pack tool", idempotencyKey: "kid" }),
        calls("lookup", {}), says("child done"), says("parent done"),
      ]);
      try {
        const session = await runtime.sessions.create({ pack, tools: [{ ...LOOKUP, run: async () => { lookups += 1; return "found"; } }] });
        const { collaboration } = await bound(runtime, session);
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
          agent: { idempotencyKey: "parent", mode: "build", network: { model: true, web: true }, toolNames: ["read", "write", "lookup", "dispatch-subagent"] } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.state).toBe("completed");
        // Before 113-7 a rooted parent's child lost the pack tool; now it inherits it.
        expect([...(child.tools ?? [])].sort()).toEqual(["board-read", "board-report", "dispatch-subagent", "lookup", "read", "write"]);
        expect(child.envelope?.network).toEqual({ model: true, web: true });
        expect(lookups).toBe(1);
      } finally {
        await runtime.shutdown();
      }
    });

    it("点名只收窄、永远不比父亲宽（C-11）：父亲没有的不给，出网可以关不能开", { timeout: 30_000 }, async () => {
      const { runtime, root, start } = await setup([
        dispatch({ instruction: "narrow", idempotencyKey: "kid", tools: ["read", "run-command", "lookup"], network: { web: false } }),
        says("child done"), says("parent done"),
      ]);
      try {
        const session = await runtime.sessions.create({ pack, tools: [{ ...LOOKUP, run: async () => "found" }] });
        const { collaboration } = await bound(runtime, session);
        // The parent has no web and no run-command.
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
          agent: { idempotencyKey: "parent", mode: "build", network: { model: true, web: false }, toolNames: ["read", "lookup", "dispatch-subagent"] } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect([...(child.tools ?? [])].sort()).toEqual(["board-read", "board-report", "lookup", "read"]);
        expect(child.tools).not.toContain("run-command");
        expect(child.envelope?.network).toEqual({ model: true, web: false });
      } finally {
        await runtime.shutdown();
      }
    });

    it("孩子承接父亲这一跑的受信授权（grants）：往外送的场景包工具不再每跳重问", { timeout: 30_000 }, async () => {
      let lookups = 0;
      const { runtime, root, start } = await setup([
        dispatch({ instruction: "look it up", idempotencyKey: "kid" }),
        calls("lookup", {}), says("child done"), says("parent done"),
      ], { allowAll: false });
      try {
        const session = await runtime.sessions.create({ pack, tools: [{ ...LOOKUP, run: async () => { lookups += 1; return "found it"; } }] });
        const { collaboration } = await bound(runtime, session);
        const events: ModelEvent[] = [];
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
          grants: { toolNames: ["lookup"], paths: [] },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["lookup", "dispatch-subagent"] },
          subagents: { onStarted: ({ run: childRun }) => { childRun.subscribe((event) => events.push(event)); } },
        });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.state).toBe("completed");
        // The child's lookup was allowed by the inherited grant: no approval was asked, the executor ran once.
        expect(events.some((event) => event.type === "awaiting-approval")).toBe(false);
        expect(lookups).toBe(1);
        const result = events.find((event) => event.type === "tool-result" && event.callId === "t-lookup");
        expect(result?.type === "tool-result" && result.text).toContain("found it");
      } finally {
        await runtime.shutdown();
      }
    });
  });

  describe("挂载：孩子照父亲这一跑冻住的那份，不是「登记的全部」（113-7 A-04）", () => {
    it("父亲点 `\"all\"` 挂开跑那一刻登记的全部；之后才登记的资料源，孩子不点名也拿不到", { timeout: 30_000 }, async () => {
      const { runtime, root, start } = await setup([dispatch({ instruction: "look", idempotencyKey: "kid" }), says("child done"), says("parent done")]);
      try {
        const early = runtime.sources.register({ id: "early", kind: "web-page", label: "Early" });
        runtime.sources.build({ ref: early.ref, chunks: [{ id: "e1", text: "early notes", origin: "early#1" }] });
        const session = await runtime.sessions.create({ pack, tools: [{ ...LOOKUP, run: async () => "found" }] });
        const { collaboration } = await bound(runtime, session);
        // 派孩子之前（工具门口）再登记一个：父亲开跑时还没有它。
        runtime.hooks.register({ id: "late-source", event: "tool-before", forSession: session.ref.id, handler: async (event) => {
          if (event.toolName === "dispatch-subagent" && !runtime.sources.list().some((one) => one.id === "late")) {
            const late = runtime.sources.register({ id: "late", kind: "web-page", label: "Late" });
            runtime.sources.build({ ref: late.ref, chunks: [{ id: "l1", text: "late notes", origin: "late#1" }] });
          }
          return { kind: "allow" };
        } });
        const childMounts: unknown[] = [];
        const { run, control } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["read", "dispatch-subagent"], mount: { sources: "all", artifacts: "all" } },
          subagents: { onStarted: ({ control: child }) => { childMounts.push(child.frozen.mount); } } });
        expect(control.frozen.mount).toEqual({ sources: ["early"], artifacts: [] });
        expect((await terminal(run)).type).toBe("completed");
        expect((await settledChild(runtime)).state).toBe("completed");
        expect(runtime.sources.list().map((one) => one.id).sort()).toEqual(["early", "late"]);
        expect(childMounts).toEqual([{ sources: ["early"], artifacts: [] }]);
      } finally {
        await runtime.shutdown();
      }
    });
  });

  describe("会话树（信的作用域）", () => {
    const ref = <K extends string>(kind: K, id: string) => ({ kind, id, revision: 1 });
    const child = (session: string, parent: string): SessionTreeEdge => ({ session: ref("session", session), parentSession: ref("session", parent) });

    it("同一个顶层会话底下的上级、下级与兄弟同树；另一棵树、互相派出成环也不越界", () => {
      const handles = [child("c1", "root"), child("c2", "root"), child("g1", "c1"), child("o1", "other")];
      expect(sameSessionTree("root", "g1", handles)).toBe(true);
      expect(sameSessionTree("g1", "c2", handles)).toBe(true);
      expect(sameSessionTree("c1", "c1", handles)).toBe(true);
      expect(sameSessionTree("g1", "o1", handles)).toBe(false);
      expect(sameSessionTree("root", "other", handles)).toBe(false);
      expect(sameSessionTree("loose", "root", handles)).toBe(false);
      const cyclic = [child("a", "b"), child("b", "a")];
      expect(sameSessionTree("a", "x", cyclic)).toBe(false);
    });
  });

  describe("续跑不比派出读得多（C-11）", () => {
    it("父亲不读记忆、孩子的角色读：派出时孩子不读；续跑不给 memory 仍不读，点名要读被拒", { timeout: 30_000 }, async () => {
      const MEM_APP = { appId: "prologue.subagent-inherit-memory", appVersion: "0.1.0" };
      const fixture = memoryFixture(MEM_APP.appId, [{ scope: "app", owner: MEM_APP.appId }], ["write", "read"]);
      const probe: MemoryHostPrepareProbe = {};
      const runtime = await createRuntime({
        app: MEM_APP,
        host: createMemoryHost({ network: { model: true }, script: { turns: [
          dispatch({ instruction: "pnpm corepack installs", idempotencyKey: "kid", tools: [], character: "reader" }),
          says("child done"), says("parent done"), says("continued"),
        ].map((one) => ({ frames: [...one.frames] })) } }, probe),
        preset: "local-agent", network: { model: true },
        config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      });
      try {
        await runtime.memory.write({ scope: "app", owner: MEM_APP.appId, text: "SECRET-RECALL pnpm corepack installs", origin: "user instruction" });
        runtime.characters.create({ id: "reader", name: "reader", role: "recalls", memoryPolicy: { recall: true, write: true } });
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { session, collaboration } = await bound(runtime);
        const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
          start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"],
            memory: { recall: false, consumer: "test-agent", currentScene: "coding" } } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.state).toBe("completed");
        expect(child.envelope?.memory).toMatchObject({ recall: false, write: false });
        const recalledBefore = (probe.bodies ?? []).filter((body) => body.includes("SECRET-RECALL")).length;
        expect(recalledBefore).toBe(0);

        // Explicitly asking to read is wider than the dispatch: refused before anything starts.
        await expect(runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
          agent: { idempotencyKey: "cont-read", mode: "build", memory: { recall: true, consumer: "test-agent", currentScene: "coding" } } }))
          .rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
        // Without memory the continuation keeps the dispatched recipe: still no recall, although the character reads.
        const events: ModelEvent[] = [];
        const cont = await runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "pnpm corepack installs" }] },
          agent: { idempotencyKey: "cont-plain", mode: "build" } });
        cont.run.subscribe((event) => events.push(event));
        expect((await terminal(cont.run)).type).toBe("completed");
        expect((probe.bodies ?? []).filter((body) => body.includes("SECRET-RECALL"))).toHaveLength(0);
        expect(events.some((event) => event.type === "memory-recalled" && event.injected.length > 0)).toBe(false);
      } finally {
        await runtime.shutdown();
      }
    });
  });

  /**
   * 113-7 `A-04`：不带角色的子任务就是助理分身。父亲读记忆它就读，配方照抄父亲那份（场景、格子、事实），永不写；
   * 工具、出网与续跑仍只收窄，永远不比父亲宽。
   */
  describe("不带角色的子任务是助理分身（113-7 A-04）", () => {
    const MEM_APP = { appId: "prologue.subagent-clone-memory", appVersion: "0.1.0" };
    const SCENE = { consumer: "test-agent", currentScene: "coding" } as const;
    const ASK = "pnpm corepack installs";
    const SCOPES = [{ scope: "app" as const, owner: MEM_APP.appId }];
    /** Requests that carry the recalled memory. */
    const recalled = (probe: MemoryHostPrepareProbe) => (probe.bodies ?? []).filter((body) => body.includes("SECRET-RECALL")).length;

    async function cloneSetup(turns: readonly { frames: readonly string[] }[]) {
      const fixture = memoryFixture(MEM_APP.appId, SCOPES, ["write", "read"]);
      const probe: MemoryHostPrepareProbe = {};
      const runtime = await createRuntime({
        app: MEM_APP,
        host: createMemoryHost({ network: { model: true }, script: { turns: turns.map((one) => ({ frames: [...one.frames] })) } }, probe),
        preset: "local-agent", network: { model: true },
        config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      });
      await runtime.memory.write({ scope: "app", owner: MEM_APP.appId, text: `SECRET-RECALL ${ASK}`, origin: "user instruction" });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const { session, collaboration } = await bound(runtime);
      const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
      return { runtime, probe, root, session, collaboration, model };
    }

    async function settledAll(runtime: Runtime, count: number) {
      for (let i = 0; i < 400 && (runtime.subagents.list().length < count || runtime.subagents.list().some((one) => one.state === "running")); i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      return runtime.subagents.list();
    }

    it("角色同时收紧沙箱和记忆，默认接续用新角色，不承接已关的读取偏好", async () => {
      const { runtime, probe, root, session, collaboration, model } = await cloneSetup([
        dispatch({ instruction: ASK, idempotencyKey: "kid", character: "reader" }), says("child"), says("parent"), says("again"),
      ]);
      try {
        const profile = { id: "reader", name: "reader", role: "research" };
        runtime.characters.create({ ...profile, memoryPolicy: { recall: true, write: false } });
        const start = { ...model, messages: [{ role: "user" as const, text: ASK }] };
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, start,
          agent: { mode: "build", toolNames: ["dispatch-subagent"], memory: { ...SCENE, scopes: SCOPES } } });
        expect((await terminal(run)).type).toBe("completed");
        const child = await settledChild(runtime);
        expect(child.envelope?.memory?.recall).toBe(true);
        expect(probe.bodies?.[1]).toContain("SECRET-RECALL");
        runtime.characters.create({ ...profile, memoryPolicy: { recall: false, write: false }, posture: { sandbox: "read-only" },
          model: { protocol: model.protocol, model: "new-reader" } });
        const next = await runtime.subagents.continue({ child: child.ref, start, agent: {} });
        expect((await terminal(next.run)).type).toBe("completed");
        expect(next.control.frozen.sandbox).toBe("read-only");
        expect(probe.bodies?.at(-1)).not.toContain("SECRET-RECALL");
        expect(JSON.parse(probe.bodies!.at(-1)!)).toMatchObject({ model: "new-reader" });
      } finally { await runtime.shutdown(); }
    });

    it("父亲读：分身照抄父亲的配方、读到父亲那条记忆、不写；续跑不给 memory 仍读，点名要写或要父亲后来才拿到的工具都被拒", { timeout: 30_000 }, async () => {
      const facts = { tags: { milestone: ["ship-the-release"] } };
      const { runtime, probe, root, session, collaboration, model } = await cloneSetup([
        dispatch({ instruction: ASK, idempotencyKey: "kid" }), says("child done"), says("parent done"), says("parent again"), says("continued"),
      ]);
      try {
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
          start: { ...model, messages: [{ role: "user", text: ASK }] },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"], memory: { ...SCENE, scopes: SCOPES, facts } } });
        expect((await terminal(run)).type).toBe("completed");
        const [child] = await settledAll(runtime, 1);
        expect(child!.state).toBe("completed");
        expect(child!.envelope?.memory).toMatchObject({ recall: true, write: false, ...SCENE, scopes: SCOPES, facts });
        // 分身自己的那次请求（只有它摆着 `board-report`；父亲的名单只有 `dispatch-subagent`）带着那条记忆。
        const childRequests = (probe.bodies ?? []).filter((body) => body.includes('"name":"board-report"'));
        expect(childRequests).toHaveLength(1);
        expect(childRequests[0]).toContain("SECRET-RECALL");
        const afterDispatch = recalled(probe);

        // 父亲后来在同一条会话里拿到了 `read`；派出时冻住的那份里没有它，续跑点名照样拿不到。
        const again = await runtime.startAgentRun({ session, rootRef: root.ref,
          start: { ...model, messages: [{ role: "user", text: "again" }] },
          agent: { idempotencyKey: "parent-again", mode: "build", toolNames: ["dispatch-subagent", "read"], memory: { recall: false } } });
        expect((await terminal(again.run)).type).toBe("completed");
        const continued = { child: child!.ref, start: { ...model, messages: [{ role: "user" as const, text: ASK }] } };
        await expect(runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-read-tool", mode: "build", toolNames: ["read"] } }))
          .rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
        await expect(runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-write", mode: "build", memory: { ...SCENE, write: true } } }))
          .rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });

        // 不给 memory：照派出时那份读（不绑角色的续跑起跑不再被「默认执行者不读」拦下）。
        const events: ModelEvent[] = [];
        const cont = await runtime.subagents.continue({ ...continued, agent: { idempotencyKey: "cont-plain", mode: "build" } });
        cont.run.subscribe((event) => events.push(event));
        expect((await terminal(cont.run)).type).toBe("completed");
        expect(recalled(probe)).toBeGreaterThan(afterDispatch);
        expect(events.some((event) => event.type === "memory-recalled" && event.injected.length > 0)).toBe(true);
      } finally {
        await runtime.shutdown();
      }
    });

    it("只读分叉与分身再派的孙辈同样照抄父亲的读配方", { timeout: 30_000 }, async () => {
      const { runtime, root, session, collaboration, model } = await cloneSetup([
        dispatch({ instruction: ASK, idempotencyKey: "fork", cacheSafeFork: true }), says("fork done"),
        dispatch({ instruction: ASK, idempotencyKey: "kid" }),
        dispatch({ instruction: ASK, idempotencyKey: "grandkid" }), says("grandkid done"), says("kid done"),
        says("parent done"),
      ]);
      try {
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
          start: { ...model, messages: [{ role: "user", text: ASK }] },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent", "read"], memory: { ...SCENE, scopes: SCOPES } } });
        expect((await terminal(run)).type).toBe("completed");
        const children = await settledAll(runtime, 3);
        expect(children).toHaveLength(3);
        for (const one of children) {
          expect(one.state).toBe("completed");
          expect(one.envelope?.memory).toMatchObject({ recall: true, write: false, ...SCENE, scopes: SCOPES });
        }
      } finally {
        await runtime.shutdown();
      }
    });

    it("父会话那一格：分身经同一血缘读得到，从不写；以分身的会话写进去报 MEMORY_SCOPE_DENIED，那一格不变（底线 #5）", { timeout: 30_000 }, async () => {
      const scopes: { scope: "app" | "session"; owner: string }[] = [{ scope: "app", owner: MEM_APP.appId }];
      const fixture = memoryFixture(MEM_APP.appId, scopes, ["write", "read"]);
      const probe: MemoryHostPrepareProbe = {};
      const runtime = await createRuntime({
        app: MEM_APP,
        host: createMemoryHost({ network: { model: true }, script: { turns: [
          dispatch({ instruction: ASK, idempotencyKey: "kid" }), says("child done"), says("parent done"), says("continued"),
        ] } }, probe),
        preset: "local-agent", network: { model: true },
        config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { session, collaboration } = await bound(runtime);
        const cell = { scope: "session" as const, owner: session.ref.id };
        scopes.push(cell);
        const manage = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
        const entry = await runtime.bindMemory({ ...manage, sessionRef: session.ref }).memory
          .write({ ...cell, text: `SECRET-SESSION ${ASK}`, origin: "person", meta: { sessionRef: session.ref } });
        const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
        const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
          start: { ...model, messages: [{ role: "user", text: ASK }] },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"], memory: { ...SCENE, scopes } } });
        expect((await terminal(run)).type).toBe("completed");
        const [child] = await settledAll(runtime, 1);
        // The clone's own request (only it carries `board-report`) holds the parent's Session entry: read through the lineage.
        const childRequests = (probe.bodies ?? []).filter((body) => body.includes('"name":"board-report"'));
        expect(childRequests).toHaveLength(1);
        expect(childRequests[0]).toContain("SECRET-SESSION");
        const continued = await runtime.subagents.continue({ child: child!.ref, start: { ...model, messages: [{ role: "user", text: ASK }] },
          agent: { idempotencyKey: "cont", mode: "build" } });
        expect((await terminal(continued.run)).type).toBe("completed");
        await settledAll(runtime, 1);
        // Across the dispatch and the continuation, the App was never asked for anything but reads on the clone's behalf.
        const asClone = fixture.authorizations.filter((request) => request.context.sessionRef?.id === child!.session.id);
        expect(asClone.length).toBeGreaterThan(0);
        expect(asClone.filter((request) => request.action !== "read")).toEqual([]);
        // A write in the clone's name into the parent's cell is refused by the Session rule, not by the App: the cell is unchanged.
        await expect(runtime.bindMemory({ ...manage, sessionRef: child!.session }).memory
          .write({ ...cell, text: "clone claim", origin: "person", meta: { sessionRef: session.ref } }))
          .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        expect((await runtime.bindMemory({ ...manage, sessionRef: session.ref }).memory.list(cell)).map((one) => one.ref.id)).toEqual([entry.ref.id]);
      } finally {
        await runtime.shutdown();
      }
    });

    it("父亲不读（自己关掉，或它的角色不读）：分身也不读，续跑点名要读被拒", { timeout: 30_000 }, async () => {
      const { runtime, probe, root, session, collaboration, model } = await cloneSetup([
        dispatch({ instruction: ASK, idempotencyKey: "kid-off" }), says("child done"), says("parent done"),
        dispatch({ instruction: ASK, idempotencyKey: "kid-silent" }), says("child done"), says("parent done"),
      ]);
      try {
        runtime.characters.create({ id: "silent", name: "silent", role: "no memory", memoryPolicy: { recall: false, write: false } });
        const silent = runtime.characters.list().find((one) => one.input.id === "silent")!.ref;
        for (const [key, agent] of [
          ["off", { memory: { ...SCENE, recall: false } }],
          ["silent", { characterRef: silent, memory: { ...SCENE } }],
        ] as const) {
          const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration,
            start: { ...model, messages: [{ role: "user", text: ASK }] },
            agent: { idempotencyKey: `parent-${key}`, mode: "build", toolNames: ["dispatch-subagent"], ...agent } });
          expect((await terminal(run)).type).toBe("completed");
        }
        const children = await settledAll(runtime, 2);
        expect(children).toHaveLength(2);
        for (const one of children) {
          expect(one.state).toBe("completed");
          expect(one.envelope?.memory).toMatchObject({ recall: false, write: false });
          await expect(runtime.subagents.continue({ child: one.ref, start: { ...model, messages: [{ role: "user", text: ASK }] },
            agent: { idempotencyKey: `cont-${one.ref.id}`, mode: "build", memory: { ...SCENE, recall: true } } }))
            .rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
        }
        expect(recalled(probe)).toBe(0);
      } finally {
        await runtime.shutdown();
      }
    });

    it("顶层不绑角色：给了场景默认读、永不写；没给场景时点名读或点名格子都是扩权", () => {
      const freeze = (memory: NonNullable<Parameters<typeof freezeStart>[0]["start"]["memory"]>) => freezeStart({
        start: { idempotencyKey: "top", mode: "build", memory },
        posture: { sandbox: "workspace-write", network: true }, assembled: { workspace: true },
        networkCeiling: { model: true, web: false, mcp: false, hook: false }, defaultMaxTurns: 8, diagnosticCommands: [],
        availableToolNames: ["read"],
      });
      expect(freeze({ ...SCENE }).memory).toMatchObject({ recall: true, write: false });
      expect(freeze({ ...SCENE, recall: false }).memory).toMatchObject({ recall: false, write: false });
      for (const memory of [{ ...SCENE, write: true }, { recall: true }, { scopes: SCOPES }]) {
        expect(() => freeze(memory)).toThrow(expect.objectContaining({ code: "AGENT_START_WIDENS_ACCESS" }));
      }
    });

    it("分身点名父亲没有的工具、要父亲没开的出网：结果里没有，不比父亲宽", async () => {
      const runtime = await createRuntime({ app: APP, host: createMemoryHost({}), preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
      try {
        const parentTools = ["read", "dispatch-subagent"];
        const parent = freezeStart({
          start: { idempotencyKey: "p", mode: "build", toolNames: parentTools },
          posture: { sandbox: "workspace-write", network: true }, assembled: { workspace: true },
          networkCeiling: { model: true, web: false, mcp: false, hook: false }, defaultMaxTurns: 8, diagnosticCommands: [],
          availableToolNames: [...parentTools, "write"],
        });
        const toolEffects = new Map(runtime.systemTools.map((t) => [t.name, t.registration.effectKind] as [string, string]));
        const clone = childEnvelope({ parentTools, systemTools: runtime.systemTools, toolEffects, frozen: parent, hasPlacement: true,
          request: { idempotencyKey: "c", instruction: "work", tools: ["read", "write"], network: { web: true } } });
        expect(clone.effective.tools).toContain("read");
        expect(clone.effective.tools).not.toContain("write");
        expect(clone.effective.network.web).toBe(false);
      } finally {
        await runtime.shutdown();
      }
    });
  });

  describe("只看不动的分叉、派发者自留的规划", () => {
    const STATEFUL = ["command-stop", "board-plan", "board-revise", "board-report", "board-wait", "session-create", "session-fork",
      "steer-subagent", "dispatch-subagent", "hand-off", "leave-plan"];
    const OBSERVING = ["read", "search", "list", "board-read", "command-output", "session-list", "surface-observe"];

    it("分叉拿不到标了 read 却会改状态的工具（含 board-open）；普通孩子和别的工具一样承接 board-plan / board-revise / board-open（不点名承接、点名只收窄）", async () => {
      const runtime = await createRuntime({ app: APP, host: createMemoryHost({}), preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
      try {
        const parentTools = [...OBSERVING, ...STATEFUL, "board-open", "write"];
        const parent = freezeStart({
          start: { idempotencyKey: "p", mode: "build", toolNames: parentTools },
          posture: { sandbox: "workspace-write", network: true }, assembled: { workspace: true },
          networkCeiling: { model: true, web: false, mcp: false, hook: false }, defaultMaxTurns: 8, diagnosticCommands: [],
          availableToolNames: parentTools,
        });
        const toolEffects = new Map(runtime.systemTools.map((t) => [t.name, t.registration.effectKind] as [string, string]));
        const base = { parentTools, systemTools: runtime.systemTools, toolEffects, frozen: parent };
        const fork = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "f", instruction: "look", cacheSafeFork: true } });
        expect(fork.effective.tools).toEqual([...OBSERVING].sort());
        const named = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "f2", instruction: "look", tools: ["command-stop", "read"], cacheSafeFork: true } });
        expect(named.effective.tools).toEqual(["read"]);
        const plain = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "c", instruction: "work" } });
        expect(plain.effective.tools).toEqual(expect.arrayContaining(["board-plan", "board-revise", "board-open", "board-report", "command-stop", "dispatch-subagent", "write"]));
        const planner = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "c2", instruction: "plan", tools: ["board-plan", "board-revise", "read"] } });
        expect([...planner.effective.tools].sort()).toEqual(["board-plan", "board-read", "board-report", "board-revise", "read"]);
        // Narrowed to none of them, the child holds only its step's two.
        const doer = childEnvelope({ ...base, hasPlacement: true, request: { idempotencyKey: "c3", instruction: "do", tools: ["read"] } });
        expect([...doer.effective.tools].sort()).toEqual(["board-read", "board-report", "read"]);
      } finally {
        await runtime.shutdown();
      }
    });
  });
});

describe("subagent-character", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  /** 让父亲先派一个子 Agent，再给答案。 */
  function dispatchThenAnswer(args: Record<string, unknown>) {
    return {
      turns: [
        // 一、父亲这一轮：派出去。
        {
          frames: [
            `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"dispatch-subagent","input":${JSON.stringify(
              args,
            )}}}\n`,
            'data: {"type":"message_stop"}\n',
          ],
        },
        // 二、孩子这一轮：它说一句就收工。**父亲是同步等它的**，所以
        // 这一轮一定落在孩子身上。
        {
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"looked around"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        },
        // 三、父亲收到摘要之后的最后一句。
        {
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        },
      ],
    };
  }

  /** 请求体里的 `system` 字段。anthropic 这条线上它是独立的一段。 */
  function systemOf(body: string): string {
    return (JSON.parse(body) as { readonly system?: string }).system ?? "";
  }

  /** 这次请求真的告诉模型有哪些工具。**名单的真相在线上，不在内部字段。** */
  function toolNamesIn(body: string): readonly string[] {
    const parsed = JSON.parse(body) as {
      readonly tools?: readonly { readonly name: string }[];
    };
    return (parsed.tools ?? []).map((tool) => tool.name);
  }

  interface Dispatched {
    /** 每一次送到线上的请求体，按顺序：父亲的和孩子的都在里面。 */
    readonly bodies: readonly string[];
    /** 工具结果那几行——父亲收到的就是这些。 */
    readonly toolResults: string;
    readonly terminal: ModelEvent | undefined;
  }

  /**
   * 起一台 Runtime，登记两个角色，让模型派一次子 Agent。
   *
   * 断言落在**真的送到线上的请求体**上：这一刀要的是「那个孩子真的按
   * 这份档案干活」，而不是「某个字段被传下去了」。
   */
  async function dispatch(input: {
    /** 派出时点名谁。不给就是不点名。 */
    readonly character?: string;
    /** 请求里显式要哪些工具。 */
    readonly tools?: readonly string[];
    /** 那个角色自己声明要哪些工具。 */
    readonly characterTools?: readonly string[];
    /** 父亲这一次开着哪些工具。 */
    readonly parentTools?: readonly string[];
    /** What the App's own hook says of the dispatch, before anything else looks at it. */
    readonly appRefuses?: string;
    /** The App's own name for this character: its hook puts the real one in its place. */
    readonly appName?: string;
  }): Promise<Dispatched> {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        network: { model: true },
        script: dispatchThenAnswer({
          instruction: "look around",
          idempotencyKey: "k1",
          tools: input.tools ?? [],
          ...(input.character === undefined ? {} : { character: input.character }),
        }),
        files: { "src/a.ts": "original\n" },
      },
      probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    if (input.appRefuses !== undefined) runtime.hooks.register({ id: "app-roles", event: "tool-before", blocking: true, toolFilter: ["dispatch-subagent"],
      handler: () => Promise.resolve({ kind: "deny", why: input.appRefuses! }) });
    if (input.appName !== undefined) runtime.hooks.register({ id: "app-names", event: "tool-before", blocking: true, toolFilter: ["dispatch-subagent"],
      handler: ({ input: asked }) => Promise.resolve((asked as { readonly character?: string }).character === input.appName
        ? { kind: "rewrite", input: { ...asked as object, character: "reviewer" } } : { kind: "allow" }) });
    const made = runtime.characters.create({
      id: "reviewer",
      name: "Reviewer",
      role: "reads and comments, never writes",
      ...(input.characterTools === undefined ? {} : { tools: [...input.characterTools] }),
    });

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "have someone look at this" }],
      },
      agent: {
        idempotencyKey: `sub-char-${Math.random()}`,
        mode: "build",
        ...(input.parentTools === undefined ? {} : { toolNames: [...input.parentTools] }),
      },
    });

    const seen: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    await runtime.shutdown();
    return {
      bodies: probe.bodies ?? [],
      toolResults: seen
        .filter((event) => event.type === "tool-result")
        .map((event) => JSON.stringify(event))
        .join("\n"),
      terminal: seen.at(-1),
    };
  }

  describe("派出去的子 Agent 能点名一个角色", () => {
    it("**点了名，那个孩子的提示里就是这份角色——父亲的里没有**", async () => {
      const { bodies, terminal } = await dispatch({ character: "reviewer" });
      expect(terminal?.type).toBe("completed");
      /*
       * 三次请求：父亲派出那次、孩子那次、父亲收尾那次。
       *
       * **分开看这三次才是这一条的全部意思。** 只断言「线上某处出现了
       * 这句角色说明」的话，把人格错发进父亲的提示同样能过——而那正是
       * 「派出去的是另一个角色」和「父亲自己换了人格」的分界。
       */
      expect(bodies).toHaveLength(3);
      expect(systemOf(bodies[1] ?? "")).toContain("You are Reviewer.");
      expect(systemOf(bodies[1] ?? "")).toContain("reads and comments, never writes");
      expect(systemOf(bodies[0] ?? "")).not.toContain("You are Reviewer.");
      expect(systemOf(bodies[2] ?? "")).not.toContain("You are Reviewer.");
    });

    it("**不点名就是默认执行者，谁的提示里都没有自我介绍**", async () => {
      const { bodies, terminal } = await dispatch({});
      expect(terminal?.type).toBe("completed");
      expect(bodies).toHaveLength(3);
      // 默认执行者不是一份隐形档案。凭空多一句自我介绍等于替 App 定了人格。
      for (const body of bodies) {
        expect(systemOf(body)).not.toContain("You are");
      }
    });

    it("**回报里说得出这活是谁干的**", async () => {
      const { toolResults } = await dispatch({ character: "reviewer" });
      /*
       * 派三个不同角色出去，回来得分得清谁是谁——都写「一个子 Agent
       * 完成了」的话，父亲手上那几份摘要长得一样。
       */
      expect(toolResults).toContain("subagent reviewer completed");
      expect(toolResults).toContain("looked around");
    });

    it("**档案在天花板之内就再收一次：这才是「默认包」**", async () => {
      /*
       * 这一次派出要了 `read` 和 `write`，而档案只声明 `read`。
       *
       * 孩子于是只有 `read`——档案是一份默认包，它在求交结果**之内**
       * 再选一次。不收的话，「点一个角色」就只是换了句自我介绍。
       */
      const { bodies, terminal, toolResults } = await dispatch({
        character: "reviewer",
        characterTools: ["read"],
        tools: ["read", "write"],
        parentTools: ["read", "write", "dispatch-subagent"],
      });
      expect(terminal?.type).toBe("completed");
      expect(toolResults).toContain("subagent reviewer completed");
      // The dispatcher also gives the child the two board tools for the step it holds; the role narrows everything else.
      expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "board-read", "board-report"]);
    });

    it("**档案声明、父亲也有的工具直接给上：派出时少写一个不再整次失败**", async () => {
      /*
       * 父亲有 `write`，这一次派出只写了 `read`，而档案声明 `read` 和 `write`。
       *
       * 用户定的是"就给工具"：点名的角色带着它声明的工具去，只要父亲自己有。原来这里整次派出失败，
       * 模型只是在名单里漏写一个，就要重派、再审一次。
       */
      const { bodies, terminal, toolResults } = await dispatch({
        character: "reviewer",
        characterTools: ["read", "write"],
        tools: ["read"],
        parentTools: ["read", "write", "dispatch-subagent"],
      });
      expect(terminal?.type).toBe("completed");
      expect(toolResults).toContain("subagent reviewer completed");
      expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "write", "board-read", "board-report"]);
    });

    it("**档案要的工具父亲没有：孩子照样上线，只是拿不到那一件**", async () => {
      /*
       * 孩子永远拿不到父亲没有的东西。档案要 `write`，而父亲这一次没开 `write`：档案偏好
       * 和父亲的天花板求交，孩子只拿到 `read`——不扩权，也不因偏好落空整次失败。
       */
      const { bodies, terminal, toolResults } = await dispatch({
        character: "reviewer",
        characterTools: ["read", "write"],
        tools: ["read"],
        parentTools: ["read", "dispatch-subagent"],
      });
      expect(terminal?.type).toBe("completed");
      expect(toolResults).toContain("subagent reviewer completed");
      expect(toolNamesIn(bodies[1] ?? "")).not.toContain("write");
      expect(toolNamesIn(bodies[1] ?? "")).toContain("read");
    });

    it("**点名角色、tools 写 []：孩子拿到的是档案声明的工具，名单写什么都一样**", async () => {
      /*
       * `dispatch-subagent` 的说明告诉模型「点名声明了工具的角色时可以写 []」。这一条钉住那句话：
       * 名单是空的，孩子照样拿到档案里、父亲也有的 `read` 和 `write`。
       */
      const { bodies, terminal, toolResults } = await dispatch({
        character: "reviewer",
        characterTools: ["read", "write"],
        tools: [],
        parentTools: ["read", "write", "dispatch-subagent"],
      });
      expect(terminal?.type).toBe("completed");
      expect(toolResults).toContain("subagent reviewer completed");
      expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "write", "board-read", "board-report"]);
    });

    it("**不点名、tools 写 []：孩子没有自己的工具，只有它那一步的 board-read 和 board-report**", async () => {
      /*
       * 和上一条对照：没有角色，空名单就是什么都不要。每次派出都给孩子一步，
       * 所以父亲有的 `board-read`、`board-report` 随那一步给上，父亲的 `read` 不跟着去。
       */
      const { bodies, terminal, toolResults } = await dispatch({
        tools: [],
        parentTools: ["read", "board-read", "board-report", "dispatch-subagent"],
      });
      expect(terminal?.type).toBe("completed");
      expect(toolResults).toContain("subagent completed");
      expect([...toolNamesIn(bodies[1] ?? "")].sort()).toEqual(["board-read", "board-report"]);
    });

    it("**按 id 点名就派得出去**：档案只有最新版", async () => {
      const { toolResults } = await dispatch({ character: "reviewer" });
      expect(toolResults).toContain("subagent reviewer completed");
    });

    it("**点错名字：审查之前就拒，并说出现有的角色**", async () => {
      const { toolResults, bodies } = await dispatch({ character: "reviewr" });
      expect(toolResults).toContain("CHARACTER_NOT_FOUND");
      expect(toolResults).toContain("use one of: reviewer. Nothing was dispatched.");
      expect(bodies).toHaveLength(2);
    });

    it("App 的钩子先说话：名字是它自己给的，它拦下来的那句才是模型读到的，不列 SDK 的编号", async () => {
      const { toolResults, bodies } = await dispatch({ character: "reviewr", appRefuses: "No role of that name here; pick one from the roles listed for you" });
      expect(toolResults).toContain("No role of that name here; pick one from the roles listed for you");
      expect(toolResults).not.toContain("CHARACTER_NOT_FOUND");
      expect(toolResults).not.toContain("use one of");
      expect(bodies).toHaveLength(2);
    });

    it("App 自己起的名字，钩子换成真的编号以后照样派得出去", async () => {
      const { toolResults, bodies } = await dispatch({ character: "app:second-pair-of-eyes", appName: "app:second-pair-of-eyes" });
      expect(toolResults).not.toContain("CHARACTER_NOT_FOUND");
      expect(systemOf(bodies[1] ?? "")).toContain("You are Reviewer.");
    });

    it("**点了一个没登记的角色：派不出去，而且孩子没上线**", async () => {
      const { toolResults, bodies } = await dispatch({ character: "ghost" });
      expect(toolResults).toContain("CHARACTER_NOT_FOUND");
      expect(toolResults).not.toContain("completed");
      /*
       * 绑定预检挡在前面，**孩子那一轮根本没上线**：父亲派出那次加上
       * 收尾那次，一共两次。第三次意味着一个没绑上档案的孩子已经跑起
       * 来了，而它花的是真钱。
       */
      expect(bodies).toHaveLength(2);
    });
  });

  describe("登记表上认得出谁在干活", () => {
    it("**把手上带着那份角色**", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost(
        {
          network: { model: true },
          script: dispatchThenAnswer({
            instruction: "look around",
            idempotencyKey: "k1",
            tools: [],
            character: "reviewer",
          }),
        },
        probe,
      );
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const made = runtime.characters.create({
        id: "reviewer",
        name: "Reviewer",
        role: "reads and comments, never writes",
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      /*
       * 从**父亲收到的那份回报**里认这件事：登记表本身还没有公开入口，
       * 而回报里那个名字就是登记表上带着的那一份（`handle.character`）。
       */
      const { run } = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "have someone look at this" }],
        },
        agent: { idempotencyKey: `sub-handle-${Math.random()}`, mode: "build" },
      });
      const results: string[] = [];
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "tool-result") {
            results.push(JSON.stringify(event));
          }
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve();
          }
        });
      });
      await runtime.shutdown();
      const characterRef: ExactRef<"character"> = made.ref;
      expect(results.join("\n")).toContain(characterRef.id);
    });
  });
});

describe("subagent-compaction", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

  const PATHS = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts", "src/f.ts"] as const;

  const FILES: Record<string, string> = {
    "AGENTS.md": "TRUSTED-LEAK-MUST-NOT-REACH-CHILD",
    "src/a.ts": "export const a = 'FILE-A-UNIQUE';\n",
    "src/b.ts": "export const b = 'FILE-B-UNIQUE';\n",
    "src/c.ts": "export const c = 'FILE-C-UNIQUE';\n",
    "src/d.ts": "export const d = 'FILE-D-UNIQUE';\n",
    "src/e.ts": "export const e = 'FILE-E-UNIQUE';\n",
    "src/f.ts": "export const f = 'FILE-F-UNIQUE';\n",
    "src/alpha-1.ts": "export const a1 = 'ALPHA-UNIQUE';\n",
    "src/alpha-2.ts": "export const a2 = 'ALPHA-UNIQUE';\n",
    "src/alpha-3.ts": "export const a3 = 'ALPHA-UNIQUE';\n",
    "src/alpha-4.ts": "export const a4 = 'ALPHA-UNIQUE';\n",
    "src/alpha-5.ts": "export const a5 = 'ALPHA-UNIQUE';\n",
    "src/alpha-6.ts": "export const a6 = 'ALPHA-UNIQUE';\n",
    "src/bravo-1.ts": "export const b1 = 'BRAVO-UNIQUE';\n",
    "src/bravo-2.ts": "export const b2 = 'BRAVO-UNIQUE';\n",
    "src/bravo-3.ts": "export const b3 = 'BRAVO-UNIQUE';\n",
    "src/bravo-4.ts": "export const b4 = 'BRAVO-UNIQUE';\n",
    "src/bravo-5.ts": "export const b5 = 'BRAVO-UNIQUE';\n",
    "src/bravo-6.ts": "export const b6 = 'BRAVO-UNIQUE';\n",
  };

  const FILE_MARKS = [
    "FILE-A-UNIQUE",
    "FILE-B-UNIQUE",
    "FILE-C-UNIQUE",
    "FILE-D-UNIQUE",
    "FILE-E-UNIQUE",
    "FILE-F-UNIQUE",
  ] as const;

  const dispatch = (args: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
        args.idempotencyKey,
      )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const says = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
        text,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const readCall = (path: string) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"r-${path}","name":"read","input":${JSON.stringify(
        { path },
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const sixReads = (paths: readonly string[]) => paths.map((path) => readCall(path));

  type ScriptTurn = { readonly frames: readonly string[] };

  function userTaskTexts(body: string): readonly string[] {
    try {
      const parsed = JSON.parse(body) as { readonly messages?: unknown };
      if (!Array.isArray(parsed.messages)) {
        return [];
      }
      const texts: string[] = [];
      for (const message of parsed.messages) {
        if (typeof message !== "object" || message === null) {
          continue;
        }
        if ((message as { role?: unknown }).role !== "user") {
          continue;
        }
        const content = (message as { content?: unknown }).content;
        if (typeof content === "string") {
          texts.push(content);
          continue;
        }
        if (!Array.isArray(content)) {
          continue;
        }
        for (const block of content) {
          if (typeof block === "string") {
            texts.push(block);
            continue;
          }
          if (typeof block !== "object" || block === null) {
            continue;
          }
          if ((block as { type?: unknown }).type !== "text") {
            continue;
          }
          const text = (block as { text?: unknown }).text;
          if (typeof text === "string") {
            texts.push(text);
          }
        }
      }
      return texts;
    } catch {
      return [];
    }
  }

  function routedHost(input: {
    readonly scripts: Readonly<Record<string, readonly ScriptTurn[]>>;
    readonly files?: Record<string, string>;
    readonly probe?: MemoryHostPrepareProbe;
  }): ReturnType<typeof createMemoryHost> {
    const inner = createMemoryHost(
      {
        network: { model: true },
        script: { turns: [{ frames: ['data: {"type":"message_stop"}\n'] }] },
        files: input.files ?? FILES,
      },
      input.probe,
    );
    const queues = new Map(
      Object.entries(input.scripts).map(([owner, turns]) => [owner, [...turns]]),
    );
    const handleOwner = new Map<string, string>();
    const owners = Object.keys(input.scripts).sort((left, right) => right.length - left.length);

    const ownerOf = (body: string): string => {
      const tasks = userTaskTexts(body);
      const ranked = [...owners].sort((left, right) => right.length - left.length);
      for (const owner of ranked) {
        if (tasks.some((text) => text.includes(owner))) {
          return owner;
        }
      }
      throw new Error(
        `unroutable model request; user tasks=${JSON.stringify(tasks)} body=${body.slice(0, 240)}`,
      );
    };

    return {
      ...inner,
      prepareModelNetwork: async (request: Parameters<typeof inner.prepareModelNetwork>[0]) => {
        const body = new TextDecoder().decode(request.body);
        const owner = ownerOf(body);
        const prepared = await inner.prepareModelNetwork(request);
        handleOwner.set(prepared.id, owner);
        return prepared;
      },
      executeModelNetwork: async (request: Parameters<typeof inner.executeModelNetwork>[0]) => {
        const owner = handleOwner.get(request.handle.id);
        if (owner === undefined) {
          throw new Error(`unroutable model handle ${request.handle.id}`);
        }
        const queue = queues.get(owner);
        const turn = queue?.shift();
        const frames = turn?.frames ?? [
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":""}}\n',
          'data: {"type":"message_stop"}\n',
        ];
        for (const frame of frames) {
          request.onFrame(frame);
        }
        return "completed";
      },
    };
  }

  async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
    const started = Date.now();
    while (!check()) {
      if (Date.now() - started > ms) {
        throw new Error(`timed out waiting for ${label}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function terminalOf(run: Run): Promise<{
    readonly events: ModelEvent[];
    readonly toolResults: string[];
  }> {
    const events: ModelEvent[] = [];
    const toolResults: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        events.push(event);
        if (event.type === "tool-result") {
          toolResults.push(event.text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return { events, toolResults };
  }

  async function childReplay(
    runtime: Runtime,
    handle: Pick<SubagentHandle, "session" | "run">,
  ): Promise<readonly ModelEvent[]> {
    const child = await runtime.sessions.open(handle.session);
    return child === undefined ? [] : child.replay(handle.run);
  }

  async function boot(input: {
    readonly turns: readonly ScriptTurn[];
    readonly probe?: MemoryHostPrepareProbe;
    readonly host?: ReturnType<typeof createMemoryHost>;
  }): Promise<{
    readonly runtime: Runtime;
    readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
    readonly cred: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
  }> {
    const host =
      input.host ??
      createMemoryHost(
        {
          network: { model: true },
          script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
          files: FILES,
        },
        input.probe,
      );
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref, cred: cred.ref };
  }

  async function startParent(input: {
    readonly runtime: Runtime;
    readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
    readonly cred: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
    readonly task: string;
    readonly key: string;
    readonly context?: {
      compactAboveTokens?: number;
      windowTokens?: number;
      projectTrusted?: boolean;
      microCompaction?: { keepRecentTurns?: number; minBytes?: number; stepTurns?: number };
    };
    readonly compactor?: ContextCompactor;
    readonly onStarted?: NonNullable<
      Parameters<Runtime["startAgentRun"]>[0]["subagents"]
    >["onStarted"];
  }): Promise<Awaited<ReturnType<Runtime["startAgentRun"]>>> {
    return input.runtime.startAgentRun({
      ...(await bound(input.runtime)),
      rootRef: input.rootRef,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: input.cred,
        messages: [{ role: "user", text: input.task }],
      },
      agent: { idempotencyKey: input.key, mode: "build" },
      ...(input.context === undefined ? {} : { context: input.context }),
      ...(input.compactor === undefined ? {} : { compactor: input.compactor }),
      ...(input.onStarted === undefined ? {} : { subagents: { onStarted: input.onStarted } }),
    });
  }

  describe("子任务沿用冻结的压缩实现", () => {
    it("子循环跨过父冻结阈值后真正调用摘要器，并继续读完六个文件", async () => {
      const probe: MemoryHostPrepareProbe = {};
      let asked = 0;
      const olderBlobs: string[] = [];
      const childEvents: ModelEvent[] = [];
      const { runtime, rootRef, cred } = await boot({
        turns: [
          dispatch({
            instruction: "CHILD-READ-SIX",
            tools: ["read"],
            idempotencyKey: "kid",
          }),
          ...sixReads(PATHS),
          says("child-finished-six"),
          says("parent-done"),
        ],
        probe,
      });
      expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
      const started = await startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-dispatch-task",
        key: "parent-compact-six",
        context: { compactAboveTokens: 1 },
        compactor: async ({ older }) => {
          asked += 1;
          olderBlobs.push(older.map((one) => one.text).join("\n"));
          return "CHILD-SUMMARY";
        },
        onStarted: ({ run }) => {
          run.subscribe((event) => {
            childEvents.push(event);
          });
        },
      });
      const parent = await terminalOf(started.run);
      expect(parent.events.at(-1)?.type).toBe("completed");
      expect(asked).toBeGreaterThan(0);
      expect(olderBlobs.some((blob) => FILE_MARKS.some((mark) => blob.includes(mark)))).toBe(true);
      expect(olderBlobs.some((blob) => blob.includes("parent-dispatch-task"))).toBe(false);
      expect(childEvents.some((one) => one.type === "compaction-started")).toBe(true);
      expect(childEvents.some((one) => one.type === "compacted")).toBe(true);
      expect(childEvents.at(-1)?.type).toBe("completed");
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const replayed = await childReplay(runtime, listed[0]!);
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      for (const mark of FILE_MARKS) {
        expect(childTools.some((text) => text.includes(mark)), mark).toBe(true);
      }
      const bodies = probe.bodies ?? [];
      expect(bodies.some((body) => userTaskTexts(body).some((text) => text.includes("CHILD-READ-SIX")))).toBe(
        true,
      );
      expect(
        bodies.some(
          (body) =>
            userTaskTexts(body).some((text) => text.includes("parent-dispatch-task")) &&
            body.includes("dispatch-subagent"),
        ),
      ).toBe(true);
      expect(bodies.some((body) => body.includes("CHILD-SUMMARY"))).toBe(true);
      await runtime.shutdown();
    }, 20_000);

    it("父这一轮的微压缩设置跟到子任务，启动后改调用方对象不生效", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, rootRef, cred } = await boot({
        turns: [
          dispatch({ instruction: "CHILD-READ-SIX", tools: ["read"], idempotencyKey: "kid-micro" }),
          ...sixReads(PATHS), says("child-finished-six"), says("parent-done"),
        ],
        probe,
      });
      const microCompaction = { keepRecentTurns: 1, minBytes: 1, stepTurns: 1 };
      const started = await startParent({ runtime, rootRef, cred, task: "parent-dispatch-task", key: "parent-micro", context: { microCompaction } });
      microCompaction.minBytes = 1_000_000;
      const parent = await terminalOf(started.run);
      expect(parent.events.at(-1)?.type).toBe("completed");
      const child = (probe.bodies ?? []).filter((body) => userTaskTexts(body).some((text) => text.includes("CHILD-READ-SIX")));
      // Six reads would not reach the default batch of four older turns, so only the parent's own setting clears these five.
      expect((child.at(-1) ?? "").split("observation compacted: read").length - 1).toBe(5);
      await runtime.shutdown();
    }, 20_000);

    it("父启动后改调用方对象，不能改已冻结的子阈值、窗口或信任", async () => {
      const probe: MemoryHostPrepareProbe = {};
      let asked = 0;
      const { runtime, rootRef, cred } = await boot({
        turns: [
          dispatch({
            instruction: "CHILD-READ-SIX",
            tools: ["read"],
            idempotencyKey: "kid-frozen",
          }),
          ...sixReads(PATHS),
          says("child-finished-six"),
          says("parent-done"),
        ],
        probe,
      });
      const context: {
        compactAboveTokens: number;
        windowTokens?: number;
        projectTrusted?: boolean;
      } = { compactAboveTokens: 1 };
      const started = await startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-dispatch-task",
        key: "parent-frozen-context",
        context,
        compactor: async () => {
          asked += 1;
          return "FROZEN-CHILD-SUMMARY";
        },
      });
      context.compactAboveTokens = 10_000_000;
      context.windowTokens = 80;
      context.projectTrusted = true;
      const parent = await terminalOf(started.run);
      expect(parent.events.at(-1)?.type).toBe("completed");
      expect(asked).toBeGreaterThan(0);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const replayed = await childReplay(runtime, listed[0]!);
      expect(replayed.some((one) => one.type === "compacted")).toBe(true);
      expect(replayed.at(-1)?.type).toBe("completed");
      const bodies = probe.bodies ?? [];
      const childBodies = bodies.filter((body) =>
        userTaskTexts(body).some((text) => text.includes("CHILD-READ-SIX")),
      );
      expect(childBodies.length).toBeGreaterThan(0);
      expect(childBodies.some((body) => body.includes("TRUSTED-LEAK-MUST-NOT-REACH-CHILD"))).toBe(
        false,
      );
      expect(childBodies.some((body) => body.includes("FROZEN-CHILD-SUMMARY"))).toBe(true);
      await runtime.shutdown();
    }, 20_000);

    it("两个并发父 Run 的不同摘要器不会互串", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const alphaOlder: string[] = [];
      const bravoOlder: string[] = [];
      let alphaCalls = 0;
      let bravoCalls = 0;
      const host = routedHost({
        probe,
        files: FILES,
        scripts: {
          "parent-alpha-go": [
            dispatch({
              instruction: "alpha-child-read",
              tools: ["read"],
              idempotencyKey: "alpha-kid",
            }),
            says("alpha-parent-done"),
          ],
          "alpha-child-read": [
            ...sixReads([
              "src/alpha-1.ts",
              "src/alpha-2.ts",
              "src/alpha-3.ts",
              "src/alpha-4.ts",
              "src/alpha-5.ts",
              "src/alpha-6.ts",
            ]),
            says("alpha-child-done"),
          ],
          "parent-bravo-go": [
            dispatch({
              instruction: "bravo-child-read",
              tools: ["read"],
              idempotencyKey: "bravo-kid",
            }),
            says("bravo-parent-done"),
          ],
          "bravo-child-read": [
            ...sixReads([
              "src/bravo-1.ts",
              "src/bravo-2.ts",
              "src/bravo-3.ts",
              "src/bravo-4.ts",
              "src/bravo-5.ts",
              "src/bravo-6.ts",
            ]),
            says("bravo-child-done"),
          ],
        },
      });
      const { runtime, rootRef, cred } = await boot({ turns: [], host });
      const [alpha, bravo] = await Promise.all([
        startParent({
          runtime,
          rootRef,
          cred,
          task: "parent-alpha-go",
          key: "parent-alpha",
          context: { compactAboveTokens: 1 },
          compactor: async ({ older }) => {
            alphaCalls += 1;
            alphaOlder.push(older.map((one) => one.text).join("\n"));
            return "SUMMARY-ALPHA";
          },
        }),
        startParent({
          runtime,
          rootRef,
          cred,
          task: "parent-bravo-go",
          key: "parent-bravo",
          context: { compactAboveTokens: 1 },
          compactor: async ({ older }) => {
            bravoCalls += 1;
            bravoOlder.push(older.map((one) => one.text).join("\n"));
            return "SUMMARY-BRAVO";
          },
        }),
      ]);
      const [alphaSeen, bravoSeen] = await Promise.all([terminalOf(alpha.run), terminalOf(bravo.run)]);
      expect(alphaSeen.events.at(-1)?.type).toBe("completed");
      expect(bravoSeen.events.at(-1)?.type).toBe("completed");
      expect(alphaCalls).toBeGreaterThan(0);
      expect(bravoCalls).toBeGreaterThan(0);
      expect(alphaOlder.some((blob) => blob.includes("ALPHA-UNIQUE"))).toBe(true);
      expect(bravoOlder.some((blob) => blob.includes("BRAVO-UNIQUE"))).toBe(true);
      expect(alphaOlder.some((blob) => blob.includes("BRAVO-UNIQUE"))).toBe(false);
      expect(bravoOlder.some((blob) => blob.includes("ALPHA-UNIQUE"))).toBe(false);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(2);
      const bodies = probe.bodies ?? [];
      expect(bodies.some((body) => body.includes("SUMMARY-ALPHA"))).toBe(true);
      expect(bodies.some((body) => body.includes("SUMMARY-BRAVO"))).toBe(true);
      await runtime.shutdown();
    }, 20_000);

    it("父取消中止孩子正在进行的摘要，迟到结果不提交也不续跑", async () => {
      const probe: MemoryHostPrepareProbe = {};
      let release: (text: string) => void = () => undefined;
      const hung = new Promise<string>((resolve) => {
        release = resolve;
      });
      let childSignal: AbortSignal | undefined;
      let childRef: Pick<SubagentHandle, "session" | "run"> | undefined;
      const childEvents: ModelEvent[] = [];
      const { runtime, rootRef, cred } = await boot({
        turns: [
          dispatch({
            instruction: "CHILD-READ-SIX",
            tools: ["read"],
            idempotencyKey: "kid-cancel",
          }),
          ...sixReads(PATHS),
          says("child-should-not-continue"),
          says("parent-should-not-continue"),
        ],
        probe,
      });
      const started = await startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-dispatch-task",
        key: "parent-cancel-compact",
        context: { compactAboveTokens: 1 },
        compactor: async ({ signal }) => {
          childSignal = signal;
          return hung;
        },
        onStarted: ({ run, childSession }) => {
          childRef = { session: childSession.ref, run: run.ref };
          run.subscribe((event) => {
            childEvents.push(event);
          });
        },
      });
      const parentEnded = terminalOf(started.run);
      await waitUntil("child compactor entered", () => childSignal !== undefined);
      const preparedWhenHung = probe.prepareCount ?? 0;
      const startedAt = Date.now();
      await started.run.cancel();
      expect(Date.now() - startedAt).toBeLessThan(1_000);
      expect((await parentEnded).events.at(-1)?.type).toBe("cancelled");
      expect(childSignal?.aborted).toBe(true);
      await waitUntil("child cancelled", () => childEvents.some((one) => one.type === "cancelled"));
      expect(childEvents.some((one) => one.type === "compaction-cancelled")).toBe(true);
      expect(childEvents.some((one) => one.type === "compacted")).toBe(false);
      expect(childEvents.some((one) => one.type === "completed")).toBe(false);
      release("LATE-SUMMARY-MUST-NOT-COMMIT");
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(childEvents.some((one) => one.type === "compacted")).toBe(false);
      expect(probe.prepareCount ?? 0).toBe(preparedWhenHung);
      expect(probe.bodyText ?? "").not.toContain("LATE-SUMMARY-MUST-NOT-COMMIT");
      expect(probe.bodyText ?? "").not.toContain("child-should-not-continue");
      expect(childRef).toBeDefined();
      const replayed = await childReplay(runtime, childRef!);
      expect(replayed.some((one) => one.type === "compacted")).toBe(false);
      expect(replayed.at(-1)?.type).toBe("cancelled");
      await runtime.shutdown();
    }, 20_000);

    it("没有摘要实现时仍明确不可用，不自动回落模型摘要器", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, rootRef, cred } = await boot({
        turns: [
          dispatch({
            instruction: "CHILD-READ-SIX",
            tools: ["read"],
            idempotencyKey: "kid-none",
          }),
          ...sixReads(PATHS),
          says("child-finished-without-summary"),
          says("parent-done"),
        ],
        probe,
      });
      expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
      const started = await startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-dispatch-task",
        key: "parent-missing-compactor",
        context: { compactAboveTokens: 1 },
      });
      const parent = await terminalOf(started.run);
      expect(parent.events.at(-1)?.type).toBe("completed");
      expect(parent.events.some((one) => one.type === "compacted")).toBe(false);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const replayed = await childReplay(runtime, listed[0]!);
      expect(replayed.some((one) => one.type === "compacted")).toBe(false);
      expect(replayed.some((one) => one.type === "compaction-started")).toBe(false);
      expect(replayed.at(-1)?.type).toBe("completed");
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      for (const mark of FILE_MARKS) {
        expect(childTools.some((text) => text.includes(mark)), mark).toBe(true);
      }
      expect((probe.bodies ?? []).some((body) => body.includes("CHILD-SUMMARY"))).toBe(false);
      await runtime.shutdown();
    }, 20_000);
  });
});

describe("subagent-after-write", () => {
  const APP = { appId: "prologue.child-check", appVersion: "0.1.0" };

  const say = (text: string) => ({ frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] });
  const toolCall = (id: string, name: string, args: Readonly<Record<string, unknown>>) => ({
    frames: [
      `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(
        JSON.stringify(args),
      )}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  });

  const ALLOW_ALL: readonly PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }];
  const NODE = "node";
  const NODE_CHECK = { command: { executable: NODE, argv: ["--check", "src/new.ts"] } };

  /** 父亲派一个孩子去写一个文件；孩子写完之后，写后检查要真的被问一次（K-1／BL-302）。 */
  describe("子 Run 也跑写后检查", () => {
    it("**子任务的写触发父任务传入的写后检查，使用子任务身份**", { timeout: 30_000 }, async () => {
      const asked: unknown[] = [];
      const inputs: WriteCheckContext[] = [];
    const tools = Object.entries(CODING_TOOLS).map(([label, registration]) => ({ registration, run: async () => label + " ran" }));
      const processes: string[] = [];
      const host = createMemoryHost({
        capabilities: { "workspace.write": "present", "workspace.command": "present" },
        files: { "a.ts": "export const a = 1;\n" },
        script: { turns: [
          toolCall("p1", "dispatch-subagent", { instruction: "write src/new.ts", idempotencyKey: "c1", tools: ["write"] }),
          toolCall("c1", "write", { path: "src/new.ts", text: "export const n: number = 'oops';\n" }),
          say("wrote it"),
          say("done"),
        ] },
        commands: { [NODE]: { exitCode: 1, stderr: "src/new.ts:1:14 error TS2322" } },
      });
      const realRun = host.runCommand.bind(host);
      host.runCommand = async (request) => {
        processes.push(request.commandId ?? "");
        return realRun(request);
      };
      const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
        posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const session = await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools });
      const board = await boardOf(runtime.boards, { keepFinished: 5,
        nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
          credentialRef: cred.ref, messages: [{ role: "user", text: "add a file" }] },
        resolveCheck: async context => {
          asked.push(context.path);
          inputs.push(context);
          return NODE_CHECK.command;
        },
        agent: { idempotencyKey: `child-check-${Math.random()}`, mode: "build" },
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event: ModelEvent) => {
          if (isTerminalEventType(event.type)) resolve();
        });
      });
      // 父亲自己没有写过文件；这一次检查只能来自孩子的写。
      expect(asked).toHaveLength(1);
      expect(processes).toHaveLength(1);
      // The executor is handed the child's own Session and Run, so an App records the checker on the child's attempt.
      const child = runtime.subagents.list()[0]!;
      expect(inputs[0]).toMatchObject({ path: "src/new.ts", rootRef: grant.ref, session: child.session, run: child.run });
      await runtime.shutdown();
    });
  });
});
