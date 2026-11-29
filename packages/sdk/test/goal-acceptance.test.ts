import { describe, expect, it } from "vitest";
import { type GoalInput } from "../src/index.js";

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
