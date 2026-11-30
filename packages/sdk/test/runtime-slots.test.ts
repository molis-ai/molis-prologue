import { describe, expect, it } from "vitest";
import { createMemoryHost } from "../src/testing/api/index.js";
import {
  createRuntime,
  HARD_BOUNDARIES,
  resolveSlots,
  SLOT_NAMES,
  type ContextCompactor,
  type PrologueError,
  type SlotInput,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

describe("槽解析", () => {
  it("没装的槽报 unavailable，而不是「有」", () => {
    const receipt = resolveSlots({ declared: {}, capabilities: [] });
    for (const name of SLOT_NAMES) {
      expect(receipt.slots[name].state).toBe("unavailable");
      expect(receipt.slots[name].why).toMatch(/No implementation/);
    }
  });

  it("「关着」和「没装」是两回事——对 App 的意思不同", () => {
    const receipt = resolveSlots({
      declared: { guardrail: { implementation: "mine", version: "1", disabled: true } },
      capabilities: [],
    });
    expect(receipt.slots.guardrail.state).toBe("disabled");
    // 关着的那一槽仍然说得出它本来由谁实现——不然人不知道打开会得到什么。
    expect(receipt.slots.guardrail.implementation).toBe("mine");
    expect(receipt.slots["agent-loop"].state).toBe("unavailable");
  });

  it("要的 Host 能力不在就是 unavailable，理由点名缺哪一个", () => {
    const receipt = resolveSlots({
      declared: { "tool-executor": { implementation: "x", version: "1", requires: ["sandbox"] } },
      capabilities: ["storage"],
    });
    expect(receipt.slots["tool-executor"].state).toBe("unavailable");
    expect(receipt.slots["tool-executor"].why).toContain("sandbox");
  });

  it("声明了回退且回退自己 ready 才顶得上，而且只顶一次", () => {
    const receipt = resolveSlots({
      declared: {
        "context-compaction": {
          implementation: "fancy",
          version: "2",
          requires: ["storage"],
          fallback: { implementation: "plain", version: "1" },
        },
      },
      capabilities: [],
    });
    const one = receipt.slots["context-compaction"];
    expect(one.state).toBe("ready");
    expect(one.implementation).toBe("plain");
    expect(one.usedFallback).toBe(true);
  });

  it("回退自己也不 ready 时，整槽仍是 unavailable——不做回退的回退", () => {
    const receipt = resolveSlots({
      declared: {
        collaboration: {
          implementation: "a",
          requires: ["storage"],
          fallback: {
            implementation: "b",
            requires: ["secrets"],
            // 这一层再声明回退也不该被采纳：只顶一次。
            fallback: { implementation: "c" },
          },
        },
      },
      capabilities: [],
    });
    expect(receipt.slots.collaboration.state).toBe("unavailable");
  });

  it("硬边界不能当槽名换掉", () => {
    for (const name of HARD_BOUNDARIES) {
      expect(() =>
        resolveSlots({ declared: { [name]: { implementation: "mine" } }, capabilities: [] }),
      ).toThrow(/hard boundary/i);
    }
  });

  it("不认识的槽名直接拒，不静默忽略", () => {
    expect(() =>
      resolveSlots({ declared: { "not-a-slot": { implementation: "x" } }, capabilities: [] }),
    ).toThrow(/not a known slot/i);
  });

  it("同样的输入解出同样的指纹，不同的解出不同的", () => {
    const a = resolveSlots({ declared: { exporter: { implementation: "h", version: "1" } }, capabilities: [] });
    const b = resolveSlots({ declared: { exporter: { implementation: "h", version: "1" } }, capabilities: [] });
    const c = resolveSlots({ declared: { exporter: { implementation: "h", version: "2" } }, capabilities: [] });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(c.fingerprint);
  });
});

describe("Runtime 上的装配回执与运行默认", () => {
  it("创建之后回执就在，而且冻住了", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    expect(Object.isFrozen(runtime.assembly)).toBe(true);
    expect(runtime.assembly.fingerprint).toMatch(/^[0-9a-f]{8}$/);
    // 现役真的装了的那几槽是 ready；没装的照实报 unavailable。
    expect(runtime.assembly.slots["model-protocol"].state).toBe("ready");
    expect(runtime.assembly.slots.guardrail.state).toBe("unavailable");
    await runtime.shutdown();
  });

  it("运行默认保守：模型调用最多试三次，退避有界", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    // 运行默认现在只有模型调用的退避策略（其余四项没有实现，已删，见 architecture-hygiene.md K1）。
    expect(runtime.defaults).toEqual({ retry: { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 20_000 } });
    await runtime.shutdown();
  });

  it("App 能覆盖运行默认", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      defaults: { retry: { maxAttempts: 1, baseDelayMs: 100, maxDelayMs: 1_000 } },
    });
    expect(runtime.defaults.retry).toEqual({ maxAttempts: 1, baseDelayMs: 100, maxDelayMs: 1_000 });
    await runtime.shutdown();
  });

  it("拿硬边界当槽名传进来，创建就失败", async () => {
    await expect(
      createRuntime({
        app: APP,
        host: createMemoryHost(),
        // 类型现在也挡得住这个名字。**运行时检查照样要在**——从磁盘
        // 读回来的装配声明不过类型，所以这里故意绕过去核那一道。
        slots: { "effect-chain": { implementation: "mine" } } as unknown as SlotInput,
      }),
    ).rejects.toThrow(/hard boundary/i);
  });
});

/**
 * 回执说的必须是**现在到底装了什么**。
 *
 * 报反了比不报更糟：报 `unavailable` 而它其实能用，App 会去做一份
 * 用不上的降级；报 `ready` 而它其实关着，人以为自己关掉了。
 */
