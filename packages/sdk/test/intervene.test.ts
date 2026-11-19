import { describe, expect, it } from "vitest";
import { MAX_INTERVENTION_CHARS, type Anchor, type ModelEvent, type PrologueError } from "../src/index.js";
import { assertAnchorUsable, createInterventionStore, weave } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

/** 一条跑了几轮的轨迹。 */
const LEDGER: readonly ModelEvent[] = [
  { type: "prompt", role: "user", text: "把这三个模块拆开", atMs: 1 },
  { type: "text", text: "先看第一个" },
  { type: "text", text: "第一个拆完了" },
  { type: "text", text: "第二个也拆完了" },
] as readonly ModelEvent[];

const AT: Anchor = { runId: "r1", after: 2 };

let seq = 0;
const store = () => createInterventionStore(() => `iv-${(seq += 1)}`);

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("锚点", () => {
  it("**合法锚点过得去**", () => {
    expect(() =>
      assertAnchorUsable({ anchor: AT, ledger: LEDGER, terminal: false }),
    ).not.toThrow();
    // 插在最前面和插在末尾都算合法位置。
    for (const after of [0, LEDGER.length]) {
      expect(() =>
        assertAnchorUsable({ anchor: { runId: "r1", after }, ledger: LEDGER, terminal: false }),
      ).not.toThrow();
    }
  });

  it("**没有这条轨迹就拒**", () => {
    const error = fail(() =>
      assertAnchorUsable({ anchor: AT, ledger: undefined, terminal: false }),
    );
    expect(error.code).toBe("INTERVENTION_ANCHOR_INVALID");
    expect(error.message).toContain("nothing was inserted");
  });

  it("**越过末尾就拒**", () => {
    /*
     * 插在一个不存在的位置上，最好的下场是插到末尾——而那正是人
     * 不想要的那种（末尾追加的话，前面几轮的结论还留在模型视野里）。
     */
    const error = fail(() =>
      assertAnchorUsable({
        anchor: { runId: "r1", after: LEDGER.length + 1 },
        ledger: LEDGER,
        terminal: false,
      }),
    );
    expect(error.message).toContain("past the end");
  });

  it("**终态轨迹不接受插入**", () => {
    /*
     * 那一跑已经结束了，往它中间插一条不会让任何模型再看见——而
     * 回执上写着「插进去了」，人会以为下一轮会不一样。
     */
    const error = fail(() => assertAnchorUsable({ anchor: AT, ledger: LEDGER, terminal: true }));
    expect(error.message).toContain("terminal");
  });

  it.each([
    ["负数", -1],
    ["小数", 1.5],
  ])("**%s 不是序号**", (_name, after) => {
    expect(
      fail(() =>
        assertAnchorUsable({ anchor: { runId: "r1", after }, ledger: LEDGER, terminal: false }),
      ).code,
    ).toBe("INTERVENTION_ANCHOR_INVALID");
  });
});

describe("织进历史：前面不动，后面还在", () => {
  it("**从那个锚点之后,模型看到的历史变了**", () => {
    const woven = weave(LEDGER, 2, "从这里开始改用另一种方案", 99);
    expect(woven).toHaveLength(5);
    // 锚点之前**一个字都没动**。
    expect(woven.slice(0, 2)).toEqual(LEDGER.slice(0, 2));
    // 插进去的那一条在第三位。
    expect(woven[2]).toEqual({
      type: "prompt",
      role: "user",
      text: "从这里开始改用另一种方案",
      atMs: 99,
    });
    // **后面的都还在**——那是它和回退的分别。
    expect(woven.slice(3)).toEqual(LEDGER.slice(2));
  });

  it("**以人说的话的身份进去,不是系统提示**", () => {
    /*
     * 插进来的是人当面说的一句话，而人说的话本来就是 `user`。标成
     * `system` 会让它看起来像这台机器自己定的规矩。
     */
    const woven = weave(LEDGER, 0, "换个方案", 1);
    expect((woven[0] as { role: string }).role).toBe("user");
    expect(JSON.stringify(woven)).not.toContain('"system"');
  });

  it("插在最前面和插在末尾都织得进去", () => {
    expect(weave(LEDGER, 0, "x", 1)).toHaveLength(5);
    expect(weave(LEDGER, LEDGER.length, "x", 1)).toHaveLength(5);
    expect((weave(LEDGER, LEDGER.length, "x", 1)[4] as { text: string }).text).toBe("x");
  });
});

