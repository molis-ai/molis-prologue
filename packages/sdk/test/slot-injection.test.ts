import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PrologueError,
  type ProtocolAdapter,
  type SlotInput,
  type AgentLoop,
  type HookBus,
  type SessionControlSurface,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { assembleAgentContext } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/**
 * 一条**第三方**协议线。故意用一个内置名单里没有的协议名。
 *
 * 它把请求体写成自己的形状、把流按自己的格式解——如果 SDK 只是
 * 「记下你传了个名字」，这条线一个字节都发不出去。
 */
function gemmyAdapter(seen: { body?: string }): ProtocolAdapter {
  return {
    protocol: "gemmy-native",
    authScheme: "bearer",
    supports: ["temperature"],
    supportsPromptCache: false,
    extraHeaders: () => ({ "x-gemmy": "1" }),
    buildBody: (input) => {
      const body = JSON.stringify({ gemmy: true, model: input.model, turns: input.transcript?.length ?? 0 });
      seen.body = body;
      return new TextEncoder().encode(body);
    },
    createParser: (emit) => {
      let text = "";
      return {
        push: (chunk) => {
          text += chunk;
        },
        finish: () => {
          emit({ type: "text-delta", text: `gemmy:${text.trim()}` });
          emit({ type: "completed" });
        },
        fail: (error) => emit({ type: "failed", error }),
      };
    },
  };
}

