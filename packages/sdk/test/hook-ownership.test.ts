import { describe, expect, it } from "vitest";
import {
  createHookBus,
  createRuntime,
  type HookContext,
  type HookVerdict,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const ALLOW = { outcome: "allow", reason: "rule-allow", source: "runtime" } as never;

/** 记下每次被叫到时看见的那份归属。 */
function recorder() {
  const seen: (HookContext | undefined)[] = [];
  return {
    seen,
    handler: (context: HookContext): HookVerdict => {
      seen.push(context);
      return { kind: "allow" };
    },
  };
}

/**
 * **一次触发说得出「这是谁的」。**
 *
 * 在这之前，归属散在各个触发点的 `input` 载荷里，而且各说各的：
 * `prompt-submit` 带 session 不带 run，`subagent-*` 两样都没有。一个
 * 想问「这一次是不是我的」的处理器，得先认得出每一种载荷的形状——
 * **多应用隔离于是只能靠约定「处理器自己别看错」**。
 */
describe("钩子说得出这一次是谁的", () => {
  it("**归属原样递到处理器手上**", async () => {
    const bus = createHookBus();
    const one = recorder();
    bus.register({ id: "watch", event: "tool-before", handler: one.handler });
    await bus.fire(
      {
        event: "tool-before",
        toolName: "write",
        input: { path: "a.ts" },
        origin: { session: "s-1", run: "r-9", character: "coder@1" },
      },
      ALLOW,
    );
    expect(one.seen[0]?.origin).toEqual({ session: "s-1", run: "r-9", character: "coder@1" });
  });

  it("**说不出的那几项就是没有**——不编一个", async () => {
    const bus = createHookBus();
    const one = recorder();
    bus.register({ id: "watch", event: "prompt-submit", handler: one.handler });
    // 还没开跑：只有会话。
    await bus.fire({ event: "prompt-submit", origin: { session: "s-1" } }, ALLOW);
    expect(one.seen[0]?.origin).toEqual({ session: "s-1" });
    expect(one.seen[0]?.origin?.run).toBeUndefined();
  });
});

/**
 * **钉了会话的那几条只在自己那条会话上响。**
 *
 * 光把归属放进 `HookContext` 只是让处理器**看得出**这一次是谁的——
 * 而那时候它已经看见别人的工具名和参数了。真的隔离得在总线这一层判。
 */
describe("钉了会话的钩子不串台", () => {
  it("**别人那条会话上一次都不响**", async () => {
    const bus = createHookBus();
    const mine = recorder();
    const theirs = recorder();
    bus.register({ id: "a", event: "tool-before", handler: mine.handler, forSession: "s-a" });
    bus.register({ id: "b", event: "tool-before", handler: theirs.handler, forSession: "s-b" });

    await bus.fire(
      { event: "tool-before", toolName: "write", input: { secret: "b's data" }, origin: { session: "s-b" } },
      ALLOW,
    );
    // **一次都没被叫到**——所以它也没看见 `b's data`。
    expect(mine.seen).toHaveLength(0);
    expect(theirs.seen).toHaveLength(1);
  });

  it("**没钉会话的照旧全都响**——App 自己那道护栏本来就是 Runtime 级的", async () => {
    const bus = createHookBus();
    const everywhere = recorder();
    bus.register({ id: "guard", event: "tool-before", handler: everywhere.handler });
    await bus.fire({ event: "tool-before", origin: { session: "s-a" } }, ALLOW);
    await bus.fire({ event: "tool-before", origin: { session: "s-b" } }, ALLOW);
    expect(everywhere.seen).toHaveLength(2);
  });

  it("**这一次说不出是哪条会话：钉过的不响**", async () => {
    /*
     * 认不出归属就不该往下走，而不是「也许是我的」。**朝关着的方向错。**
     */
    const bus = createHookBus();
    const pinned = recorder();
    const loose = recorder();
    bus.register({ id: "pinned", event: "tool-before", handler: pinned.handler, forSession: "s-a" });
    bus.register({ id: "loose", event: "tool-before", handler: loose.handler });
    await bus.fire({ event: "tool-before", toolName: "write" }, ALLOW);
    expect(pinned.seen).toHaveLength(0);
    expect(loose.seen).toHaveLength(1);
  });

  it("**没被叫到的不算在 `ran` 里**——回执不能说「跑了两个」", async () => {
    const bus = createHookBus();
    const mine = recorder();
    const theirs = recorder();
    bus.register({ id: "a", event: "tool-before", handler: mine.handler, forSession: "s-a" });
    bus.register({ id: "b", event: "tool-before", handler: theirs.handler, forSession: "s-b" });
    const outcome = await bus.fire({ event: "tool-before", origin: { session: "s-b" } }, ALLOW);
    expect(outcome.ran).toBe(1);
    expect(outcome.notes.map((one) => one.id)).toEqual(["b"]);
  });

  it("**钉了会话也拦不住「只能加严」那条**", async () => {
    /*
     * 范围窄不等于权力大。钉着会话的那一条仍然只能加严——它说 `allow`
     * 也盖不过地板。
     */
    const bus = createHookBus();
    bus.register({
      id: "a",
      event: "tool-before",
      forSession: "s-a",
      handler: () => ({ kind: "allow" }),
    });
    const outcome = await bus.fire(
      { event: "tool-before", origin: { session: "s-a" } },
      { outcome: "deny", reason: "rule-deny", source: "user" } as never,
    );
    expect(outcome.outcome).toBe("deny");
  });
});

/**
 * **接线也得核。**
 *
 * 上面几组测的是总线自己。但归属是在**触发那一刻由引擎记的**——
 * 类型上有那个字段，不等于真有人往里填。少了这一组，`origin` 可以
 * 一直是 `undefined` 而所有测试照样绿。
 */
describe("真跑一轮：归属真的填上了", () => {
  const call = (id: string, name: string, args: unknown) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });
  const say = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  it.each(["tool-before", "tool-after"] as const)("**`%s` 上带着这条会话和这一次 Run**", async (event) => {
    const turns: { readonly frames: readonly string[] }[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns } });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", kinds: ["local_write"] },
      ] as NonNullable<
        Parameters<typeof createRuntime>[0]["rules"]
      >,
    });
    const seen: (HookContext | undefined)[] = [];
    runtime.hooks.register({
      id: "watch",
      event,
      handler: (context: HookContext): HookVerdict => {
        seen.push(context);
        return { kind: "allow" };
      },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    /*
     * **用一个会过门的工具，不用 `list`。**
     *
     * `safe-read` 那一档在 `invoke.ts` 里**早退**——不过副作用链，也就
     * 不到钩子那一步。所以拿只读工具测这一条，测的是「钩子没响」，
     * 而不是「归属没填」。`list` / `read` / `update-todo` 都在那一档里。
     */
    turns.push(call("t1", "write", { path: "note.md", text: "hello" }), say("done"));
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "look around" }],
      },
      agent: { idempotencyKey: `own-${Math.random()}`, mode: "build" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event: ModelEvent) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    expect(seen.length).toBeGreaterThan(0);
    const origin = seen[0]?.origin;
    // **真的填上了**，而且填的是这条会话和这一次 Run，不是别人的。
    expect(origin?.session).toBe(session.ref.id);
    expect(origin?.run).toBeTruthy();
    await runtime.shutdown();
  });
});
