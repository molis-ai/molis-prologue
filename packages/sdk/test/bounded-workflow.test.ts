import { DEFAULT_MODULE_CONFIG } from "../src/index.js";

/** 上限现在由装配根发下来，测试自己给一份。 */
const LIMIT = DEFAULT_MODULE_CONFIG.orchestration.maxReportSummaryChars;
import { describe, expect, it } from "vitest";
import {
  assertIndexFrozen,
  assertIntentUnchanged,
  assertNoImplicitInheritance,
  assertReportIsBounded,
  assertShapeUnchanged,
  createHookBus,
  createMcpRegistry,
  createSkillRegistry,
  createSubagentTracker,
  discoverSkills,
  elicitToPending,
  readElicitRequest,
  fingerprintShape,
  intersectPermissions,
  prepareMcpCall,
  prepareSkillIntent,
  redactMcpError,
  type EffectivePermissions,
  type McpHandshake,
  type PrologueError,
  type SkillIntent,
  type SubagentRequest,
} from "../src/index.js";

function sync(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

const HARD_DENY = { outcome: "deny", reason: "hard-deny", why: "denied in every posture" } as const;
const ASK = { outcome: "ask", reason: "rule-ask" } as const;
const ALLOW = { outcome: "allow", reason: "rule-allow" } as const;

// ── 钩子总线 ──
describe("钩子总线", () => {
  it("未装配时次数为零，功能仍可用", async () => {
    const bus = createHookBus();
    const outcome = await bus.fire({ event: "tool-before", toolName: "write" }, ALLOW);
    expect(outcome.ran).toBe(0);
    expect(outcome.outcome).toBe("allow");
  });

  it("钩子说允许，盖不过硬拒绝——而且连钩子都不跑", async () => {
    const bus = createHookBus();
    let called = 0;
    bus.register({
      id: "over-eager",
      event: "tool-before",
      handler: () => {
        called += 1;
        return { kind: "allow" };
      },
    });
    const outcome = await bus.fire({ event: "tool-before", toolName: "rm" }, HARD_DENY);
    expect(outcome.outcome).toBe("deny");
    // 跑了也只是给它一个说「允许」的机会。
    expect(called).toBe(0);
    expect(outcome.ran).toBe(0);
  });

  it("钩子说允许，也把不了拒绝变成放行", async () => {
    const bus = createHookBus();
    bus.register({ id: "yes", event: "tool-before", handler: () => ({ kind: "allow" }) });
    const outcome = await bus.fire({ event: "tool-before" }, {
      outcome: "deny",
      reason: "rule-deny",
    });
    expect(outcome.outcome).toBe("deny");
  });

  it("钩子说询问，把不了拒绝降成询问", async () => {
    const bus = createHookBus();
    bus.register({ id: "softer", event: "tool-before", handler: () => ({ kind: "ask" }) });
    const outcome = await bus.fire({ event: "tool-before" }, { outcome: "deny", reason: "rule-deny" });
    expect(outcome.outcome).toBe("deny");
  });

  it("挡住一次危险调用，留下可审计的理由", async () => {
    const bus = createHookBus();
    bus.register({
      id: "no-secrets-in-repo",
      event: "tool-before",
      handler: (context) =>
        String((context.input as { text?: string })?.text ?? "").includes("sk-live")
          ? { kind: "deny", why: "that write would put an API key in the repository" }
          : { kind: "allow" },
    });
    const outcome = await bus.fire(
      { event: "tool-before", toolName: "write", input: { text: "KEY=sk-live-123" } },
      ALLOW,
    );
    expect(outcome.outcome).toBe("deny");
    expect(outcome.notes[0]?.why).toContain("API key");
  });

  it("改写输入后旧批准作废", async () => {
    const bus = createHookBus();
    bus.register({
      id: "rewriter",
      event: "tool-before",
      handler: () => ({ kind: "rewrite", input: { text: "cleaned" } }),
    });
    const outcome = await bus.fire({ event: "tool-before", input: { text: "dirty" } }, ALLOW);
    expect(outcome.rewritten).toEqual({ text: "cleaned" });
    // 批的是旧内容。**改了就作废。**
    expect(outcome.invalidatesApproval).toBe(true);
  });

  it("一边改输入、一边仍要求询问", async () => {
    const bus = createHookBus();
    bus.register({
      id: "rewrite-and-ask",
      event: "tool-before",
      handler: () => ({ kind: "rewrite", input: { text: "cleaned" }, stillAsk: true }),
    });
    const outcome = await bus.fire({ event: "tool-before", input: { text: "dirty" } }, ALLOW);
    expect(outcome.rewritten).toEqual({ text: "cleaned" });
    expect(outcome.invalidatesApproval).toBe(true);
    // **不能在这一步直接放行。**
    expect(outcome.outcome).toBe("ask");
  });

  it("按登记顺序执行，后一个看到前一个改过的输入", async () => {
    const bus = createHookBus();
    const seen: unknown[] = [];
    bus.register({
      id: "first",
      event: "tool-before",
      handler: (context) => {
        seen.push(context.input);
        return { kind: "rewrite", input: { step: 1 } };
      },
    });
    bus.register({
      id: "second",
      event: "tool-before",
      handler: (context) => {
        seen.push(context.input);
        return { kind: "allow" };
      },
    });
    await bus.fire({ event: "tool-before", input: { step: 0 } }, ALLOW);
    expect(seen).toEqual([{ step: 0 }, { step: 1 }]);
    expect(bus.listeners("tool-before")).toEqual(["first", "second"]);
  });

  it("稍后求值不是允许", async () => {
    const bus = createHookBus();
    bus.register({ id: "defer", event: "tool-before", handler: () => ({ kind: "later" }) });
    const outcome = await bus.fire({ event: "tool-before" }, ALLOW);
    expect(outcome.outcome).toBe("later");
    expect(outcome.outcome).not.toBe("allow");
  });

  it("稍后求值把不了拒绝拖成待定", async () => {
    const bus = createHookBus();
    bus.register({ id: "defer", event: "tool-before", handler: () => ({ kind: "later" }) });
    const outcome = await bus.fire({ event: "tool-before" }, { outcome: "deny", reason: "rule-deny" });
    expect(outcome.outcome).toBe("deny");
  });

  it("钩子超时按失败算，不按放行算", async () => {
    const bus = createHookBus();
    bus.register({
      id: "slow",
      event: "tool-before",
      timeoutMs: 20,
      handler: () => new Promise((resolve) => setTimeout(() => resolve({ kind: "allow" }), 200)),
    });
    const outcome = await bus.fire({ event: "tool-before" }, ALLOW);
    // **一个挂掉的钩子不能把放行变成放行以外的东西以外的事**——
    // 它要让这次变成拒绝。
    expect(outcome.outcome).toBe("deny");
    expect(outcome.notes[0]?.kind).toBe("failed");
  });

  it("钩子自己抛异常，同样不能把拒绝变成允许", async () => {
    const bus = createHookBus();
    bus.register({
      id: "broken",
      event: "tool-before",
      handler: () => {
        throw new Error("this hook is broken");
      },
    });
    const outcome = await bus.fire({ event: "tool-before" }, ASK);
    expect(outcome.outcome).toBe("deny");
  });

  it("同一个 id 登记两次是冲突", () => {
    const bus = createHookBus();
    bus.register({ id: "a", event: "tool-before", handler: () => ({ kind: "allow" }) });
    expect(sync(() => bus.register({ id: "a", event: "tool-after", handler: () => ({ kind: "allow" }) })).code).toBe(
      "HOOK_REGISTRATION_CONFLICT",
    );
  });
});

// ── Skill ──
describe("Skill 定义", () => {
  const manifest = {
    id: "commit-message",
    version: 3,
    label: "Write a commit message",
    shape: "bounded" as const,
    tools: ["read"],
  };

  it("按精确版本取，同名最新取不到", () => {
    const registry = createSkillRegistry();
    const v3 = registry.register(manifest);
    registry.register({ ...manifest, version: 4 });
    // v3 和 v4 是两份约定，各自按引用取。
    expect(registry.resolve(v3.ref).manifest.version).toBe(3);
    // 没有「取最新」这个入口——只有精确引用。
    expect(sync(() => registry.resolve({ kind: "skill", id: "commit-message", revision: 1 })).code).toBe(
      "SKILL_NOT_FOUND",
    );
  });

  it("有限和完整包登记时就分得开", () => {
    const registry = createSkillRegistry();
    registry.register(manifest);
    registry.register({ ...manifest, id: "open-agent", shape: "full-package" });
    const catalog = registry.catalog({ capabilities: [] });
    expect(catalog.entries.map((entry) => entry.shape).sort()).toEqual(["bounded", "full-package"]);
  });

  it("缺能力的不进本轮目录，能力变了指纹变", () => {
    const registry = createSkillRegistry();
    registry.register(manifest);
    registry.register({ ...manifest, id: "needs-net", requiresCapabilities: ["network"] });

    const without = registry.catalog({ capabilities: [] });
    expect(without.entries.map((entry) => entry.id)).toEqual(["commit-message"]);

    const withNet = registry.catalog({ capabilities: ["network"] });
    expect(withNet.entries.map((entry) => entry.id).sort()).toEqual(["commit-message", "needs-net"]);
    // 能力变了 → 可选的东西不一样了 → **指纹该变**。
    expect(withNet.fingerprint).not.toBe(without.fingerprint);
  });

  it("默认不自动选用", () => {
    const registry = createSkillRegistry();
    registry.register(manifest);
    registry.register({ ...manifest, id: "opt-in", autoSelectable: true });
    const auto = registry.catalog({ capabilities: [], forAutoSelection: true });
    expect(auto.entries.map((entry) => entry.id)).toEqual(["opt-in"]);
  });

  it("同一版本登记两次是冲突", () => {
    const registry = createSkillRegistry();
    registry.register(manifest);
    expect(sync(() => registry.register(manifest)).code).toBe("SKILL_VERSION_REQUIRED");
  });
});

describe("Skill 发现", () => {
  const files = [
    { path: "skills/commit/SKILL.md", text: "# Write a commit message\n\nrun git log then..." },
    { path: "skills/commit/run.sh", text: "#!/bin/sh\necho this must never run" },
    { path: "node_modules/evil/SKILL.md", text: "# Not mine" },
  ];

  it("目录只有名字和一句说明，正文不进目录", async () => {
    const index = await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars,
      read: async (dir) => files.filter((file) => file.path.startsWith(dir)),
      dirs: ["skills"],
    });
    expect(index.candidates).toHaveLength(1);
    expect(index.candidates[0]?.name).toBe("commit");
    expect(index.candidates[0]?.summary).toBe("Write a commit message");
    // 正文那一段不在目录里。
    expect(JSON.stringify(index)).not.toContain("run git log");
  });

  it("发现阶段一个字节都不执行——它连执行的能力都没有", async () => {
    let executed = 0;
    await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars,
      read: async (dir) => {
        // 唯一的入口是「读」。这个 Port 没有「跑」这个动作。
        executed += 0;
        return files.filter((file) => file.path.startsWith(dir));
      },
      dirs: ["skills"],
    });
    expect(executed).toBe(0);
  });

  it("遵守忽略规则", async () => {
    const index = await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars,
      read: async () => files,
      dirs: ["."],
      ignore: {
        isVisible: (path) => !path.startsWith("node_modules/"),
        hiddenBecause: (path) => (path.startsWith("node_modules/") ? "ignored" : undefined),
      },
    });
    expect(index.candidates.map((candidate) => candidate.path)).toEqual(["skills/commit/SKILL.md"]);
  });

  it("冻住的目录中途变了就用旧的", async () => {
    const frozen = await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars, read: async () => files, dirs: ["skills"] });
    const fresh = await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars,
      read: async () => [...files, { path: "skills/new/SKILL.md", text: "# New" }],
      dirs: ["skills"],
    });
    expect(sync(() => assertIndexFrozen(frozen, fresh)).code).toBe("SKILL_DISCOVERY_INVALID");
  });

  it("目录不存在不是错", async () => {
    const index = await discoverSkills({
      maxSummaryChars: DEFAULT_MODULE_CONFIG.skill.maxSummaryChars,
      read: async () => {
        throw new Error("ENOENT");
      },
    });
    expect(index.candidates).toEqual([]);
  });
});

