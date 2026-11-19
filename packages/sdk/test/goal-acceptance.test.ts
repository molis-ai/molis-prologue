import { describe, expect, it } from "vitest";
import { type BoundAcceptance, type CompletionEvidence, type GoalInput, type PrologueError } from "../src/index.js";
import { proposeRepair, verifyAcceptance } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const GOAL_REF = mintRef("goal", "ship-login-fix@1");

/** 「登录必须有失败路径的测试」。 */
const GOAL: GoalInput = {
  id: "ship-login-fix",
  version: 1,
  statement: "登录失败那条路要有测试",
  constraints: [],
  acceptance: [
    { id: "has-test", statement: "失败路径有一个测试文件" },
    { id: "tests-pass", statement: "测试跑过而且是绿的" },
  ],
  budget: { maxTasks: 3 },
};

const BOUND: readonly BoundAcceptance[] = [
  {
    check: GOAL.acceptance[0]!,
    rule: { kind: "changed-files", paths: ["src/login.test.ts"] },
  },
  {
    check: GOAL.acceptance[1]!,
    rule: { kind: "checks-passed", executable: "vitest", argv: ["run"] },
  },
];

const evidence = (input: {
  changes?: readonly string[];
  checks?: readonly { executable: string; argv?: readonly string[]; exitCode?: number; timedOut?: boolean }[];
}): CompletionEvidence => ({
  changes: (input.changes ?? []).map((path) => ({ path, byteLength: 1, checkpointId: "cp-1", digest: "d".repeat(64) })),
  checks: (input.checks ?? []).map((one, at) => ({
    executable: one.executable,
    argv: one.argv ?? [],
    exitCode: one.exitCode ?? 0,
    timedOut: one.timedOut ?? false,
    cancelled: false,
    truncated: false,
    stdout: "",
    stderr: "",
    commandId: `cmd-${at + 1}`,
    effectRef: { kind: "effect" as const, id: `e-${at + 1}`, revision: 1 },
  })),
  gaps: [],
  resolved: true,
});

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("节点全绿 ≠ Goal 达成", () => {
  it("**这个函数根本不知道图跑完了没有**", () => {
    /*
     * 它的入参里没有任何一个字段能告诉它图的状态——那正是这句话在
     * 结构上的样子，不是一条被拦住的分支。
     */
    const args = verifyAcceptance.length;
    expect(args).toBe(1);
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({}),
    });
    // 什么都没做过，所以两条都没过——图什么颜色都一样。
    expect(outcome.passed).toBe(false);
    expect(outcome.unmet).toEqual(["has-test", "tests-pass"]);
  });

  it("**两条都有真回执才算过**", () => {
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["src/login.test.ts"],
        checks: [{ executable: "vitest", argv: ["run"], exitCode: 0 }],
      }),
    });
    expect(outcome.passed).toBe(true);
    expect(outcome.unmet).toEqual([]);
  });

  it("**改了别的文件不算改了它**", () => {
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["README.md"],
        checks: [{ executable: "vitest", argv: ["run"], exitCode: 0 }],
      }),
    });
    expect(outcome.unmet).toEqual(["has-test"]);
  });

  it("**跑挂了不算跑过**", () => {
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["src/login.test.ts"],
        checks: [{ executable: "vitest", argv: ["run"], exitCode: 1 }],
      }),
    });
    expect(outcome.unmet).toEqual(["tests-pass"]);
  });

  it("**超时不算过**", () => {
    // 「跑了但没跑完」没有可用结果，而它看起来像跑过了。
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["src/login.test.ts"],
        checks: [{ executable: "vitest", argv: ["run"], exitCode: 0, timedOut: true }],
      }),
    });
    expect(outcome.unmet).toEqual(["tests-pass"]);
  });

  it("**跑的是别的命令也不算**", () => {
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["src/login.test.ts"],
        checks: [{ executable: "echo", argv: ["run"], exitCode: 0 }],
      }),
    });
    expect(outcome.unmet).toEqual(["tests-pass"]);
  });

  it("**参数对不上也不算**", () => {
    // `vitest run` 和 `vitest --watch` 不是同一件事。
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: BOUND,
      evidence: evidence({
        changes: ["src/login.test.ts"],
        checks: [{ executable: "vitest", argv: ["--watch"], exitCode: 0 }],
      }),
    });
    expect(outcome.unmet).toEqual(["tests-pass"]);
  });

  it("**判不了的一条按没过算**", () => {
    /*
     * 一条没人验得了的验收条件，唯一安全的读法是「还没验」。按过算
     * 的话，写一条没有判据的验收就成了让 Goal 通过的最快办法。
     */
    const outcome = verifyAcceptance({
      goalRef: GOAL_REF,
      bound: [{ check: GOAL.acceptance[0]! }],
      evidence: evidence({ changes: ["src/login.test.ts"] }),
    });
    expect(outcome.passed).toBe(false);
    expect(outcome.unmet).toEqual(["has-test"]);
  });

  it("**一条验收条件都没有的验不了**", () => {
    // 放行的话，「验收通过」就只是「有人调了一次这个函数」。
    const error = fail(() =>
      verifyAcceptance({ goalRef: GOAL_REF, bound: [], evidence: evidence({}) }),
    );
    expect(error.code).toBe("GOAL_INVALID");
    expect(error.message).toContain("nothing that could make it pass");
  });
});

