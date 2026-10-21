import { describe, expect, it } from "vitest";
import { createRuntime, HARD_BOUNDARIES, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function start(credentialRef: { kind: "credential"; id: string; revision: number }, withRoot = false) {
  const base = {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef,
    messages: [{ role: "user" as const, text: "hi" }],
  };
  return withRoot
    ? { ...base, rootRef: { kind: "authorized-root" as const, id: "root-1", revision: 1 } }
    : base;
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(options: Parameters<typeof createRuntime>[0] extends infer T ? Partial<T> : never = {}) {
  const host = createMemoryHost();
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    ...(options as object),
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { host, runtime, credentialRef: written.ref };
}

describe("装配预设", () => {
  it("默认预设零配置可用，只装最小模块", async () => {
    const { runtime, credentialRef } = await ready();
    expect(runtime.assembled).toEqual({
      model: true,
      typedFunction: false,
      agent: false,
      workspace: false,
    });
    // 只调模型这条路走得通。
    const session = await runtime.sessions.create();
    await expect(session.startRun(start(credentialRef))).resolves.toBeDefined();
  });

  it("只调模型的预设下，Agent 入口不可用", async () => {
    const { runtime, credentialRef } = await ready({ preset: "model-only" });
    const session = await runtime.sessions.create();
    const error = await failure(() => session.startRun(start(credentialRef, true)));
    expect(error.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(error.safeMessage).toContain("agent");
  });

  it("明确选 local-agent 之后 Agent 入口才有", async () => {
    const { runtime } = await ready({ preset: "local-agent" });
    expect(runtime.assembled.agent).toBe(true);
    expect(runtime.assembled.workspace).toBe(true);
  });

  it("有限函数预设装了函数但没装 Agent", async () => {
    const { runtime } = await ready({ preset: "typed-function" });
    expect(runtime.assembled.typedFunction).toBe(true);
    expect(runtime.assembled.agent).toBe(false);
  });

  it("不认识的预设创建失败", async () => {
    const error = await failure(() =>
      createRuntime({ app: APP, host: createMemoryHost(), preset: "everything" as never }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("硬边界不是槽", () => {
  for (const boundary of HARD_BOUNDARIES) {
    it(`试图关掉 ${boundary} 就创建失败`, async () => {
      const host = createMemoryHost();
      const error = await failure(() =>
        createRuntime({ app: APP, host, disable: [boundary] }),
      );
      expect(error.code).toBe("RUNTIME_HARD_BOUNDARY_LOCKED");
      expect(error.safeMessage).toContain(boundary);
      // 硬边界在握手之前就核了：Host 一条命令都没发。
      expect(host.commandCount()).toBe(0);
    });
  }

  it("关掉不是硬边界的东西不影响创建", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      disable: ["some-optional-adapter"],
    });
    expect(runtime.state).toBe("ready");
  });
});

describe("创建与关闭", () => {
  it("创建过程出网和工具次数为零", async () => {
    const host = createMemoryHost();
    await createRuntime({ app: APP, host, network: { model: true } });
    // 握手本身不计数；出网准备、写密钥、授权根都计数。
    // 创建只该握手加设放行，不该碰这些。
    //
    // **读钟不算**：建 Runtime 要把落盘的副作用账读回来，而判哪一笔待批
    // 过期得知道现在几点。那一下不是「碰了不该碰的东西」。
    expect(host.commandCount()).toBe(0);
  });

  it("**那个计数器真的数得到东西**——不然上面那条是句空话", async () => {
    /*
     * 上面那条断言的是「计数为零」。计数器要是根本不增，它**永远**为零
     * ——一条不可能红的断言等于没有。
     *
     * 这一条是它的另一半：真发一条会动东西的命令，数字得动。变异测试
     * 把「写密钥不再计数」改进去时，上面那条纹丝不动，就是这么发现的。
     */
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    expect(host.commandCount()).toBe(0);
    await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    expect(host.commandCount()).toBeGreaterThan(0);
    await runtime.shutdown();
  });

  it("关闭时已经派出的 Run 进入对账，不假装没发生", async () => {
    // hang 让请求真停在派出中——这是分册第 5 步最要紧的那种情况。
    const host = createMemoryHost({ script: { hang: true } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const written = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(written.ref));
    // 等它真的进到 running（已派出）。
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(run.state).toBe("running");

    const receipt = await runtime.shutdown();
    // 已经派出：结果未知，报对账，而不是记成「干净取消」。
    expect(receipt.reconcileRequired).toBe(1);
    expect(receipt.cancelled).toBe(0);
  });

  it("已经跑完的 Run 不算在排空里", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(run.state).toBe("completed");
    // 终态的东西没什么可排的，也不该被算成对账。
    expect(await runtime.shutdown()).toEqual({ cancelled: 0, reconcileRequired: 0 });
  });

  it("关闭之后新的派出次数为零", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    await runtime.shutdown();
    // Session 句柄还在手上，但 Runtime 已经封口。
    const error = await failure(() => runtime.sessions.create());
    expect(error.code).toBe("RUNTIME_NOT_READY");
    // 已有的 Session 也不能再开 Run——封口之后不许再派出。
    expect((await failure(() => session.startRun(start(credentialRef)))).code).toBe("RUNTIME_NOT_READY");
    expect((await failure(() => session.appendEntry({ key: "note", data: {} }))).code).toBe("RUNTIME_NOT_READY");
    expect((await failure(() => session.archive())).code).toBe("RUNTIME_NOT_READY");
  });

  it("关闭回执不把半拆说成成功", async () => {
    const { runtime } = await ready();
    const receipt = await runtime.shutdown();
    // 没有在飞的东西时两个计数都是 0，而不是随便报个成功。
    expect(receipt).toEqual({ cancelled: 0, reconcileRequired: 0 });
    expect(runtime.state).toBe("stopped");
  });
});
