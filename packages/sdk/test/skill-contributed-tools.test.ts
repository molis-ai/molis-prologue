import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PolicyRule,
  type Recipe,
  type Runtime,
  type ScenarioPack,
  type Session,
  type SkillManifest,
  type ToolRegistration,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
  type MemoryHostScript,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** Flyleaf git-delivery 清单点名的四件。Skill 要求不能少。 */
const GIT_TOOLS = ["git.status", "git.diff", "git.prepare", "git.execute"] as const;

/** Advertised OpenAI-compatible names. Independent of production encoding. */
const WIRE = {
  "git.status": "git_status",
  "git.diff": "git_diff",
  "git.prepare": "git_prepare",
  "git.execute": "git_execute",
} as const;

const GIT_BODY =
  "INLINE-GIT-DELIVERY inspect with git.status and git.diff, then git.prepare and git.execute";
const GIT_EXECUTOR = "git.delivery";
const ASK_GIT_EXECUTE: readonly PolicyRule[] = [
  { source: "user", effect: "ask", match: { what: "tool", name: "git.execute" } },
  { source: "user", effect: "allow", match: { what: "tool" } },
];
const DENY_GIT_EXECUTE: readonly PolicyRule[] = [
  { source: "user", effect: "deny", match: { what: "tool", name: "git.execute" } },
  { source: "user", effect: "allow", match: { what: "tool" } },
];
const ALLOW_TOOLS: readonly PolicyRule[] = [
  { source: "user", effect: "allow", match: { what: "tool" } },
];

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;
type ScriptTurn = NonNullable<MemoryHostScript["turns"]>[number];

const openaiTool = (id: string, name: string, args: Readonly<Record<string, unknown>> = {}): ScriptTurn => ({
  frames: [
    `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const openaiSays = (text: string): ScriptTurn => ({
  frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});

const invokeGitDelivery = openaiTool("sk1", "invoke-skill", {
  skill: "git-delivery@1",
  mode: "inline",
});

function gitTool(
  name: (typeof GIT_TOOLS)[number],
  effectKind: ToolRegistration["effectKind"],
): ScenarioPack["tools"][number] {
  return {
    registration: {
      name,
      version: "1",
      description: `${name} contributed by the session pack`,
      parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
      effectKind,
      timeoutMs: 1_000,
      idempotency: effectKind === "safe-read" ? "pure" : "none",
    },
    executor: GIT_EXECUTOR,
  };
}

function gitDeliveryPack(): ScenarioPack {
  return {
    id: "probe.git-delivery",
    version: "1.0.0",
    source: { kind: "app-embedded" },
    permissions: { tools: [...GIT_TOOLS], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [], executors: [GIT_EXECUTOR] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: {},
    tools: [
      gitTool("git.status", "safe-read"),
      gitTool("git.diff", "safe-read"),
      gitTool("git.prepare", "mutate-local"),
      gitTool("git.execute", "mutate-local"),
    ],
  };
}

function oneToolPack(tool: string, executor: string): ScenarioPack {
  return {
    id: `probe.${tool}`,
    version: "1.0.0",
    source: { kind: "app-embedded" },
    permissions: { tools: [tool], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [], executors: [executor] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: {},
    tools: [
      {
        registration: {
          name: tool,
          version: "1",
          description: "other-session probe",
          parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
          effectKind: "mutate-local",
          timeoutMs: 1_000,
          idempotency: "none",
        },
        executor,
      },
    ],
  };
}

const GIT_DELIVERY_SKILL: SkillManifest = {
  id: "git-delivery",
  version: 1,
  label: "deliver git",
  shape: "bounded",
  tools: [...GIT_TOOLS],
  body: GIT_BODY,
};

const GIT_RECIPE: Recipe = {
  steps: [{ id: "execute", tool: "git.execute", args: {} }],
};

const GIT_RECIPE_SKILL: SkillManifest = {
  id: "git-delivery",
  version: 1,
  label: "deliver git by recipe",
  shape: "bounded",
  tools: [...GIT_TOOLS],
  recipe: GIT_RECIPE,
};

function gitExecutors(ran: string[]) {
  return {
    [GIT_EXECUTOR]: async (input: { readonly registration: ToolRegistration }): Promise<string> => {
      ran.push(input.registration.name);
      return `ran ${input.registration.name}`;
    },
  };
}

function scriptedHost(
  turns: readonly ScriptTurn[],
  probe?: MemoryHostPrepareProbe,
): ReturnType<typeof createMemoryHost> {
  return createMemoryHost({ script: { turns: [...turns] } }, probe ?? {});
}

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
  rules: readonly PolicyRule[] = ALLOW_TOOLS,
): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [...rules],
  });
}

function registerGitDelivery(runtime: Runtime, manifest: SkillManifest = GIT_DELIVERY_SKILL): void {
  runtime.skills.register(manifest);
}

async function bindGitSession(runtime: Runtime, ran: string[]): Promise<Session> {
  return runtime.sessions.create({
    pack: gitDeliveryPack(),
    executors: gitExecutors(ran),
  });
}

async function startRun(
  runtime: Runtime,
  session: Session,
  extra: {
    readonly key?: string;
    readonly toolNames?: readonly string[];
    readonly characterRef?: Parameters<Runtime["startAgentRun"]>[0]["agent"]["characterRef"];
  } = {},
): Promise<Awaited<ReturnType<Runtime["startAgentRun"]>>> {
  const cred = await runtime.credentials.write({
    label: `k-${Math.random()}`,
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return runtime.startAgentRun({
    session,
    rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "deliver git" }],
    },
    agent: {
      idempotencyKey: extra.key ?? `git-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(extra.toolNames === undefined ? {} : { toolNames: extra.toolNames }),
      ...(extra.characterRef === undefined ? {} : { characterRef: extra.characterRef }),
    },
  });
}

