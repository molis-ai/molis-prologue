import { describe, expect, it } from "vitest";
import { createMemoryHost } from "../src/testing/api/index.js";
import {
  createRuntime,
  HARD_BOUNDARIES,
  resolveSlots,
  SLOT_NAMES,
  type PrologueError,
  type SlotInput,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

describe("九槽解析", () => {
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
    const a = resolveSlots({ declared: { host: { implementation: "h", version: "1" } }, capabilities: [] });
    const b = resolveSlots({ declared: { host: { implementation: "h", version: "1" } }, capabilities: [] });
    const c = resolveSlots({ declared: { host: { implementation: "h", version: "2" } }, capabilities: [] });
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

  it("运行默认保守：并发一个，子任务不预设模型", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    expect(runtime.defaults.maxConcurrentAgents).toBe(1);
    expect(runtime.defaults.subagentModel).toBeUndefined();
    expect(runtime.defaults.interruptNotice.length).toBeGreaterThan(0);
    await runtime.shutdown();
  });

  it("App 能覆盖运行默认", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      defaults: { maxConcurrentAgents: 3, subagentEffort: "low" },
    });
    expect(runtime.defaults.maxConcurrentAgents).toBe(3);
    expect(runtime.defaults.subagentEffort).toBe("low");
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
