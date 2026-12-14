import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { freezePolicy, freezeRules, loadPolicySnapshot, resolvePosture, type PolicyRule, type PolicySnapshot, type PolicySnapshotStore, type PolicySubject, type PolicyTarget, type PrologueError } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { evaluate } from "../src/effect-policy/api/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASKING = resolvePosture({ sandbox: "workspace-write" });

const MCP_ASK: PolicyRule = {
  source: "user",
  effect: "ask",
  match: { what: "tool", namePrefix: "mcp:" },
};
const INVOKE_SKILL_ALLOW: PolicyRule = {
  source: "user",
  effect: "allow",
  match: { what: "tool", name: "invoke-skill" },
};
/** MCP 前缀询问，加上 invoke-skill 的精确允许。询问仍盖不过拒绝。 */
const COMBINED: readonly PolicyRule[] = [MCP_ASK, INVOKE_SKILL_ALLOW];

const tool = (name: string, input = "{}"): PolicySubject => ({ what: "tool", name, input });
const mcpTool = tool("mcp:docs/search");
const invokeSkill = tool("invoke-skill");
const nearPrefix = tool("mcpfoo");
const unrelated = tool("write");

const targetOf = (subject: PolicySubject, kind: PolicyTarget["kind"] = "external_send"): PolicyTarget => ({
  kind,
  subject,
});

function decisionOf(rules: readonly PolicyRule[], subject: PolicySubject) {
  return evaluate(rules, targetOf(subject), ASKING);
}

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("工具规范名的字面 namePrefix", () => {
  it("mcp: 只挑到规范名以此开头的工具，挑不到近邻或别的类别", () => {
    const allowPrefix: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp:" } },
    ];
    expect(decisionOf(allowPrefix, mcpTool)).toMatchObject({ outcome: "allow", reason: "rule-allow" });
    expect(decisionOf(allowPrefix, tool("mcp:server/write")).outcome).toBe("allow");
    expect(decisionOf(allowPrefix, invokeSkill).outcome).toBe("ask");
    expect(decisionOf(allowPrefix, nearPrefix).outcome).toBe("ask");
    expect(decisionOf(allowPrefix, unrelated).outcome).toBe("ask");
    expect(decisionOf(allowPrefix, { what: "path", segments: ["mcp:"] }).outcome).toBe("ask");
    expect(
      decisionOf(allowPrefix, { what: "command", executable: "mcp:", argv: [] }).outcome,
    ).toBe("ask");
    expect(decisionOf(allowPrefix, { what: "network", origin: "mcp:" }).outcome).toBe("ask");
    expect(decisionOf(allowPrefix, { what: "other", label: "mcp:docs/search" }).outcome).toBe("ask");
  });

  it("没有 namePrefix 的规则保持原来的精确名行为", () => {
    const exact: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", name: "invoke-skill" } },
    ];
    expect(decisionOf(exact, invokeSkill).outcome).toBe("allow");
    expect(decisionOf(exact, mcpTool).outcome).toBe("ask");
  });

  it("namePrefix 按字面比，不当 glob 也不当正则", () => {
    const starred: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp*" } },
    ];
    expect(decisionOf(starred, tool("mcp*:x")).outcome).toBe("allow");
    expect(decisionOf(starred, mcpTool).outcome).toBe("ask");

    const dotted: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp." } },
    ];
    expect(decisionOf(dotted, tool("mcp.x")).outcome).toBe("allow");
    expect(decisionOf(dotted, mcpTool).outcome).toBe("ask");
  });

  it("精确名和 inputGlob 与 namePrefix 同时成立", () => {
    const bothName: PolicyRule[] = [
      {
        source: "user",
        effect: "allow",
        match: { what: "tool", name: "mcp:docs/search", namePrefix: "mcp:" },
      },
    ];
    expect(decisionOf(bothName, mcpTool).outcome).toBe("allow");
    expect(decisionOf(bothName, tool("mcp:docs/write")).outcome).toBe("ask");
    expect(decisionOf(bothName, invokeSkill).outcome).toBe("ask");

    const withInput: PolicyRule[] = [
      {
        source: "user",
        effect: "allow",
        match: { what: "tool", namePrefix: "mcp:", inputGlob: '*"q":"docs/*' },
      },
    ];
    expect(decisionOf(withInput, tool("mcp:docs/search", '{"q":"docs/a.md"}')).outcome).toBe("allow");
    expect(decisionOf(withInput, tool("mcp:docs/search", '{"q":"src/a.ts"}')).outcome).toBe("ask");
    expect(decisionOf(withInput, tool("invoke-skill", '{"q":"docs/a.md"}')).outcome).toBe("ask");
  });

  it("evaluate 与 dryRun 给出同一份决定", () => {
    const target = targetOf(mcpTool);
    expect(evaluate(COMBINED, target, ASKING)).toEqual(dryRun(COMBINED, target, ASKING));
    expect(evaluate(COMBINED, targetOf(invokeSkill), ASKING)).toEqual(
      dryRun(COMBINED, targetOf(invokeSkill), ASKING),
    );
  });
});