async function runWith(slots: SlotInput, protocol: string) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { script: { frames: ["hello from the wire\n"] }, files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    slots,
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const run = await session.startRun({
    protocol,
    endpoint: "https://api.example.com/v1/x",
    model: "m",
    credentialRef: cred.ref,
    messages: [{ role: "user", text: "hi" }],
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { seen, probe, runtime, credentialRef: cred.ref };
}

/**
 * 槽要能接**真实现**，不是只记一个名字。
 *
 * 之前 `SlotDescriptor` 的 `implementation` 是个字符串，所以九个槽里
 * 七个从公开面根本换不掉——回执按槽报状态、`assertSlotReady` 拦得住
 * 调用，整套机制都在，唯独少了让实现进来的那一个字段。
 */
describe("协议线这一槽能接第三方实现", () => {
  it("自带 adapter 之后，一个内置名单里没有的协议真的发得出去", async () => {
    const seenBody: { body?: string } = {};
    const { seen, probe } = await runWith(
      { "model-protocol": { implementation: "gemmy", version: "1", impl: [gemmyAdapter(seenBody)] } },
      "gemmy-native",
    );
    expect(seen.at(-1)?.type).toBe("completed");
    // **请求体是它自己写的**——不是内置那两条线的形状。
    expect(seenBody.body).toContain('"gemmy":true');
    expect(probe.bodyText).toContain('"gemmy":true');
    // 认证头也是它说的。
    expect(probe.authScheme).toBe("bearer");
    // 流也是它自己解的。
    expect(
      seen.filter((one): one is Extract<ModelEvent, { type: "text-delta" }> => one.type === "text-delta")[0]?.text,
    ).toBe("gemmy:hello from the wire");
  });

  it("不装它，同一个协议名连 Run 都开不出来", async () => {
    let failure: PrologueError | undefined;
    try {
      await runWith({}, "gemmy-native");
    } catch (caught) {
      failure = caught as PrologueError;
    }
    /*
     * **在发起那一刻就拒**，不是先开出一个 Run 再报失败。
     *
     * 没有这条线就一个字节都发不出去，所以这个失败该在 `startRun`
     * 同步抛出来——「先建出一个注定失败的 Run」会让账上多一条从没
     * 打算做的事。
     */
    expect(failure?.code).toBe("MODEL_PROTOCOL_UNSUPPORTED");
    expect(failure?.message).toContain("gemmy-native");
  });

  it("自带的盖掉同名内置，而不是撞车失败", async () => {
    const seenBody: { body?: string } = {};
    const mine = { ...gemmyAdapter(seenBody), protocol: "anthropic-compatible" } as ProtocolAdapter;
    const { seen } = await runWith(
      { "model-protocol": { implementation: "mine", version: "1", impl: [mine] } },
      "anthropic-compatible",
    );
    // 覆盖发生在装配那一刻，看得见；不是靠一个不确定的遍历顺序。
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seenBody.body).toContain('"gemmy":true');
  });

  it("目录的就绪按**这次装了什么**算，不照一份硬编码名单", async () => {
    const seenBody: { body?: string } = {};
    const { runtime, credentialRef } = await runWith(
      { "model-protocol": { implementation: "gemmy", version: "1", impl: [gemmyAdapter(seenBody)] } },
      "gemmy-native",
    );
    const entry = runtime.models.register({
      name: "g",
      protocol: "gemmy-native",
      endpoint: "https://api.example.com/v1/x",
      model: "g",
      purposes: ["chat"],
      capabilities: { structuredOutput: false, promptCache: false, tools: true },
    });
    // 装上了就该报 ready——硬编码名单会说它 `unknown`。
    expect(runtime.models.readinessOf(entry.ref).readiness).toBe("ready");
    expect(credentialRef.kind).toBe("credential");

    // 反过来：没装的协议照旧报 `unknown`，不当成 ready。
    const alien = runtime.models.register({
      name: "n",
      protocol: "never-assembled",
      endpoint: "https://api.example.com/v1/x",
      model: "n",
      purposes: ["chat"],
      capabilities: { structuredOutput: false, promptCache: false, tools: true },
    });
    expect(runtime.models.readinessOf(alien.ref).readiness).toBe("unknown");
  });
});

describe("工具执行器这一槽升到 Runtime 级", () => {
  async function agentRun(slots: SlotInput, perRun?: ToolRunner) {
    const host = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
              "data: [DONE]\n",
            ],
          },
          { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `slot-${Math.random()}`, mode: "plan" },
      ...(perRun === undefined ? {} : { runTool: perRun }),
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return seen;
  }

  const says = (what: string): ToolRunner => async () => what;

  it("装在 Runtime 上就每一次都生效，不用每发起一次再传一遍", async () => {
    const seen = await agentRun({
      "tool-executor": { implementation: "mine", version: "1", impl: says("from the runtime slot") },
    });
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.text).toContain("from the runtime slot");
  });

  it("这一次给的盖掉 Runtime 装的——三级依次让位", async () => {
    const seen = await agentRun(
      { "tool-executor": { implementation: "mine", version: "1", impl: says("runtime level") } },
      says("just this run"),
    );
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(results[0]?.text).toContain("just this run");
    expect(results[0]?.text).not.toContain("runtime level");
  });

  it("都不给就用内置那套", async () => {
    const seen = await agentRun({});
    const results = seen.filter(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    // 内置执行器真的读了文件。
    expect(results[0]?.text).toContain("export const a = 1");
  });
});

/** 跑一次带工具的 Agent，返回事件。给下面两节共用。 */
async function agentRunWithSlots(slots: SlotInput, tool = "read") {
  const host = createMemoryHost({
    script: {
      turns: [
        {
          frames: [
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${tool}","arguments":"{\\"path\\":\\"a.ts\\",\\"text\\":\\"x\\"}"}}]}}]}\n`,
            "data: [DONE]\n",
          ],
        },
        { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
      ],
    },
    files: { "a.ts": "export const a = 1;\n" },
  });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    slots,
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "hi" }],
    },
    agent: { idempotencyKey: `sl-${Math.random()}`, mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return seen;
}

