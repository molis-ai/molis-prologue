import { describe, expect, it } from "vitest";
import { CARD_KINDS, CARD_SCHEMA_VERSION, MAX_CARD_ITEMS, type Card, type CardItem, type PrologueError } from "../src/index.js";
import { acceptAction, emitCard, readCard } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

let seq = 0;
const newId = () => `card-${(seq += 1)}`;
const sink = () => mintRef("resource", "r-payload");

const HITS: readonly CardItem[] = [
  { id: "h1", label: "auth.ts:12 登录失败没测试", origin: "src/auth.ts" },
  { id: "h2", label: "billing.ts:88 同上", origin: "src/billing.ts" },
];

const emit = (over: Partial<Parameters<typeof emitCard>[0]["card"]> = {}) =>
  emitCard({
    card: { kind: "hits", title: "命中", items: HITS, ...over },
    newId,
    sink,
  });

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("引擎只发数据，不发外观", () => {
  it("**卡片里没有一样描述外观的字段**", () => {
    /*
     * 旧版明确「渲染协议不做」。开一个 `style` 或 `color` 的口子，
     * 这一册就变成半个 UI 框架了。
     */
    const card = emit();
    expect(Object.keys(card).sort()).toEqual([
      "items",
      "kind",
      "ref",
      "schemaVersion",
      "title",
    ]);
    const itemKeys = new Set(card.items.flatMap((one) => Object.keys(one)));
    expect([...itemKeys].sort()).toEqual(["id", "label", "origin"]);
  });

  it("**带类型和 schema 版本**", () => {
    const card = emit();
    expect(card.kind).toBe("hits");
    expect(card.schemaVersion).toBe(CARD_SCHEMA_VERSION);
  });

  it("**每条带出处**", () => {
    // 命中要说得出从哪来。
    expect(emit().items.map((one) => one.origin)).toEqual(["src/auth.ts", "src/billing.ts"]);
  });

  it("**类型是闭集**", () => {
    /*
     * 卡片在界面上比工具结果显眼得多；开成任意字符串的话，一段模型
     * 产出可以顶着一个新类型冒充成引擎发的东西。
     */
    expect([...CARD_KINDS].sort()).toEqual(["choices", "diff", "hits", "summary"]);
    const error = fail(() => emit({ kind: "banner" as never }));
    expect(error.code).toBe("CARD_KIND_UNKNOWN");
    expect(error.message).toContain("nothing was emitted");
  });
});

describe("载荷有界：超了降级成引用", () => {
  it("**条目太多就降级,而且不同时给条目**", () => {
    /*
     * 两个都给的话，「大正文不进事件账」就只是一句愿望——调用方拿着
     * 条目，照样会写进去。
     */
    const card = emit({
      items: Array.from({ length: MAX_CARD_ITEMS + 1 }, (_, at) => ({
        id: `h${at}`,
        label: `第 ${at} 条`,
      })),
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items).toEqual([]);
  });

  it("**正文太大也降级**", () => {
    const card = emit({
      items: [{ id: "h1", label: "x".repeat(20_000) }],
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items).toEqual([]);
    // 那一大段没留在卡片上。
    expect(JSON.stringify(card)).not.toContain("xxxxxxxxxx");
  });

  it("**不是截断**", () => {
    /*
     * 截断之后那张卡片看起来仍然像一份完整的命中列表，而少掉的那几条
     * 可能正是要紧的。
     */
    const card = emit({
      items: Array.from({ length: MAX_CARD_ITEMS + 5 }, (_, at) => ({
        id: `h${at}`,
        label: `第 ${at} 条`,
      })),
    });
    expect(card.items).toHaveLength(0);
    expect(card.items).not.toHaveLength(MAX_CARD_ITEMS);
  });

  it("小卡片不白占一个引用", () => {
    expect(emit().payloadRef).toBeUndefined();
  });
});

describe("schema 版本不认识就忽略并标明", () => {
  it("**认得的读得出来**", () => {
    const read = readCard(emit());
    expect(read.usable).toBe(true);
  });

  it("**不认得的当它不在,而且说清为什么**", () => {
    /*
     * 猜的话，一份按新形状写的载荷会被按旧形状读——读出来的东西看
     * 起来是对的。
     */
    const card = { ...emit(), schemaVersion: 99 } as Card;
    const read = readCard(card);
    expect(read.usable).toBe(false);
    expect(read.usable === false && read.why).toContain("99");
    expect(read.usable === false && read.why).toContain("not understood");
  });

  it("**类型不认得的也忽略**", () => {
    const card = { ...emit(), kind: "banner" } as unknown as Card;
    expect(readCard(card).usable).toBe(false);
  });
});

describe("动作是输入，不是批准", () => {
  it("**收下来的是「人点了什么」这个事实,不带任何授权**", () => {
    /*
     * 让它带上一点授权，界面上一个按钮就成了绕过策略的路。这一条
     * 钉住：返回值里没有任何一样像「批准」的东西。
     */
    const card = emit();
    const got = acceptAction({ action: { cardRef: card.ref, action: "attach", itemId: "h2" }, known: () => card });
    expect(Object.keys(got).sort()).toEqual(["action", "card"]);
    expect(JSON.stringify(got)).not.toMatch(/authorized|approved|allow/i);
  });

  it("**指向不存在的卡片就拒**", () => {
    const error = fail(() =>
      acceptAction({
        action: { cardRef: mintRef("card", "nope"), action: "attach" },
        known: () => undefined,
      }),
    );
    expect(error.code).toBe("CARD_NOT_FOUND");
    expect(error.message).toContain("not accepted");
  });

  it("**点的那一条要在卡片上**", () => {
    /*
     * 不在的话，接下来那一步会照着一个没人看见过的条目去做事。
     */
    const card = emit();
    const error = fail(() =>
      acceptAction({
        action: { cardRef: card.ref, action: "attach", itemId: "从没有过的" },
        known: () => card,
      }),
    );
    expect(error.code).toBe("CARD_NOT_FOUND");
    expect(error.message).toContain("no item");
  });

  it("**整张卡片上的动作不必带条目**", () => {
    const card = emit();
    expect(() =>
      acceptAction({ action: { cardRef: card.ref, action: "dismiss" }, known: () => card }),
    ).not.toThrow();
  });

  it("**降级成引用的卡片核不了条目,就不核**", () => {
    // 条目不在手里，硬核的话每一次点击都会被拒。
    const big = emit({
      items: Array.from({ length: MAX_CARD_ITEMS + 1 }, (_, at) => ({
        id: `h${at}`,
        label: `第 ${at} 条`,
      })),
    });
    expect(() =>
      acceptAction({
        action: { cardRef: big.ref, action: "attach", itemId: "h3" },
        known: () => big,
      }),
    ).not.toThrow();
  });

  it("**动作名由发卡片那一侧定,这一册不认识具体有哪些**", () => {
    // 认一份名单的话，App 加一个按钮就要改 SDK。
    const card = emit();
    for (const action of ["attach", "open", "第二条", "whatever"]) {
      expect(() =>
        acceptAction({ action: { cardRef: card.ref, action }, known: () => card }),
      ).not.toThrow();
    }
  });
});