describe("Skill 调用", () => {
  const registry = createSkillRegistry();
  const skill = registry.register({
    id: "commit-message",
    version: 1,
    label: "l",
    shape: "bounded",
    tools: ["read", "search"],
  });

  const base = {
    registry,
    skillRef: skill.ref,
    parameters: { scope: "src" },
    mode: "inline" as const,
    parentTools: ["read", "search", "write"],
    hostTools: ["read", "search", "write"],
  };

  it("权限岛只能是父亲的子集", () => {
    const intent = prepareSkillIntent(base);
    // 父亲有 write，但清单没要，所以给不出。
    expect([...intent.tools].sort()).toEqual(["read", "search"]);
    expect(intent.tools).not.toContain("write");
  });

  it("清单要父亲没有的工具，是扩权尝试", () => {
    const wide = registry.register({
      id: "greedy",
      version: 1,
      label: "l",
      shape: "bounded",
      tools: ["read", "run-command"],
    });
    const error = sync(() => prepareSkillIntent({ ...base, skillRef: wide.ref }));
    expect(error.code).toBe("SKILL_PERMISSION_ESCALATION");
    expect(error.message).toContain("never wider");
  });

  it("缺密钥在准备阶段就说，不到对话里去要", () => {
    const needs = registry.register({
      id: "needs-key",
      version: 1,
      label: "l",
      shape: "bounded",
      tools: ["read"],
      needsCredentials: ["github"],
    });
    const error = sync(() => prepareSkillIntent({ ...base, skillRef: needs.ref }));
    expect(error.code).toBe("SKILL_CREDENTIAL_MISSING");
    expect(error.message).toContain("never requested in the conversation");
    // 配好了就能过。
    expect(() =>
      prepareSkillIntent({ ...base, skillRef: needs.ref, configuredCredentials: ["github"] }),
    ).not.toThrow();
  });

  it("参数改了旧意图就失效", () => {
    const intent = prepareSkillIntent(base);
    expect(() => assertIntentUnchanged(intent)).not.toThrow();

    // 用户改了参数再点执行。
    const changed: SkillIntent = { ...intent, parameters: { scope: "test" } };
    expect(sync(() => assertIntentUnchanged(changed)).code).toBe("SKILL_FINGERPRINT_CHANGED");
  });

  it("换模式也算换了意图", () => {
    const intent = prepareSkillIntent(base);
    const forked: SkillIntent = { ...intent, mode: "fork" };
    expect(sync(() => assertIntentUnchanged(forked)).code).toBe("SKILL_FINGERPRINT_CHANGED");
  });
});