describe("同一幂等键不会插两次", () => {
  it("**再提交一次回原来那一份**", () => {
    /*
     * 崩溃之后重放一次提交是常事；插成两条的话，人只说过一次的那句
     * 话会在历史里出现两遍。
     */
    const one = store();
    const first = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    const again = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    expect(again.ref.id).toBe(first.ref.id);
    expect(one.pending("r1")).toHaveLength(1);
  });

  it("**换一个键才是第二条**", () => {
    const one = store();
    one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    one.submit({ anchor: AT, text: "再补一句", idempotencyKey: "k2" });
    expect(one.pending("r1")).toHaveLength(2);
  });

  it("**崩溃后按幂等键问得出插没插进去**", () => {
    const one = store();
    const first = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    one.apply(first.ref);
    // 重放那次提交：回的是同一条，而且状态已经是「生效过了」。
    const again = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    expect(again.state).toBe("applied");
  });
});

describe("回执与取消", () => {
  it("**插入本身留回执,轨迹上看得出被插过**", () => {
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    expect(receipt.state).toBe("submitted");
    expect(one.apply(receipt.ref).state).toBe("applied");
    expect(one.get(receipt.ref)?.state).toBe("applied");
  });

  it("**回执上不带正文**", () => {
    /*
     * 回执会进事件账、会被列出来给人看；正文是人当面说的话，它只在
     * 真正要织进历史那一刻才取。
     */
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "这句话是私事", idempotencyKey: "k1" });
    expect(JSON.stringify(receipt)).not.toContain("私事");
    // 要用的时候取得到。
    expect(one.textOf(receipt.ref)).toBe("这句话是私事");
  });

  it("**已提交未生效的取消得掉,而且零变更**", () => {
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "算了", idempotencyKey: "k1" });
    expect(one.cancel(receipt.ref).state).toBe("cancelled");
    // 它从来没进过历史：待生效那一批里也没有它了。
    expect(one.pending("r1")).toEqual([]);
  });

  it("**取消过的生效不了**", () => {
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "算了", idempotencyKey: "k1" });
    one.cancel(receipt.ref);
    expect(fail(() => one.apply(receipt.ref)).code).toBe("INTERVENTION_NOT_FOUND");
  });

  it("**生效过的取消不了**", () => {
    /*
     * 它已经在历史里了；把回执改成「取消」只会让账和模型看到的东西
     * 对不上。要撤那一条得走回退。
     */
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "换方案", idempotencyKey: "k1" });
    one.apply(receipt.ref);
    const error = fail(() => one.cancel(receipt.ref));
    expect(error.code).toBe("INTERVENTION_ALREADY_APPLIED");
    expect(error.message).toContain("rewind");
  });

  it("**不存在的引用明确报不在**", () => {
    const one = store();
    expect(fail(() => one.apply(mintRef("intervention", "nope"))).code).toBe(
      "INTERVENTION_NOT_FOUND",
    );
  });
});

describe("有界", () => {
  it("**空的插不进去**", () => {
    const one = store();
    expect(
      fail(() => one.submit({ anchor: AT, text: "   ", idempotencyKey: "k1" })).code,
    ).toBe("INTERVENTION_ANCHOR_INVALID");
    expect(one.pending("r1")).toEqual([]);
  });

  it("**太长的插不进去**", () => {
    // 一次干预不是一篇文章。
    const one = store();
    expect(
      fail(() =>
        one.submit({
          anchor: AT,
          text: "x".repeat(MAX_INTERVENTION_CHARS + 1),
          idempotencyKey: "k1",
        }),
      ).code,
    ).toBe("INTERVENTION_ANCHOR_INVALID");
  });
});

describe("待生效那几条", () => {
  it("**按锚点顺序,不按提交顺序**", () => {
    /*
     * 两条插在不同位置的干预，顺序由锚点定——先提交的那条如果锚点
     * 更靠后，织进去的时候会把先来那条的位置挤掉。
     */
    const one = store();
    one.submit({ anchor: { runId: "r1", after: 3 }, text: "后面那句", idempotencyKey: "k1" });
    one.submit({ anchor: { runId: "r1", after: 1 }, text: "前面那句", idempotencyKey: "k2" });
    expect(one.pending("r1").map((each) => each.anchor.after)).toEqual([1, 3]);
  });

  it("**只列这一条 Run 的**", () => {
    const one = store();
    one.submit({ anchor: { runId: "r1", after: 1 }, text: "a", idempotencyKey: "k1" });
    one.submit({ anchor: { runId: "r2", after: 1 }, text: "b", idempotencyKey: "k2" });
    expect(one.pending("r1")).toHaveLength(1);
    expect(one.pending("r2")).toHaveLength(1);
  });

  it("**生效过的不在待生效里**", () => {
    const one = store();
    const receipt = one.submit({ anchor: AT, text: "x", idempotencyKey: "k1" });
    one.apply(receipt.ref);
    expect(one.pending("r1")).toEqual([]);
  });
});
