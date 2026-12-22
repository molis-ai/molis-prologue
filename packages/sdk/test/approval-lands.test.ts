import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PolicyRule } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        input,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string) {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

function terminal(seen: readonly ModelEvent[]): ModelEvent | undefined {
  return seen.find((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled");
}

/**
 * 起一台 Runtime 跑一段脚本，**见一笔待批就点允许**，跑到终态为止。
 *
 * 这一册要看的是点头之后**东西真的动了没有**，所以每一笔都点允许；
 * 拒绝那条路单独一条用例。
 */
async function approving(input: {
  readonly turns: readonly { readonly frames: readonly string[] }[];
  readonly rules?: readonly PolicyRule[];
  readonly approvalPolicy?: { readonly tier: "ask-all" };
  readonly answer?: "allow" | "deny";
  /** 点允许时要不要「以后别再问」（记在这一会话）。 */
  readonly remember?: true;
  /** 开跑的模式。不给是 `build`。 */
  readonly mode?: string;
  readonly commands?: Readonly<Record<string, { readonly exitCode?: number; readonly stdout?: string }>>;
}) {
  const host = createMemoryHost({
    network: { model: true },
    script: { turns: input.turns },
    files: { "notes.md": "before\n" },
    ...(input.commands === undefined ? {} : { commands: input.commands }),
  });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(input.rules === undefined ? {} : { rules: input.rules }),
    ...(input.approvalPolicy === undefined ? {} : { approvalPolicy: input.approvalPolicy }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const asked: Awaiting[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "get this done" }],
    },
    agent: { idempotencyKey: `lands-${Math.random()}`, mode: input.mode ?? "build" },
  });
  run.subscribe((event) => {
    seen.push(event);
    if (event.type !== "awaiting-approval") {
      return;
    }
    asked.push(event);
    void (async () => {
      const now = await runtime.readClock();
      await runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: input.answer ?? "allow", ...(input.remember === true ? { remember: { scope: "session" as const } } : {}) });
    })();
  });
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (terminal(seen) !== undefined) {
        clearInterval(timer);
        resolve();
      }
    }, 5);
  });
  return {
    runtime,
    host,
    grant,
    seen,
    asked,
    terminal: terminal(seen),
    /** 盘上现在是什么。**这才是「落地了没有」的唯一答案。** */
    onDisk: (path: string) => host.readFile({ rootRef: grant.ref, path }),
    /** 工具回灌给模型的那几句。 */
    toolResults: () =>
      seen.flatMap((one) => (one.type === "tool-result" ? [one] : [])),
  };
}

describe("Runtime 的 `ask-all` 审批档：记住的批准和 App 的允许照样作数", () => {
  const twoWrites = [
    callTool("c1", "read", { path: "notes.md" }),
    callTool("c2", "write", { path: "notes.md", text: "one\n" }),
    callTool("c3", "read", { path: "notes.md" }),
    callTool("c4", "write", { path: "notes.md", text: "two\n" }),
    say("done"),
  ];

  it("本机写要问；人批过并记住之后，同一路径再写不再问", async () => {
    const it_ = await approving({ approvalPolicy: { tier: "ask-all" }, remember: true, turns: twoWrites });
    expect(it_.terminal?.type).toBe("completed");
    expect(it_.asked).toHaveLength(1);
    expect((await it_.onDisk("notes.md")).text).toBe("two\n");
  });

  it("App 的允许规则照样盖得住它：一次都不问", async () => {
    const it_ = await approving({
      approvalPolicy: { tier: "ask-all" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["notes.md"] } }],
      turns: twoWrites,
    });
    expect(it_.terminal?.type).toBe("completed");
    expect(it_.asked).toHaveLength(0);
    expect((await it_.onDisk("notes.md")).text).toBe("two\n");
  });
});

