import { runScopedRecipe } from "../src/skill/core/index.js";
import { describe, expect, it } from "vitest";
import { createRuntime, type DynamicTool, type ModelEvent, type PolicyRule, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { precheckRecipe, runRecipe, type PrologueError, type Recipe, type RecipeStep } from "../src/index.js";
import { assertRecipeShape } from "../src/skill/core/index.js";

/** 「把这个目录下的图片批量转成 WebP」：三步，每步一个已知工具。 */
const THREE: Recipe = {
  steps: [
    { id: "list", tool: "list-dir", args: { path: "img" } },
    { id: "convert", tool: "convert", args: { to: "webp" } },
    { id: "report", tool: "write", args: { path: "report.md" } },
  ],
};
const ALLOWED = ["list-dir", "convert", "write"];

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

function tracker(fail?: string) {
  const ran: string[] = [];
  return {
    ran,
    run: async (step: RecipeStep): Promise<string> => {
      ran.push(step.id);
      if (step.id === fail) {
        throw new Error("that tool said no");
      }
      return `did ${step.id}`;
    },
  };
}

describe("预检不过零执行", () => {
  it("**三步跑完就是成功**", async () => {
    const trace = tracker();
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: trace.run });
    expect(done.state).toBe("succeeded");
    expect(trace.ran).toEqual(["list", "convert", "report"]);
    expect(done.stoppedAt).toBeUndefined();
  });

  it("**点名了未授权工具 → 一步都不跑**", async () => {
    /*
     * 中途才发现第三步点了个没授权的工具，前两步的副作用已经在外面了
     * ——而人当初点头点的是「这三步」，不是前两步。
     */
    const trace = tracker();
    const error = await failure(() =>
      runRecipe({ recipe: THREE, allowed: ["list-dir", "convert"], run: trace.run }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
    expect(trace.ran).toEqual([]);
    expect(error.message).toContain("nothing ran");
  });

  it("**缺几件一次说全**", async () => {
    // 补一个再撞一个，人没法判断「这份配方到底能不能用」。
    const error = await failure(() =>
      runRecipe({ recipe: THREE, allowed: ["list-dir"], run: tracker().run }),
    );
    expect(error.message).toContain('"convert"');
    expect(error.message).toContain('"write"');
  });

  it("预检自己也能单独调——**填表那一刻就该看得见**", () => {
    expect(() => precheckRecipe({ recipe: THREE, allowed: ALLOWED })).not.toThrow();
    expect(() => precheckRecipe({ recipe: THREE, allowed: [] })).toThrow(/nothing ran/);
  });

  it("**形状那一半单独查得了**——登记时还没有「这次的名单」这回事", () => {
    // 一份点了这次不开放的工具的配方，形状上是对的：那是另一道门。
    expect(() => assertRecipeShape(THREE)).not.toThrow();
    expect(() => assertRecipeShape({ steps: [] })).toThrow(/at least one step/);
  });

  it.each([
    ["空清单", { steps: [] }],
    [
      "步骤 id 重名",
      {
        steps: [
          { id: "a", tool: "list-dir", args: {} },
          { id: "a", tool: "convert", args: {} },
        ],
      },
    ],
  ])("**%s 的配方拒绝**", async (_name, recipe) => {
    const trace = tracker();
    const error = await failure(() =>
      runRecipe({ recipe: recipe as Recipe, allowed: ALLOWED, run: trace.run }),
    );
    expect(error.code).toBe("RECIPE_INVALID");
    expect(trace.ran).toEqual([]);
  });
});

it("executes the complete finite plan beyond 64 steps without reordering", async () => {
  const steps = Array.from({ length: 130 }, (_, i) => ({ id: "part-" + i, tool: "convert", args: { index: i } }));
  const trace = tracker();
  const result = await runRecipe({ recipe: { steps }, allowed: ["convert"], run: trace.run });
  expect(result.state).toBe("succeeded");
  expect(trace.ran).toEqual(steps.map(step => step.id));
  expect(result.steps.at(-1)).toEqual({ state: "succeeded", stepId: "part-129", text: "did part-129" });
});

it.each(["invoke-skill", "dispatch-subagent", "run-script", "find-tools"])(
  "preflights expansion by %s before any of the first 64 effects", async tool => {
    const steps = Array.from({ length: 64 }, (_, i) => ({ id: "part-" + i, tool: "convert", args: {} }));
    steps.push({ id: "extra", tool, args: {} });
    const trace = tracker();
    const error = await failure(() => runRecipe({ recipe: { steps }, allowed: ["convert", tool], run: trace.run }));
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
    expect(trace.ran).toHaveLength(0);
  });

it("cannot replace the next step with another allowed tool", async () => {
  const second = { id: "b", tool: "convert", args: {} };
  const trace = tracker();
  const error = await failure(() => runRecipe({ recipe: { steps: [THREE.steps[0]!, second] }, allowed: ALLOWED,
    run: async step => { second.tool = "write"; return trace.run(step); } }));
  expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
  expect(trace.ran).toEqual(["list"]);
});

it("uses the declared arguments even if the caller changes them during a prior effect", async () => {
  const second = { id: "b", tool: "write", args: { file: { name: "before" } } };
  const seen: unknown[] = [];
  const result = await runRecipe({ recipe: { steps: [THREE.steps[0]!, second] }, allowed: ALLOWED,
    run: async step => {
      if (step.id === "list") second.args.file.name = "other";
      else seen.push(step.args);
      return "ok";
    } });
  expect(result.state).toBe("succeeded");
  expect(seen).toEqual([{ file: { name: "before" } }]);
});

it("isolates nested values across steps that share a caller object", async () => {
  const args = { file: { name: "before" } };
  const steps = ["a", "b"].map(id => ({ id, tool: "write", args }));
  const seen: unknown[] = [];
  const result = await runRecipe({ recipe: { steps }, allowed: ALLOWED, run: async step => {
    const current = step.args as typeof args;
    seen.push(current.file.name);
    current.file.name = "changed";
    return "ok";
  } });
  expect(result.state).toBe("succeeded");
  expect(seen).toEqual(["before", "before"]);
  expect(args.file.name).toBe("before");
});

it.each([null, {}, { steps: {} }, ...[null, { tool: "convert", args: {} },
  { id: " ", tool: "convert", args: {} }, { id: "b", args: {} }, { id: "b", tool: "convert", args: [] },
  { id: "b", tool: "convert", args: null }].map(last => ({ steps: [THREE.steps[0]!, last] }))]
  .map(value => ({ value })))("rejects malformed recipe $value before the first effect", async ({ value }) => {
    const input = { recipe: value as Recipe, allowed: ALLOWED };
    let calls = 0;
    expect(() => precheckRecipe(input)).toThrow(expect.objectContaining({ code: "RECIPE_INVALID" }));
    await expect(runRecipe({ ...input, run: async () => { calls++; return "ok"; } }))
      .rejects.toMatchObject({ code: "RECIPE_INVALID" });
    expect(calls).toBe(0);
  });

describe("不许扩张", () => {
  it("**跑起来之后步骤换不了工具**", async () => {
    /*
     * 预检查的是「这份清单点的都在名单里」。清单本身冻住了，但清单里
     * 那几个**步骤对象**还是原来那些——跑第一步的时候把第二步的 `tool`
     * 换掉，预检那一遍就白做了。所以每一步临跑前再核一次。
     */
    const second: { id: string; tool: string; args: Record<string, unknown> } = {
      id: "b",
      tool: "list-dir",
      args: {},
    };
    const ran: string[] = [];
    const error = await failure(() =>
      runRecipe({
        recipe: { steps: [{ id: "a", tool: "list-dir", args: {} }, second] },
        // 预检时两步点的都是 `list-dir`，**这一遍是过得去的**。
        allowed: ["list-dir"],
        run: async (step) => {
          ran.push(step.id);
          second.tool = "convert";
          return step.id;
        },
      }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
    expect(error.message).toContain('"convert"');
    expect(error.message).toContain("prior steps already ran and were not undone: a (list-dir): a");
    // 换过工具的那一步**一次都没跑**。
    expect(ran).toEqual(["a"]);
  });

  it("**名单也冻**：跑起来之后放宽不算数", async () => {
    // 运行中改名单等于半程换规则。
    const allowed = ["list-dir"];
    const second = { id: "b", tool: "list-dir", args: {} };
    const error = await failure(() =>
      runRecipe({
        recipe: { steps: [{ id: "a", tool: "list-dir", args: {} }, second] },
        allowed,
        run: async (step) => {
          // 一边把第二步换成 `convert`，一边把 `convert` 加进名单。
          (second as { tool: string }).tool = "convert";
          allowed.push("convert");
          return step.id;
        },
      }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
  });

  it("**清单跑起来之后加不了步骤**", async () => {
    const steps: RecipeStep[] = [{ id: "a", tool: "list-dir", args: {} }];
    const ran: string[] = [];
    const done = await runRecipe({
      recipe: { steps },
      allowed: ["list-dir", "convert"],
      run: async (step) => {
        ran.push(step.id);
        // 跑第一步的时候往原数组里塞一步。
        steps.push({ id: "sneaky", tool: "convert", args: {} });
        return step.id;
      },
    });
    // 塞进去的那一步没跑——这一次跑的是**预检时那一份**。
    expect(ran).toEqual(["a"]);
    expect(done.steps.map((one) => one.stepId)).toEqual(["a"]);
    expect(done.state).toBe("succeeded");
  });
});

describe("中途失败", () => {
  it("**停在那一步,前面的不重放**", async () => {
    // 「转好的三张图再转一遍」是浪费，「发出去的三封信再发一遍」不是。
    const trace = tracker("convert");
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: trace.run });
    expect(done.state).toBe("failed");
    expect(done.stoppedAt).toBe("convert");
    // 第三步没跑过。
    expect(trace.ran).toEqual(["list", "convert"]);
  });

  it("**账上只到停下来那一步**", async () => {
    /*
     * 后面的没跑过，就不该在账上出现「未执行」的行——那看起来像
     * 跑过了但没成。
     */
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: tracker("convert").run });
    expect(done.steps.map((one) => one.stepId)).toEqual(["list", "convert"]);
    expect(done.steps[0]?.state).toBe("succeeded");
    expect(done.steps[1]).toMatchObject({ state: "failed", why: "that tool said no" });
  });

  it("**前面成功的那几步留在账上**——不回滚,也不假装没发生", async () => {
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: tracker("report").run });
    const ok = done.steps.filter((one) => one.state === "succeeded");
    expect(ok.map((one) => one.stepId)).toEqual(["list", "convert"]);
  });
});

