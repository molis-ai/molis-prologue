import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueError, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const MEMORY_POLICY = {
  preset: "manual" as const,
  taxonomy: {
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

  it("点了没装的护栏、没登记的挂载或 MCP 连接，直接失败；没装的护栏有自己的码", async () => {
    const ctx = await ready();
    // 静默忽略会让人以为它在名单里，而「以为在名单里」最难查。
    for (const [key, agent, code] of [
      ["k2", { guardrailNames: ["nope"] }, "GUARDRAIL_NOT_FOUND"],
      ["k3", { mount: { sources: ["nope"] } }, "AGENT_START_WIDENS_ACCESS"],
      ["k4", { mount: { artifacts: ["nope"] } }, "AGENT_START_WIDENS_ACCESS"],
      ["k5", { mcpConnections: ["nope"] }, "AGENT_START_WIDENS_ACCESS"],
    ] as const) {
      const failed = await failure(() =>
        start(ctx, { idempotencyKey: key, mode: "plan", ...agent }),
      );
      expect(failed.code).toBe(code);
    }
  });

  it("点了没装的 Skill：滤掉照跑，记一条开发期诊断（113-7 A-04）", async () => {
    const ctx = await ready();
    const { run } = await start(ctx, { idempotencyKey: "k1", mode: "plan", skillNames: ["nope"] });
    expect(run).toBeDefined();
    expect((await ctx.runtime.findAgentStart("k1"))?.skillNames).toEqual([]);
    const said = ctx.runtime.ledgerFailures.filter((one) => one.kind === "tool-names-ignored").map((one) => one.detail).join("\n");
    expect(said).toContain("nope");
  });

  it("不给 mount 一样都不挂；`\"all\"` 挂开跑那一刻登记的全部（资料源只算有就绪索引、没撤销的）；两项各管各的（113-7 A-04）", async () => {
    const ctx = await ready();
    const notes = ctx.runtime.sources.register({ id: "notes", kind: "web-page", label: "Notes" });
    ctx.runtime.sources.build({ ref: notes.ref, chunks: [{ id: "c1", text: "hi there", origin: "notes#1" }] });
    // 还没建索引的、撤销了的不算进「全部」：挂上了搜它会让整次开跑失败。
    ctx.runtime.sources.register({ id: "pending", kind: "web-page", label: "Pending" });
    const gone = ctx.runtime.sources.register({ id: "gone", kind: "web-page", label: "Gone" });
    ctx.runtime.sources.build({ ref: gone.ref, chunks: [{ id: "g1", text: "old", origin: "gone#1" }] });
    ctx.runtime.sources.revoke(gone.ref);
    ctx.runtime.artifacts.registerType({ name: "note", revertible: true });
    const artifact = await ctx.runtime.artifacts.create({ type: "note", title: "Shelf" });
    await start(ctx, { idempotencyKey: "omitted", mode: "plan" });
    expect((await ctx.runtime.findAgentStart("omitted"))?.mount).toEqual({ sources: [], artifacts: [] });
    await start(ctx, { idempotencyKey: "all", mode: "plan", mount: { sources: "all", artifacts: "all" } });
    expect((await ctx.runtime.findAgentStart("all"))?.mount).toEqual({ sources: ["notes"], artifacts: [artifact.ref.id] });
    await start(ctx, { idempotencyKey: "some", mode: "plan", mount: { sources: "all", artifacts: [] } });
    expect((await ctx.runtime.findAgentStart("some"))?.mount).toEqual({ sources: ["notes"], artifacts: [] });
  });

  it.each(["explicit", "all"] as const)("replaying %s source selection cannot pick a new same-name registration", async mode => {
    const ctx = await ready();
    try {
      const seed = { id: "notes", kind: "web-page" as const, label: "Notes" };
      const original = ctx.runtime.sources.register(seed);
      ctx.runtime.sources.build({ ref: original.ref, chunks: [{ id: "c", text: "hi early", origin: "same" }] });
      const agent = { idempotencyKey: "reuse", mode: "plan" as const, mount: { sources: mode === "all" ? "all" as const : ["notes"] } };
      const first = await start(ctx, agent);
      await ctx.runtime.sources.purge(original.ref);
      const replacement = ctx.runtime.sources.register(seed);
      ctx.runtime.sources.build({ ref: replacement.ref, chunks: [{ id: "c", text: "hi later", origin: "same" }] });
      const again = await start(ctx, agent);
      expect(again.pack.items.some(item => item.text.includes("hi later"))).toBe(false);
      expect(again.control.frozen.mount.sources).toEqual([]);
      expect(again.control.frozen.fingerprint).toBe(first.control.frozen.fingerprint);
      expect((await ctx.runtime.findAgentStart("reuse"))?.mountedSourceRefs).toEqual([original.ref]);
      const fresh = await start(ctx, { ...agent, idempotencyKey: "fresh" });
      expect(fresh.pack.items.find(item => item.source === "source-hit")?.citation?.sourceRef).toEqual(replacement.ref);
    } finally { await ctx.runtime.shutdown(); }
  });

  it("同一个键重发 `\"all\"`：之后多登记了资料源和资产也是重放、不冲突，挂的仍是第一次那份（113-7 R4-01 M3）", async () => {
    const ctx = await ready();
    const notes = ctx.runtime.sources.register({ id: "notes", kind: "web-page", label: "Notes" });
    ctx.runtime.sources.build({ ref: notes.ref, chunks: [{ id: "c1", text: "hi there", origin: "notes#1" }] });
    const first = await start(ctx, { idempotencyKey: "k-all", mode: "plan", mount: { sources: "all", artifacts: "all" } });
    expect(first.control.frozen.mount).toEqual({ sources: ["notes"], artifacts: [] });
    const later = ctx.runtime.sources.register({ id: "later", kind: "web-page", label: "Later" });
    ctx.runtime.sources.build({ ref: later.ref, chunks: [{ id: "l1", text: "later", origin: "later#1" }] });
    ctx.runtime.artifacts.registerType({ name: "note", revertible: true });
    await ctx.runtime.artifacts.create({ type: "note", title: "Later" });
    const again = await start(ctx, { idempotencyKey: "k-all", mode: "plan", mount: { sources: "all", artifacts: "all" } });
    expect(again.control.frozen.mount).toEqual({ sources: ["notes"], artifacts: [] });
    expect(again.control.frozen.fingerprint).toBe(first.control.frozen.fingerprint);
  });

  it("同一个键重发时账上挂着的资料源已撤销：滤掉照常开跑、记一条诊断，不让每次重发都失败", async () => {
    const ctx = await ready();
    const notes = ctx.runtime.sources.register({ id: "notes", kind: "web-page", label: "Notes" });
    ctx.runtime.sources.build({ ref: notes.ref, chunks: [{ id: "c1", text: "hi there", origin: "notes#1" }] });
    const keep = ctx.runtime.sources.register({ id: "keep", kind: "web-page", label: "Keep" });
    ctx.runtime.sources.build({ ref: keep.ref, chunks: [{ id: "k1", text: "hi again", origin: "keep#1" }] });
    await start(ctx, { idempotencyKey: "k-revoked", mode: "plan", mount: { sources: ["notes", "keep"] } });
    ctx.runtime.sources.revoke(notes.ref);
    const again = await start(ctx, { idempotencyKey: "k-revoked", mode: "plan", mount: { sources: ["notes", "keep"] } });
    expect(again.control.frozen.mount.sources).toEqual(["keep"]);
    const said = ctx.runtime.ledgerFailures.filter((one) => one.kind === "mount-sources-dropped").map((one) => one.detail).join("\n");
    expect(said).toContain("notes");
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

  it("同键并发开跑：解析只写进一笔，后到的一方和先后重发一样回放同一份、照常起跑；内容不同的那一方冲突（T6）", async () => {
    const ctx = await ready();
    const [one, two] = await Promise.all([1, 2].map(() => start(ctx, { idempotencyKey: "together", mode: "plan" })));
    expect(two!.control.frozen.fingerprint).toBe(one!.control.frozen.fingerprint);
    expect(one!.run.ref.id).not.toBe(two!.run.ref.id);
    expect((await ctx.runtime.inspectIdempotent({ command: "agent-start", key: "together" })).state).toBe("completed");

    const apart = await Promise.allSettled([
      start(ctx, { idempotencyKey: "apart", mode: "plan" }),
      start(ctx, { idempotencyKey: "apart", mode: "build", sandbox: "read-only" }),
    ]);
    expect(apart.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((apart.find((one) => one.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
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

  it("键收任意非空文字：规整之后同一串仍是同一个键，findAgentStart 给原串就找得回来（113-7 A-04）", async () => {
    const ctx = await ready();
    const one = await start(ctx, { idempotencyKey: "a/b 第一次", mode: "plan" });
    const two = await start(ctx, { idempotencyKey: "a/b 第一次", mode: "plan" });
    expect(two.pack.fingerprint).toBe(one.pack.fingerprint);
    const held = await ctx.runtime.findAgentStart("a/b 第一次");
    expect(held?.idempotencyKey).toMatch(/^h-[0-9a-f]{32}$/);
    // 查账、放键也认开跑时那一串原文（R4-14 的 agent-start 账）：已完成的解析在、而且不让放。
    expect((await ctx.runtime.inspectIdempotent({ command: "agent-start", key: "a/b 第一次" })).state).toBe("completed");
    expect((await failure(() => ctx.runtime.releaseIdempotent({ command: "agent-start", key: "a/b 第一次" }))).code).toBe("RUNTIME_OPTIONS_INVALID");
    const failed = await failure(() => start(ctx, { idempotencyKey: "a/b 第一次", mode: "build", sandbox: "read-only" }));
    expect(failed.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
    expect((await failure(() => start(ctx, { idempotencyKey: "", mode: "plan" }))).code).toBe("AGENT_START_INVALID");
  });

  it("不给键就不进幂等账（113-7 R4-01 M2）：两次各是一跑、不冲突，findAgentStart 什么都找不到", async () => {
    const ctx = await ready();
    const one = await start(ctx, { mode: "plan" });
    const two = await start(ctx, { mode: "build", sandbox: "read-only" });
    expect(one.control.frozen.idempotencyKey).not.toBe(two.control.frozen.idempotencyKey);
    expect(one.control.frozen.idempotencyKey).toMatch(/^auto-/);
    expect(await ctx.runtime.findAgentStart(one.control.frozen.idempotencyKey)).toBeUndefined();
    expect(await ctx.runtime.findAgentStart(two.control.frozen.idempotencyKey)).toBeUndefined();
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

describe("开跑解析写坏了与旧版留下的 pending（T6 一笔写）", () => {
  it("解析那一笔写坏了：账上什么都不留，同键再开跑照常成功；已完成的不能放", async () => {
    const host = createMemoryHost({ script: { turns: [SAYS_OK.turns[0]!, SAYS_OK.turns[0]!] }, files: { "a.ts": "export const a = 1;\n" } });
    let failed = false;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if (!failed && input.kind.endsWith("~idempotency")) {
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
    expect(await runtime.inspectIdempotent(key)).toEqual({ state: "absent" });
    expect(await runtime.findAgentStart("stuck")).toBeUndefined();

    await start(ctx, agent);
    expect((await runtime.findAgentStart("stuck"))?.idempotencyKey).toBe("stuck");
    expect((await failure(() => runtime.releaseIdempotent(key))).code).toBe("RUNTIME_OPTIONS_INVALID");
    expect((await runtime.findAgentStart("stuck"))?.idempotencyKey).toBe("stuck");
  });

  it("旧版留下的 pending：同键开跑和找回都要对账；放开之后同键再开跑成功", async () => {
    const host = createMemoryHost({ script: { turns: [SAYS_OK.turns[0]!, SAYS_OK.turns[0]!] }, files: { "a.ts": "export const a = 1;\n" } });
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const ctx = { runtime, credentialRef: cred.ref, rootRef: grant.ref };
    const key = { command: "agent-start", key: "legacy" };
    // What an older SDK left behind when it crashed between its placeholder and its result: the row back at "claimed".
    await start(ctx, { idempotencyKey: "legacy", mode: "plan" });
    const store = new ScopedStorage(host.storage, runtime.identity);
    const row = (await store.get({ kind: "idempotency", id: "v2.11.agent-start.legacy" }))!;
    const { outcome: _outcome, ...entry } = row.metadata as Record<string, unknown>;
    await store.commit({ kind: "idempotency", id: row.id, expectedVersion: row.version, metadata: { ...entry, state: "claimed" } });
    expect(await runtime.inspectIdempotent(key)).toEqual({ state: "pending" });
    expect((await failure(() => start(ctx, { idempotencyKey: "legacy", mode: "plan" }))).code).toBe("STORAGE_RECONCILE_REQUIRED");
    expect((await failure(() => runtime.findAgentStart("legacy"))).code).toBe("STORAGE_RECONCILE_REQUIRED");

    await runtime.releaseIdempotent(key);
    await start(ctx, { idempotencyKey: "legacy", mode: "plan" });
    expect((await runtime.findAgentStart("legacy"))?.idempotencyKey).toBe("legacy");
  });
});

describe("按键找回那次解析", () => {
  it.each(["a".repeat(110), "a".repeat(111), "b".repeat(128), "b".repeat(129), "abc~1"])("原键跨越存储边界也能找回 (%s)", async key => {
    const ctx = await ready();
    await start(ctx, { idempotencyKey: key, mode: "plan" });
    const found = await ctx.runtime.findAgentStart(key);
    expect(found?.limits.mode).toBe("read-only");
    expect((await ctx.runtime.inspectIdempotent({ command: "agent-start", key })).state).toBe("completed");
    await expect(start(ctx, { idempotencyKey: key, mode: "build" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  });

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
