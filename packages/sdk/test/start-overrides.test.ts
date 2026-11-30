import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueError, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const MEMORY_POLICY = {
  version: 1,
  preset: "manual" as const,
  taxonomy: {
    version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "habit", label: "Habit" }], default: "habit" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" as const }], default: "lasting" },
  },
  matrix: {
    default: {
      actions: ["write", "approve", "read"] as const,
      formation: [] as const,
      read: { modes: ["explicit", "task"] as const },
      write: { classes: { scenes: ["coding"] } },
    },
  },
};
const SAYS_OK = {
  turns: [{ frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] }],
};

async function ready(): Promise<{
  runtime: Runtime;
  credentialRef: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: SAYS_OK, files: { "a.ts": "export const a = 1;\n" } }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    config: { memory: MEMORY_POLICY },
    memoryAuthority: {
      defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" },
      authorize: async () => ({ allowed: true }),
    },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, credentialRef: cred.ref, rootRef: grant.ref };
}

async function start(
  ctx: Awaited<ReturnType<typeof ready>>,
  agent: Parameters<Runtime["startAgentRun"]>[0]["agent"],
) {
  return ctx.runtime.startAgentRun({
    session: await ctx.runtime.sessions.create(),
    rootRef: ctx.rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: ctx.credentialRef,
      messages: [{ role: "user", text: "hi" }],
    },
    agent,
  });
}

function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  return run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );
}

describe("开始时的精确覆盖", () => {
  it("沙箱档三层求最严，写宽的不生效而是失败", async () => {
    const ctx = await ready();
    // 一次开跑写 `danger-full-access` 不该把 Runtime 的档位顶掉。
    const wide = await failure(() =>
      start(ctx, { idempotencyKey: "s1", mode: "plan", sandbox: "danger-full-access" }),
    );
    expect(wide.code).toBe("AGENT_START_WIDENS_ACCESS");
    // 写更严的可以。
    const ok = await start(ctx, { idempotencyKey: "s2", mode: "plan", sandbox: "read-only" });
    expect(ok.run).toBeDefined();
  });

  it("记忆只能关不能开", async () => {
    const ctx = await ready();
    // 默认执行者不读记忆；一次开跑要求读，那是扩权。
    const widened = await failure(() =>
      start(ctx, { idempotencyKey: "m1", mode: "plan", memory: { recall: true } }),
    );
    expect(widened.code).toBe("AGENT_START_WIDENS_ACCESS");
    // 关掉是收紧，随时可以。
    expect(
      (await start(ctx, { idempotencyKey: "m2", mode: "plan", memory: { recall: false } })).run,
    ).toBeDefined();
  });

  it("点了不存在的 Skill / 护栏 / 挂载，直接失败", async () => {
    const ctx = await ready();
    // 静默忽略会让人以为它在名单里，而「以为在名单里」最难查。
    for (const [key, agent] of [
      ["k1", { skillNames: ["nope@1"] }],
      ["k2", { guardrailNames: ["nope"] }],
      ["k3", { mount: { sources: ["nope"] } }],
      ["k4", { mount: { artifacts: ["nope"] } }],
      ["k5", { mcpConnections: ["nope"] }],
    ] as const) {
      const failed = await failure(() =>
        start(ctx, { idempotencyKey: key, mode: "plan", ...agent }),
      );
      expect(failed.code).toBe("AGENT_START_WIDENS_ACCESS");
    }
  });

  it("什么都不写就不额外收窄", async () => {
    const ctx = await ready();
    const { pack } = await start(ctx, { idempotencyKey: "d1", mode: "plan" });
    expect(pack.items.length).toBeGreaterThan(0);
  });
});