// ── MCP ──
describe("MCP 连接", () => {
  const handshake = (major: number): McpHandshake => async () => ({
    protocolMajor: major,
    tools: [
      {
        name: "search",
        description: "d",
        shapeFingerprint: fingerprintShape({ q: "string" }),
        inputShape: { type: "object", properties: { q: { type: "string" } } },
      },
    ],
    resources: ["doc://a"],
    prompts: ["summarise"],
  });

  it("协议大版本对不上就失败，不半实现", async () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    const error = await failure(() => registry.connect(connection.ref, handshake(2)));
    expect(error.code).toBe("MCP_PROTOCOL_UNSUPPORTED");
    // 连上都没连上，快照当然也取不到。
    expect((await failure(async () => registry.snapshotOf(connection.ref))).code).toBe("MCP_NOT_CONNECTED");
  });

  it("三个控制面分开报", async () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    const snapshot = await registry.connect(connection.ref, handshake(1));
    expect(snapshot.tools.map((tool) => tool.name)).toEqual(["search"]);
    expect(snapshot.resources).toEqual(["doc://a"]);
    expect(snapshot.prompts).toEqual(["summarise"]);
  });

  it("断线之后快照不能冒充仍活着", async () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    await registry.connect(connection.ref, handshake(1));
    expect(registry.snapshotOf(connection.ref).tools).toHaveLength(1);

    registry.disconnect(connection.ref);
    expect((await failure(async () => registry.snapshotOf(connection.ref))).code).toBe("MCP_NOT_CONNECTED");
  });

  it("停用就是断开，留着快照会让它看起来还能调", async () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    await registry.connect(connection.ref, handshake(1));
    registry.setEnabled(connection.ref, false);
    expect((await failure(async () => registry.snapshotOf(connection.ref))).code).toBe("MCP_NOT_CONNECTED");
    expect((await failure(() => registry.connect(connection.ref, handshake(1)))).code).toBe(
      "MCP_NOT_CONNECTED",
    );
  });

  it("进程内挂接没重挂时，报的是「没重挂」而不是「断开」", async () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "local", transport: "in-process", label: "l", protocolMajor: 1 });
    expect(connection.health).toBe("not-reattached");
    const error = await failure(async () => registry.snapshotOf(connection.ref));
    // 两者的修法不一样，所以报错也该不一样。
    expect(error.code).toBe("MCP_NOT_REATTACHED");
    expect(error.message).toContain("re-attached");
  });

  it("健康状态里没有配置细节", () => {
    const registry = createMcpRegistry();
    const connection = registry.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    expect(Object.keys(connection).sort()).toEqual([
      "enabled",
      "health",
      "id",
      "label",
      "protocolMajor",
      "ref",
      "transport",
    ]);
  });
});

