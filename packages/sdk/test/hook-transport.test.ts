import { describe, expect, it } from "vitest";
import { createHookBus, MAX_VERDICT_CHARS, readVerdict, type HookCommandPort, type HookContext, type HookHttpPort, type PrologueError } from "../src/index.js";
import { commandHook, httpHook, promptHook } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const ROOT = mintRef("authorized-root", "r1");
const WHEN: HookContext = { event: "tool-before", toolName: "write", input: { path: "a.ts" } };
const FLOOR = { outcome: "allow" as const, reason: "rule-allow" as const };

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("读回来的裁决", () => {
  it("**读得懂的几种都读得出来**", () => {
    expect(readVerdict('{"kind":"allow"}')).toEqual({ kind: "allow" });
    expect(readVerdict('{"kind":"ask","why":"人看一眼"}')).toEqual({ kind: "ask", why: "人看一眼" });
    expect(readVerdict('{"kind":"deny","why":"不行"}')).toEqual({ kind: "deny", why: "不行" });
    expect(readVerdict('{"kind":"rewrite","input":{"path":"b.ts"},"stillAsk":true}')).toEqual({
      kind: "rewrite",
      input: { path: "b.ts" },
      stillAsk: true,
    });
  });

  it.each([
    ["空的", ""],
    ["不是 JSON", "看起来可以"],
    ["数组", "[1,2]"],
    ["null", "null"],
    ["没有 kind", '{"why":"x"}'],
    ["kind 不认识", '{"kind":"maybe"}'],
    ["deny 没带理由", '{"kind":"deny"}'],
    ["rewrite 没说改成什么", '{"kind":"rewrite"}'],
    ["太长", `{"kind":"allow","why":"${"x".repeat(MAX_VERDICT_CHARS)}"}`],
  ])("**%s → 读不出来**", (_name, text) => {
    // 读不懂**不是放行**：那和一次超时是同一类事。
    expect(readVerdict(text)).toBeUndefined();
  });
});

describe("命令型", () => {
  const port = (
    receipt: Partial<Awaited<ReturnType<HookCommandPort["runCommand"]>>>,
    seen?: Parameters<HookCommandPort["runCommand"]>[0][],
  ): HookCommandPort => ({
    runCommand: async (request) => {
      seen?.push(request);
      return { exitCode: 0, stdout: "", stderr: "", timedOut: false, ...receipt };
    },
  });

  it("**跑通一次并给出裁决**", async () => {
    const hook = commandHook(port({ stdout: '{"kind":"deny","why":"这个文件别动"}' }), {
      rootRef: ROOT,
      executable: "./check.sh",
    });
    expect(await hook(WHEN)).toEqual({ kind: "deny", why: "这个文件别动" });
  });

  it("**事件正文从参数递进去,不进环境变量**", async () => {
    /*
     * 环境会被子进程继承下去，而一次工具调用的输入里可能有不该扩散的
     * 东西。
     */
    const seen: Parameters<HookCommandPort["runCommand"]>[0][] = [];
    const hook = commandHook(port({ stdout: '{"kind":"allow"}' }, seen), {
      rootRef: ROOT,
      executable: "./check.sh",
      argv: ["--json"],
    });
    await hook(WHEN);
    expect(seen[0]?.argv).toEqual(["--json", JSON.stringify({
      event: "tool-before",
      tool: "write",
      input: { path: "a.ts" },
    })]);
    /*
     * **默认只有 `PATH`。** 多一个都是把它交给一段 App 挂上来的命令；
     * 少了它连裸的可执行名都解析不出来（Host 那道门只收裸名）。
     */
    expect(seen[0]?.envAllowlist).toEqual(["PATH"]);
  });

  it("**非零退出是失败,不是放行**", async () => {
    const hook = commandHook(port({ exitCode: 1, stderr: "boom" }), {
      rootRef: ROOT,
      executable: "./check.sh",
    });
    const error = await failure(() => Promise.resolve(hook(WHEN)));
    expect(error.code).toBe("HOOK_TRANSPORT_FAILED");
    expect(error.message).toContain("boom");
  });

  it("**超时是失败**", async () => {
    const hook = commandHook(port({ timedOut: true }), { rootRef: ROOT, executable: "./x.sh" });
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe("HOOK_TRANSPORT_FAILED");
  });

  it("**退了 0 但什么也没说,同样是失败**", async () => {
    /*
     * 「退出 0 就当放行」听起来体贴，但一条写错了名字的钩子也会退出 0
     * ——那时我们会把「什么都没跑」读成「它说可以」。
     */
    const hook = commandHook(port({ exitCode: 0, stdout: "" }), {
      rootRef: ROOT,
      executable: "./check.sh",
    });
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe(
      "HOOK_VERDICT_UNREADABLE",
    );
  });
});