describe("没过只能提议有界修补", () => {
  const failed = { goalRef: GOAL_REF, passed: false, unmet: ["has-test", "tests-pass"] };

  it("**提议里没有「Goal 状态」这个东西**", () => {
    /*
     * 「验收没过却把 Goal 标完成」在这条路上不是被拦住的，是写不出
     * 来的——返回类型里根本没有那个字段。
     */
    const proposal = proposeRepair({
      goalRef: GOAL_REF,
      goal: GOAL,
      outcome: failed,
      tasksTaken: 0,
    });
    expect(Object.keys(proposal ?? {})).toEqual(["goalRef", "forChecks", "tasks"]);
    expect(JSON.stringify(proposal)).not.toContain("satisfied");
  });

  it("**每条没过的对一个任务,用冻住的那句话**", () => {
    // 人批的是那句，不是现编的一句。
    const proposal = proposeRepair({
      goalRef: GOAL_REF,
      goal: GOAL,
      outcome: failed,
      tasksTaken: 0,
    });
    expect(proposal?.tasks.map((one) => one.title)).toEqual([
      "失败路径有一个测试文件",
      "测试跑过而且是绿的",
    ]);
  });

  it("**过了就没什么要补的**", () => {
    expect(
      proposeRepair({
        goalRef: GOAL_REF,
        goal: GOAL,
        outcome: { goalRef: GOAL_REF, passed: true, unmet: [] },
        tasksTaken: 0,
      }),
    ).toBeUndefined();
  });

  it("**预算用完就不再提,而且这不等于达成**", () => {
    /*
     * 「预算没了」和「做到了」是两件事，混起来就是拿一次超支换一个
     * 成功的回执。
     */
    const proposal = proposeRepair({
      goalRef: GOAL_REF,
      goal: GOAL,
      outcome: failed,
      tasksTaken: 3,
    });
    expect(proposal).toBeUndefined();
    // 而结论仍然是没过。
    expect(failed.passed).toBe(false);
  });

  it("**剩多少预算就提多少条**", () => {
    const proposal = proposeRepair({
      goalRef: GOAL_REF,
      goal: GOAL,
      outcome: failed,
      // 三条预算用掉两条，只剩一条。
      tasksTaken: 2,
    });
    expect(proposal?.tasks).toHaveLength(1);
    expect(proposal?.forChecks).toEqual(["has-test"]);
  });

  it("没写预算就按没过的条数提", () => {
    const proposal = proposeRepair({
      goalRef: GOAL_REF,
      goal: (() => {
        const { budget: _budget, ...rest } = GOAL;
        return rest;
      })(),
      outcome: failed,
      tasksTaken: 99,
    });
    expect(proposal?.tasks).toHaveLength(2);
  });
});

describe("`accept` 只收得住一个说得通的结论", () => {
  const runtime = async () => {
    const { createRuntime } = await import("../src/index.js");
    const { createMemoryHost } = await import("../src/testing/api/index.js");
    return createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({} as never),
      preset: "local-agent",
    });
  };

  it("**「过了，但还欠几条」不是一个结论**", async () => {
    /*
     * 收下它就等于让调用方自己决定「欠几条也算过」——而这一册的全部
     * 意义就是那个决定不归它。
     */
    const rt = await runtime();
    try {
      const goal = await rt.goals.propose(GOAL);
      await rt.goals.confirm(goal.ref);
      await expect(
        rt.goals.accept(goal.ref, { goalRef: goal.ref, passed: true, unmet: ["has-test"] }),
      ).rejects.toMatchObject({ code: "GOAL_INVALID" });
      // **状态一动不动。**
      expect(rt.goals.resolve(goal.ref).state).toBe("confirmed");
    } finally {
      await rt.shutdown();
    }
  }, 30_000);

  it("**没过的时候也要查条件编号**", async () => {
    /*
     * 只在通过那条路上查的话，一份「没过，欠 made-up-id」的结论会被
     * 安静收下——人看着那条 `unmet` 会去找一件不存在的事。
     */
    const rt = await runtime();
    try {
      const goal = await rt.goals.propose(GOAL);
      await rt.goals.confirm(goal.ref);
      await expect(
        rt.goals.accept(goal.ref, { goalRef: goal.ref, passed: false, unmet: ["made-up-id"] }),
      ).rejects.toMatchObject({ code: "GOAL_INVALID" });
      // 认得出来的那几条仍然收得下，而且不改状态。
      const back = await rt.goals.accept(goal.ref, {
        goalRef: goal.ref,
        passed: false,
        unmet: ["has-test"],
      });
      expect(back.state).toBe("confirmed");
    } finally {
      await rt.shutdown();
    }
  }, 30_000);
});