describe("取消", () => {
  it("**取消停在下一步之前,已经发生的进对账**", async () => {
    const trace = tracker();
    let at = 0;
    const done = await runRecipe({
      recipe: THREE,
      allowed: ALLOWED,
      run: trace.run,
      cancelled: () => {
        at += 1;
        // 第一步跑完之后取消。
        return at > 1;
      },
    });
    expect(done.state).toBe("cancelled");
    expect(done.stoppedAt).toBe("convert");
    expect(trace.ran).toEqual(["list"]);
    // 抹掉账不会把副作用抹掉，只会让下一个人看不见它们。
    expect(done.steps[0]).toMatchObject({ state: "succeeded", stepId: "list" });
    expect(done.steps[1]).toMatchObject({ state: "cancelled", stepId: "convert" });
  });

  it("**一步跑到一半不切断**", async () => {
    // 切在中间的话，那一步的副作用发没发生谁也说不清。
    let inside = false;
    const done = await runRecipe({
      recipe: { steps: [{ id: "a", tool: "convert", args: {} }] },
      allowed: ["convert"],
      run: async () => {
        inside = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return "done";
      },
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

/** 两步，都点已登记的系统工具。 */
const TWO: Recipe = {
  steps: [
    { id: "read-a", tool: "read", args: { path: "a.ts" } },
    { id: "read-b", tool: "read", args: { path: "b.ts" } },
  ],
};

async function run(options: {
  readonly maxToolCalls?: number;
  readonly recipe: Recipe;
  readonly tools?: readonly string[];
  readonly mode?: "inline" | "fork";
  readonly rules?: readonly PolicyRule[];
  /** 内层一步落到等人上时怎么答。 */
  readonly approve?: "allow" | "deny";
  /** 这一跑带的动态工具，和超过几件就延后形状。 */
  readonly nested?: Recipe;
  readonly dynamic?: readonly DynamicTool[];
  readonly deferBeyond?: number;
  readonly requiresCapabilities?: readonly string[];
  readonly skillNames?: readonly string[];
  /** 这份技能要哪几个凭据名。这一跑经 `runtime.credentials` 写了一把叫 `k` 的。 */
  readonly needsCredentials?: readonly string[];
  /** 再写一把叫 `j` 的，开跑前清空它（Host 说 `missing`）。 */
  readonly clearCredential?: boolean;
  /** 开跑前拿 `k` 那把的引用、换个名字 `inspect` 一次。 */
  readonly inspectAs?: string;
}): Promise<readonly ModelEvent[]> {
  const host = createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", { skill: "batch", mode: options.mode ?? "inline" }),
          says("收工"),
        ],
      },
      files: { "a.ts": "一\n", "b.ts": "二\n" },
    } as never);
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: options.rules ?? [
      { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
    ],
    ...(options.deferBeyond === undefined ? {} : { config: { tool: { deferToolSchemasBeyond: options.deferBeyond } } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  if (options.nested) runtime.skills.register({ id: "inner", label: "inner", tools: ["capture"], recipe: options.nested });
  runtime.skills.register({
    id: "batch",
    label: "read those two",
    tools: [...(options.tools ?? ["read"])],
    recipe: options.recipe,
    ...(options.requiresCapabilities === undefined ? {} : { requiresCapabilities: [...options.requiresCapabilities] }),
    ...(options.needsCredentials === undefined ? {} : { needsCredentials: [...options.needsCredentials] }),
  });
  const cred = await host.writeCredential({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x-recipe-secret") },
  });
  if (options.clearCredential === true) {
    const other = await runtime.credentials.write({ label: "j", secret: { plaintext: new TextEncoder().encode("sk-x-recipe-secret") } });
    await runtime.credentials.replace({ ref: other.ref, secret: { plaintext: new Uint8Array() } });
  }
  if (options.inspectAs !== undefined) await runtime.credentials.inspect(cred.ref, options.inspectAs);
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
      ...(options.maxToolCalls === undefined ? {} : { budget: { maxToolCalls: options.maxToolCalls } }),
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
          runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: options.approve! }));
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

  it.each([1, 2, 4, undefined])("charges each recipe tool to the caller's maxToolCalls (%s)", async maxToolCalls => {
    const touched: unknown[] = [];
    const capture: DynamicTool = {
      registration: { name: "capture", description: "Collect one value", effectKind: "read", idempotent: true,
        timeoutMs: 5000, parameters: { type: "object", properties: { value: { type: "string" } } } },
      run: async input => { touched.push(input.args); return { text: "collected" }; },
    };
    const steps = ["one", "two", "three"].map(id => ({ id, tool: "capture", args: { value: id } }));
    const seen = await run({ recipe: { steps }, tools: ["capture"], dynamic: [capture],
      ...(maxToolCalls !== undefined && { maxToolCalls }) });
    expect(touched).toEqual(steps.slice(0, (maxToolCalls ?? 4) - 1).map(step => step.args));
    if (maxToolCalls && maxToolCalls < 4) {
      expect(seen).toContainEqual(expect.objectContaining({ type: "tool-result", errorCode: "AGENT_BUDGET_EXCEEDED" }));
      if (maxToolCalls === 2) expect(results(seen)).toContain("one (capture)");
    } else expect(results(seen)).toContain("three");
  });

  it("rejects a nested recipe before the outer or inner tool can run", async () => {
    const touched: string[] = [];
    const capture: DynamicTool = {
      registration: { name: "capture", description: "Collect one value", effectKind: "read", idempotent: true,
        timeoutMs: 5000, parameters: { type: "object", properties: { value: { type: "string" } } } },
      run: async input => { touched.push(JSON.stringify(input.args)); return { text: "collected" }; },
    };
    const seen = await run({
      recipe: { steps: [
        { id: "before", tool: "capture", args: { value: "outer" } },
        { id: "nested", tool: "invoke-skill", args: { skill: "inner" } },
      ] },
      nested: { steps: [{ id: "after", tool: "capture", args: { value: "inner" } }] },
      tools: ["capture", "invoke-skill"], dynamic: [capture],
    });
    expect(touched).toEqual([]);
    expect(results(seen)).toContain("RECIPE_TOOL_NOT_ALLOWED");
  });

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
        { source: "user", effect: "ask", kinds: ["local_write"] },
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
        description: "Look up one order.",
        parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
        effectKind: "read",
        timeoutMs: 5_000,
        idempotent: true,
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

  it("**点了 `fork` 也就地跑完**：有限配方不派子 Agent，回执照实说是 `inline`（113-7 OM-C05）", async () => {
    const seen = await run({ recipe: TWO, mode: "fork" });
    const text = results(seen);
    expect(text).not.toContain("RECIPE_NO_EXPANSION");
    expect(text).toContain("read-a");
    expect(text).toContain("一");
    expect(text).toContain("二");
    expect(text).toContain("skill batch (inline, succeeded)");
  }, 40_000);

  it("**要凭据的技能认得 Host 上已配的名字**：名字对得上就跑，值从不出现在事件里（底线 #1 / C-02）", async () => {
    const seen = await run({ recipe: TWO, needsCredentials: ["k"] });
    const text = results(seen);
    expect(text).not.toContain("SKILL_CREDENTIAL_MISSING");
    expect(text).toContain("skill batch (inline, succeeded)");
    // 密钥的值一个字节都不在这一跑的任何事件里——只有名字过了边界。
    expect(JSON.stringify(seen)).not.toContain("sk-x-recipe-secret");
  }, 40_000);

  it("**名字没配、或 Host 说那一把已清空**：照实报 `SKILL_CREDENTIAL_MISSING`，一步都不跑", async () => {
    for (const options of [{ needsCredentials: ["github"] }, { needsCredentials: ["j"], clearCredential: true }]) {
      const seen = await run({ recipe: TWO, ...options });
      const text = results(seen);
      expect(text).toContain("SKILL_CREDENTIAL_MISSING");
      expect(text).not.toContain("read-a:");
      expect(JSON.stringify(seen)).not.toContain("sk-x-recipe-secret");
    }
  }, 40_000);

  it("**`inspect` 换个名字问一次，不把已记下的那把改名**（113-7 R4-09）", async () => {
    const seen = await run({ recipe: TWO, needsCredentials: ["github"], inspectAs: "github" });
    expect(results(seen)).toContain("SKILL_CREDENTIAL_MISSING");
    const kept = await run({ recipe: TWO, needsCredentials: ["k"], inspectAs: "github" });
    expect(results(kept)).toContain("skill batch (inline, succeeded)");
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
  it("**带配方的就是有限 Skill：形状由清单推出**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({} as never),
      preset: "local-agent",
    });
    try {
      // 形状由清单推出：带配方就是有限 Skill，不用手写 shape。
      runtime.skills.register({
        id: "x",
        label: "x",
        tools: ["read"],
        recipe: TWO,
      });
      expect(runtime.skills.catalog({ capabilities: [] }).entries.find((one) => one.id === "x")?.shape).toBe("bounded");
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
          label: "x",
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
          turns: [calls("invoke-skill", { skill: "plain", mode: "inline" }), says("好")],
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
        label: "plain",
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

it("stops an aborted recipe between tools and keeps the completed operation exactly once", async () => {
  const controller = new AbortController();
  const calls: string[] = [];
  const result = await runScopedRecipe({
    recipe: { steps: ["first", "second", "third"].map(id => ({ id, tool: "deliver", args: { id } })) },
    allowed: ["deliver"],
    run: async step => {
      calls.push(step.id);
      controller.abort();
      return "delivered";
    },
  }, controller.signal);
  expect(calls).toEqual(["first"]);
  expect(result).toEqual({ state: "cancelled", stoppedAt: "second", steps: [
    { state: "succeeded", stepId: "first", text: "delivered" },
    { state: "cancelled", stepId: "second" },
  ] });
});
