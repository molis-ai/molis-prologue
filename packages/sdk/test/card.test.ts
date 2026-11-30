import { describe, expect, it } from "vitest";
import { CARD_SCHEMA_VERSION, type Card, type CardItem, type PrologueError } from "../src/index.js";
import { MAX_CARD_ITEMS } from "../src/observability/core/index.js";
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

  it("**类型是开放的**:App 和插件能发自己的类型", () => {
    // 发卡片的只有引擎这一侧，模型的产出到不了这里；怎么画认不得的类型归 App。
    const card = emit({ kind: "release-notes" });
    expect(card.kind).toBe("release-notes");
    expect(readCard(card).usable).toBe(true);
  });
});

describe("载荷有界：超了全量进引用,卡片上留预览", () => {
  const many = (count: number): CardItem[] =>
    Array.from({ length: count }, (_, at) => ({ id: `h${at}`, label: `第 ${at} 条` }));

  it("**条目太多:全量进引用,手上留开头那几条**", () => {
    // 清成空列表的话，界面上那张卡片什么都画不出来，而开头那几条往往正是最要紧的。
    const all = many(MAX_CARD_ITEMS + 5);
    let stored = "";
    const card = emitCard({
      card: { kind: "hits", title: "命中", items: all },
      newId,
      sink: (input) => {
        stored = input.json;
        return mintRef("resource", "r-payload");
      },
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items).toHaveLength(MAX_CARD_ITEMS);
    expect(card.items.map((one) => one.id)).toEqual(all.slice(0, MAX_CARD_ITEMS).map((one) => one.id));
    // 引用里是全部，不是预览。
    expect(JSON.parse(stored)).toHaveLength(MAX_CARD_ITEMS + 5);
  });

  it("**正文太大:预览也在上界之内,大正文不留在卡片上**", () => {
    const card = emit({
      items: [{ id: "h0", label: "短的" }, { id: "h1", label: "x".repeat(20_000) }],
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items.map((one) => one.id)).toEqual(["h0"]);
    expect(JSON.stringify(card)).not.toContain("xxxxxxxxxx");
  });

  it("**上界由发卡片那一侧给**", () => {
    const card = emitCard({
      card: { kind: "hits", title: "命中", items: many(10) },
      newId,
      sink,
      limits: { maxItems: 3 },
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items).toHaveLength(3);
    const roomy = emitCard({
      card: { kind: "hits", title: "命中", items: many(MAX_CARD_ITEMS + 5) },
      newId,
      sink,
      limits: { maxItems: 1_000, maxPayloadChars: 1_000_000 },
    });
    expect(roomy.payloadRef).toBeUndefined();
    expect(roomy.items).toHaveLength(MAX_CARD_ITEMS + 5);
  });

  it("小卡片不白占一个引用", () => {
    expect(emit().payloadRef).toBeUndefined();
  });
});

describe("宽容读取：不按版本戳拒", () => {
  it("**认得的读得出来**", () => {
    const read = readCard(emit());
    expect(read.usable).toBe(true);
  });

  it("**别的版本戳和认不得的键照常读**", () => {
    const card = { ...emit(), schemaVersion: 99, extension: { any: "thing" } } as Card;
    const read = readCard(card);
    expect(read.usable).toBe(true);
    expect(read.usable === true && read.card.items.map((one) => one.id)).toEqual(card.items.map((one) => one.id));
  });

  it("**类型不认得的照常读,说不出类型的才读不出**", () => {
    expect(readCard({ ...emit(), kind: "banner" }).usable).toBe(true);
    expect(readCard({ ...emit(), kind: "" }).usable).toBe(false);
    expect(readCard({ ...emit(), kind: undefined } as unknown as Card).usable).toBe(false);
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

  it("**全量进了引用的卡片核不了预览外的条目,就不核**", () => {
    // 预览外的条目不在手里，硬核的话点全量里的那几条都会被拒。
    const big = emit({
      items: Array.from({ length: MAX_CARD_ITEMS + 1 }, (_, at) => ({
        id: `h${at}`,
        label: `第 ${at} 条`,
      })),
    });
    expect(() =>
      acceptAction({
        action: { cardRef: big.ref, action: "attach", itemId: "h50" },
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
