import { describe, expect, it } from "vitest";
import {
  BUILT_IN_STRATEGIES,
  inLogicalOrder,
  merge,
  type CollaborationStrategy,
  type PrologueError,
  type SubResult,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const one = (key: string, over: Partial<SubResult> = {}): SubResult => ({
  key,
  summary: `${key} 干完了`,
  refs: [],
  terminal: true,
  ...over,
});

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("策略够不着原文,也提交不了任何东西", () => {
  it("**它拿到的东西里根本没有原文这个字段**", () => {
    /*
     * 不是「策略应该克制」，是它拿不到：`SubResult` 上只有摘要、
     * 引用和结构化结论。
     */
    let saw: readonly SubResult[] = [];
    merge({
      results: [one("a"), one("b")],
      strategy: (results) => {
        saw = results;
        return { kind: "adopt", key: "a", why: "x" };
      },
    });
    const keys = new Set(saw.flatMap((each) => Object.keys(each)));
    expect([...keys].sort()).toEqual(["key", "refs", "summary", "terminal"]);
    expect([...keys]).not.toContain("text");
    expect([...keys]).not.toContain("body");
  });

  it("**它回的是一个决定,不是一次提交**", () => {
    // 返回类型里没有任何一样能改世界的东西——只有 kind / key / why。
    const receipt = merge({
      results: [one("a")],
      strategy: BUILT_IN_STRATEGIES["serial-supervisor"],
    });
    expect(Object.keys(receipt?.decision ?? {}).sort()).toEqual(["key", "kind", "why"]);
  });

  it("**引用带得回来,正文不带**", () => {
    const ref = mintRef("resource", "r-diff");
    let saw: readonly SubResult[] = [];
    merge({
      results: [one("a", { refs: [ref] })],
      strategy: (results) => {
        saw = results;
        return { kind: "adopt", key: "a", why: "x" };
      },
    });
    expect(saw[0]?.refs).toEqual([ref]);
  });
});

describe("按逻辑顺序,不按到达顺序", () => {
  it("**同一批输入换个到达顺序,结论一样**", () => {
    /*
     * 三个并行子任务谁先回来是随机的，而「采用第一份」在到达顺序下
     * 等于掷一次骰子。
     */
    const results = [one("c"), one("a"), one("b")].map((each) =>
      ({ ...each, verdict: { ok: true } }) as SubResult,
    );
    const first = merge({ results, strategy: BUILT_IN_STRATEGIES["parallel-merge"] });
    const second = merge({
      results: [...results].reverse(),
      strategy: BUILT_IN_STRATEGIES["parallel-merge"],
    });
    expect(first?.decision).toEqual(second?.decision);
    expect((first?.decision as { key: string }).key).toBe("a");
  });

  it("**排序单独用得上**", () => {
    expect(inLogicalOrder([one("c"), one("a"), one("b")]).map((each) => each.key)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("**回执里说得出这一次看了哪几份**", () => {
    const receipt = merge({
      results: [one("c"), one("a")],
      strategy: BUILT_IN_STRATEGIES["serial-supervisor"],
    });
    expect(receipt?.considered).toEqual(["a", "c"]);
  });
});

describe("三种剖面", () => {
  it("**串行：取最后一个走到终态的**", () => {
    // 串行的语义就是「后一个建立在前一个之上」。
    const receipt = merge({
      results: [one("a"), one("b"), one("c", { terminal: false })],
      strategy: BUILT_IN_STRATEGIES["serial-supervisor"],
    });
    expect(receipt?.decision).toMatchObject({ kind: "adopt", key: "b" });
  });

  it("**串行：一个都没到终态就再来一轮**", () => {
    const receipt = merge({
      results: [one("a", { terminal: false })],
      strategy: BUILT_IN_STRATEGIES["serial-supervisor"],
    });
    expect(receipt?.decision.kind).toBe("retry");
  });

  it("**并行：要有人明确说自己成了**", () => {
    /*
     * 「跑完了」不等于「做成了」——所以判据是结构化结论里的 `ok`，
     * 不是 `terminal`。
     */
    const receipt = merge({
      results: [one("a"), one("b")],
      strategy: BUILT_IN_STRATEGIES["parallel-merge"],
    });
    expect(receipt?.decision.kind).toBe("retry");
    const better = merge({
      results: [one("a"), one("b", { verdict: { ok: true } })],
      strategy: BUILT_IN_STRATEGIES["parallel-merge"],
    });
    expect(better?.decision).toMatchObject({ kind: "adopt", key: "b" });
  });

  it("**审查：一个说不行,整批就不行**", () => {
    /*
     * 审查的意义就在这儿：一个人说有问题，就不能因为另外两个人没
     * 看见而当作没有。
     */
    const receipt = merge({
      results: [
        one("fix", { verdict: { ok: true } }),
        one("review", { verdict: { ok: false } }),
      ],
      strategy: BUILT_IN_STRATEGIES["review-repair"],
    });
    expect(receipt?.decision.kind).toBe("retry");
    expect(receipt?.decision.why).toContain("review");
  });

  it("**审查：没人反对才采用**", () => {
    const receipt = merge({
      results: [one("fix"), one("review", { verdict: { ok: true } })],
      strategy: BUILT_IN_STRATEGIES["review-repair"],
    });
    expect(receipt?.decision.kind).toBe("adopt");
  });
});

describe("没装配就没有", () => {
  it("**不挂策略时不自动合并**", () => {
    /*
     * 给一个默认策略等于替 App 做了一个它没做过的决定。
     */
    expect(merge({ results: [one("a"), one("b")], strategy: undefined })).toBeUndefined();
  });

  it("**没有子结果时明确报,不编一个决定**", () => {
    expect(
      fail(() => merge({ results: [], strategy: BUILT_IN_STRATEGIES["serial-supervisor"] })).code,
    ).toBe("COLLABORATION_NO_RESULTS");
  });
});

describe("失败要分得开", () => {
  it("**策略自己出错和「策略说都不行」不是一件事**", () => {
    /*
     * 混成一个的话，一套写崩了的策略看起来就像「它认真看过然后否
     * 了」——而人会照着那个结论去改子任务。
     */
    const broken: CollaborationStrategy = () => {
      throw new Error("the strategy blew up");
    };
    const error = fail(() => merge({ results: [one("a")], strategy: broken }));
    expect(error.code).toBe("COLLABORATION_STRATEGY_FAILED");
    expect(error.message).toContain("blew up");

    // 「都不行」是一个正常的决定，不是错误。
    const said: CollaborationStrategy = () => ({ kind: "reject", why: "都不行" });
    expect(merge({ results: [one("a")], strategy: said })?.decision.kind).toBe("reject");
  });

  it("**采用一份不在这批里的东西不行**", () => {
    // 那多半是策略记错了键；照着它去提交的话，提交的是一份没人看过的结果。
    const confused: CollaborationStrategy = () => ({
      kind: "adopt",
      key: "从没出现过的那个",
      why: "x",
    });
    const error = fail(() => merge({ results: [one("a")], strategy: confused }));
    expect(error.code).toBe("COLLABORATION_STRATEGY_FAILED");
    expect(error.message).toContain("not among the results");
  });
});

describe("决定是数据", () => {
  it("**同一批输入重放得出同一个决定**", () => {
    // 决定重放得出来；提交由原入口的幂等保证。
    const results = [one("a", { verdict: { ok: true } }), one("b", { verdict: { ok: true } })];
    const first = merge({ results, strategy: BUILT_IN_STRATEGIES["parallel-merge"] });
    const second = merge({ results, strategy: BUILT_IN_STRATEGIES["parallel-merge"] });
    expect(first).toEqual(second);
  });

  it("**决定里带着理由**", () => {
    // 「采用第二份、理由是 X」——理由留在回执里。
    const receipt = merge({
      results: [one("a"), one("b")],
      strategy: BUILT_IN_STRATEGIES["serial-supervisor"],
    });
    expect(receipt?.decision.why.length).toBeGreaterThan(0);
  });
});
