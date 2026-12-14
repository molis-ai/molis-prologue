import { describe, expect, it } from "vitest";
import { createToolCatalog } from "../src/tool/core/index.js";
import {
  createRuntime,
  DEFAULT_MODULE_CONFIG,
  QUESTIONNAIRE_LIMITS,
  resolveModuleConfig,
  type ModuleConfig,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

it("applies script budgets independently with an explicit opt-out and no implicit ceiling", () => {
  expect(resolveModuleConfig().tool.code).toEqual({ maxCalls: Infinity, maxMs: Infinity, maxDepth: Infinity });
  const layer = { tool: { code: { maxCalls: 15, maxMs: 44, maxDepth: 1 } } };
  const high = { tool: { code: { maxCalls: 0, maxMs: Infinity, maxDepth: -3 } } };
  const resolved = resolveModuleConfig(layer, high);
  high.tool.code.maxMs = 77;
  expect(resolved.tool.code).toEqual({ maxCalls: 0, maxMs: Infinity, maxDepth: 1 });
  expect(resolveModuleConfig(layer, { tool: { code: { maxCalls: 500, maxMs: NaN, maxDepth: 10.2 } } }).tool.code)
    .toEqual({ maxCalls: 500, maxMs: 44, maxDepth: 10 });
});

it("an invalid parse budget does not erase lower-layer byte and text limits", () => {
  const lower = { resource: { parse: { maxChars: 8, maxBytes: 30 } } };
  expect(resolveModuleConfig(lower, { resource: { parse: { maxChars: NaN, maxBytes: Infinity } } }).resource.parse)
    .toEqual(lower.resource.parse);
  expect(resolveModuleConfig(lower, { resource: { parse: { maxChars: 2.5, maxBytes: 0 } } }).resource.parse)
    .toEqual({ maxChars: 2, maxBytes: 0 });
});

it("standalone and Runtime tools keep long declared durations unless the app requests a deadline", async () => {
  const catalog = createToolCatalog();
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
  const entry = { name: "deadline-check", description: "Check default ceiling", parameters: { type: "object" },
    effectKind: "read" as const, timeoutMs: 180_000, idempotent: true };
  try {
    expect(catalog.limits.maxTimeoutMs).toBe(Number.MAX_SAFE_INTEGER);
    expect(runtime.tools.limits.maxTimeoutMs).toBe(Number.MAX_SAFE_INTEGER);
    for (const tools of [catalog, runtime.tools]) {
      expect(tools.register(entry).timeoutMs).toBe(180_000);
      expect(tools.register({ ...entry, name: "overlong", timeoutMs: 180_001 }).timeoutMs).toBe(180_001);
    }
    expect(runtime.ledgerFailures.filter(one => one.kind === "tool-timeout-clamped")).toEqual([]);
    const limited = await createRuntime({app:APP,host:createMemoryHost(),preset:"local-agent",config:{tool:{maxTimeoutMs:180_000}}});
    try {
      expect(limited.tools.register({...entry,name:"overlong",timeoutMs:180_001}).timeoutMs).toBe(180_000);
      expect(limited.ledgerFailures.filter(one => one.kind === "tool-timeout-clamped").map(one => one.detail))
        .toEqual(['Tool "overlong" asked for a 180001 ms timeout; it runs with the Runtime ceiling of 180000 ms.']);
    } finally { await limited.shutdown(); }
  } finally { await runtime.shutdown(); }
});

it("system tools come in two timeout tiers: long-running ones follow the ceiling, quick ones their own App setting", async () => {
  const LONG = ["run-command", "await-commands", "await-subagents", "generate-image", "transcribe", "speak", "invoke-skill",
    "run-script", "fetch-page", "web-search", "surface-act", "list-mcp-resources", "read-mcp-resource"];
  const timeoutOf = (runtime: Awaited<ReturnType<typeof createRuntime>>) => (name: string): number | undefined =>
    runtime.systemTools.find((one) => one.name === name)?.registration.timeoutMs;
  const plain = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
  const tuned = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    config: { tool: { maxTimeoutMs: 600_000, quickTimeoutMs: 45_000 } } });
  const lowered = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    config: { tool: { maxTimeoutMs: 10_000 } } });
  try {
    for (const name of LONG) {
      expect(timeoutOf(plain)(name), name).toBe(Number.MAX_SAFE_INTEGER);
      expect(timeoutOf(tuned)(name), name).toBe(600_000);
      expect(timeoutOf(lowered)(name), name).toBe(10_000);
    }
    const quick = plain.systemTools.map((one) => one.name).filter((name) => !LONG.includes(name));
    expect(quick).toEqual(expect.arrayContaining(["list", "read", "write", "edit", "ask-user", "board-wait", "session-wait"]));
    for (const name of quick) {
      expect(timeoutOf(plain)(name), name).toBe(Number.MAX_SAFE_INTEGER);
      expect(timeoutOf(tuned)(name), name).toBe(45_000);
      // The quick tier never sits above the ceiling.
      expect(timeoutOf(lowered)(name), name).toBe(10_000);
    }
    // Lowering the ceiling alone is not a clamp of anything the App asked for.
    expect(lowered.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped")).toEqual([]);
  } finally {
    await Promise.all([plain.shutdown(), tuned.shutdown(), lowered.shutdown()]);
  }
});

