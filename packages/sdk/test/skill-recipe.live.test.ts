import { describe, expect, it } from "vitest";
import { createRuntime, type DynamicTool, type ModelEvent, type PolicyRule, type Recipe, type Runtime } from "../src/index.js";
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

/** 两步，都点已登记的系统工具。 */
const TWO: Recipe = {
  steps: [
    { id: "read-a", tool: "read", args: { path: "a.ts" } },
    { id: "read-b", tool: "read", args: { path: "b.ts" } },
  ],
};

async function run(options: {
  readonly recipe: Recipe;
  readonly tools?: readonly string[];
  readonly mode?: "inline" | "fork";
  readonly rules?: readonly PolicyRule[];
  /** 内层一步落到等人上时怎么答。 */
  readonly approve?: "allow" | "deny";
  /** 这一跑带的动态工具，和超过几件就延后形状。 */
  readonly dynamic?: readonly DynamicTool[];
  readonly deferBeyond?: number;
  readonly requiresCapabilities?: readonly string[];
  readonly skillNames?: readonly string[];
}): Promise<readonly ModelEvent[]> {
  const runtime: Runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", { skill: "batch@1", mode: options.mode ?? "inline" }),
          says("收工"),
        ],
      },
      files: { "a.ts": "一\n", "b.ts": "二\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: options.rules ?? [
      { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
    ],
    ...(options.deferBeyond === undefined ? {} : { config: { tool: { deferToolSchemasBeyond: options.deferBeyond } } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  runtime.skills.register({
    id: "batch",
    version: 1,
    label: "read those two",
    shape: "bounded",
    tools: [...(options.tools ?? ["read"])],
    recipe: options.recipe,
    ...(options.requiresCapabilities === undefined ? {} : { requiresCapabilities: [...options.requiresCapabilities] }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "跑那份配方" }],
    },
    agent: {
      idempotencyKey: `r-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(options.skillNames === undefined ? {} : { skillNames: [...options.skillNames] }),
    },
    ...(options.dynamic === undefined ? {} : { tools: [...options.dynamic] }),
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
  return seen;
}

const results = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

describe("有限配方真的跑起来", () => {
  it("**两步都真的执行了,拿回的是真内容**", async () => {
    /*
     * 这一条钉住的是「配方不是一段说明」：它跑完之后回来的是**那两个
     * 文件的内容**，不是一句「准备好了」。
     */
    const text = results(await run({ recipe: TWO }));
    expect(text).toContain("read-a");
    expect(text).toContain("read-b");
    expect(text).toContain("一");
    expect(text).toContain("二");
  }, 40_000);

  it("**点名了这次不开放的工具 → 零执行**", async () => {
    // 清单里的 `write` 不在这份 Skill 的名单上，所以两步都不该跑。
    const text = results(
      await run({
        recipe: {
          steps: [
            { id: "read-a", tool: "read", args: { path: "a.ts" } },
            { id: "clobber", tool: "write", args: { path: "a.ts", content: "x" } },
          ],
        },
        tools: ["read"],
      }),
    );
    expect(text).toContain("RECIPE_TOOL_NOT_ALLOWED");
    // **第一步的结果一个字都没有**——整份拒绝，不是跑一半。
    expect(text).not.toContain("一\n");
    expect(text).not.toContain("read-a:");
  }, 40_000);

  it("**配方里一步要人批时停下来等**：批了接着跑，不当成未授权崩掉", async () => {
    const seen = await run({
      recipe: {
        steps: [
          { id: "read-a", tool: "read", args: { path: "a.ts" } },
          { id: "copy", tool: "write", args: { path: "copy.ts", text: "x" } },
        ],
      },
      tools: ["read", "write"],
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "ask", kinds: ["mutate-local"] },
      ],
      approve: "allow",
    });
    const text = results(seen);
    expect(seen.some((event) => event.type === "awaiting-approval")).toBe(true);
    expect(text).toContain("copy");
    expect(text).not.toContain("EFFECT_NOT_AUTHORIZED");
    expect(text).not.toContain("failed");
  }, 40_000);

  it("**延后了形状的动态工具在技能里照样看得见**：目录、权限岛、配方步骤都认这一跑的全部授权工具", async () => {
    let looked = 0;
    const lookup: DynamicTool = {
      registration: {
        name: "lookup-order",
        version: "1",
        description: "Look up one order.",
        parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
        effectKind: "safe-read",
        timeoutMs: 5_000,
        idempotency: "pure",
      },
      run: async () => {
        looked += 1;
        return { text: "order 7: shipped" };
      },
    };
    const seen = await run({
      recipe: { steps: [{ id: "find", tool: "lookup-order", args: { id: "7" } }] },
      tools: ["lookup-order"],
      dynamic: [lookup],
      deferBeyond: 1,
      // 技能目录按这一跑的全部工具过滤：要这件动态工具的技能也点得了名。
      requiresCapabilities: ["lookup-order"],
      skillNames: ["batch"],
    });
    const text = results(seen);
    expect(seen.some((event) => event.type === "failed")).toBe(false);
    expect(text).not.toContain("SKILL_PERMISSION_ESCALATION");
    expect(text).toContain("order 7: shipped");
    expect(looked).toBe(1);
  }, 40_000);

  it("**派不出子 Agent**：`fork` 模式当场拒绝", async () => {
    const text = results(await run({ recipe: TWO, mode: "fork" }));
    expect(text).toContain("RECIPE_NO_EXPANSION");
    expect(text).toContain("cannot dispatch");
  }, 40_000);

  it("**中途失败停在那一步,并且说清前面的已经发生了**", async () => {
    const text = results(
      await run({
        recipe: {
          steps: [
            { id: "read-a", tool: "read", args: { path: "a.ts" } },
            // 这个文件不存在——第二步会失败。
            { id: "read-missing", tool: "read", args: { path: "nope.ts" } },
            { id: "read-b", tool: "read", args: { path: "b.ts" } },
          ],
        },
      }),
    );
    expect(text).toContain("read-a");
    expect(text).toContain("stopped at read-missing");
    expect(text).toContain("not undone");
    // **第三步没跑过。**
    expect(text).not.toContain("read-b:");
  }, 40_000);
});

describe("登记时就查配方", () => {
  it("**`full-package` 带配方登记不上**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({} as never),
      preset: "local-agent",
    });
    try {
      expect(() =>
        runtime.skills.register({
          id: "x",
          version: 1,
          label: "x",
          shape: "full-package",
          tools: ["read"],
          recipe: TWO,
        }),
      ).toThrow(/only a bounded skill/);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("**空配方、重名步骤登记不上**", async () => {
    // 躺在目录里看起来可用、点下去才失败，那段时间是白给的。
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({} as never),
      preset: "local-agent",
    });
    try {
      const bad = (recipe: Recipe) => () =>
        runtime.skills.register({
          id: `x${Math.random()}`.replace(".", ""),
          version: 1,
          label: "x",
          shape: "bounded",
          tools: ["read"],
          recipe,
        });
      expect(bad({ steps: [] })).toThrow(/at least one step/);
      expect(
        bad({
          steps: [
            { id: "a", tool: "read", args: {} },
            { id: "a", tool: "read", args: {} },
          ],
        }),
      ).toThrow(/share the id/);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("**不带配方的 `bounded` 还是原来那种**：正文展开一次", async () => {
    /*
     * 加了配方这条路，不能把已有的 `bounded` Skill 变成另一种东西——
     * 那会让所有已登记的配方在升级之后行为一夜之间改掉。
     */
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [calls("invoke-skill", { skill: "plain@1", mode: "inline" }), says("好")],
        },
        files: {},
      } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
      ],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      runtime.skills.register({
        id: "plain",
        version: 1,
        label: "plain",
        shape: "bounded",
        tools: [],
        body: "把这段正文原样给我",
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const seen: ModelEvent[] = [];
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "跑" }],
        },
        agent: { idempotencyKey: "plain-1", mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          seen.push(event);
          if (["completed", "failed", "cancelled"].includes(event.type)) {
            resolve();
          }
        });
      });
      expect(results(seen)).toContain("把这段正文原样给我");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
