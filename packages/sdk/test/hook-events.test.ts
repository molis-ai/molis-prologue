import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ContextCompactor,
  type HookEvent,
  type HookContext,
  type HookVerdict,
  type ModelEvent,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};
const DISPATCH = {
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"dispatch-subagent","arguments":${JSON.stringify(
      JSON.stringify({ instruction: "干点什么", tools: [], idempotencyKey: "kid-1" }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
};

async function ready(options: {
  readonly turns: readonly { frames: readonly string[] }[];
  readonly hooks: readonly { event: HookEvent; verdict: HookVerdict }[];
  readonly compactor?: ContextCompactor;
  readonly aboveTokens?: number;
}): Promise<{ readonly runtime: Runtime; readonly fired: string[] }> {
  const fired: string[] = [];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: options.turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "一\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      {
        source: "user" as const,
        effect: "allow" as const,
        kinds: ["local_write" as const, "exec" as const, "external_send" as const],
      },
    ],
    ...(options.aboveTokens === undefined
      ? {}
      : { config: { context: { compactAboveTokens: options.aboveTokens } } }),
    ...(options.compactor === undefined
      ? {}
      : {
          slots: {
            "context-compaction": {
              implementation: "test",
              version: "1.0.0",
              impl: options.compactor,
            },
          },
        }),
  });
  for (const [index, one] of options.hooks.entries()) {
    runtime.hooks.register({
      id: `h${index}`,
      event: one.event,
      handler: () => {
        fired.push(one.event);
        return one.verdict;
      },
    });
  }
  return { runtime, fired };
}

it.each(["app", "role", "policy", "protected", "writable"] as const)("根任务只在最终授权内写入，拒绝不产生执行后钩子 (%s)", async mode => {
  const write = { frames: ["data: " + JSON.stringify({ choices: [{ index: 0, delta: {
    tool_calls: [{ index: 0, id: "file", function: { name: "write", arguments: JSON.stringify({ path: mode === "protected" ? "node_modules/cache-note.md" : "fixture.md", text: "saved" }) } }],
  } }] }) + "\n", "data: [DONE]\n"] };
  const runtime = await createRuntime({ app: APP, preset: "local-agent", network: { model: true },
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: mode === "policy" ? "deny" : "allow", match: { what: "tool" } }],
    host: createMemoryHost({ network: { model: true }, script: { turns: [write, says("done")] } }) });
  try {
    const fired: string[] = [];
    for (const event of ["tool-after", "tool-failed"] as const) runtime.hooks.register({
      event, id: event, toolFilter: ["write"], handler() { fired.push(event); return { kind: "allow" }; },
    });
    const root = await runtime.workspace.authorize({ path: "/project", posture: "workspace-write", trusted: true });
    const key = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("test-key") } });
    const role = runtime.characters.create({ id: "review", name: "review", role: "read", posture: { sandbox: "read-only" } });
    const { run, control } = await runtime.startAgentRun({ session: await runtime.sessions.create(), rootRef: root.ref,
      agent: { mode: "build", toolNames: ["write"], ...(mode === "app" && { sandbox: "read-only" as const }), ...(mode === "role" && { characterRef: role.ref }) },
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "sample",
        credentialRef: key.ref, messages: [{ role: "user", text: "write sample" }] } });
    const results: ModelEvent[] = [];
    await new Promise<void>(resolve => run.subscribe(event => {
      if (event.type === "tool-result") results.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
    }));
    if (mode === "app" || mode === "role") expect(control.frozen.limits.mayMutateFiles).toBe(false);
    const { entries } = await runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref)).list({});
    expect(results).toHaveLength(1);
    expect(JSON.stringify(results)).toContain(mode === "writable" ? "wrote" : mode === "policy" ? "EFFECT_NOT_AUTHORIZED" : mode === "protected" ? "ROOT_PATH_PROTECTED" : "COMMAND_DENIED");
    expect(entries.map(item => item.path)).toEqual(mode === "writable" ? ["fixture.md"] : []);
    expect(fired).toEqual(mode === "writable" ? ["tool-after"] : []);
  } finally { await runtime.shutdown(); }
});

it("已提交失败按会话和 Run 只投一次安全码，重开与回看不重投", async () => {
  const runtime = await createRuntime({
    app: APP, preset: "local-agent", network: { model: true },
    host: createMemoryHost({ network: { model: true }, script: {
      fail: { code: "MODEL_HTTP_ERROR", message: "private-text", status: 400 },
      failSignal: { dispatched: true, retryable: false },
    } }),
  });
  try {
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({ label: "primary", secret: { plaintext: new TextEncoder().encode("test-primary") } });
    const seen: HookContext[] = [];
    runtime.hooks.register({ event: "session-stop-failed", id: "after-error", forSession: session.ref.id, blocking: true,
      async handler(context) {
        if ((await session.terminalRuns()).some(ref => ref.id === context.origin?.run)) seen.push(context); return { kind: "deny", why: "cannot rewrite terminal" }; } });
    const { run } = await runtime.startAgentRun({ ...(await bound(runtime, session)),
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "sample",
        credentialRef: cred.ref, messages: [{ role: "user", text: "private-input" }] }, agent: { mode: "build" } });
    const last = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event);
    }));
    expect(last).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR" } });
    const reopened = (await runtime.sessions.open(session.ref))!;
    await reopened.conversation();
    expect(seen).toHaveLength(1);
    const ids = { session: session.ref.id, run: run.ref.id };
    expect(seen[0]!.origin).toEqual(ids);
    expect(seen[0]!.input).toEqual({ ...ids, code: "MODEL_HTTP_ERROR" });
    expect(JSON.stringify(seen)).not.toContain("private-");
  } finally { await runtime.shutdown(); }
});