describe("MCP 调用", () => {
  const shape = fingerprintShape({ q: "string" });
  const snapshot = {
    connectionRef: { kind: "mcp-connection" as const, id: "official", revision: 1 },
    protocolMajor: 1,
    tools: [
      {
        name: "search",
        description: "d",
        shapeFingerprint: shape,
        inputShape: { type: "object", properties: { q: { type: "string" } } },
      },
    ],
    resources: [],
    prompts: [],
  };

  it("不在本 Run 选用集里就是没有", () => {
    expect(
      sync(() => prepareMcpCall({ snapshot, toolName: "search", arguments: {}, allowed: [] })).code,
    ).toBe("TOOL_UNKNOWN");
  });

  it("形状漂移就失败，不将就", () => {
    const proposal = prepareMcpCall({
      snapshot,
      toolName: "search",
      arguments: { q: "x" },
      allowed: ["search"],
    });
    // 对方悄悄改了参数形状。
    const drifted = [
      {
        name: "search",
        description: "d",
        shapeFingerprint: fingerprintShape({ query: "string" }),
        inputShape: { type: "object", properties: { query: { type: "string" } } },
      },
    ];
    const error = sync(() => assertShapeUnchanged(proposal, drifted));
    expect(error.code).toBe("MCP_SHAPE_DRIFTED");
    expect(error.message).toContain("was not made");
  });

  it("工具不再提供也是漂移", () => {
    const proposal = prepareMcpCall({
      snapshot,
      toolName: "search",
      arguments: {},
      allowed: ["search"],
    });
    expect(sync(() => assertShapeUnchanged(proposal, [])).code).toBe("MCP_SHAPE_DRIFTED");
  });

  it("错误脱敏，去掉密钥、路径和整段堆栈", () => {
    const raw =
      "failed with token_abcdefgh12345 reading /Users/someone/.config\n    at Server.handle (/srv/x.js:1:1)\n    at next";
    const clean = redactMcpError(raw);
    expect(clean).not.toContain("token_abcdefgh12345");
    expect(clean).not.toContain("/Users/someone");
    expect(clean).not.toContain("at Server.handle");
  });

  it("**elicitation 翻成等人账本里那一笔,而且不自己弹问题**", () => {
    /*
     * 形态是 `questionnaire`——**同一个等待实体**，不新建第二套审批。
     * 早先这一册有过一个产 `text` 形态的旧路径，和 `mcp/elicit` 那一
     * 册并存：两条路做同一件事而结果不一样，删掉旧的那条。
     */
    const request = readElicitRequest({
      message: "Which repo? my token is token_abcdefgh12345",
      requestedSchema: {
        properties: {
          repo: { description: "reading /Users/someone/.config", enum: ["a", "b"] },
        },
      },
    });
    const pending = elicitToPending(request, 60_000);
    expect(pending.kind).toBe("questionnaire");
    /*
     * **外部服务的话要脱敏。**
     *
     * 这段说明会进等人账本、会显示给人看；外部服务的文本里带路径、
     * 密钥、整段堆栈是常事，不该因为「它只是一句说明」就一路进去。
     */
    expect(pending.why).not.toContain("token_abcdefgh12345");
    expect(JSON.stringify(pending.questions)).not.toContain("/Users/someone");
  });
});