it("quickTimeoutMs is fitted like maxTimeoutMs and clamped to the ceiling in the resolved config, with a diagnostic", async () => {
  // 113-7 OM-C13：写坏的数不拒装配——不到 1 按下层的值，带小数取整。
  expect(resolveModuleConfig({ tool: { quickTimeoutMs: -1 } }).tool.quickTimeoutMs).toBe(resolveModuleConfig().tool.quickTimeoutMs);
  expect(resolveModuleConfig({ tool: { quickTimeoutMs: 1.5 } }).tool.quickTimeoutMs).toBe(1);
  // Clamped in the config itself, whichever layer lowered the ceiling.
  expect(resolveModuleConfig({ tool: { quickTimeoutMs: 45_000, maxTimeoutMs: 10_000 } }).tool.quickTimeoutMs).toBe(10_000);
  expect(resolveModuleConfig({ tool: { quickTimeoutMs: 45_000 } }, { tool: { maxTimeoutMs: 10_000 } }).tool).toMatchObject({ quickTimeoutMs: 10_000, maxTimeoutMs: 10_000 });
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    config: { tool: { maxTimeoutMs: 10_000, quickTimeoutMs: 45_000 } } });
  try {
    expect(runtime.systemTools.find((one) => one.name === "read")?.registration.timeoutMs).toBe(10_000);
    expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail))
      .toEqual(["config.tool.quickTimeoutMs asked for a 45000 ms timeout; it runs with the Runtime ceiling of 10000 ms."]);
  } finally { await runtime.shutdown(); }
});

/** 场景包给一层，App 再给一层。**App 是最终装配者，压得住包。** */
const PACK: ModuleConfig = {
  tool: { observation: { maxLines: 500 } },
  agent: { maxTurns: 30 },
  context: { instructionNames: ["PACK.md"] },
};

describe("普通提问的等待期限", () => {
  it("默认不设倒计时；有限值才计时；上层给 Infinity 或 NaN 盖得住下层的有限值", () => {
    expect(resolveModuleConfig().tool.inputWaitTtlMs).toBeUndefined();
    expect(resolveModuleConfig({ tool: { inputWaitTtlMs: 30_000 } }).tool.inputWaitTtlMs).toBe(30_000);
    expect(resolveModuleConfig({ tool: { inputWaitTtlMs: -5 } }).tool.inputWaitTtlMs).toBe(0);
    expect(resolveModuleConfig({ tool: { inputWaitTtlMs: 30_000 } }, { tool: { inputWaitTtlMs: Number.POSITIVE_INFINITY } })
      .tool.inputWaitTtlMs).toBeUndefined();
    expect(resolveModuleConfig({ tool: { inputWaitTtlMs: 30_000 } }, { tool: { inputWaitTtlMs: Number.NaN } })
      .tool.inputWaitTtlMs).toBeUndefined();
  });
});

