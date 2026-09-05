import { describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_POSTURE,
  dryRun,
  isPlanPosture,
  resolvePosture,
  type PolicyRule,
  type PrologueError,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FULL = resolvePosture({ sandbox: "danger-full-access", approval: "never" });
const ASKING = resolvePosture({ sandbox: "workspace-write", approval: "untrusted" });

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

describe("两轴档位", () => {
  it("默认保守：只读 + 几乎都问 + 无网", () => {
    expect(DEFAULT_POSTURE).toEqual({ sandbox: "read-only", approval: "untrusted", network: false });
    expect(isPlanPosture(resolvePosture())).toBe(true);
  });

  it("workspace-write 默认不开网络", () => {
    expect(resolvePosture({ sandbox: "workspace-write" }).network).toBe(false);
  });

  it("「几乎不问」不能叠在只读或工作区内可写下——那样既逃不出又没人可问", () => {
    for (const sandbox of ["read-only", "workspace-write"] as const) {
      const error = failure(() => resolvePosture({ sandbox, approval: "never" }));
      expect(error.code).toBe("POSTURE_COMBINATION_INVALID");
      expect(error.safeMessage).toContain(sandbox);
    }
  });

  it("升到危险全开之后「几乎不问」才合法", () => {
    expect(() => resolvePosture({ sandbox: "danger-full-access", approval: "never" })).not.toThrow();
  });

  it("档位冻住了改不动", () => {
    const posture = resolvePosture({ sandbox: "workspace-write" });
    expect(Object.isFrozen(posture)).toBe(true);
  });
});

describe("规则求值", () => {
  const target = { kind: "mutate-local" as const, subject: { what: "path" as const, segments: ["src", "a.ts"] } };

  it("默认拒绝——不给规则什么也做不了", () => {
    expect(dryRun([], target, ASKING)).toMatchObject({ outcome: "deny", reason: "default-deny" });
  });

  it("危险命令在「几乎不问」和危险全开下仍被拒", () => {
    const dangerous = { kind: "mutate-external" as const, subject: { what: "command" as const, executable: "rm", argv: ["-rf", "/"] } };
    // 危险全开 + 几乎不问，是最松的组合。
    expect(dryRun([], dangerous, FULL)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    // 就算显式 allow 也盖不过。
    const allowAll: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "command" as const, executable: "rm" } }];
    expect(dryRun(allowAll, dangerous, FULL)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
  });

  it("组织地板的拒绝，用户规则加不回来", () => {
    const rules: PolicyRule[] = [
      { source: "org", effect: "deny", match: { what: "path" as const, under: ["src"] } },
      { source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } },
    ];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "deny", reason: "floor-deny" });
  });

  it("钩子的允许（runtime 来源）盖不过硬拒绝", () => {
    const rules: PolicyRule[] = [
      { source: "project", effect: "hard-deny", match: { what: "path" as const, under: ["src"] } },
      { source: "runtime", effect: "allow", match: { what: "path" as const, under: ["src"] } },
    ];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
  });

  it("「几乎不问」只把询问变成拒绝，变不出允许", () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }];
    expect(dryRun(rules, target, ASKING).outcome).toBe("ask");
    expect(dryRun(rules, target, FULL)).toMatchObject({
      outcome: "deny",
      reason: "posture-never-denies",
    });
  });

  it("未知种类必须问或拒，不能当只读放行", () => {
    const unknown = { kind: "unknown" as const, subject: { what: "path" as const, segments: ["src", "a.ts"] } };
    expect(dryRun([], unknown, ASKING)).toMatchObject({ outcome: "ask", reason: "unknown-kind" });
    expect(dryRun([], unknown, FULL).outcome).toBe("deny");
  });

  it("明确允许才允许", () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "allow", reason: "rule-allow" });
  });

  it("预演与真求值一致，且预演零副作用", async () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }];
    const host = createMemoryHost();
    const runtime = await createRuntime({
      app: APP,
      host,
      rules,
      posture: { sandbox: "workspace-write" },
    });
    const before = host.commandCount();
    const rehearsed = dryRun(rules, target, runtime.posture);
    // 预演不碰 Host，也不留下动作。
    expect(host.commandCount()).toBe(before);

    // 真准备一次，决定必须和预演一样。
    const effect = runtime.effects.prepare(
      { ...PROPOSAL, inputFingerprint: "fp-dry" },
      await runtime.readClock(),
    );
    expect(effect.decision.outcome).toBe(rehearsed.outcome);
    expect(effect.decision.reason).toBe(rehearsed.reason);
  });

  it("无目标的全局 allow 会被拒——默认拒绝关不掉", async () => {
    const error = await asyncFailure(() =>
      createRuntime({
        app: APP,
        host: createMemoryHost(),
        rules: [{ source: "user", effect: "allow" }],
      }),
    );
    expect(error.code).toBe("POLICY_RULE_INVALID");
  });
});