describe("批准之后那一笔真的落地", () => {
  it("**点了允许，文件内容真的变了**", async () => {
    /*
     * 之前这里是绿的但盘上没动：一次写被两层各准备一笔，人对着「叫
     * write 的工具」点了头，而真正执行的那笔看的是「notes.md 这条
     * 路径」——它自己再判一次，判出来是默认拒绝，没人知道。
     *
     * 所以断言看的是**盘上的字**，不是 Run 报没报 completed。
     */
    const it_ = await approving({
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
      turns: [
        callTool("c1", "read", { path: "notes.md" }),
        callTool("c2", "write", { path: "notes.md", text: "after\n" }),
        say("done"),
      ],
    });
    expect(it_.terminal?.type).toBe("completed");
    expect((await it_.onDisk("notes.md")).text).toBe("after\n");
  });

  it("一次写只问一次，**不是一层一次**", async () => {
    /*
     * 两笔的话人要点两次头，而第二笔在里面那层根本没有循环可停——
     * 它只会当场派出、报一句「还没授权」，同时在账上留下一笔谁也
     * 叫不醒的等待。
     */
    const it_ = await approving({
      // 「一律问」下两层都会想问，孤儿那一笔才露得出来。
      approvalPolicy: { tier: "ask-all" },
      turns: [
        callTool("c1", "read", { path: "notes.md" }),
        callTool("c2", "write", { path: "notes.md", text: "after\n" }),
        say("done"),
      ],
    });
    expect(it_.asked).toHaveLength(1);
    // 账上不留孤儿：批完就没有还开着的了。
    expect(await it_.runtime.restorePendings()).toHaveLength(0);
    expect((await it_.onDisk("notes.md")).text).toBe("after\n");
  });

  it("规则只按**路径**写也拦得住，不会被工具那一层的默认拒绝顶掉", async () => {
    /*
     * 「没有哪条规则提到 write 这个工具名」是**没意见**，不是拒绝。
     * 拿它当拒绝用的话，一套只按路径写的规则会把每一次写都拒掉——
     * 而人写这套规则的意思恰恰是「按路径决定」。
     */
    const it_ = await approving({
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: ["notes.md"] } }],
      turns: [
        callTool("c1", "read", { path: "notes.md" }),
        callTool("c2", "write", { path: "notes.md", text: "after\n" }),
        say("done"),
      ],
    });
    expect(it_.asked).toHaveLength(1);
    expect((await it_.onDisk("notes.md")).text).toBe("after\n");
  });

  it("`ask-always` 下点了允许，**命令真的跑了**", async () => {
    /*
     * 跑命令那一笔的主人也是工作区：它送进链的是可执行文件加 argv，
     * 硬拒绝名单比的正是这个形状。
     */
    const it_ = await approving({
      approvalPolicy: { tier: "ask-all" },
      commands: { echo: { exitCode: 0, stdout: "hi" } },
      turns: [callTool("c1", "run-command", { executable: "echo", argv: ["hi"] }), say("done")],
    });
    expect(it_.terminal?.type).toBe("completed");
    expect(it_.asked).toHaveLength(1);
    /*
     * `hi` 只可能来自 Host 那条脚本。没跑的话回的是 `exit 127 / not
     * found`，或者干脆是一句「还没授权」。
     */
    const ran = it_.toolResults().find((one) => one.name === "run-command");
    expect(ran?.text).toContain("exit 0");
    expect(ran?.text).toContain("hi");
  });

  it("一条规则都没有时，本机写按同域默认放行：不问人，只写一次", async () => {
    /*
     * 门交给主人之后，工具那一层对没提到的名字是**没意见**；路径那一层没有规则提到它，
     * 落到同域默认放行（`scope_default`）。硬拒绝表和地板照样排在它前面。
     */
    const it_ = await approving({
      turns: [
        callTool("c1", "read", { path: "notes.md" }),
        callTool("c2", "write", { path: "notes.md", text: "after\n" }),
        say("done"),
      ],
    });
    expect(it_.asked).toHaveLength(0);
    expect((await it_.onDisk("notes.md")).text).toBe("after\n");
    expect(it_.toolResults().some((one) => one.text.includes("EFFECT_NOT_AUTHORIZED"))).toBe(false);
  });

  it("**拒绝就零写入**，而且说得清是被挡了", async () => {
    const it_ = await approving({
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
      answer: "deny",
      turns: [
        callTool("c1", "read", { path: "notes.md" }),
        callTool("c2", "write", { path: "notes.md", text: "after\n" }),
        say("done"),
      ],
    });
    expect((await it_.onDisk("notes.md")).text).toBe("before\n");
    expect(it_.toolResults().some((one) => one.text.includes("EFFECT_NOT_AUTHORIZED"))).toBe(true);
  });

  /*
   * A model told "policy blocked it" for a person's own "no" asks that person to lift the policy. A file write
   * and a command are refused in different places; both hand the model the same sentence.
   */
  it.each([
    ["write", { path: "notes.md", text: "after\n" }],
    ["run-command", { executable: "echo", argv: ["hi"] }],
  ])("a person's refusal of %s reads as theirs, never as a policy block or an internal reason code", async (name, input) => {
    const it_ = await approving({
      approvalPolicy: { tier: "ask-all" },
      answer: "deny",
      turns: [callTool("c1", "read", { path: "notes.md" }), callTool("c2", name, input), say("done")],
    });
    expect(it_.asked).toHaveLength(1);
    expect(it_.toolResults()[1]).toMatchObject({
      name,
      outcome: "failed",
      errorCode: "EFFECT_NOT_AUTHORIZED",
      deniedBy: "person",
      text: "EFFECT_NOT_AUTHORIZED: Nothing was executed. The person declined this action. It was their own decision, not a policy or sandbox limit.",
    });
    expect((await it_.onDisk("notes.md")).text).toBe("before\n");
  });

  it("无策略规则时，tool-before 钩子返回 ask 把有主人的那一笔收紧成待批：钩子只能加严，人拒绝就零写入", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          callTool("c1", "read", { path: "notes.md" }),
          callTool("c2", "write", { path: "notes.md", text: "after\n" }),
          say("done"),
        ],
      },
      files: { "notes.md": "before\n" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    runtime.hooks.register({
      id: "ask-hook",
      event: "tool-before",
      handler: (event) => (event.toolName === "write" ? { kind: "ask", why: "hook asks" } : { kind: "allow" }),
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "edit notes" }],
      },
      agent: { idempotencyKey: "hook-ask-tightens", mode: "build" },
    });
    run.subscribe((event) => {
      seen.push(event);
      if (event.type !== "awaiting-approval") return;
      void (async () => {
        await runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "deny" });
      })();
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (terminal(seen) !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    expect(seen.filter((one) => one.type === "awaiting-approval")).toHaveLength(1);
    expect((await host.readFile({ rootRef: grant.ref, path: "notes.md" })).text).toBe("before\n");
    expect(seen.some((one) => one.type === "tool-result" && one.text.includes("EFFECT_NOT_AUTHORIZED"))).toBe(true);
    await runtime.shutdown();
  });
});