describe("幂等提交", () => {
  it("同键同内容只提交一次解析，第二次拿回同一份", async () => {
    const ctx = await ready();
    const one = await start(ctx, { idempotencyKey: "same", mode: "plan" });
    const two = await start(ctx, { idempotencyKey: "same", mode: "plan" });
    // 两次跑的是同一份配方——回执不可改。
    expect(two.pack.fingerprint).toBe(one.pack.fingerprint);
  });

  it("同键不同内容必须冲突", async () => {
    const ctx = await ready();
    await start(ctx, { idempotencyKey: "clash", mode: "plan" });
    // 一个被复用的幂等键要是能带进另一套权限，幂等就成了换配方的入口。
    const failed = await failure(() =>
      start(ctx, { idempotencyKey: "clash", mode: "build", sandbox: "read-only" }),
    );
    expect(failed.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
  });

  it("同键同内容，有根和没根是两次不同的开始，必须冲突", async () => {
    const ctx = await ready();
    await start(ctx, { idempotencyKey: "rooted-then-not", mode: "plan" });
    const failed = await failure(() =>
      start({ ...ctx, rootRef: undefined as never }, { idempotencyKey: "rooted-then-not", mode: "plan" }),
    );
    expect(failed.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
  });

  it("崩溃重启后，按同一个键还找得回那次解析", async () => {
    // 落盘的是**解析结果**：Run 活在内存里，重启复活不了；而「这个键
    // 当初解析成了什么」是该落盘的。
    const host = createMemoryHost({ script: SAYS_OK, files: {} });
    const build = async () => {
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      return { runtime, credentialRef: cred.ref, rootRef: grant.ref };
    };
    const first = await build();
    await start(first, { idempotencyKey: "survives", mode: "plan" });

    // 换一个 Runtime，同一个 Host 落盘。
    const second = await build();
    const failed = await failure(() =>
      start(second, { idempotencyKey: "survives", mode: "build" }),
    );
    expect(failed.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
  });

  it("键必须当得了寻址片段", async () => {
    const ctx = await ready();
    // 放过去的话，人看到的是落盘层深处冒出来的一句 `STORAGE_KEY_INVALID`。
    const failed = await failure(() => start(ctx, { idempotencyKey: "a/b", mode: "plan" }));
    expect(failed.code).toBe("AGENT_START_INVALID");
    expect(failed.message).toContain("one addressable segment");
  });
});

describe("三层回落链", () => {
  /** 一份只读、且会读记忆的档案。 */
  async function withProfile(ctx: Awaited<ReturnType<typeof ready>>) {
    const character = ctx.runtime.characters.create({
      id: "reader",
      name: "reader",
      role: "reads things",
      posture: { sandbox: "read-only" },
      memoryPolicy: { recall: true, write: false },
    });
    return character.ref;
  }

  it("档案的沙箱参与天花板——这一次要不到比它宽的", async () => {
    const ctx = await ready();
    const characterRef = await withProfile(ctx);
    // Runtime 是 workspace-write，档案是 read-only。天花板取更严的那个。
    const failed = await failure(() =>
      start(ctx, {
        idempotencyKey: "p1",
        mode: "plan",
        characterRef,
        sandbox: "workspace-write",
      }),
    );
    expect(failed.code).toBe("AGENT_START_WIDENS_ACCESS");
    expect(failed.message).toContain("read-only");
  });

  it("档案说读记忆，这一次能把它关掉", async () => {
    const ctx = await ready();
    const session = await ctx.runtime.sessions.create();
    ctx.runtime.bindMemory({
      consumer: "manager",
      currentScene: "coding",
      purpose: "management",
      sessionRef: session.ref,
    }).memory.write({
      scope: "app",
      owner: APP.appId,
      text: "this project uses pnpm",
      origin: "the user said so",
    });
    const characterRef = await withProfile(ctx);

    const on = await start(ctx, {
      idempotencyKey: "p2",
      mode: "plan",
      characterRef,
      memory: { consumer: "agent", currentScene: "coding" },
    });
    expect(on.pack.items.some((one) => one.source === "memory-recall")).toBe(true);

    // 关掉是收紧，随时可以——而且**真的没召回**。
    const off = await start(ctx, {
      idempotencyKey: "p3",
      mode: "plan",
      characterRef,
      memory: { recall: false, consumer: "agent", currentScene: "coding" },
    });
    expect(off.pack.items.some((one) => one.source === "memory-recall")).toBe(false);
  });
});

describe("开跑解析卡在 pending 的出口", () => {
  it("完成记录没写上：同键开跑和找回都要对账；放开之后同键再开跑成功；已完成的不能放", async () => {
    const host = createMemoryHost({ script: { turns: [SAYS_OK.turns[0]!, SAYS_OK.turns[0]!] }, files: { "a.ts": "export const a = 1;\n" } });
    let failed = false;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if (!failed && input.kind.endsWith("~idempotency") && input.expectedVersion > 0) {
        failed = true;
        throw new Error("completed commit failed");
      }
      return commit(input);
    };
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const ctx = { runtime, credentialRef: cred.ref, rootRef: grant.ref };
    const agent = { idempotencyKey: "stuck", mode: "plan" as const };
    const key = { command: "agent-start", key: "stuck" };

    await expect(start(ctx, agent)).rejects.toThrow("completed commit failed");
    expect(await runtime.inspectIdempotent(key)).toEqual({ state: "pending" });
    expect((await failure(() => start(ctx, agent))).code).toBe("STORAGE_RECONCILE_REQUIRED");
    expect((await failure(() => runtime.findAgentStart("stuck"))).code).toBe("STORAGE_RECONCILE_REQUIRED");

    await runtime.releaseIdempotent(key);
    await start(ctx, agent);
    expect((await runtime.findAgentStart("stuck"))?.idempotencyKey).toBe("stuck");
    expect((await failure(() => runtime.releaseIdempotent(key))).code).toBe("RUNTIME_OPTIONS_INVALID");
    expect((await runtime.findAgentStart("stuck"))?.idempotencyKey).toBe("stuck");
  });
});

describe("按键找回那次解析", () => {
  it("提交过的查得到，没提交过的是 `undefined`", async () => {
    const ctx = await ready();
    // 一次「查不到」和一次「查到一份空的」在排查时是两件完全不同的事。
    expect(await ctx.runtime.findAgentStart("never")).toBeUndefined();
    await start(ctx, { idempotencyKey: "kept", mode: "plan", sandbox: "read-only" });
    const found = await ctx.runtime.findAgentStart("kept");
    expect(found?.idempotencyKey).toBe("kept");
    expect(found?.sandbox).toBe("read-only");
    // `plan` 是 `read-only` 的别名，读回来是规范名。
    expect(found?.limits.mode).toBe("read-only");
  });
});

/** 一轮：模型要跑一条命令，然后收工。 */
const RUNS_COMMAND = (executable: string, argv: readonly string[]) => ({
  turns: [
    {
      frames: [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable, argv }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
  ],
});

describe("debug 模式在工具那一侧真的卡住", () => {
  async function tryCommand(
    executable: string,
    argv: readonly string[],
    allowCommand = true,
  ) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: RUNS_COMMAND(executable, argv), files: {} }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      // **策略这一关先放行 git**，否则每一条命令都在更外面被拒，
      // 模式那一关根本轮不上，也就验不出它到底生没生效。
      rules: [
        // 工具那一关按**工具名**判（`run-command` 这个名字），命令
        // 那一关才按可执行文件判。两关都要放，模式那一关才轮得上。
        {
          source: "user" as const,
          effect: "allow" as const,
          match: { what: "tool" as const, name: "run-command" },
        },
        // 不放行时写一条显式拒绝：没人提到的命令按审批档会停在等人上，验的就不是「策略的理由」了。
        {
          source: "user" as const,
          effect: allowCommand ? ("allow" as const) : ("deny" as const),
          match: { what: "command" as const, executable: "git" },
        },
      ],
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
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "look around" }],
      },
      agent: { idempotencyKey: `dbg-${Math.random()}`.replace(".", "-"), mode: "read-only" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return seen.find(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
  }

  it("没点名的命令被拒，而且**说得出为什么**", async () => {
    // 挑一条策略那道门会放过、但不在诊断名单里的：模式这一关要能
    // 独立拦住它。像 `rm -rf /` 那种在更外面的硬边界就被拒了，
    // 验不出模式有没有生效。
    const result = await tryCommand("git", ["push"]);
    // 静默返回空会让模型以为命令跑过了。
    expect(result?.text).toContain("AGENT_MODE_UNAVAILABLE");
    expect(result?.text).toContain("named diagnostics");
  });

  it("模式放行、策略拒绝时，报的是策略的理由", async () => {
    // 模式不是最后一道门。`git status` 在诊断名单里，但策略不放行时
    // 它照样跑不了——而人看到的必须是**策略**那句，不是「模式不让」。
    const result = await tryCommand("git", ["status"], false);
    expect(result?.text).toContain("EFFECT_NOT_AUTHORIZED");
  });

  it("被策略挡下时，不写成「钩子挡的」", async () => {
    // 这里一个钩子都没注册。一律写成钩子，会把人送去查一堆他从没
    // 注册过的东西，而真正的原因在策略那边。
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: RUNS_COMMAND("rm", ["-rf", "/"]), files: {} }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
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
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `blame-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    const result = seen.find(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    expect(result?.text).toContain("Policy blocked");
    expect(result?.text).not.toContain("hook");
  });

  it("点名的命令过得去这一关", async () => {
    const result = await tryCommand("git", ["status"]);
    // 到不了模式这一关的拒绝——过了模式，剩下的由策略和沙箱说了算。
    expect(result?.text).not.toContain("AGENT_MODE_UNAVAILABLE");
  });
});