describe("钩子总线这一槽换得掉", () => {
  it("App 自带一条总线，钩子就往它那儿投", async () => {
    const fired: string[] = [];
    const mine: HookBus = {
      register: () => {},
      unregister: () => {},
      listeners: () => [],
      fire: async (context, floor) => {
        fired.push(context.event);
        // 换掉投法不改「只能加严」——原样把地板递回去。
        return {
          outcome: floor.outcome,
          rewritten: undefined,
          invalidatesApproval: false,
          ran: 1,
          notes: [],
        };
      },
    };
    // **用写工具**：安全只读在钩子那道门之前就返回了。
    const seen = await agentRunWithSlots(
      { "hook-transport": { implementation: "mine", version: "1", impl: mine } },
      "write",
    );
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(1);
    // **钩子真的从这条总线过了。**
    expect(fired.length).toBeGreaterThan(0);
  });
});

describe("上下文打包这一槽换得掉", () => {
  it("App 自带一份打包，这一轮就装它装的", async () => {
    let called = 0;
    const seen = await agentRunWithSlots({
      "context-pack": {
        implementation: "mine",
        version: "1",
        impl: async (input) => {
          called += 1;
          const built = await assembleAgentContext(input);
          return built;
        },
      },
    });
    expect(called).toBe(1);
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(1);
  });
});

describe("装配回执说的是「真的换了没有」", () => {
  it("不换就报内置，换了就报 app-supplied", async () => {
    const plain = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
    });
    for (const slot of ["model-protocol", "tool-executor", "context-pack", "hook-transport"] as const) {
      expect(plain.assembly.slots[slot].implementation).not.toBe("app-supplied");
    }

    const swapped = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      slots: {
        "tool-executor": { implementation: "app-supplied", version: "1", impl: async () => "x" },
        "context-pack": { implementation: "app-supplied", version: "1", impl: assembleAgentContext },
      },
    });
    // 换了的报 app-supplied，没换的照旧报内置——回执说的是**现在装了什么**。
    expect(swapped.assembly.slots["tool-executor"].implementation).toBe("app-supplied");
    expect(swapped.assembly.slots["context-pack"].implementation).toBe("app-supplied");
    expect(swapped.assembly.slots["hook-transport"].implementation).toBe("in-process-hooks");
  });
});

describe("会话编排面这一槽换得掉", () => {
  it("App 自带一份编排面，模型点的会话工具就走它", async () => {
    const listed: string[] = [];
    const mine: SessionControlSurface = {
      async listSessions() {
        listed.push("asked");
        return ["from-my-surface"];
      },
      async createSession() {
        return "made-by-me";
      },
      async forkSession() {
        return "forked-by-me";
      },
      async send() {
        return { id: "e1", state: "sent" };
      },
      async waitOn() {
        return { state: "sent" };
      },
      async archiveSession() {},
      async inject() {
        return { id: "i1", state: "pending" };
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"session-list","arguments":"{}"}}]}}]}\n',
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
          ],
        },
        files: { "a.ts": "export const a = 1;\n" },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: { collaboration: { implementation: "mine", version: "1", impl: mine } },
    });
    // 回执说的是「真的换了」。
    expect(runtime.assembly.slots.collaboration.implementation).toBe("mine");

    /*
     * **光看回执不够。** 回执只是一份声明；要证明它真的接在链上，得让
     * 模型点一次会话工具，看这一份有没有被调到。
     */
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    // **让模型真的点一次会话工具**，才证明这一份接在链上了。
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `co-${Math.random()}`, mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    // 换成内置那份的话，`listSessions` 一次都不会被调到。
    expect(listed).toEqual(["asked"]);
  });

  /*
   * 关掉这一槽，模型点名就得**收到一句不可用**。
   *
   * `slots.ts` 写着「只报状态不拦调用的话，`disabled` 就是一句谎话」。
   * 这一槽此前正是那样：调用点的 `?? 内置` 会顶上来，回执说 `disabled`
   * 而那七个工具照样在开会话、发信、注入。
   *
   * 关掉之后干脆不给执行器，于是走 `system-tools.ts` 早就写好的那一判。
   * **工具仍在闭集里**——细粒度的装配缝体现成「调用后失败」，
   * `available: false` 留给「模块整个没装」。
   *
   * 只能从这条路验：编排面只接在 `startAgentRun` 那一份执行器上，
   * `runtime.createSystemToolRunner`（一次 Run 之外那份）本来就不带它。
   */
  it("关掉编排面之后，模型点会话工具收到「没接」，不是悄悄换回内置那份", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"session-create","arguments":"{}"}}]}}]}\n',
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
          ],
        },
        files: { "a.ts": "export const a = 1;\n" },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      /*
       * 放行 `mutate-external`：操作别人的 Session 要经策略，默认是拒。
       * 这里要验的是**门过了之后仍然没人干活**——不放行的话这一笔会停
       * 在策略上，槽这一层根本没走到。
       */
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
      slots: { collaboration: { implementation: "mine", version: "1", disabled: true } },
    });
    // 关着的那一槽仍说得出本来由谁实现——不然人不知道打开会得到什么。
    expect(runtime.assembly.slots.collaboration.state).toBe("disabled");
    expect(runtime.assembly.slots.collaboration.implementation).toBe("mine");

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `co-off-${Math.random()}`, mode: "plan" },
    });
    let observed = "";
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") observed = event.text;
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    // 回落到内置的话，这里会是一个真开出来的会话号。
    expect(observed).toContain("no executor wired");
    expect(observed).not.toMatch(/^session /);
  });

  it("不换报内置，换了报 app-supplied——两个方向都核", async () => {
    const plain = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
    });
    expect(plain.assembly.slots.collaboration.implementation).toBe("built-in-subagents");

    // App 没给名字时，装配根那句兜底的 `app-supplied` 才该出现。
    const swapped = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      slots: {
        collaboration: {
          version: "1",
          impl: {
            listSessions: async () => [],
            createSession: async () => "s",
            forkSession: async () => "s",
            send: async () => ({ id: "e", state: "sent" }),
            waitOn: async () => ({ state: "sent" }),
            archiveSession: async () => {},
            inject: async () => ({ id: "i", state: "pending" }),
          },
        },
      },
    });
    expect(swapped.assembly.slots.collaboration.implementation).toBe("app-supplied");
  });
});