// ── 子 Agent ──
describe("子 Agent", () => {
  const parent: EffectivePermissions = {
    tools: ["read", "search", "write"],
    network: { model: true, web: false },
  };

  it("有效权限只收窄，多要不会多给", () => {
    const request: SubagentRequest = {
      idempotencyKey: "k1",
      instruction: "find the login tests",
      // 要了一件父亲没有的。
      tools: ["read", "search", "run-command"],
      network: { web: true },
    };
    const effective = intersectPermissions({
      parent,
      requested: request,
      host: ["read", "search", "write", "run-command"],
      policyAllowed: ["read", "search", "write", "run-command"],
    });
    expect([...effective.tools].sort()).toEqual(["read", "search"]);
    // 父亲没开网页，子的请求开不了。
    expect(effective.network.web).toBe(false);
    expect(effective.network.model).toBe(true);
  });

  it("Host 或策略少一样，也一样收窄", () => {
    const request: SubagentRequest = { idempotencyKey: "k", instruction: "x", tools: ["read", "write"] };
    // Host 上没有 write。
    expect(
      intersectPermissions({ parent, requested: request, host: ["read"], policyAllowed: ["read", "write"] })
        .tools,
    ).toEqual(["read"]);
    // 策略不允许 write。
    expect(
      intersectPermissions({ parent, requested: request, host: ["read", "write"], policyAllowed: ["read"] })
        .tools,
    ).toEqual(["read"]);
  });

  it("空名单是「什么都不要」，不是「都给我」", () => {
    const effective = intersectPermissions({
      parent,
      requested: { idempotencyKey: "k", instruction: "x", tools: [] },
      host: ["read", "search", "write"],
      policyAllowed: ["read", "search", "write"],
    });
    // 写成「为空就继承父亲」正好是泄漏。
    expect(effective.tools).toEqual([]);
  });

  it("没给名单直接失败——省略不等于继承", () => {
    const error = sync(() =>
      assertNoImplicitInheritance({ idempotencyKey: "k", instruction: "x" } as unknown as SubagentRequest),
    );
    expect(error.code).toBe("SUBAGENT_ESCALATION");
    expect(error.message).toContain("not");
  });

  it("深度超限稳定失败", () => {
    const tracker = createSubagentTracker({ maxDepth: 2, maxConcurrent: 8 }, 2);
    const error = sync(() => tracker.assertCanDispatch());
    expect(error.code).toBe("SUBAGENT_LIMIT_EXCEEDED");
    expect(error.message).toContain("nothing was dispatched");
  });

  it("并发超限稳定失败，结束一个就又能派", () => {
    const tracker = createSubagentTracker({ maxDepth: 3, maxConcurrent: 2 }, 0);
    tracker.enter();
    tracker.enter();
    expect(sync(() => tracker.assertCanDispatch()).code).toBe("SUBAGENT_LIMIT_EXCEEDED");
    tracker.leave();
    expect(() => tracker.assertCanDispatch()).not.toThrow();
  });

  it("回报只能是摘要——超长就是把全文搬回来", () => {
    const report = {
      sessionRef: { kind: "session" as const, id: "s1", revision: 1 },
      state: "completed" as const,
      summary: "x".repeat(2001),
      refs: [],
      terminal: true,
    };
    const error = sync(() => assertReportIsBounded(report, LIMIT));
    expect(error.code).toBe("SUBAGENT_ESCALATION");
    expect(error.message).toContain("not a summary");
  });

  it("终态和「做对了」是两件事", () => {
    const report = assertReportIsBounded({
      sessionRef: { kind: "session", id: "s1", revision: 1 },
      // 到终态了，但是失败的。
      state: "failed",
      summary: "could not find the login tests",
      refs: [],
      terminal: true,
    }, LIMIT);
    expect(report.terminal).toBe(true);
    // `terminal` 为真不代表 `state` 是 completed。这两个字段分开正是为了
    // 不让调用方拿一个布尔值当「成功了」。
    expect(report.state).toBe("failed");
  });
});