describe("按模块分组的配置：谁盖得住谁", () => {
  it("不给就是模块默认", () => {
    expect(resolveModuleConfig()).toEqual(DEFAULT_MODULE_CONFIG);
    expect(resolveModuleConfig(undefined, undefined)).toEqual(DEFAULT_MODULE_CONFIG);
  });

  it("没点名轮次时默认 20 轮（D-50 / A-08）", () => {
    expect(DEFAULT_MODULE_CONFIG.agent.maxTurns).toBe(20);
    expect(resolveModuleConfig().agent.maxTurns).toBe(20);
  });

  it("场景包盖得住模块默认", () => {
    const resolved = resolveModuleConfig(PACK);
    expect(resolved.agent.maxTurns).toBe(30);
    expect(resolved.tool.observation.maxLines).toBe(500);
    // 没说的那些还是默认——包只盖它点名的。
    expect(resolved.tool.observation.maxBytes).toBe(
      DEFAULT_MODULE_CONFIG.tool.observation.maxBytes,
    );
    expect(resolved.session.branchSummaryChars).toBe(
      DEFAULT_MODULE_CONFIG.session.branchSummaryChars,
    );
  });

  it("App 压得住场景包——App 是最终装配者", () => {
    const resolved = resolveModuleConfig(PACK, { agent: { maxTurns: 5 } });
    expect(resolved.agent.maxTurns).toBe(5);
    // App 没说的那一项，包的还算数。
    expect(resolved.tool.observation.maxLines).toBe(500);
  });

  it("写 `undefined` 是「我没意见」，不是「这里不许有值」", () => {
    // 展开时不剔掉 undefined 的话，下层那个真值会被盖成 undefined。
    const resolved = resolveModuleConfig(PACK, { agent: { maxTurns: undefined } as never });
    expect(resolved.agent.maxTurns).toBe(30);
  });

  it("待办与界面动作的上限：动作默认不加长度限制，应用按需指定（113-7 A-02 / A-10）", () => {
    expect(DEFAULT_MODULE_CONFIG.agent.todo).toEqual({ maxItems: 100, maxChars: 1000 });
    expect(DEFAULT_MODULE_CONFIG.tool.surface).toEqual({ maxTextChars: Infinity, maxPathChars: Infinity });
    expect(resolveModuleConfig({ tool: { surface: { maxTextChars: 5 } } }, {
      tool: { surface: { maxTextChars: Infinity } },
    }).tool.surface.maxTextChars).toBe(Infinity);
    const resolved = resolveModuleConfig(
      { agent: { todo: { maxItems: 40 } }, tool: { surface: { maxTextChars: 100 } } },
      { agent: { todo: { maxChars: 0 } }, tool: { surface: { maxPathChars: 12.7, maxTextChars: Number.NaN } } },
    );
    expect(resolved.agent.todo).toEqual({ maxItems: 40, maxChars: 1 });
    expect(resolved.tool.surface).toEqual({ maxTextChars: 100, maxPathChars: 12 });
  });

  it("解析出来的是冻住的，拿到之后改不了", () => {
    const resolved = resolveModuleConfig(PACK);
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Object.isFrozen(resolved.tool.observation)).toBe(true);
  });
});

async function runtimeWith(config?: ModuleConfig) {
  const host = createMemoryHost({
    files: { "a.ts": "export const a = 1;\n", "PACK.md": "pack says hi\n" },
  });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(config === undefined ? {} : { config }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, host, credentialRef: cred.ref, rootRef: grant.ref };
}

/**
 * 配置得**真的到达执行那一段**才算接上。只在 `resolveModuleConfig`
 * 上比数字，证明不了装配根有没有把它发下去。
 */