describe("组合规则的优先级", () => {
  it("MCP 询问，invoke-skill 精确允许，其余往外送的工具落到默认询问", () => {
    expect(decisionOf(COMBINED, mcpTool)).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    expect(decisionOf(COMBINED, invokeSkill)).toMatchObject({
      outcome: "allow",
      reason: "rule-allow",
    });
    expect(decisionOf(COMBINED, unrelated)).toMatchObject({
      outcome: "ask",
      reason: "external-default",
    });
  });

  it("组织地板的拒绝盖过前缀允许", () => {
    const rules: PolicyRule[] = [
      { source: "org", effect: "deny", match: { what: "tool", namePrefix: "mcp:" } },
      { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp:" } },
      INVOKE_SKILL_ALLOW,
    ];
    expect(decisionOf(rules, mcpTool)).toMatchObject({ outcome: "deny", reason: "floor-deny" });
    expect(decisionOf(rules, invokeSkill).outcome).toBe("allow");
  });

  it("询问仍排在允许前面：全工具允许盖不过 MCP 前缀询问", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool" } },
      MCP_ASK,
    ];
    expect(decisionOf(rules, mcpTool).outcome).toBe("ask");
    expect(decisionOf(rules, unrelated).outcome).toBe("allow");
  });

  it("没人提到的外部工具默认问；App 显式写的前缀允许才放行它", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp:" } },
    ];
    expect(evaluate([], targetOf(mcpTool, "external_send"), ASKING)).toMatchObject({
      outcome: "ask",
      reason: "external-default",
    });
    expect(evaluate(rules, targetOf(mcpTool, "external_send"), ASKING)).toMatchObject({
      outcome: "allow",
      reason: "rule-allow",
    });
  });
});

describe("空前缀 fail-closed", () => {
  const emptyPrefix: PolicyRule[] = [
    { source: "user", effect: "ask", match: { what: "tool", namePrefix: "" } },
  ];

  it("evaluate / dryRun / freezeRules 都报 POLICY_RULE_INVALID，不会变成匹配全部", () => {
    for (const run of [
      () => evaluate(emptyPrefix, targetOf(mcpTool), ASKING),
      () => dryRun(emptyPrefix, targetOf(unrelated), ASKING),
      () => freezeRules(emptyPrefix),
    ]) {
      expect(failure(run).code).toBe("POLICY_RULE_INVALID");
    }
  });

  it("createRuntime 冻规则时同样拒掉空前缀", async () => {
    const error = await asyncFailure(() =>
      openForInspection({
        app: APP,
        host: createMemoryHost(),
        rules: emptyPrefix,
        posture: { sandbox: "workspace-write" },
      }),
    );
    expect(error.code).toBe("POLICY_RULE_INVALID");
  });
});

describe("非字符串前缀 fail-closed", () => {
  const jsPrefix = (namePrefix: unknown): readonly PolicyRule[] =>
    [{ source: "user", effect: "ask", match: { what: "tool", namePrefix } }] as unknown as PolicyRule[];

  it("dryRun / freezeRules 对 null 和数字都报 POLICY_RULE_INVALID", () => {
    for (const namePrefix of [null, 1]) {
      const rules = jsPrefix(namePrefix);
      for (const run of [
        () => dryRun(rules, targetOf(mcpTool), ASKING),
        () => freezeRules(rules),
      ]) {
        expect(failure(run).code).toBe("POLICY_RULE_INVALID");
      }
    }
  });

  it("createRuntime 冻规则时同样拒掉 null 和数字前缀", async () => {
    for (const namePrefix of [null, 1]) {
      const error = await asyncFailure(() =>
        openForInspection({
          app: APP,
          host: createMemoryHost(),
          rules: jsPrefix(namePrefix),
          posture: { sandbox: "workspace-write" },
        }),
      );
      expect(error.code).toBe("POLICY_RULE_INVALID");
    }
  });
});

