import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 引擎发出**有 schema 的结构化结果**，以及人在上面点了什么。
 *
 * 不拥有：怎么渲染、产品组件、工具结果本身。
 *
 * **引擎不负责渲染。** 这一册只发数据——旧版明确「渲染协议不做」，
 * 这里守住那条线：卡片里没有任何一样描述外观的东西。
 */

/** 载荷的上界。**超了降级成引用**，不是把整段塞进事件账。 */
export const MAX_CARD_PAYLOAD_CHARS = 8_192;
/** 一张卡片最多几条。 */
export const MAX_CARD_ITEMS = 50;

/**
 * 卡片类型。**闭集。**
 *
 * 开成任意字符串的话，模型的产出可以顶着一个新类型冒充成引擎发的
 * 卡片——而卡片在界面上比工具结果显眼得多。
 */
export type CardKind =
  /** 一组命中，每条带出处。 */
  | "hits"
  /** 一次比较：前后两版。 */
  | "diff"
  /** 一组要人挑的选项。**挑了不等于批准**，见下。 */
  | "choices"
  /** 一份摘要。 */
  | "summary";

export const CARD_KINDS: readonly CardKind[] = Object.freeze([
  "hits",
  "diff",
  "choices",
  "summary",
]);

/** 这一版代码认的 schema。**不认识的版本忽略并标明。** */
export const CARD_SCHEMA_VERSION = 1;

/** 一条。**只有数据**，没有一样描述外观的字段。 */
export interface CardItem {
  readonly id: string;
  readonly label: string;
  /** 出处。**每条都要说得出从哪来。** */
  readonly origin?: string;
  /** 大正文进这里，不进 `label`。 */
  readonly bodyRef?: ExactRef<"resource">;
}

export interface Card {
  readonly ref: ExactRef<"card">;
  readonly kind: CardKind;
  readonly schemaVersion: number;
  readonly title: string;
  readonly items: readonly CardItem[];
  /**
   * 整份载荷太大时降级到的那个引用。
   *
   * **要么条目在手，要么一个引用。** 两个都给的话，「大正文不进事件
   * 账」就只是一句愿望——调用方拿着条目，照样会写进去。
   */
  readonly payloadRef?: ExactRef<"resource">;
}

/** 人点了什么。**它是输入，不是批准。** */
export interface CardAction {
  readonly cardRef: ExactRef<"card">;
  /** 动作名。由发卡片那一侧定，这一册不认识具体有哪些。 */
  readonly action: string;
  /** 点的是哪一条。整张卡片上的动作没有它。 */
  readonly itemId?: string;
}

/** 大正文往哪儿放。**装配根接上**——这一册不认识资源库。 */
export type CardSink = (input: { readonly title: string; readonly json: string }) => ExactRef<"resource">;

export interface CardInput {
  readonly kind: CardKind;
  readonly title: string;
  readonly items: readonly CardItem[];
}

/**
 * 发一张卡片。
 *
 * **模型发不了。** 这个函数在引擎这一侧；模型的产出是工具结果或文本，
 * 要不要变成卡片由引擎决定——所以它不在任何一份工具目录里。
 */
export function emitCard(input: {
  readonly card: CardInput;
  readonly newId: () => string;
  readonly sink: CardSink;
}): Card {
  if (!CARD_KINDS.includes(input.card.kind)) {
    /*
     * **闭集之外的不发。**
     *
     * 卡片在界面上比工具结果显眼得多；开成任意字符串的话，一段模型
     * 产出可以顶着一个新类型冒充成引擎发的东西。
     */
    throw createPrologueError(
      "CARD_KIND_UNKNOWN",
      `There is no card kind "${input.card.kind}"; nothing was emitted.`,
    );
  }
  const ref = { kind: "card" as const, id: input.newId(), revision: 1 } as ExactRef<"card">;
  const items = input.card.items;
  const json = JSON.stringify(items);
  if (items.length > MAX_CARD_ITEMS || json.length > MAX_CARD_PAYLOAD_CHARS) {
    /*
     * **超界降级成引用**，不是截断。
     *
     * 截断之后那张卡片看起来仍然像一份完整的命中列表，而少掉的那几条
     * 可能正是要紧的。
     */
    return {
      ref,
      kind: input.card.kind,
      schemaVersion: CARD_SCHEMA_VERSION,
      title: input.card.title,
      items: Object.freeze([]),
      payloadRef: input.sink({ title: input.card.title, json }),
    };
  }
  return {
    ref,
    kind: input.card.kind,
    schemaVersion: CARD_SCHEMA_VERSION,
    title: input.card.title,
    items: Object.freeze([...items]),
  };
}

/** 读一张卡片的结果。**不认识的版本忽略并标明，不猜。** */
export type CardRead =
  | { readonly usable: true; readonly card: Card }
  | { readonly usable: false; readonly why: string };

/**
 * 读一张卡片。
 *
 * schema 版本不认识就**当它不在**，并说清为什么——猜的话，一份按新
 * 形状写的载荷会被按旧形状读，读出来的东西看起来是对的。
 */
export function readCard(card: Card): CardRead {
  if (card.schemaVersion !== CARD_SCHEMA_VERSION) {
    return {
      usable: false,
      why: `card schema ${card.schemaVersion} is not understood by this build (it reads ${CARD_SCHEMA_VERSION})`,
    };
  }
  if (!CARD_KINDS.includes(card.kind)) {
    return { usable: false, why: `card kind "${card.kind}" is not understood by this build` };
  }
  return { usable: true, card };
}

/**
 * 收一个动作。
 *
 * **点一下不等于批准了副作用。** 这个函数产出的是一条「人点了什么」
 * 的事实——它接下来照常走该走的门，和模型自己发起那一笔没有分别。
 * 让它带上任何一点授权，界面上一个按钮就成了绕过策略的路。
 */
export function acceptAction(input: {
  readonly action: CardAction;
  /** 这张卡片还在吗。**指向不存在的卡片要拒。** */
  readonly known: (ref: ExactRef<"card">) => Card | undefined;
}): { readonly action: CardAction; readonly card: Card } {
  const card = input.known(input.action.cardRef);
  if (card === undefined) {
    throw createPrologueError(
      "CARD_NOT_FOUND",
      `There is no card ${input.action.cardRef.id}; the action was not accepted.`,
    );
  }
  if (input.action.itemId !== undefined) {
    const found = card.items.some((one) => one.id === input.action.itemId);
    if (!found && card.payloadRef === undefined) {
      /*
       * **点的那一条要在卡片上。**
       *
       * 不在的话，接下来那一步会照着一个没人看见过的条目去做事。
       * （降级成引用的卡片例外：条目不在手里，核不了。）
       */
      throw createPrologueError(
        "CARD_NOT_FOUND",
        `Card ${card.ref.id} has no item "${input.action.itemId}"; the action was not accepted.`,
      );
    }
  }
  return { action: input.action, card };
}