describe("HTTP 型", () => {
  const DESTS = [
    { name: "ops", endpoint: "https://ops.example.com/hook" },
    { name: "audit", endpoint: "https://audit.example.com/hook" },
  ];
  const port = (
    reply: string,
    seen?: Parameters<HookHttpPort["prepareModelNetwork"]>[0][],
  ): HookHttpPort => ({
    prepareModelNetwork: async (input) => {
      seen?.push(input);
      return { id: "h1" };
    },
    executeModelNetwork: async ({ onFrame }) => {
      onFrame(reply);
      return undefined;
    },
  });

  it("**打通一次并给出裁决**", async () => {
    const hook = httpHook(port('{"kind":"ask","why":"值班的看一眼"}'), {
      destinations: DESTS,
      to: "ops",
    });
    expect(await hook(WHEN)).toEqual({ kind: "ask", why: "值班的看一眼" });
  });

  it("**只打登记过的目的地,而且登记时就失败**", async () => {
    /*
     * 接受任意网址的话，一份被改过的配置就能把每一次工具调用的输入
     * 发到任何地方去。指向不存在目的地的钩子要在挂上去那一刻就失败
     * ——不然它会一直挂在那儿看起来是好的。
     */
    const error = (() => {
      try {
        httpHook(port("{}"), { destinations: DESTS, to: "https://evil.example.com/x" });
      } catch (one) {
        return one as PrologueError;
      }
      throw new Error("expected a failure");
    })();
    expect(error.code).toBe("HOOK_DESTINATION_UNKNOWN");
    expect(error.message).toContain("never to an arbitrary URL");
  });

  it("**通道标成 `hook`,不是 `web`**", async () => {
    // 放行了网页不等于放行了钩子往外发。
    const seen: Parameters<HookHttpPort["prepareModelNetwork"]>[0][] = [];
    const hook = httpHook(port('{"kind":"allow"}', seen), { destinations: DESTS, to: "audit" });
    await hook(WHEN);
    expect(seen[0]?.channel).toBe("hook");
    expect(seen[0]?.endpoint).toBe("https://audit.example.com/hook");
    // 没配钥匙就不带钥匙。
    expect(seen[0]?.authScheme).toBe("none");
  });

  it("**闸挡住的时候是失败,不是放行**", async () => {
    const hook = httpHook(
      {
        prepareModelNetwork: async () => {
          throw Object.assign(new Error("private range"), { code: "NETWORK_TARGET_DENIED" });
        },
        executeModelNetwork: async () => undefined,
      },
      { destinations: DESTS, to: "ops" },
    );
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe("NETWORK_TARGET_DENIED");
  });

  it("**对面回一堆看不懂的东西 → 失败**", async () => {
    const hook = httpHook(port("<html>502 Bad Gateway</html>"), {
      destinations: DESTS,
      to: "ops",
    });
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe(
      "HOOK_VERDICT_UNREADABLE",
    );
  });
});

describe("Prompt 型", () => {
  it("**跑通一次并给出裁决**", async () => {
    const hook = promptHook(async () => '{"kind":"deny","why":"这看着像在删东西"}', {
      instruction: "看看这次调用危不危险",
    });
    expect(await hook(WHEN)).toEqual({ kind: "deny", why: "这看着像在删东西" });
  });

  it("**说明和正文都递进去了**", async () => {
    let prompt = "";
    const hook = promptHook(
      async (input) => {
        prompt = input.prompt;
        return '{"kind":"allow"}';
      },
      { instruction: "看看这次调用危不危险" },
    );
    await hook(WHEN);
    expect(prompt).toContain("看看这次调用危不危险");
    expect(prompt).toContain("tool-before");
    expect(prompt).toContain("a.ts");
  });

  it("**回一段像话但不成结构的东西 → 失败**", async () => {
    /*
     * 模型很容易回一段像话但不成结构的东西。把那种回答读成放行，等于
     * 让一次跑偏的生成决定一笔真副作用做不做。
     */
    const hook = promptHook(async () => "看起来没问题，可以放行。", { instruction: "看看" });
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe(
      "HOOK_VERDICT_UNREADABLE",
    );
  });
});

describe("挂在总线上：失败挡不挡后续", () => {
  const busWith = (blocking: boolean | undefined) => {
    const bus = createHookBus();
    bus.register({
      id: "flaky",
      event: "tool-before",
      handler: () => {
        throw new Error("that hook fell over");
      },
      ...(blocking === undefined ? {} : { blocking }),
    });
    return bus;
  };

  it("**阻塞型失败挡住后续**", async () => {
    const outcome = await busWith(true).fire(WHEN, FLOOR);
    expect(outcome.outcome).toBe("deny");
    expect(outcome.notes[0]).toMatchObject({ id: "flaky", kind: "failed" });
  });

  it("**默认就是阻塞**——忘了写这个字段不该变成放行", async () => {
    /*
     * 一条写来拦危险调用的钩子，作者忘了写 `blocking`、它又正好超时，
     * 那次调用就过去了。这是这块最不能有的失败方式。
     */
    expect((await busWith(undefined).fire(WHEN, FLOOR)).outcome).toBe("deny");
  });

  it("**非阻塞型只记录**", async () => {
    const outcome = await busWith(false).fire(WHEN, FLOOR);
    expect(outcome.outcome).toBe("allow");
    // 记下来了：**「只记录」不等于「当没发生」**。
    expect(outcome.notes[0]).toMatchObject({ id: "flaky", kind: "failed" });
    expect(outcome.ran).toBe(1);
  });

  it("**非阻塞型也把不了拒绝变成允许**", async () => {
    // 失败只往严的方向合并——它既拦不住这一次，也放不开这一次。
    const outcome = await busWith(false).fire(WHEN, {
      outcome: "deny",
      reason: "rule-deny",
      why: "策略挡的",
    });
    expect(outcome.outcome).toBe("deny");
  });

  it("**一个非阻塞的挂了,后面那个照样跑**", async () => {
    const bus = createHookBus();
    bus.register({
      id: "flaky",
      event: "tool-before",
      blocking: false,
      handler: () => {
        throw new Error("down");
      },
    });
    bus.register({
      id: "strict",
      event: "tool-before",
      handler: () => ({ kind: "ask", why: "还是问一句" }),
    });
    const outcome = await bus.fire(WHEN, FLOOR);
    expect(outcome.outcome).toBe("ask");
    expect(outcome.notes.map((one) => one.id)).toEqual(["flaky", "strict"]);
  });
});
