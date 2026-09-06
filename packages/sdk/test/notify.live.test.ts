import { describe, expect, it } from "vitest";
import { createRuntime, type Notification, type NotifyLevel } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
/** 一条打不通的线：这一跑会失败。 */
const BROKEN = { frames: ["data: {\"error\":{\"message\":\"nope\"}}\n"] };

async function run(options: {
  readonly notify?: NotifyLevel;
  readonly onSession?: (id: string) => void;
  readonly turns?: readonly { frames: readonly string[] }[];
  readonly cancel?: boolean;
  readonly listen?: boolean;
}): Promise<{ readonly seen: Notification[]; readonly audit: string[] }> {
  const seen: Notification[] = [];
  const audit: string[] = [];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: (options.turns ?? [says("收工")]).map((one) => ({ frames: [...one.frames] })) },
      files: {},
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.notify === undefined ? {} : { config: { delivery: { notify: options.notify } } }),
    ...(options.listen === false
      ? {}
      : {
          onRunSettled: (one) => {
            seen.push(one);
          },
        }),
    audit: { record: (entry) => audit.push(entry.kind) },
  });
  try {
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    options.onSession?.(session.ref.id);
    const { run: started } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "干点什么" }],
      },
      agent: { idempotencyKey: `nt-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    if (options.cancel === true) {
      await started.cancel();
    }
    await new Promise<void>((resolve) => {
      started.subscribe((event) => {
        if (["completed", "failed", "cancelled"].includes(event.type)) {
          resolve();
        }
      });
    });
    // 通知是异步发的：让它落定。
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { seen, audit };
  } finally {
    await runtime.shutdown();
  }
}

describe("引擎在终态时真的发", () => {
  it("**每次档下一次成功的 Run 发一条**", async () => {
    /*
     * 分册说「引擎发」。之前这一册只有一个没人叫的通知器——模块在，
     * 引擎不叫它，那和没有是一回事。
     */
    const { seen } = await run({ notify: "always" });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.outcome).toBe("completed");
  }, 40_000);

  it("**带的是这一条会话的身份,不是随手拿一个 id 顶替**", async () => {
    /*
     * 装配根那一份 deps 是所有会话共用的，它自己认不出这一条是哪一
     * 个——身份必须从 Session 那边带过来。拿 run id 顶替的话，App
     * 拿着那个引用去查会话会查到一条不存在的。
     */
    let sessionId = "";
    const { seen } = await run({
      notify: "always",
      onSession: (id) => {
        sessionId = id;
      },
    });
    expect(seen[0]?.sessionRef.id).toBe(sessionId);
    expect(seen[0]?.sessionRef.id).not.toBe(seen[0]?.runRef.id);
  }, 40_000);

  it("**护栏绊停报的是绊停,不是熔断**", async () => {
    /*
     * 这两件事在事件上分得开：`tripped` 是护栏，`circuit-tripped` 是
     * 熔断——而后者**刻意不是终态**（会话留着，人给新指示之后接着
     * 跑），所以这一版里熔断不触发通知。报混了的话，人查「为什么停
     * 了」会去看错一整块。
     */
    const seen: Notification[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns: [says("违规内容")] }, files: {} } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { delivery: { notify: "always" } },
      onRunSettled: (one: Notification) => {
        seen.push(one);
      },
      // 护栏走槽位，不是顶层选项。
      slots: {
        guardrail: {
          implementation: "test",
          version: "1.0.0",
          impl: [{ name: "no-bad-words", check: async () => ({ tripped: true, why: "拦下了" }) }],
        },
      },
    } as never);
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "说点什么" }],
        },
        agent: { idempotencyKey: "nt-rail", mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          if (["completed", "failed", "cancelled", "tripped"].includes(event.type)) {
            resolve();
          }
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(seen).toHaveLength(1);
      expect(seen[0]?.outcome).toBe("guardrail");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**默认关：一条都不发**", async () => {
    const { seen } = await run({});
    expect(seen).toEqual([]);
  }, 40_000);

  it("**只失败档下成功的 Run 通知为零**", async () => {
    const { seen } = await run({ notify: "failures" });
    expect(seen).toEqual([]);
  }, 40_000);

  it("**只失败档下失败的要发,而且只带错误码**", async () => {
    /*
     * 错误正文不该经通知这条路搬出去——通知是「这次结束了」，不是
     * 一份报告。
     */
    const { seen } = await run({ notify: "failures", turns: [BROKEN] });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.outcome).toBe("failed");
    expect(seen[0]?.reason).toMatch(/^[A-Z_]+$/);
  }, 40_000);

  it("**取消那条路也发得到**", async () => {
    /*
     * 这一条是接在 `onTerminal` 而不是循环出口上的理由：取消不经过
     * 循环的正常出口，接在循环上会漏掉它。
     */
    const { seen } = await run({ notify: "always", cancel: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.outcome).toBe("cancelled");
  }, 40_000);

  it("**没挂落点就是不通知,档位再高也一样**", async () => {
    const { seen } = await run({ notify: "always", listen: false });
    expect(seen).toEqual([]);
  }, 40_000);

  it("**载荷里没有正文**", async () => {
    const { seen } = await run({ notify: "always", turns: [says("这句话不该出现在通知里")] });
    expect(JSON.stringify(seen)).not.toContain("这句话不该出现");
  }, 40_000);
});

describe("通知发不出去不改 Run 的终态", () => {
  it("**落点抛了,这一跑照样是完成**", async () => {
    const audit: string[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns: [says("收工")] }, files: {} } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { delivery: { notify: "always" } },
      onRunSettled: () => {
        throw new Error("the sink fell over");
      },
      audit: { record: (entry) => audit.push(entry.kind) },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "干点什么" }],
        },
        agent: { idempotencyKey: "nt-boom", mode: "build" },
      });
      const last = await new Promise<string>((resolve) => {
        started.subscribe((event) => {
          if (["completed", "failed", "cancelled"].includes(event.type)) {
            resolve(event.type);
          }
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      // **这一跑仍然是完成。**
      expect(last).toBe("completed");
      // 而通知没发出去这件事记在审计里，不是无声无息。
      expect(audit).toContain("notify-failed");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
