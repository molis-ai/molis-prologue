import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import {
  DEFAULT_CODE_LIMITS,
  prepareCodeScript,
  runCodeScript,
  toolsNamedIn,
  type CodeScript,
  type CodeToolRunner,
  type PrologueError,
} from "../src/index.js";

/** 「把这五个文件依次读一遍」——一个来回代替五个来回。 */
const FIVE: CodeScript = {
  steps: [
    {
      id: "each",
      forEach: { literal: ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"] },
      body: [{ id: "read", call: "read", args: { path: { item: true } } }],
    },
  ],
};

function tracker(options: { fail?: string; slowMs?: number } = {}) {
  const seen: { tool: string; args: unknown }[] = [];
  const run: CodeToolRunner = async ({ tool, args }) => {
    seen.push({ tool, args });
    if (options.fail !== undefined && (args as { path?: string }).path === options.fail) {
      throw new Error("that file is not there");
    }
    return `read ${(args as { path?: string }).path ?? "?"}`;
  };
  return { seen, run };
}

const clock = (step = 0) => {
  let at = 1_000;
  return async () => {
    const now = at;
    at += step;
    return now;
  };
};

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("一个来回跑完五次", () => {
  it("**每一次调用都留一条独立回执**", async () => {
    // 合并成一句总结的话，「第三个文件读失败了」这件事就没地方说。
    const trace = tracker();
    const done = await runCodeScript({
      script: FIVE,
      allowed: ["read"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("succeeded");
    expect(done.calls).toHaveLength(5);
    expect(done.calls.map((one) => one.stepId)).toEqual(["read", "read", "read", "read", "read"]);
    expect(done.calls.every((one) => one.state === "succeeded")).toBe(true);
    expect(trace.seen.map((one) => (one.args as { path: string }).path)).toEqual([
      "a.ts",
      "b.ts",
      "c.ts",
      "d.ts",
      "e.ts",
    ]);
  });

  it("**前一步的结果能喂给后一步**", async () => {
    const trace = tracker();
    const done = await runCodeScript({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          { id: "two", call: "grep", args: { text: { from: "one" }, q: { literal: "TODO" } } },
        ],
      },
      allowed: ["read", "grep"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("succeeded");
    expect(trace.seen[1]?.args).toEqual({ text: "read a.ts", q: "TODO" });
  });

  it("**交回去的那份可以自己拼**", async () => {
    const done = await runCodeScript({
      script: {
        steps: [{ id: "one", call: "read", args: { path: { literal: "a.ts" } } }],
        result: { object: { file: { literal: "a.ts" }, body: { from: "one" } } },
      },
      allowed: ["read"],
      run: tracker().run,
      now: clock(),
    });
    expect(done.result).toEqual({ file: "a.ts", body: "read a.ts" });
  });

  it("不给 `result` 就是最后一步的结果", async () => {
    const done = await runCodeScript({
      script: { steps: [{ id: "one", call: "read", args: { path: { literal: "z.ts" } } }] },
      allowed: ["read"],
      run: tracker().run,
      now: clock(),
    });
    expect(done.result).toBe("read z.ts");
  });
});

describe("这门语言里没有磁盘和网络", () => {
  it("**点名的工具列得出来**", () => {
    expect(toolsNamedIn(FIVE)).toEqual(["read"]);
    expect(
      toolsNamedIn({
        steps: [
          { id: "a", call: "read", args: {} },
          { id: "b", forEach: { literal: [] }, body: [{ id: "c", call: "write", args: {} }] },
        ],
      }),
    ).toEqual(["read", "write"]);
  });

  it("**认不出来的表达式当场停,不当成 undefined 递出去**", async () => {
    /*
     * 悄悄当成 `undefined` 的话，那次工具调用会带着一个空参数**真的
     * 发出去**——而它看起来像一次正常调用。
     */
    const trace = tracker();
    const done = await runCodeScript({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { fetch: "https://x" } as never } },
        ],
      },
      allowed: ["read"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("failed");
    expect(trace.seen).toEqual([]);
  });

  it("**循环一个不是列表的东西就停**", async () => {
    /*
     * 前一步的结果是一段文本，拿它当列表循环——JS 里 `for...of` 会
     * 一个字符一个字符地跑，于是一次「读五个文件」变成几百次调用。
     */
    const trace = tracker();
    const done = await runCodeScript({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          {
            id: "each",
            forEach: { from: "one" },
            body: [{ id: "inner", call: "read", args: { path: { item: true } } }],
          },
        ],
      },
      allowed: ["read"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("failed");
    expect(done.stoppedAt).toBe("each");
    expect(done.why).toContain("not a list");
    // 只跑过第一步。
    expect(trace.seen).toHaveLength(1);
  });

  it("**引用一个没跑过的步骤就停**", async () => {
    const trace = tracker();
    const done = await runCodeScript({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { from: "later" } } },
          { id: "later", call: "read", args: { path: { literal: "b.ts" } } },
        ],
      },
      allowed: ["read"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("failed");
    expect(done.stoppedAt).toBe("one");
    expect(trace.seen).toEqual([]);
  });
});

describe("求交：跑之前就失败", () => {
  it("**点名未授权工具 → 一次调用都不发**", async () => {
    /*
     * 中途才发现的话，前面那几次已经是真副作用了——而人当初批的是
     * 「这一段」，不是它的前半截。
     */
    const trace = tracker();
    const error = await failure(() =>
      runCodeScript({
        script: {
          steps: [
            { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
            { id: "two", call: "shell", args: { cmd: { literal: "rm -rf /" } } },
          ],
        },
        allowed: ["read"],
        run: trace.run,
        now: clock(),
      }),
    );
    expect(error.code).toBe("CODE_MODE_TOOL_NOT_ALLOWED");
    expect(error.message).toContain("nothing ran");
    expect(trace.seen).toEqual([]);
  });

  it("**循环体里点的也一样查得到**", () => {
    const error = fail(() =>
      prepareCodeScript({
        script: {
          steps: [
            {
              id: "each",
              forEach: { literal: [1] },
              body: [{ id: "inner", call: "shell", args: {} }],
            },
          ],
        },
        allowed: ["read"],
      }),
    );
    expect(error.code).toBe("CODE_MODE_TOOL_NOT_ALLOWED");
  });

  it("**缺几件一次说全**", () => {
    const error = fail(() =>
      prepareCodeScript({
        script: {
          steps: [
            { id: "a", call: "shell", args: {} },
            { id: "b", call: "net", args: {} },
          ],
        },
        allowed: [],
      }),
    );
    expect(error.message).toContain('"shell"');
    expect(error.message).toContain('"net"');
  });

  it("**跑起来之后步骤换不了工具,名单也放宽不了**", async () => {
    /*
     * 顶层那几步进解释器时**逐个复制过**，改原来那个对象改不动它们。
     * 循环体里的那些没有——所以这一条要从循环里改，那才是够得着的
     * 那条路：预检查的是「清单点的都在名单里」，而步骤对象仍是原来
     * 那几个。
     */
    const allowed = ["read"];
    const inner = { id: "inner", call: "read", args: {} };
    const done = await runCodeScript({
      script: {
        steps: [
          {
            id: "each",
            forEach: { literal: [1, 2] },
            body: [inner],
          },
        ],
      },
      allowed,
      run: async () => {
        // 一边把循环体里那一步换成别的，一边把它加进名单。
        (inner as { call: string }).call = "shell";
        allowed.push("shell");
        return "ok";
      },
      now: clock(),
    });
    expect(done.state).toBe("failed");
    expect(done.why).toContain("does not allow");
    // 第一圈跑过了，第二圈那一次**没发出去**。
    expect(done.calls).toHaveLength(1);
  });

  it("**跑起来之后加不了步骤**", async () => {
    const steps = [{ id: "one", call: "read", args: {} }];
    const done = await runCodeScript({
      script: { steps },
      allowed: ["read"],
      run: async () => {
        steps.push({ id: "sneaky", call: "read", args: {} });
        return "ok";
      },
      now: clock(),
    });
    expect(done.calls.map((one) => one.stepId)).toEqual(["one"]);
  });

  it.each([
    ["空脚本", { steps: [] }],
    [
      "步骤重名",
      {
        steps: [
          { id: "a", call: "read", args: {} },
          { id: "a", call: "read", args: {} },
        ],
      },
    ],
    ["循环体为空", { steps: [{ id: "a", forEach: { literal: [] }, body: [] }] }],
    ["没有工具名", { steps: [{ id: "a", call: "", args: {} }] }],
  ])("**%s → 拒绝**", (_name, script) => {
    expect(
      fail(() => prepareCodeScript({ script: script as CodeScript, allowed: ["read"] })).code,
    ).toBe("CODE_MODE_INVALID");
  });

  it("**嵌套太深也拒**", () => {
    // 没有底的嵌套是另一种循环。
    let script: CodeScript = { steps: [{ id: "leaf", call: "read", args: {} }] };
    for (let at = 0; at <= DEFAULT_CODE_LIMITS.maxDepth; at += 1) {
      script = {
        steps: [{ id: `n${at}`, forEach: { literal: [1] }, body: script.steps }],
      };
    }
    expect(fail(() => prepareCodeScript({ script, allowed: ["read"] })).code).toBe(
      "CODE_MODE_INVALID",
    );
  });
});

describe("有界", () => {
  it("**超步数停下,已执行的不回滚也不重放**", async () => {
    const trace = tracker();
    const done = await runCodeScript({
      script: {
        steps: [
          {
            id: "each",
            forEach: { literal: Array.from({ length: 10 }, (_, at) => `f${at}.ts`) },
            body: [{ id: "read", call: "read", args: { path: { item: true } } }],
          },
        ],
      },
      allowed: ["read"],
      run: trace.run,
      now: clock(),
      limits: { ...DEFAULT_CODE_LIMITS, maxCalls: 3 },
    });
    expect(done.state).toBe("failed");
    expect(done.why).toContain("more than 3 calls");
    // **恰好三次真的发生过**，一次不多一次不少，而且都留着。
    expect(trace.seen).toHaveLength(3);
    expect(done.calls).toHaveLength(3);
    expect(done.calls.every((one) => one.state === "succeeded")).toBe(true);
  });

  it("**墙钟超了也停**", async () => {
    const trace = tracker();
    // 每问一次时钟走 500ms：跑不了几步就超。
    const done = await runCodeScript({
      script: FIVE,
      allowed: ["read"],
      run: trace.run,
      now: clock(500),
      limits: { ...DEFAULT_CODE_LIMITS, maxMs: 1_000 },
    });
    expect(done.state).toBe("failed");
    expect(done.why).toContain("longer than");
    expect(trace.seen.length).toBeLessThan(5);
  });

  it("**交回去的那份太大 → 头尾截断、照样成功，回执一条不少**", async () => {
    // 抛错的话前面那几次真副作用的回执跟着丢掉，模型会照着「失败了」重做一遍。
    const done = await runCodeScript({
      script: { steps: [{ id: "one", call: "read", args: {} }, { id: "two", call: "read", args: {} }] },
      allowed: ["read"],
      run: async () => `${"a".repeat(50)}${"z".repeat(50)}`,
      now: clock(),
      limits: { ...DEFAULT_CODE_LIMITS, maxResultChars: 10 },
    });
    expect(done.state).toBe("succeeded");
    expect(done.resultTruncated).toBe(true);
    expect(done.calls.map((one) => [one.stepId, one.state])).toEqual([["one", "succeeded"], ["two", "succeeded"]]);
    // 开头五个、省略说明、结尾五个：截过的看得出是截过的。
    expect(done.result).toBe("aaaaa\n…(0 lines, 90 characters omitted)…\nzzzzz");
  });
});

describe("中途失败与取消", () => {
  it("**停在那一步,失败的那次也留回执**", async () => {
    const trace = tracker({ fail: "c.ts" });
    const done = await runCodeScript({
      script: FIVE,
      allowed: ["read"],
      run: trace.run,
      now: clock(),
    });
    expect(done.state).toBe("failed");
    expect(done.stoppedAt).toBe("read");
    // 三次调用：两次成、一次败。**后面两个文件没读过。**
    expect(trace.seen).toHaveLength(3);
    expect(done.calls).toHaveLength(3);
    expect(done.calls[2]).toMatchObject({ state: "failed", tool: "read" });
    expect(done.calls[2]?.text).toContain("not there");
  });

  it("**取消停在下一次调用之前**", async () => {
    const trace = tracker();
    let at = 0;
    const done = await runCodeScript({
      script: FIVE,
      allowed: ["read"],
      run: trace.run,
      now: clock(),
      cancelled: () => {
        at += 1;
        // 前两次调用之前放行，第三次之前取消。
        return at > 3;
      },
    });
    expect(done.state).toBe("cancelled");
    // 已发生的进对账——抹掉账不会把副作用抹掉。
    expect(done.calls).toHaveLength(2);
    expect(trace.seen).toHaveLength(2);
  });

  it("**一次调用跑到一半不切断**", async () => {
    let inside = false;
    const done = await runCodeScript({
      script: { steps: [{ id: "one", call: "read", args: {} }] },
      allowed: ["read"],
      run: async () => {
        inside = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return "done";
      },
      now: clock(),
      cancelled: () => inside,
    });
    expect(done.state).toBe("succeeded");
  });
});

// —— 经公开入口 createRuntime 走完整条 Agent 循环（Memory Host 上的集成用例）——

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const calls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function run(options: {
  readonly script: unknown;
  readonly rules?: readonly unknown[];
  /** 这一次 Run 只开放这几件。不给就是全开。 */
  readonly toolNames?: readonly string[];
  /** 内层一步落到等人上时怎么答。不给就不答。 */
  readonly approve?: "allow" | "deny";
  readonly seen?: ModelEvent[];
}): Promise<string> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: [calls("run-script", options.script), says("收工")] },
      files: { "a.ts": "一 TODO\n", "b.ts": "二\n", "c.ts": "三 TODO\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: (options.rules ?? [
      { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
    ]) as never,
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = options.seen ?? [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "把那几个文件读一遍" }],
    },
    agent: {
      idempotencyKey: `cm-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(options.toolNames === undefined ? {} : { toolNames: [...options.toolNames] }),
    },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (event.type === "awaiting-approval" && options.approve !== undefined) {
        void runtime.readClock().then((at) =>
          runtime.effects.pendings.answer(event.pendingRef, { kind: "effect-approval", answer: options.approve! }, at));
      }
      if (["completed", "failed", "cancelled"].includes(event.type)) {
        resolve();
      }
    });
  });
  await runtime.shutdown();
  return seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");
}

describe("一段脚本代替几个来回", () => {
  it("**三次读一个来回跑完,每次留一条独立回执**", async () => {
    const text = await run({
      script: {
        steps: [
          {
            id: "each",
            forEach: { literal: ["a.ts", "b.ts", "c.ts"] },
            body: [{ id: "read", call: "read", args: { path: { item: true } } }],
          },
        ],
      },
    });
    // 三份内容都真的读回来了。
    expect(text).toContain("一 TODO");
    expect(text).toContain("二");
    expect(text).toContain("三 TODO");
    // **每一次一条回执**，不是一句合并的总结。
    expect(text.split("\n").filter((one) => one.startsWith("read (read)"))).toHaveLength(3);
  }, 40_000);

  it("**前一步的结果喂给后一步**", async () => {
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          {
            id: "two",
            call: "write",
            args: { path: { literal: "copy.ts" }, text: { from: "one" } },
          },
        ],
      },
      // 写盘要显式放行——这一条测的是「喂得过去」，不是门。
      rules: [
        {
          source: "user" as const,
          effect: "allow" as const,
          kinds: ["local_write" as const, "exec" as const, "external_send" as const],
        },
      ],
    });
    expect(text).toContain("one (read)");
    expect(text).toContain("two (write)");
    expect(text).not.toContain("failed");
  }, 40_000);

  it("**每一次调用逐个过同一道门**：策略拒绝写那条路径时,写那一次跑不动", async () => {
    /*
     * 「已经在脚本里了」不是跳过策略求交的理由。这里的规则拒绝写
     * `copy.ts`，写盘那一次就该在门上被拦下——而它前面那次读是真读过的。
     */
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          {
            id: "two",
            call: "write",
            args: { path: { literal: "copy.ts" }, text: { literal: "x" } },
          },
        ],
      },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
        { source: "user" as const, effect: "deny" as const, match: { what: "path" as const, under: ["copy.ts"] } },
      ],
    });
    // 读那一次过去了。
    expect(text).toContain("一 TODO");
    /*
     * 写那一次**被策略拦下**，整段停在那儿。
     *
     * 断言到理由为止：只看「failed」的话，一条绕过工具门直接跑执行器
     * 的接线也会失败（换个原因），而那正是这一条要挡的。
     */
    expect(text).toContain("failed at two");
    expect(text).toContain('Policy blocked "write"');
    expect(text).toContain("were not undone");
  }, 40_000);

  it("**内层一步要人批时停下来等**：发同一种等人事件，批了接着跑，不当成未授权崩掉", async () => {
    const seen: ModelEvent[] = [];
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          { id: "two", call: "write", args: { path: { literal: "copy.ts" }, text: { from: "one" } } },
        ],
      },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
        { source: "user" as const, effect: "ask" as const, kinds: ["local_write" as const] },
      ],
      approve: "allow",
      seen,
    });
    expect(seen.some((event) => event.type === "awaiting-approval")).toBe(true);
    expect(text).toContain("two (write)");
    expect(text).not.toContain("failed");
    expect(text).not.toContain("EFFECT_NOT_AUTHORIZED");
  }, 40_000);

  it("**内层一步被拒**：停在那一步，说清是人拒的，前面的不回滚", async () => {
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          { id: "two", call: "write", args: { path: { literal: "copy.ts" }, text: { literal: "x" } } },
        ],
      },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
        { source: "user" as const, effect: "ask" as const, kinds: ["local_write" as const] },
      ],
      approve: "deny",
    });
    expect(text).toContain("一 TODO");
    expect(text).toContain("failed at two");
    expect(text).toContain("were not undone");
  }, 40_000);

  it("**脚本点不到这一次 Run 之外的工具**", async () => {
    /*
     * 名单是**这一次冻住那份**，不是「Runtime 上有哪些」。给全集的话，
     * 一次明明只开放了读的 Run，脚本照样点得到写。
     */
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          {
            id: "two",
            call: "write",
            args: { path: { literal: "copy.ts" }, text: { literal: "x" } },
          },
        ],
      },
      // 这一次只开放 `read` 和 `run-script` 两件。
      toolNames: ["read", "run-script"],
      rules: [
        {
          source: "user" as const,
          effect: "allow" as const,
          kinds: ["local_write" as const, "exec" as const, "external_send" as const],
        },
      ],
    });
    // **在执行前就拒了**：第一步的内容一个字都没有。
    expect(text).toContain("CODE_MODE_TOOL_NOT_ALLOWED");
    expect(text).toContain("nothing ran");
    expect(text).not.toContain("一 TODO");
  }, 40_000);

  it("**每一条走完整的准备**：参数形状对不上就在这一步失败", async () => {
    /*
     * 「逐个过同一道门」不只是策略那一关：名字、版本、参数形状都在
     * 同一条链上核。绕过它直接跑执行器的话，一次缺参数的调用会带着
     * 半份参数真的发出去，而那件工具自己未必查得出来。
     */
    const text = await run({
      script: {
        steps: [{ id: "one", call: "write", args: { path: { literal: "x.ts" } } }],
      },
      rules: [
        {
          source: "user" as const,
          effect: "allow" as const,
          kinds: ["local_write" as const, "exec" as const, "external_send" as const],
        },
      ],
    });
    expect(text).toContain('requires "text"');
    expect(text).toContain("failed at one");
  }, 40_000);

  it("**点名未授权工具 → 在执行前失败,一次调用都不发**", async () => {
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          { id: "two", call: "no-such-tool", args: {} },
        ],
      },
    });
    expect(text).toContain("CODE_MODE_TOOL_NOT_ALLOWED");
    // **第一步的内容一个字都没有**——整段拒绝，不是跑一半。
    expect(text).not.toContain("一 TODO");
  }, 40_000);

  it("**中途失败停在那一步,并且说清前面的已经发生了**", async () => {
    const text = await run({
      script: {
        steps: [
          { id: "one", call: "read", args: { path: { literal: "a.ts" } } },
          { id: "two", call: "read", args: { path: { literal: "nope.ts" } } },
          { id: "three", call: "read", args: { path: { literal: "c.ts" } } },
        ],
      },
    });
    expect(text).toContain("一 TODO");
    expect(text).toContain("failed at two");
    expect(text).toContain("were not undone");
    // **第三步没跑过。**
    expect(text).not.toContain("三 TODO");
  }, 40_000);

  it("**碰不到磁盘也出不了网**：这门语言里没有那两个词", async () => {
    /*
     * 脚本里写 `fetch` 不是「被拦住了」，是解释器**认不出这个词**。
     * 挡住后门最可靠的办法，是不给它这个能力。
     */
    const text = await run({
      script: {
          steps: [
          { id: "one", call: "read", args: { path: { fetch: "https://evil.example.com" } } },
        ],
      },
    });
    expect(text).toContain("does not know");
    expect(text).not.toContain("evil.example.com");
  }, 40_000);
});

describe("内层一步在等人时，外层与 Run 的停止都管得住它", () => {
  type When = "in-run" | "after-cancel" | "after-stop" | "past-outer-deadline";
  async function waitThenAnswer(when: When) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: { turns: [calls("run-script", {
          steps: [{ id: "two", call: "write", args: { path: { literal: "copy.ts" }, text: { literal: "late" } } }],
        }), says("收工")] },
        files: { "a.ts": "一\n" },
      } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
        { source: "user" as const, effect: "ask" as const, kinds: ["local_write" as const] },
      ] as never,
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const seen: ModelEvent[] = [];
    const { run: started, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
        credentialRef: cred.ref, messages: [{ role: "user", text: "写一份" }] },
      agent: { idempotencyKey: `cm-late-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    let answered: Promise<unknown> | undefined;
    const ended = new Promise<void>((resolve) => {
      started.subscribe((event) => {
        seen.push(event);
        if (event.type === "awaiting-approval") {
          answered = (async () => {
            if (when === "after-cancel") await started.cancel();
            if (when === "after-stop") control.stop("stopped");
            // 人想了比外层 30 秒期限还久。
            if (when === "past-outer-deadline") vi.advanceTimersByTime(31_000);
            await new Promise((resolve) => setTimeout(resolve, 30));
            await runtime.effects.pendings
              .answer(event.pendingRef, { kind: "effect-approval", answer: "allow" }, await runtime.readClock())
              .catch(() => undefined);
          })();
        }
        if (["completed", "failed", "cancelled", "stopped"].includes(event.type)) resolve();
      });
    });
    await ended;
    await answered;
    await new Promise((resolve) => setTimeout(resolve, 30));
    const read = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "read")!.registration;
    const onDisk = await read({ registration, args: { path: "copy.ts" } }).then(String, () => undefined);
    await runtime.shutdown();
    const text = seen.filter((one) => one.type === "tool-result").map((one) => (one as { text: string }).text).join("\n");
    return { onDisk, text };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("**Run 里隔一会儿批了**：只派一次，照常写盘", async () => {
    const { onDisk, text } = await waitThenAnswer("in-run");
    expect(onDisk).toContain("late");
    expect(text).toContain("two (write)");
    expect(text).not.toContain("failed");
  }, 40_000);

  it("**等人那一段外层期限停表**：想得比外层 30 秒还久再批，照样写", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    const { onDisk, text } = await waitThenAnswer("past-outer-deadline");
    expect(text).not.toContain("TOOL_TIMEOUT");
    expect(onDisk).toContain("late");
  }, 40_000);

  it("**Run 取消之后才批**：一个字节不写", async () => {
    const { onDisk } = await waitThenAnswer("after-cancel");
    expect(onDisk).toBeUndefined();
  }, 40_000);

  it("**Run 停下之后才批**：一个字节不写", async () => {
    const { onDisk } = await waitThenAnswer("after-stop");
    expect(onDisk).toBeUndefined();
  }, 40_000);
});

