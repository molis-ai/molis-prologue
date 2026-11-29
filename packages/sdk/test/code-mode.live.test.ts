import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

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