describe("createRuntime 副作用链", () => {
  it("MCP 批准前不执行；invoke-skill 精确允许可派出；无关工具停在待批且次数为零", async () => {
    const host = createMemoryHost();
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: COMBINED,
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();
    const commandsBefore = host.commandCount();

    let mcpRan = 0;
    const mcpEffect = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject: mcpTool,
        summary: "call mcp:docs/search",
        inputFingerprint: "fp-mcp-docs-search",
      },
      now,
    );
    expect(mcpEffect.state).toBe("awaiting-approval");
    expect(mcpEffect.decision.outcome).toBe("ask");
    const mcpDenied = await asyncFailure(() =>
      effectOwner(runtime).dispatch(mcpEffect.ref, {
        recheck: () => true,
        run: async () => {
          mcpRan += 1;
        },
      }),
    );
    expect(mcpDenied.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(mcpRan).toBe(0);

    let skillRan = 0;
    const skillEffect = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject: invokeSkill,
        summary: "call invoke-skill",
        inputFingerprint: "fp-invoke-skill-name",
      },
      now,
    );
    expect(skillEffect.state).toBe("authorized");
    expect(skillEffect.decision.outcome).toBe("allow");
    const skillReceipt = await effectOwner(runtime).dispatch(skillEffect.ref, {
      recheck: () => true,
      run: async () => {
        skillRan += 1;
      },
    });
    expect(skillReceipt.state).toBe("completed");
    expect(skillReceipt.dispatches).toBe(1);
    expect(skillRan).toBe(1);

    let writeRan = 0;
    const writeEffect = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject: unrelated,
        summary: "call write",
        inputFingerprint: "fp-write",
      },
      now,
    );
    expect(writeEffect.state).toBe("awaiting-approval");
    expect(writeEffect.decision.reason).toBe("external-default");
    await asyncFailure(() =>
      effectOwner(runtime).dispatch(writeEffect.ref, {
        recheck: () => true,
        run: async () => {
          writeRan += 1;
        },
      }),
    );
    expect(writeRan).toBe(0);
    expect(host.commandCount()).toBe(commandsBefore);
  });
});

describe("策略快照往返", () => {
  it("冻住、保存、取回后，恢复的匹配器给出同一组决定", async () => {
    const frozen = freezeRules(COMBINED);
    expect(frozen[0]?.match).toEqual({ what: "tool", namePrefix: "mcp:" });
    expect(frozen[1]?.match).toEqual({ what: "tool", name: "invoke-skill" });

    const store = memorySnapshotStore();
    const snapshot = freezePolicy({
      rules: frozen,
      posture: ASKING,
      approval: { tier: "ask-external", neverPrompt: false },
      takenAtMs: 1,
      mintRef: (id) => ({ kind: "policy-snapshot", id, revision: 1 }),
    });
    await store.save(snapshot);
    const recovered = await loadPolicySnapshot(store, snapshot.ref.id);

    const mcpExpected = { outcome: "ask" as const, reason: "rule-ask" as const };
    const skillExpected = { outcome: "allow" as const, reason: "rule-allow" as const };
    const otherExpected = { outcome: "ask" as const, reason: "external-default" as const };

    expect(dryRun(frozen, targetOf(mcpTool), ASKING)).toMatchObject(mcpExpected);
    expect(dryRun(frozen, targetOf(invokeSkill), ASKING)).toMatchObject(skillExpected);
    expect(dryRun(frozen, targetOf(unrelated), ASKING)).toMatchObject(otherExpected);

    expect(dryRun(recovered.rules, targetOf(mcpTool), recovered.posture)).toEqual(
      dryRun(frozen, targetOf(mcpTool), ASKING),
    );
    expect(dryRun(recovered.rules, targetOf(invokeSkill), recovered.posture)).toEqual(
      dryRun(frozen, targetOf(invokeSkill), ASKING),
    );
    expect(dryRun(recovered.rules, targetOf(unrelated), recovered.posture)).toEqual(
      dryRun(frozen, targetOf(unrelated), ASKING),
    );
  });
});

function memorySnapshotStore(): PolicySnapshotStore {
  const held = new Map<string, PolicySnapshot>();
  return {
    async save(snapshot) {
      held.set(snapshot.ref.id, snapshot);
    },
    async load(id) {
      return held.get(id);
    },
  };
}