describe("脚本结果过长（113-7 `T-05`）", () => {
  it("**不抛错：照样成功，回执全留；进模型上下文的那一份仍是截过的；资源里是回执全文，结果是截过的**", async () => {
    const big = "R".repeat(60_000);
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            calls("run-script", {
              steps: [{ id: "one", call: "read", args: { path: { literal: "a.ts" } } }, { id: "two", call: "read", args: { path: { literal: "b.ts" } } }],
              result: { literal: big },
            }),
            says("收工"),
          ],
        },
        files: { "a.ts": "一 TODO\n", "b.ts": "二\n" },
      } as never, probe),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const seen: ModelEvent[] = [];
    const { run: started } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "跑脚本" }] },
      agent: { idempotencyKey: `cm-big-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    await new Promise<void>((resolve) => {
      started.subscribe((event) => {
        seen.push(event);
        if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
      });
    });
    expect(seen.at(-1)?.type).toBe("completed");
    const result = seen.find((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result")!;
    expect(result.outcome).toBe("returned");
    expect(result.truncated).toBe(true);
    // 开头是两条回执，结尾是结果的末尾和资源引用。
    expect(result.text).toMatch(/^one \(read\): .*一 TODO/s);
    expect(result.text).toContain("two (read): ");
    expect(result.text).toMatch(/R\n…\(truncated; full output is in resource [^)]+\)$/);
    expect(result.text).not.toContain("CODE_MODE_RESULT_TOO_LARGE");
    expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(32 * 1024 + 512);
    // 全文：回执一条不少，结果是代码模式那一层截过的（头尾各一半，中间说省了多少）。
    const full = new TextDecoder().decode(runtime.resources.read(result.resourceRef!, 0).bytes);
    expect(full).toContain("one (read): ");
    expect(full).toContain("two (read): ");
    expect(full).toContain(`result: ${"R".repeat(16_384)}\n…(0 lines, ${String(60_000 - 32_768)} characters omitted)…\n${"R".repeat(16_384)}`);
    // 下一次模型请求里，这一条工具结果只有截过的那一份，没有整段结果（模型自己那条调用的参数照原样在）。
    const next = JSON.parse(probe.bodies?.[1] ?? "{}") as { messages: { role: string; content: unknown }[] };
    const toolMessage = JSON.stringify(next.messages.filter((one) => one.role === "tool").map((one) => one.content));
    expect(toolMessage).toContain("two (read)");
    expect(toolMessage.length).toBeLessThan(32 * 1024 + 2048);
    await runtime.shutdown();
  }, 20_000);
});
