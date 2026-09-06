import { describe, expect, it } from "vitest";
import {
  BUILTIN_HARNESS,
  createHarnessRegistry,
  createRuntime,
  type AgentLoop,
  type Harness,
  type HarnessRegistry,
  type ModelEvent,
  type PrologueError,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SESSION = { kind: "session" as const, id: "s-1", revision: 1 };
const OTHER = { kind: "session" as const, id: "s-2", revision: 1 };

/** 内置那一份循环的替身。**用例只关心「跑的是哪一份」。** */
const BUILTIN_LOOP = () => "builtin";

function adapter(over: Partial<{
  name: string;
  kind: Harness["kind"];
  available: () => boolean;
  reset: (ref: { readonly id: string }) => Promise<void>;
  loop: () => string;
}> = {}): Harness<() => string> {
  return {
    name: over.name ?? "claude-code",
    kind: over.kind ?? "external",
    available: over.available ?? (() => true),
    resetSession: over.reset ?? (async () => undefined),
    loop: over.loop ?? (() => over.name ?? "claude-code"),
  };
}

const registry = (): HarnessRegistry<() => string> => createHarnessRegistry<() => string>();

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("默认自有循环，不依赖外部二进制", () => {
  it("**一台都没装,照样跑得起来,跑的是内置那份**", () => {
    const one = registry();
    const chosen = one.freeze(SESSION, BUILTIN_LOOP);
    expect(chosen.name).toBe(BUILTIN_HARNESS);
    expect(chosen.kind).toBe("builtin");
    expect(chosen.loop()).toBe("builtin");
  });

  it("**装了但没选,还是内置那份**", () => {
    const one = registry();
    one.register(adapter());
    expect(one.currentFor(SESSION).valueOf()).toBe(BUILTIN_HARNESS);
    expect(one.freeze(SESSION, BUILTIN_LOOP).loop()).toBe("builtin");
  });

  it("**内置那个名字是保留的**,装不进来", () => {
    const one = registry();
    expect(fail(() => one.register(adapter({ name: BUILTIN_HARNESS }))).code).toBe(
      "RUNTIME_OPTIONS_INVALID",
    );
  });

  it("**同一个名字装两次是冲突**", () => {
    const one = registry();
    one.register(adapter());
    expect(fail(() => one.register(adapter())).code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("显式选外部后端：能力真相核对", () => {
  it("**在,就选得上,而且跑的是它**", async () => {
    const one = registry();
    one.register(adapter());
    await one.select({ sessionRef: SESSION, name: "claude-code" });
    expect(one.currentFor(SESSION)).toBe("claude-code");
    expect(one.freeze(SESSION, BUILTIN_LOOP).loop()).toBe("claude-code");
  });

  it("**不在,就选不上,副作用为零**", async () => {
    let reset = 0;
    const one = registry();
    one.register(adapter({ available: () => false, reset: async () => { reset += 1; } }));
    const error = await failure(() => one.select({ sessionRef: SESSION, name: "claude-code" }));
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    // 会话没被改，旧那台也没被清——**一个字节都不动**。
    expect(one.currentFor(SESSION)).toBe(BUILTIN_HARNESS);
    expect(reset).toBe(0);
  });

  it("**没装过的名字选不上**", async () => {
    const one = registry();
    expect((await failure(() => one.select({ sessionRef: SESSION, name: "nope" }))).code).toBe(
      "RUNTIME_OPTIONS_INVALID",
    );
  });

  it("**选完之后它没了 → 开跑那一刻失败,不悄悄回落到内置**", async () => {
    let there = true;
    const one = registry();
    one.register(adapter({ available: () => there }));
    await one.select({ sessionRef: SESSION, name: "claude-code" });
    there = false;
    const error = fail(() => one.freeze(SESSION, BUILTIN_LOOP));
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    // 「外部后端不可用还假装已执行」正是这一册那条失败。
    expect(error.safeMessage).toContain("built-in loop was not silently used");
  });

  it("**装上了不等于用得了**：清单照实报", () => {
    const one = registry();
    one.register(adapter({ name: "here" }));
    one.register(adapter({ name: "gone", available: () => false }));
    expect(one.list()).toEqual([
      { name: "here", kind: "external", available: true },
      { name: "gone", kind: "external", available: false },
    ]);
  });
});

describe("换后端：先清旧那台在这个 Session 上的状态", () => {
  it("**换过去之前旧那台被清了一次**", async () => {
    const cleared: string[] = [];
    const one = registry();
    one.register(adapter({ name: "a", reset: async (ref) => { cleared.push(`a:${ref.id}`); } }));
    one.register(adapter({ name: "b", reset: async (ref) => { cleared.push(`b:${ref.id}`); } }));
    await one.select({ sessionRef: SESSION, name: "a" });
    expect(cleared).toEqual([]);
    await one.select({ sessionRef: SESSION, name: "b" });
    // **清的是旧那台**，不是新那台。
    expect(cleared).toEqual(["a:s-1"]);
    expect(one.currentFor(SESSION)).toBe("b");
  });

  it("**清不掉就整个失败**——留着一半旧状态就是混跑", async () => {
    const one = registry();
    one.register(adapter({ name: "a", reset: async () => { throw new Error("its subprocess is stuck"); } }));
    one.register(adapter({ name: "b" }));
    await one.select({ sessionRef: SESSION, name: "a" });
    await failure(() => one.select({ sessionRef: SESSION, name: "b" }));
    // 没换过去：还是旧那台。
    expect(one.currentFor(SESSION)).toBe("a");
  });

  it("**换回内置也要清**", async () => {
    const cleared: string[] = [];
    const one = registry();
    one.register(adapter({ name: "a", reset: async () => { cleared.push("a"); } }));
    await one.select({ sessionRef: SESSION, name: "a" });
    await one.select({ sessionRef: SESSION, name: BUILTIN_HARNESS });
    expect(cleared).toEqual(["a"]);
    expect(one.currentFor(SESSION)).toBe(BUILTIN_HARNESS);
  });

  it("**选同一台不重复清**", async () => {
    let cleared = 0;
    const one = registry();
    one.register(adapter({ name: "a", reset: async () => { cleared += 1; } }));
    await one.select({ sessionRef: SESSION, name: "a" });
    await one.select({ sessionRef: SESSION, name: "a" });
    expect(cleared).toBe(0);
  });

  it("**一个会话换后端不动另一个会话**", async () => {
    const cleared: string[] = [];
    const one = registry();
    one.register(adapter({ name: "a", reset: async (ref) => { cleared.push(ref.id); } }));
    one.register(adapter({ name: "b" }));
    await one.select({ sessionRef: SESSION, name: "a" });
    await one.select({ sessionRef: OTHER, name: "a" });
    await one.select({ sessionRef: SESSION, name: "b" });
    expect(cleared).toEqual(["s-1"]);
    // 另一条会话还在旧那台上。
    expect(one.currentFor(OTHER)).toBe("a");
  });
});

describe("云沙箱：口子明确后置", () => {
  it("**装不进来,而且说得出是这一版没写**", () => {
    const one = registry();
    const error = fail(() => one.register(adapter({ name: "cloud", kind: "cloud-sandbox" })));
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(error.safeMessage).toContain("deferred");
  });

  it("**不是「装上了然后永远不可用」**——那种更难查", () => {
    const one = registry();
    fail(() => one.register(adapter({ name: "cloud", kind: "cloud-sandbox" })));
    expect(one.list()).toHaveLength(0);
  });
});

describe("接在装配好的 Runtime 上", () => {
  it("**默认就有,而且是空的**", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    expect(runtime.harnesses.list()).toEqual([]);
    await runtime.shutdown();
  });

  it("**装一台之后清单看得见**", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    runtime.harnesses.register({
      name: "claude-code",
      kind: "external",
      available: () => true,
      resetSession: async () => undefined,
      loop: (() => undefined) as never,
    });
    expect(runtime.harnesses.list().map((one) => one.name)).toEqual(["claude-code"]);
    await runtime.shutdown();
  });

  it("**选了外部后端,这一轮真的交给它跑,而且门一样都在**", async () => {
    const seen: string[] = [];
    let sawGates = false;
    const mine: AgentLoop = async (loop) => {
      seen.push("external");
      /*
       * **同一套门。**
       *
       * 五组入参一个不少：护栏在 `guards` 里、工具执行器在 `work` 里，
       * 而工具执行器下游那条副作用链换不掉。换后端换的是「谁来编排
       * 这一轮」——不是「要不要过那几道门」。
       */
      sawGates =
        typeof loop.work.runTool === "function" &&
        typeof loop.work.invoker === "object" &&
        typeof loop.guards === "object";
      loop.run.emit({ type: "text-delta", text: "from the external harness" });
      loop.run.emit({ type: "completed" });
    };
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    runtime.harnesses.register({
      name: "claude-code",
      kind: "external",
      available: () => true,
      resetSession: async () => undefined,
      loop: mine as never,
    });

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    await runtime.harnesses.select({ sessionRef: session.ref, name: "claude-code" });

    const events: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: "harness-1", mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    expect(seen).toEqual(["external"]);
    expect(sawGates).toBe(true);
    expect(
      events.filter((one): one is Extract<ModelEvent, { type: "text-delta" }> => one.type === "text-delta")[0]?.text,
    ).toBe("from the external harness");
    await runtime.shutdown();
  });

  it("**没选就还是内置那份**——不装外部适配照样跑得起来", async () => {
    let external = 0;
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: {
        "agent-loop": {
          implementation: "probe",
          version: "1",
          impl: (async (loop: Parameters<AgentLoop>[0]) => {
            loop.run.emit({ type: "completed" });
          }) as AgentLoop,
        },
      },
    });
    runtime.harnesses.register({
      name: "claude-code",
      kind: "external",
      available: () => true,
      resetSession: async () => undefined,
      loop: (async () => {
        external += 1;
      }) as never,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: "harness-2", mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    // 装了一台但**这条会话没选它**——一次都没被叫到。
    expect(external).toBe(0);
    await runtime.shutdown();
  });

  it("**关掉之后够不着**", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    await runtime.shutdown();
    expect(() => runtime.harnesses.list()).toThrow();
  });
});