function waitTerminal(
  run: { subscribe: (listener: (event: ModelEvent) => void) => void },
): Promise<readonly ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("run did not finish")), 8_000);
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        clearTimeout(timer);
        resolve(seen);
      }
    });
  });
}

function waitAwaiting(
  run: { subscribe: (listener: (event: ModelEvent) => void) => void },
  seen: ModelEvent[],
): Promise<Awaiting> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => reject(new Error("did not reach awaiting-approval")), 8_000);
    run.subscribe((event) => {
      seen.push(event);
      if (settled) {
        return;
      }
      if (event.type === "awaiting-approval") {
        settled = true;
        clearTimeout(timer);
        resolve(event);
        return;
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`reached ${event.type} without a pending`));
      }
    });
  });
}

async function waitFor(check: () => boolean, label: string): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > 5_000) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const resultText = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result")
    .map((one) => one.text)
    .join("\n");

function advertisedToolNames(payload: Record<string, unknown>): string[] {
  const tools = payload.tools;
  if (!Array.isArray(tools)) {
    return [];
  }
  return tools.map((tool) => {
    const record = tool as Record<string, unknown>;
    const fn = record.function as Record<string, unknown> | undefined;
    return String(fn?.name ?? record.name ?? "");
  });
}

describe("Skill 调用使用当前 Run 的有效工具目录", () => {
  it("inline 本 Session 包的 git.status/diff/prepare/execute 可授予，正文回填，批准后贡献工具执行一次", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost(
        [invokeGitDelivery, openaiTool("ex1", WIRE["git.execute"]), openaiSays("收工")],
        probe,
      ),
      ASK_GIT_EXECUTE,
    );
    try {
      registerGitDelivery(runtime);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const seen: ModelEvent[] = [];
      const pending = await waitAwaiting(run, seen);
      expect(resultText(seen)).toContain(GIT_BODY);
      expect(resultText(seen)).not.toContain("SKILL_PERMISSION_ESCALATION");
      expect(ran).toEqual([]);
      const first = JSON.parse((probe.bodies?.[0] ?? probe.bodyText) as string) as Record<
        string,
        unknown
      >;
      expect(advertisedToolNames(first)).toEqual(
        expect.arrayContaining(GIT_TOOLS.map((name) => WIRE[name])),
      );
      await runtime.effects.pendings.answer(
        pending.pendingRef,
        { kind: "effect-approval", answer: "allow" },
        await runtime.readClock(),
      );
      await waitFor(
        () => seen.some((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled"),
        "run after allow",
      );
      expect(ran).toEqual(["git.execute"]);
      expect(resultText(seen)).toContain("ran git.execute");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("模型随后发起的贡献工具未批准时执行次数为零，拒绝后仍为零", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([invokeGitDelivery, openaiTool("ex1", WIRE["git.execute"]), openaiSays("收工")]),
      ASK_GIT_EXECUTE,
    );
    try {
      registerGitDelivery(runtime);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const seen: ModelEvent[] = [];
      const pending = await waitAwaiting(run, seen);
      expect(ran).toEqual([]);
      await runtime.effects.pendings.answer(
        pending.pendingRef,
        { kind: "effect-approval", answer: "deny" },
        await runtime.readClock(),
      );
      await waitFor(
        () => seen.some((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled"),
        "run after deny",
      );
      expect(ran).toEqual([]);
      expect(resultText(seen)).toContain("EFFECT_NOT_AUTHORIZED");
      expect(resultText(seen)).not.toContain("ran git.execute");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("有限 recipe 的 git.execute 走原调用器，允许时执行一次并带回执", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "git-delivery@1", mode: "inline" }),
        openaiSays("收工"),
      ]),
    );
    try {
      registerGitDelivery(runtime, GIT_RECIPE_SKILL);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const text = resultText(await waitTerminal(run));
      expect(ran).toEqual(["git.execute"]);
      expect(text).toContain("execute:");
      expect(text).toContain("ran git.execute");
      expect(text).not.toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).not.toContain("EFFECT_NOT_AUTHORIZED");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("有限 recipe 拒绝 git.execute 时零执行；fork 有限配方仍是 RECIPE_NO_EXPANSION", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "git-delivery@1", mode: "inline" }),
        openaiTool("sk2", "invoke-skill", { skill: "git-delivery@1", mode: "fork" }),
        openaiSays("forked"),
      ]),
      DENY_GIT_EXECUTE,
    );
    try {
      registerGitDelivery(runtime, GIT_RECIPE_SKILL);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const text = resultText(await waitTerminal(run));
      expect(ran).toEqual([]);
      expect(text).toContain("Nothing was executed");
      expect(text).toContain("rule-deny");
      expect(text).not.toContain("ran git.execute");
      expect(text).toContain("RECIPE_NO_EXPANSION");
      expect(text).toContain("cannot dispatch");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("Run 名单排除 git.* 时 Skill 拒授，贡献执行次数为零", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(scriptedHost([invokeGitDelivery, openaiSays("好")]));
    try {
      registerGitDelivery(runtime);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session, { toolNames: ["invoke-skill"] });
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).toContain("git.status");
      expect(text).not.toContain(GIT_BODY);
      expect(ran).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("角色不允许 git.* 时 Skill 拒授，零执行", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(scriptedHost([invokeGitDelivery, openaiSays("好")]));
    try {
      registerGitDelivery(runtime);
      const made = runtime.characters.create({
        id: "narrow",
        version: 1,
        name: "Narrow",
        role: "cannot use git tools",
        tools: ["invoke-skill"],
      });
      runtime.characters.publish(made.ref);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session, { characterRef: made.ref });
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).not.toContain(GIT_BODY);
      expect(ran).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("接管到更窄角色后，Skill 不能按旧角色授予 git 工具，零执行", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("h1", "hand-off", { character: "narrow@1", why: "read only" }),
        invokeGitDelivery,
        openaiSays("好"),
      ]),
    );
    try {
      registerGitDelivery(runtime);
      const made = runtime.characters.create({
        id: "narrow",
        version: 1,
        name: "Narrow",
        role: "cannot use git tools",
        tools: ["invoke-skill"],
      });
      runtime.characters.publish(made.ref);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).not.toContain(GIT_BODY);
      expect(ran).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("另一 Session 的包工具不被本 Run 的 Skill 授予，零执行", async () => {
    const ran: string[] = [];
    const otherRan: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "widen@1", mode: "inline" }),
        openaiSays("好"),
      ]),
    );
    try {
      runtime.skills.register({
        id: "widen",
        version: 1,
        label: "widen",
        shape: "bounded",
        tools: ["acme.widen-tool"],
        body: "use acme.widen-tool",
      });
      const other = await runtime.sessions.create({
        pack: oneToolPack("acme.widen-tool", "acme.widen"),
        executors: {
          "acme.widen": async () => {
            otherRan.push("acme.widen-tool");
            return "should-not-run";
          },
        },
      });
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).toContain("acme.widen-tool");
      expect(ran).toEqual([]);
      expect(otherRan).toEqual([]);
      expect(other.ref.id).not.toBe(session.ref.id);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("缺失或不可用的工具不被授予，零执行", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "missing@1", mode: "inline" }),
        openaiTool("sk2", "invoke-skill", { skill: "ghost@1", mode: "inline" }),
        openaiSays("好"),
      ]),
    );
    try {
      runtime.skills.register({
        id: "missing",
        version: 1,
        label: "missing",
        shape: "bounded",
        tools: ["git.phantom"],
        body: "no such tool",
      });
      runtime.skills.register({
        id: "ghost",
        version: 1,
        label: "ghost",
        shape: "bounded",
        tools: ["ghost.tool"],
        body: "disabled tool",
      });
      runtime.tools.register({
        name: "ghost.tool",
        version: "1",
        description: "disabled after register",
        parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
        effectKind: "safe-read",
        timeoutMs: 1_000,
        idempotency: "pure",
      });
      runtime.tools.setDisabled("ghost.tool", true);
      const session = await bindGitSession(runtime, ran);
      const { run } = await startRun(runtime, session);
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).toContain("git.phantom");
      expect(text).toContain("ghost.tool");
      expect(ran).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("等待交错中另一 Session 绑定不扩大已开始 Run 的 Skill 权限，原 git 工具仍可授予并执行", async () => {
    const ran: string[] = [];
    const otherRan: string[] = [];
    const gated = holdFirstModel(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "widen@1", mode: "inline" }),
        invokeGitDelivery,
        openaiTool("st1", WIRE["git.status"]),
        openaiSays("收工"),
      ]),
    );
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({
        id: "widen",
        version: 1,
        label: "widen",
        shape: "bounded",
        tools: ["acme.widen-tool"],
        body: "use acme.widen-tool",
      });
      registerGitDelivery(runtime);
      const session = await bindGitSession(runtime, ran);
      const started = await startRun(runtime, session, { key: "hold-git-1" });
      await gated.arrived;
      await runtime.sessions.create({
        pack: oneToolPack("acme.widen-tool", "acme.widen"),
        executors: {
          "acme.widen": async () => {
            otherRan.push("acme.widen-tool");
            return "leaked";
          },
        },
      });
      gated.release();
      const text = resultText(await waitTerminal(started.run));
      expect(text).toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).toContain("acme.widen-tool");
      expect(text).toContain(GIT_BODY);
      expect(text).toContain("ran git.status");
      expect(ran).toEqual(["git.status"]);
      expect(otherRan).toEqual([]);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("App 登记进同一本目录的工具可授予，正文回填", async () => {
    const runtime = await agentRuntime(
      scriptedHost([
        openaiTool("sk1", "invoke-skill", { skill: "inspect@1", mode: "inline" }),
        openaiSays("收工"),
      ]),
    );
    try {
      runtime.tools.register({
        name: "app.inspect",
        version: "1",
        description: "app contributed",
        parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
        effectKind: "safe-read",
        timeoutMs: 1_000,
        idempotency: "pure",
      });
      runtime.skills.register({
        id: "inspect",
        version: 1,
        label: "inspect",
        shape: "bounded",
        tools: ["app.inspect"],
        body: "INLINE-APP-INSPECT use app.inspect",
      });
      const { run } = await startRun(runtime, await runtime.sessions.create());
      const text = resultText(await waitTerminal(run));
      expect(text).toContain("INLINE-APP-INSPECT");
      expect(text).not.toContain("SKILL_PERMISSION_ESCALATION");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