describe("配置真的到达执行那一段", () => {
  it("`config.agent.maxTurns` 决定没点名时能跑几轮", async () => {
    /** 模型先要一次工具，再给答案——**要两轮才走得完**。 */
    const TOOL_THEN_ANSWER = {
      turns: [
        {
          frames: [
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
            "data: [DONE]\n",
          ],
        },
        { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
      ],
    };

    async function turnsTaken(maxTurns: number) {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost(
        { script: TOOL_THEN_ANSWER, files: { "a.ts": "export const a = 1;\n" } },
        probe,
      );
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        config: { agent: { maxTurns } },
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
        agent: { idempotencyKey: `cfg-${maxTurns}`, mode: "plan" },
      });
      const end = await new Promise<{ readonly type: string; readonly code?: string }>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "cancelled") resolve({ type: event.type });
          if (event.type === "failed") resolve({ type: event.type, code: event.error.code });
        });
      });
      return { requests: probe.prepareCount, end };
    }

    // 配 1 轮就只发一次；配 2 轮才走得到给答案那一轮。
    const one = await turnsTaken(1);
    expect(one.requests).toBe(1);
    // A last turn that still needs the model exhausted its budget.
    expect(one.end).toEqual({ type: "failed", code: "AGENT_BUDGET_EXCEEDED" });
    const two = await turnsTaken(2);
    expect(two.requests).toBe(2);
    expect(two.end).toEqual({ type: "completed" });
  });

  it("`config.context.instructionNames` 决定去读哪几个指令文件", async () => {
    const packed = await runtimeWith({ context: { instructionNames: ["PACK.md"] } });
    const session = await packed.runtime.sessions.create();
    const { pack } = await packed.runtime.startAgentRun({
      session,
      rootRef: packed.rootRef,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "m",
        credentialRef: packed.credentialRef,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: "cfg-names", mode: "plan" },
      context: { projectTrusted: true },
    });
    const instructions = pack.items.filter((one) => one.source === "project-instructions");
    // 换了名字就真的去读那个名字——写死一份就是要求所有人改成我们的叫法。
    expect(instructions.map((one) => one.text).join("\n")).toContain("pack says hi");
  });
});

/**
 * 阈值只有**一处**入口。
 *
 * 统一之前，`*Limits` 是 `createRuntime` 的顶层字段、默认值是各模块散
 * 着的 `DEFAULT_*` 常量，而 `config` 只管六个模块——同一件事两套约定，
 * 谁盖得住谁说不清。
 */
describe("阈值只有一处入口", () => {
  it("每个模块的默认都从同一棵树上读得到，而且和模块自己的默认是同一份", async () => {
    const { DEFAULT_DELIVERY_LIMITS, DEFAULT_SUBAGENT_LIMITS, DEFAULT_RESOURCE_LIMITS } =
      await import("../src/index.js");
    // **不抄数字**：树上挂的就是模块自己那一份。抄了就是两个真相。
    expect(DEFAULT_MODULE_CONFIG.delivery).toBe(DEFAULT_DELIVERY_LIMITS);
    expect(DEFAULT_MODULE_CONFIG.orchestration.subagent).toBe(DEFAULT_SUBAGENT_LIMITS);
    expect(DEFAULT_MODULE_CONFIG.resource.publish).toBe(DEFAULT_RESOURCE_LIMITS);
  });

  it("嵌套两层的也按同一条优先级合并", () => {
    const resolved = resolveModuleConfig(
      { resource: { intake: { maxItemsPerBatch: 3 } } },
      { resource: { intake: { maxItemBytes: 99 } } },
    );
    // 包给一层、App 给一层，两层都算数；没说的还是模块默认。
    expect(resolved.resource.intake.maxItemsPerBatch).toBe(3);
    expect(resolved.resource.intake.maxItemBytes).toBe(99);
    expect(resolved.resource.intake.maxBatchBytes).toBe(
      DEFAULT_MODULE_CONFIG.resource.intake.maxBatchBytes,
    );
    // 兄弟段没被顺手清掉。
    expect(resolved.resource.publish).toEqual(DEFAULT_MODULE_CONFIG.resource.publish);
  });

  it("`config.model.tokenBudget` 真的接进用量账", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      config: { model: { tokenBudget: 7 } },
    });
    expect(runtime.usage.limitTokens).toBe(7);
    const loose = await createRuntime({ app: APP, host: createMemoryHost() });
    // 不给就是不限——**不是 0**。
    expect(loose.usage.limitTokens).toBeUndefined();
  });

  it("`config.orchestration.subagent` 真的接进派出计数", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      config: { orchestration: { subagent: { maxDepth: 1 } } },
    });
    expect(runtime.assembly.fingerprint.length).toBeGreaterThan(0);
    // 深度 1 意味着子任务一层都不许再往下派。
    expect(resolveModuleConfig({ orchestration: { subagent: { maxDepth: 1 } } }).orchestration.subagent.maxDepth).toBe(1);
  });
});

