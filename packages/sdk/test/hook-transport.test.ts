import { describe, expect, it } from "vitest";
import { createHookBus, readVerdict, type HookCommandPort, type HookContext, type HookHttpPort, type PrologueError } from "../src/index.js";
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

  it("**裹在 Markdown 代码围栏里的 JSON 照读**", () => {
    // 模型回 JSON 时很常包一层围栏；读不出来就会把一句明白的「不行」当成钩子失败。
    expect(readVerdict('```json\n{"kind":"deny","why":"不行"}\n```')).toEqual({ kind: "deny", why: "不行" });
    expect(readVerdict('  ```\n{"kind":"allow"}\n```\n')).toEqual({ kind: "allow" });
    // 围栏外面还有别的话：照旧读不懂。
    expect(readVerdict('好的：\n```json\n{"kind":"allow"}\n```')).toBeUndefined();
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

  it("**事件正文从 stdin 递进去，不进参数也不进环境变量**", async () => {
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
    // 正文走 stdin（`PL-18`）：argv 原样是登记时写的那几个，不被追加一段 JSON（`ARG_MAX`、`ps` 看得见）。
    expect(seen[0]?.argv).toEqual(["--json"]);
    expect(seen[0]?.stdin).toBe(JSON.stringify({
      event: "tool-before",
      tool: "write",
      input: { path: "a.ts" },
    }));
    /*
     * 缺省给几样普通环境：少了 `PATH` 连裸的可执行名都解析不出来（Host 那道门只收裸名），
     * 脚本找配置、临时目录、语言时区也常用到。像密钥的名字由 Host 剥掉。
     */
    expect(seen[0]?.envAllowlist).toEqual(["PATH", "HOME", "USER", "LANG", "TZ", "TMPDIR"]);
  });

  it("**App 给了名单就只给名单里的**", async () => {
    const seen: Parameters<HookCommandPort["runCommand"]>[0][] = [];
    const hook = commandHook(port({ stdout: '{"kind":"allow"}' }, seen), {
      rootRef: ROOT,
      executable: "./check.sh",
      envAllowlist: ["PATH"],
    });
    await hook(WHEN);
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

  it("**退了 0 而且什么也没说,就是放行**", async () => {
    /*
     * 只做记录、格式化的脚本不必学会说 `{"kind":"allow"}`。钩子的放行盖不过地板和别人的拒绝，
     * 所以这一条放不松任何东西；起不来的命令是 Host 报的失败，不是退出 0。
     */
    for (const stdout of ["", "  \n"]) {
      const hook = commandHook(port({ exitCode: 0, stdout }), {
        rootRef: ROOT,
        executable: "./check.sh",
      });
      expect(await hook(WHEN)).toEqual({ kind: "allow" });
    }
  });

  it("**退了 0 但说了一句读不懂的,仍是失败**", async () => {
    const hook = commandHook(port({ exitCode: 0, stdout: "looks fine to me" }), {
      rootRef: ROOT,
      executable: "./check.sh",
    });
    expect((await failure(() => Promise.resolve(hook(WHEN)))).code).toBe(
      "HOOK_VERDICT_UNREADABLE",
    );
  });

  it("**空输出的放行盖不过地板的拒绝**", async () => {
    // 钩子只能加严：一条说「可以」的钩子，挡不住的照样挡住。
    const bus = createHookBus();
    bus.register({
      id: "quiet",
      event: "tool-before",
      handler: commandHook(port({ exitCode: 0, stdout: "" }), { rootRef: ROOT, executable: "./check.sh" }),
    });
    const outcome = await bus.fire(WHEN, { outcome: "deny", reason: "rule-deny", why: "策略挡的" });
    expect(outcome.outcome).toBe("deny");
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

  it("跨帧完整改写，超出显式额度或尾部非法时不能使用前缀", async () => {
    const input = { text: "长正文".repeat(5000) };
    const text = JSON.stringify({ kind: "rewrite", input });
    const args = { destinations: DESTS, to: "ops" };
    const stream = (prefix: string, rest: string): HookHttpPort => ({
      ...port(""),
      async executeModelNetwork({ onFrame }) { onFrame(prefix); onFrame(rest); },
    });
    const wire = stream(text.slice(0, 9000), text.slice(9000));
    expect(await httpHook(wire, args)(WHEN)).toMatchObject({ kind: "rewrite", input });
    expect(readVerdict(text, 8192)).toBeUndefined();
    expect(readVerdict(text, text.length)).toMatchObject({ input });
    const over = httpHook(wire, { ...args, maxOutputChars: 8192 });
    expect((await failure(async () => over(WHEN))).code).toBe("HOOK_VERDICT_UNREADABLE");
    const extra = httpHook(stream('{"kind":"allow"}'.padEnd(8192), "more"), args);
    expect((await failure(async () => extra(WHEN))).code).toBe("HOOK_VERDICT_UNREADABLE");
    expect(await promptHook(async () => text, { instruction: "check" })(WHEN)).toMatchObject({ input });
  });

  it("Host 取消后完整前缀也不是可用回话，装配后的外部修改不影响本次目标和限额", async () => {
    const prefix = '{"kind":"allow"}';
    const dest = { ...DESTS[0]! };
    const args = { destinations: [dest], to: dest.name, maxOutputChars: prefix.length };
    const cancelled = httpHook({ ...port(""), async executeModelNetwork({ onFrame }) {
      onFrame(prefix);
      return "cancelled";
    } }, args);
    expect((await failure(async () => cancelled(WHEN))).code).toBe("CANCELLED");
    let actual: string | undefined;
    const hook = httpHook({ ...port(prefix), async prepareModelNetwork(input) {
      actual = input.endpoint;
      return { id: "local" };
    } }, args);
    dest.endpoint = "https://changed.invalid/";
    args.maxOutputChars = 1;
    expect(await hook(WHEN)).toEqual({ kind: "allow" });
    expect(actual).toBe(DESTS[0]!.endpoint);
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

  it("**缺省等 30 秒,回话裹在围栏里照读**", async () => {
    // 一次模型调用 5 秒常常还没回话；回 JSON 时又很常包一层围栏。
    let asked = 0;
    const hook = promptHook(
      async (input) => {
        asked = input.timeoutMs;
        return '```json\n{"kind":"ask","why":"人看一眼"}\n```';
      },
      { instruction: "看看" },
    );
    expect(await hook(WHEN)).toEqual({ kind: "ask", why: "人看一眼" });
    expect(asked).toBe(30_000);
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