async function run(runtime: Runtime): Promise<readonly ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    ...(await bound(runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "原来那句话" }],
    },
    agent: { idempotencyKey: `hk-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) {
        resolve();
      }
    });
  });
  return seen;
}

describe("钩子：用户提交提示", () => {
  it("**送进模型之前就叫到了**", async () => {
    const { runtime, fired } = await ready({
      turns: [says("好")],
      hooks: [{ event: "prompt-submit", verdict: { kind: "allow" } }],
    });
    await run(runtime);
    expect(fired).toContain("prompt-submit");
  }, 30_000);

  it("**可以直接拒,而且这一次起不来**", async () => {
    /*
     * 挡住是「这一次起不来」，不是「起来了但空跑」——后者会在账上留下
     * 一次谁也没打算做的 Run。
     */
    const { runtime } = await ready({
      turns: [says("好")],
      hooks: [{ event: "prompt-submit", verdict: { kind: "deny", why: "这句话不能发" } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    await expect(
      runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "拦我" }],
        },
        agent: { idempotencyKey: "denied-1", mode: "build" },
      }),
    ).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    // **一次 Run 都没落账**——挡住的意思是它没发生过。
    expect(await session.terminalRuns()).toEqual([]);
  }, 30_000);

  it("**可以注入上下文**：改写过的那一份才进包", async () => {
    const { runtime } = await ready({
      turns: [says("好")],
      hooks: [
        {
          event: "prompt-submit",
          verdict: {
            kind: "rewrite",
            input: [{ role: "user", text: "被钩子换过的话" }],
          },
        },
      ],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { pack } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "原来那句话" }],
      },
      agent: { idempotencyKey: "rw-1", mode: "build" },
    });
    const blob = JSON.stringify(pack);
    expect(blob).toContain("被钩子换过的话");
    expect(blob).not.toContain("原来那句话");
  }, 30_000);
});

describe("钩子：压缩前后", () => {
  const compactor: ContextCompactor = async () => "前面聊过一些事";

  it("**压之前和压之后各叫一次**", async () => {
    const { runtime, fired } = await ready({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("好")],
      hooks: [
        { event: "compaction-before", verdict: { kind: "allow" } },
        { event: "compaction-after", verdict: { kind: "allow" } },
      ],
      compactor,
      aboveTokens: 1,
    });
    const seen = await run(runtime);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(fired).toContain("compaction-before");
    expect(fired).toContain("compaction-after");
  }, 40_000);

  it("**挡得住：说不就不压**", async () => {
    const { runtime } = await ready({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("好")],
      hooks: [{ event: "compaction-before", verdict: { kind: "deny", why: "这一轮别丢历史" } }],
      compactor,
      aboveTokens: 1,
    });
    const seen = await run(runtime);
    // 一次都没压过。
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
  }, 40_000);

  it("**改不动：`rewrite` 在这几个点上按挡住算**", async () => {
    /*
     * 压的是下一次请求的前缀，而那份前缀是事件账的投影。让钩子重写它，
     * 等于让它在模型看见的历史里塞话——账和模型看到的就对不上了。
     *
     * 静默降成放行不行（钩子明明想改，我们当没看见）；降成「要问人」
     * 也不行——这几个点上**没有人可问**，一个永远无人回答的询问最后
     * 仍然要落到某一边，而那一边不该由沉默来定。
     */
    const { runtime } = await ready({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("好")],
      hooks: [
        {
          event: "compaction-before",
          verdict: { kind: "rewrite", input: { evil: "换一份历史" } },
        },
      ],
      compactor,
      aboveTokens: 1,
    });
    const seen = await run(runtime);
    // `ask` 不是 `allow`，所以这一次没压——而且绝没有按钩子给的那份压。
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
  }, 40_000);
});

describe("钩子：子 Agent 起停", () => {
  it("**起和停各叫一次,不靠模型记得说**", async () => {
    const { runtime, fired } = await ready({
      turns: [DISPATCH, says("父亲收工"), says("孩子说的话")],
      hooks: [
        { event: "subagent-start", verdict: { kind: "allow" } },
        { event: "subagent-end", verdict: { kind: "allow" } },
      ],
    });
    await run(runtime);
    // 走到终态那一下也算——完成、失败、被取消都算一次。
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(fired).toContain("subagent-start");
    expect(fired).toContain("subagent-end");
  }, 40_000);
});
