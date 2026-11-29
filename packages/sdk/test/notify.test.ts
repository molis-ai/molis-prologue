import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createNotifier, MAX_NOTIFY_REASON_CHARS, type Notification, type NotifyLevel, type PrologueError, type TerminalOutcome } from "../src/index.js";
import { assertSinkTyped } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const RUN = mintRef("run", "r1");
const SESSION = mintRef("session", "s1");

function ready(level: NotifyLevel) {
  const seen: Notification[] = [];
  const failures: unknown[] = [];
  const notifier = createNotifier({
    level,
    sink: (one) => {
      seen.push(one);
    },
    onFailure: (error) => failures.push(error),
  });
  return { notifier, seen, failures };
}

const settle = (
  notifier: ReturnType<typeof createNotifier>,
  outcome: TerminalOutcome,
  over: { readonly runRef?: typeof RUN; readonly reason?: string } = {},
) =>
  notifier.settled({
    runRef: over.runRef ?? RUN,
    sessionRef: SESSION,
    outcome,
    ...(over.reason === undefined ? {} : { reason: over.reason }),
  });

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("三档，默认关", () => {
  it("**默认就是关,一次都不发**", () => {
    const seen: Notification[] = [];
    const notifier = createNotifier({
      sink: (one) => {
        seen.push(one);
      },
    });
    expect(notifier.level).toBe("off");
  });

  it("**关着的时候通知次数为零**", async () => {
    const { notifier, seen } = ready("off");
    for (const outcome of ["completed", "failed", "cancelled"] as const) {
      await settle(notifier, outcome, { runRef: mintRef("run", `r-${outcome}`) });
    }
    expect(seen).toEqual([]);
    expect(notifier.sent).toBe(0);
  });

  it("**只失败档下成功的 Run 通知为零**", async () => {
    const { notifier, seen } = ready("failures");
    await settle(notifier, "completed");
    expect(seen).toEqual([]);
    expect(notifier.sent).toBe(0);
  });

  it.each([
    ["失败", "failed" as const],
    ["取消", "cancelled" as const],
    ["熔断", "tripped" as const],
    ["绊停", "guardrail" as const],
  ])("**只失败档下 %s 要发**", async (_name, outcome) => {
    /*
     * 熔断和绊停都不是「失败」，但都是「这一跑到此为止」，而人同样
     * 想知道。
     */
    const { notifier, seen } = ready("failures");
    await settle(notifier, outcome);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.outcome).toBe(outcome);
  });

  it("**每次档下成功的也发**", async () => {
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    expect(seen).toHaveLength(1);
  });

  it("**没接就是不发**", async () => {
    // 没接和 `off` 是同一个结果，但理由不同。
    const notifier = createNotifier({ level: "always" });
    await settle(notifier, "failed");
    expect(notifier.sent).toBe(0);
  });
});

describe("载荷有界，而且带不了不该带的", () => {
  it("**类型里就没有放正文、路径、密钥的地方**", async () => {
    /*
     * 不是「发之前记得擦一遍」——擦是会忘的，而这里根本没有那个字段。
     */
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    expect(Object.keys(seen[0] ?? {}).sort()).toEqual([
      "outcome",
      "reason",
      "runRef",
      "sessionRef",
    ]);
  });

  it("**一句话太长就截,而且标出来**", async () => {
    /*
     * 通知是「这次结束了」，不是一份报告；把错误正文整段带上，一条
     * 通知就成了搬运正文的第二条路。
     */
    const { notifier, seen } = ready("always");
    await settle(notifier, "failed", { reason: "x".repeat(MAX_NOTIFY_REASON_CHARS + 50) });
    expect(seen[0]?.reason?.length).toBe(MAX_NOTIFY_REASON_CHARS + 1);
    expect(seen[0]?.reason?.endsWith("…")).toBe(true);
  });

  it("没有原因就是没有", async () => {
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    expect(seen[0]?.reason).toBeUndefined();
  });

  it("**只给引用,不给会话正文**", async () => {
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    expect(seen[0]?.runRef).toEqual(RUN);
    expect(seen[0]?.sessionRef).toEqual(SESSION);
  });
});

describe("不重复发", () => {
  it("**同一次终态只通知一次**", async () => {
    // 重试和重放都会再走一遍这里，而人不该因此收到两条。
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    await settle(notifier, "completed");
    await settle(notifier, "failed");
    expect(seen).toHaveLength(1);
    expect(notifier.sent).toBe(1);
  });

  it("**换一次 Run 就是另一条**", async () => {
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    await settle(notifier, "completed", { runRef: mintRef("run", "r2") });
    expect(seen).toHaveLength(2);
  });
});

describe("发不出去不改 Run 的终态", () => {
  it("**落点抛了只记录**", async () => {
    /*
     * 一次通知失败把一次成功的 Run 变成失败，是这一块最不能有的行为
     * ——通知是附加物，不是主体。
     */
    const failures: unknown[] = [];
    const notifier = createNotifier({
      level: "always",
      sink: () => {
        throw new Error("the sink fell over");
      },
      onFailure: (error) => failures.push(error),
    });
    await expect(settle(notifier, "completed")).resolves.toBeUndefined();
    expect(failures).toHaveLength(1);
  });

  it("**不重试到天亮**", async () => {
    let tries = 0;
    const notifier = createNotifier({
      level: "always",
      sink: () => {
        tries += 1;
        throw new Error("down");
      },
      onFailure: () => undefined,
    });
    await settle(notifier, "completed");
    expect(tries).toBe(1);
  });

  it("**没接落点也不炸**", async () => {
    const notifier = createNotifier({
      level: "always",
      sink: () => {
        throw new Error("down");
      },
    });
    await expect(settle(notifier, "completed")).resolves.toBeUndefined();
  });
});

describe("重启后不补发", () => {
  it("**新起一个通知器不知道上一个发过什么,但它也不会去补**", async () => {
    /*
     * 「已经通知过哪几次」只记这个进程里发生过的，而且不落盘——重启
     * 后补发历史终态会让人收到一堆过期通知。要查用 open-work。
     *
     * 这一条钉的是：`settled` 是**别人到点了才叫**的，它自己不会去
     * 翻历史。新建一个通知器，一条都不发。
     */
    const { notifier, seen } = ready("always");
    await settle(notifier, "completed");
    expect(seen).toHaveLength(1);

    const restarted = ready("always");
    expect(restarted.seen).toEqual([]);
    expect(restarted.notifier.sent).toBe(0);
  });
});

describe("目的地是有类型的", () => {
  it("**函数收得下**", () => {
    expect(() => assertSinkTyped(() => undefined)).not.toThrow();
  });

  it.each([
    ["网址", "https://hooks.example.com/notify"],
    ["带令牌的网址", "https://x.example.com/?token=abc"],
    ["对象", { url: "https://x.example.com" }],
    ["空", undefined],
  ])("**%s 一律不接受**", (_name, candidate) => {
    /*
     * 这个函数存在的意义就是让「有人想传一个网址进来」这件事有个明确
     * 的拒绝点——而不是它悄悄能用。
     */
    const error = fail(() => assertSinkTyped(candidate));
    expect(error.code).toBe("NOTIFY_SINK_UNTYPED");
    expect(error.message).toContain("not to a URL");
  });
});

// —— 经公开入口 createRuntime 走完整条 Agent 循环（Memory Host 上的集成用例）——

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