describe("Agent 循环这一槽换得掉", () => {
  it("App 自带一份循环，这次运行就走它", async () => {
    const seenGroups: string[] = [];
    const mine: AgentLoop = async (loop) => {
      // **五组入参都在**：往哪儿发、发什么、活谁干、谁在拦、结果往哪儿走。
      seenGroups.push(
        ...Object.keys(loop).sort(),
        `turns=${loop.recipe.frozen.maxTurns}`,
        `tools=${loop.recipe.toolSpecs().length > 0}`,
      );
      loop.run.emit({ type: "text-delta", text: "from my own loop" });
      loop.run.emit({ type: "completed" });
    };
    const host = createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: { "agent-loop": { implementation: "mine", version: "1", impl: mine } },
    });
    expect(runtime.assembly.slots["agent-loop"].implementation).toBe("mine");

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `loop-${Math.random()}`, mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    // 内置那份一个字节都没发——走的是这一份。
    expect(
      seen.filter((one): one is Extract<ModelEvent, { type: "text-delta" }> => one.type === "text-delta")[0]?.text,
    ).toBe("from my own loop");
    expect(seenGroups).toContain("wire");
    expect(seenGroups).toContain("recipe");
    expect(seenGroups).toContain("work");
    expect(seenGroups).toContain("guards");
    expect(seenGroups).toContain("run");
    // 配方真的传进去了，不是一个空壳。
    expect(seenGroups).toContain("tools=true");
  });

  it("不换报内置，换了报 app-supplied——两个方向都核", async () => {
    const plain = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
    });
    expect(plain.assembly.slots["agent-loop"].implementation).toBe("built-in-loop");

    const swapped = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      // 不给名字：装配根那句兜底的 `app-supplied` 才该出现。
      slots: { "agent-loop": { version: "1", impl: async () => {} } },
    });
    expect(swapped.assembly.slots["agent-loop"].implementation).toBe("app-supplied");
  });
});