describe("装配回执说实话，而且拦得住调用", () => {
  async function ready(slots?: SlotInput) {
    return createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      ...(slots === undefined ? {} : { slots }),
    });
  }

  it("子任务和钩子总线真的装了，就不许报 `unavailable`", async () => {
    const runtime = await ready();
    // 子任务走 `subagents` 那套派出与深度计数；钩子总线接在工具那道门上。
    expect(runtime.assembly.slots.collaboration.state).toBe("ready");
    expect(runtime.assembly.slots["hook-transport"].state).toBe("ready");
    // `guardrail` 确实没做——这一条报 `unavailable` 才是实话。
    expect(runtime.assembly.slots.guardrail.state).toBe("unavailable");
  });

  /*
   * 关掉一槽就得**在用到它的那一点失败**，不是回落到内置。
   *
   * `slots.ts` 自己写着「只报状态不拦调用的话，`disabled` 就是一句
   * 谎话」。钩子这一槽的入口是**注册**：关掉之后装钩子当场失败。
   * 触发那一边照旧——钩子是可选的加严层，关掉它不该等于「不能跑
   * Agent」，而没有钩子就没人加严，地板原样过。
   */
  it("关掉钩子投递之后，装钩子当场失败，不悄悄换回内置那条总线", async () => {
    const runtime = await ready({
      "hook-transport": { implementation: "mine", version: "1", disabled: true },
    });
    expect(runtime.assembly.slots["hook-transport"].state).toBe("disabled");

    let code = "";
    let message = "";
    try {
      runtime.hooks.register({
        id: "guard",
        event: "tool-before",
        handler: async () => ({ kind: "deny", why: "blocked" }),
      });
    } catch (error) {
      code = (error as PrologueError).code;
      message = (error as PrologueError).message;
    }
    expect(code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    // 点名是哪一槽、什么状态，不然 App 不知道该去打开什么。
    expect(message).toContain("hook-transport");
    expect(message).toContain("disabled");

    // 注册进不来，监听名单就得是空的——不是「有人在听只是没响」。
    expect(runtime.hooks.listeners("tool-before")).toEqual([]);

    // 而触发不失败：地板原样交回，跑过的钩子数为零。
    const fired = await runtime.hooks.fire(
      { event: "tool-before", tool: "read", input: {} } as never,
      { outcome: "allow" } as never,
    );
    expect(fired.outcome).toBe("allow");
    expect(fired.ran).toBe(0);
  });

  /*
   * 压缩没挂就得报没挂。
   *
   * SDK 不带摘要器（`ContextCompactor` 那一册自己写着「模块自己不带
   * 一个」）。报一个指向空处的内置，回执就说装了、循环里却拿不到
   * compactor——超预算时悄悄不压，而 App 以为压缩在替它兜着。
   */
  it("没挂摘要器时，压缩这一槽照实报 `unavailable`", async () => {
    const runtime = await ready();
    expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
    expect(runtime.assembly.slots["context-compaction"].implementation).toBeUndefined();
  });

  /*
   * 只给 `impl`、不给名字，也算装上。
   *
   * 这一槽的声明必须吃到「逐字段盖」：名字由装配算，App 只需要交
   * 那份实现。抹成 `undefined` 会让整槽掉进 `unavailable`——App 明明
   * 挂了摘要器，压缩却静默不发生，这是最难查的一种。
   */
  it("App 只交实现、不报名字，压缩仍然 ready，名字由装配算出来", async () => {
    const compactor: ContextCompactor = async ({ older }) => `收了 ${older.length} 条`;
    const runtime = await ready({ "context-compaction": { impl: compactor } });
    const slot = runtime.assembly.slots["context-compaction"];
    expect(slot.state).toBe("ready");
    expect(slot.implementation).toBe("app-supplied");
  });

  it("按次摘要器填补不了明确关掉的压缩槽", async () => {
    const runtime = await ready({
      "context-compaction": { implementation: "test", version: "1", disabled: true },
    });
    expect(runtime.assembly.slots["context-compaction"].state).toBe("disabled");
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    let failure: PrologueError | undefined;
    try {
      await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "slot-compaction-off", mode: "plan" },
        compactor: async () => "must not run",
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(failure?.message).toContain("context-compaction");
    expect(failure?.message).toContain("disabled");
    await runtime.shutdown();
  });

  it("App 把一槽关掉之后，用到它的入口就要失败", async () => {
    const runtime = await ready({
      "context-pack": { implementation: "built-in-pack", version: "1", disabled: true },
    });
    expect(runtime.assembly.slots["context-pack"].state).toBe("disabled");

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    let failure: PrologueError | undefined;
    try {
      await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "hi" }],
        },
        agent: { idempotencyKey: "slot-off", mode: "plan" },
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    // 关掉了还照跑的话，`disabled` 就是一句谎话。
    expect(failure?.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(failure?.message).toContain("context-pack");
    expect(failure?.message).toContain("disabled");
  });

  it("没做的槽被用到时也失败，不是「先跑起来再说」", async () => {
    const runtime = await ready({
      "model-protocol": { implementation: "third-party", version: "1", requires: ["never-present"] },
    });
    expect(runtime.assembly.slots["model-protocol"].state).toBe("unavailable");
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const entry = runtime.models.register({
      name: "m",
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "m",
      purposes: ["chat"],
      capabilities: { structuredOutput: false, promptCache: true, tools: true },
    });
    let failure: PrologueError | undefined;
    try {
      await runtime.probeModel({ ref: entry.ref, credentialRef: cred.ref });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(failure?.message).toContain("never-present");
  });
});