const PROPOSAL = {
  kind: "mutate-local" as const,
  subject: { what: "path" as const, segments: ["src", "a.ts"] },
  summary: "replace one line in src/a.ts",
  inputFingerprint: "fp-1",
};

async function chained(rules: readonly PolicyRule[], posture = { sandbox: "workspace-write" as const }) {
  const host = createMemoryHost();
  const runtime = await createRuntime({ app: APP, host, rules, posture });
  const now = await runtime.readClock();
  return { host, runtime, now };
}

describe("副作用链", () => {
  it("准备阶段目标副作用次数为零，也不签发派出名额", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = runtime.effects.prepare(PROPOSAL, now);
    expect(effect.state).toBe("awaiting-approval");
    // 还没批准就派出——直接拒，且 run 一次没跑。
    const error = await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
  });

  it("同一输入指纹只准备一次，不新长版本", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    const first = runtime.effects.prepare(PROPOSAL, now);
    const again = runtime.effects.prepare(PROPOSAL, now);
    expect(again.ref.id).toBe(first.ref.id);
  });

  it("拒绝之后零执行", async () => {
    const { runtime, now } = await chained([{ source: "org", effect: "deny", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = runtime.effects.prepare(PROPOSAL, now);
    expect(effect.state).toBe("denied");
    await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(ran).toBe(0);
  });

  it("批准之后执行一次，且不能再派第二次", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = runtime.effects.prepare(PROPOSAL, now);
    const pending = effect.pending;
    expect(pending?.kind).toBe("effect-approval");

    const outcome = runtime.effects.pendings.answer(
      pending!.ref,
      { kind: "effect-approval", answer: "allow" },
      now,
    );
    expect(outcome.authorized).toBe(true);
    runtime.effects.settle(effect.ref, outcome.authorized);

    const receipt = await runtime.effects.dispatch(effect.ref, {
      recheck: () => true,
      run: async () => void (ran += 1),
    });
    expect(receipt.state).toBe("completed");
    expect(receipt.dispatches).toBe(1);
    expect(ran).toBe(1);

    // 派出栅栏：同一批准被重试不变成第二次执行。
    const error = await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(ran).toBe(1);
  });

  it("Host 复核不过就不执行，执行次数为零", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = runtime.effects.prepare(PROPOSAL, now);
    const error = await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, { recheck: () => false, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("POLICY_DENIED");
    expect(ran).toBe(0);
  });

  it("结果未知进对账，不自动再做", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = runtime.effects.prepare(PROPOSAL, now);
    await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          throw Object.assign(new Error("unknown"), { code: "EFFECT_RECONCILE_REQUIRED" });
        },
      }),
    );
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
    expect(ran).toBe(1);
    // 对账状态不得自动再执行。
    const again = await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(again.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(ran).toBe(1);
  });

  it("取消尚未派出的可以；已派出的不能用取消冒充没执行", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    const a = runtime.effects.prepare(PROPOSAL, now);
    expect(runtime.effects.cancel(a.ref).state).toBe("cancelled");

    const b = runtime.effects.prepare({ ...PROPOSAL, inputFingerprint: "fp-2" }, now);
    await runtime.effects.dispatch(b.ref, { recheck: () => true, run: async () => {} });
    expect(failure(() => runtime.effects.cancel(b.ref)).code).toBe("EFFECT_ALREADY_DISPATCHED");
  });
});