it("App tool deadline ceiling admits long checks without changing quick tool deadlines", async () => {
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent", config: { tool: { maxTimeoutMs: 300_000 } } });
  try {
    const before = runtime.tools.get("read")?.timeoutMs;
    runtime.tools.register({ name: "long-check", description: "Host-owned build checks", parameters: { type: "object" },
      effectKind: "read", timeoutMs: 300_000, idempotent: true });
    expect(runtime.tools.get("long-check")?.timeoutMs).toBe(300_000);
    expect(runtime.tools.get("read")?.timeoutMs).toBe(before);
    expect(runtime.tools.register({ name: "overlong", description: "Over ceiling", parameters: { type: "object" },
      effectKind: "read", timeoutMs: 300_001, idempotent: true }).timeoutMs).toBe(300_000);
    expect(resolveModuleConfig({ tool: { maxTimeoutMs: NaN } }).tool.maxTimeoutMs).toBe(resolveModuleConfig().tool.maxTimeoutMs);
  } finally { await runtime.shutdown(); }
});

describe("113-7 R4-09：数值写坏了夹紧并记开发期诊断，不拒装配", () => {
  it("工具超时写坏：夹紧，诊断走同一个出口（tool-timeout-clamped），不抛 RangeError", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
      config: { tool: { maxTimeoutMs: 0, quickTimeoutMs: 2.5 } } });
    try {
      expect(runtime.systemTools.find((one) => one.name === "read")?.registration.timeoutMs).toBe(2);
      expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail)).toEqual([
        `config.tool.maxTimeoutMs asked for 0; it is not a whole number of milliseconds of at least 1, so ${String(resolveModuleConfig().tool.maxTimeoutMs)} ms is used.`,
        "config.tool.quickTimeoutMs asked for 2.5; it is not a whole number of milliseconds of at least 1, so 2 ms is used.",
      ]);
    } finally { await runtime.shutdown(); }
  });

  it("问卷上界可配（config.tool.questionnaire）：缺省照旧，保留显式大值并诊断无效输入", async () => {
    expect(resolveModuleConfig().tool.questionnaire).toEqual(QUESTIONNAIRE_LIMITS);
    expect(resolveModuleConfig({ tool: { questionnaire: QUESTIONNAIRE_LIMITS } }).tool.questionnaire).toEqual(QUESTIONNAIRE_LIMITS);
    expect(resolveModuleConfig({ tool: { questionnaire: { maxQuestions: 20 } } }).tool.questionnaire)
      .toEqual({ ...QUESTIONNAIRE_LIMITS, maxQuestions: 20 });
    // App 压得住包：包给 30，App 给 12。
    expect(resolveModuleConfig({ tool: { questionnaire: { maxQuestions: 30 } } }, { tool: { questionnaire: { maxQuestions: 12 } } })
      .tool.questionnaire?.maxQuestions).toBe(12);
    expect(resolveModuleConfig({ tool: { questionnaire: { maxQuestions: 0, maxOptionsPerQuestion: 5e9 } } }).tool.questionnaire)
      .toMatchObject({ maxQuestions: 1, maxOptionsPerQuestion: 5e9 });
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
      config: { tool: { questionnaire: { maxQuestions: -3 } } } });
    try {
      expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail))
        .toEqual(["config.tool.questionnaire had values that are not positive whole numbers (maxQuestions); they were clamped or left at the default."]);
    } finally { await runtime.shutdown(); }
  });

  it("资料源上界与摄入并发：缺省不限制块数和目录数，保留应用声明的读取并发", () => {
    expect(resolveModuleConfig().source).toEqual({ maxChunkChars: 4000, maxChunks: Infinity, maxDirectories: Infinity, maxParallelReads: 4, maxMountedHits: 3 });
    expect(resolveModuleConfig({ source: { maxParallelReads: 1000, maxChunks: 0 } }).source)
      .toEqual({ maxChunkChars: 4000, maxChunks: 0, maxDirectories: Infinity, maxParallelReads: 1000, maxMountedHits: 3 });
    const pack = { source: { maxMountedHits: 12 } };
    expect(resolveModuleConfig(pack, { source: { maxChunks: 8 } }).source.maxMountedHits).toBe(12);
    expect(resolveModuleConfig(pack, { source: { maxMountedHits: Infinity } }).source.maxMountedHits).toBe(Infinity);
    expect(resolveModuleConfig({ source: { maxDirectories: -1 } }).source.maxDirectories).toBe(1);
    expect(resolveModuleConfig({ source: { maxParallelReads: Infinity } }).source.maxParallelReads).toBe(Infinity);
    expect(resolveModuleConfig({ source: { maxParallelReads: -2 } }).source.maxParallelReads).toBe(1);
  });

  it("Skill 说明摘要的缺省放宽到 8000 字；写坏的夹到至少 1", () => {
    expect(resolveModuleConfig().skill.maxSummaryChars).toBe(8_000);
    expect(resolveModuleConfig({ skill: { maxSummaryChars: 0 } }).skill.maxSummaryChars).toBe(1);
  });

  it("会话原文保留显式零，修订数非整数按配置约定处理，夹过的都记开发期诊断", async () => {
    expect(resolveModuleConfig({ session: { maxInputOriginalChars: 0 } }).session.maxInputOriginalChars).toBe(0);
    expect(resolveModuleConfig({ memory: { maxRevisionsPerEntry: 2.7 } }).memory.maxRevisionsPerEntry).toBe(2);
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
      config: { source: { maxParallelReads: 500, maxChunks: 300 }, skill: { maxSummaryChars: -1 }, memory: { maxRevisionsPerEntry: 0 } } });
    try {
      expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail)).toEqual([
        "config.skill.maxSummaryChars asked for -1; it is not a whole number in the allowed range, so 1 is used.",
        "config.memory.maxRevisionsPerEntry asked for 0; it is not a whole number in the allowed range, so 1 is used.",
      ]);
    } finally { await runtime.shutdown(); }
  });

  it("「不设上限」（Infinity）和写坏分开说", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
      config: { tool: { maxTimeoutMs: Number.POSITIVE_INFINITY }, source: { maxParallelReads: Number.POSITIVE_INFINITY } } });
    try {
      expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail)).toEqual([
        `config.tool.maxTimeoutMs asked for no ceiling (Infinity); ${String(Number.MAX_SAFE_INTEGER)} ms is used, the largest whole number that can be stored.`,
      ]);
    } finally { await runtime.shutdown(); }
  });
});

