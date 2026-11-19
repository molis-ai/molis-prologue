import { describe, expect, it } from "vitest";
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