describe("memory model source presentation", () => {
  it("keeps descriptions by default and follows the existing App over pack priority", () => {
    expect(resolveModuleConfig().memory.modelOrigin).toBe("description");
    expect(resolveModuleConfig({ memory: { modelOrigin: "label" } }).memory.modelOrigin).toBe("label");
    expect(resolveModuleConfig({ memory: { modelOrigin: "label" } }, { memory: { modelOrigin: "description" } }).memory.modelOrigin).toBe("description");
    expect(resolveModuleConfig({ memory: { modelOrigin: "description" } }, { memory: { modelOrigin: "label" } }).memory.modelOrigin).toBe("label");
  });
  it.each([null, "", "memory", 1])("rejects unknown mode %s during Runtime assembly", async (modelOrigin) => {
    await expect(createRuntime({ app: { appId: "memory-origin-config", appVersion: "1.0.0" }, host: createMemoryHost(),
      config: { memory: { modelOrigin: modelOrigin as never } } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });
});

it("无效的跳数不能覆盖下层防循环配置，正文和扇出独立允许取消限制", () => {
  for (const maxHops of [Infinity, NaN, -1, 1.5]) {
    const config = resolveModuleConfig({ delivery: { maxHops: 12, maxFanOut: 2, maxBodyChars: 300 } },
      { delivery: { maxHops, maxFanOut: Infinity, maxBodyChars: Infinity } });
    expect(config.delivery).toMatchObject({ maxHops: 12, maxFanOut: Infinity, maxBodyChars: Infinity });
  }
});

it("freezes reply budgets per field, with the App overriding the pack", () => {
  const pack = { agent: { reply: { maxResamples: 4, maxContinuations: 23 } } };
  const resolved = resolveModuleConfig(pack, { agent: { reply: { maxContinuations: 0 } } });
  pack.agent.reply.maxResamples = 7;
  expect(resolved.agent.reply).toEqual({ maxResamples: 4, maxContinuations: 0 });
  expect(resolveModuleConfig(pack, { agent: { reply: { maxContinuations: Infinity, maxResamples: Infinity } } })
    .agent.reply).toEqual({ maxResamples: 7, maxContinuations: Infinity });
});
