import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 引擎发出**有 schema 的结构化结果**，以及人在上面点了什么。
 *
 * 不拥有：怎么渲染、产品组件、工具结果本身。
 *
 * **引擎不负责渲染。** 这一册只发数据——旧版明确「渲染协议不做」，
 * 这里守住那条线：卡片里没有任何一样描述外观的东西。
 */

/** 载荷的缺省上界。**超了全量进引用**，卡片上只留一段预览。`emitCard({ limits })` 可改。 */
export const MAX_CARD_PAYLOAD_CHARS = 8_192;
/** 一张卡片缺省最多带几条在手上。`emitCard({ limits })` 可改。 */
export const MAX_CARD_ITEMS = 50;

/**
 * 卡片类型。**开放**：下面几种是内置的叫法，App 和插件可以发自己的类型。
 *
 * 发卡片的只有引擎这一侧（`emitCard` 不在任何一份工具目录里），模型的产出到不了这里，所以一个新类型冒充不了
 * 什么；怎么画、画不画认不得的类型，归 App。
 */
export type CardKind =
  /** 一组命中，每条带出处。 */
  | "hits"
  /** 一次比较：前后两版。 */
  | "diff"
  /** 一组要人挑的选项。**挑了不等于批准**，见下。 */
  | "choices"
  /** 一份摘要。 */
  | "summary"
  | (string & {});

/** 发卡片时盖的版本戳。读卡片不按它拒。 */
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
  /** 条目。有 `payloadRef` 时这是**开头一段预览**，全量在引用里。 */
  readonly items: readonly CardItem[];
  /**
   * 整份载荷太大时，全量放到的那个引用。
   *
   * **有它就说明 `items` 不是全部**：卡片上只留放得下的开头几条当预览，界面照样有东西可画；要全部去读引用。
   * 大正文仍然不进事件账——预览本身也在上界之内。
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

/** 一张卡片上最多带多少在手里。缺省见 `MAX_CARD_ITEMS`、`MAX_CARD_PAYLOAD_CHARS`；负数按 0 算。 */
export interface CardLimits {
  readonly maxItems?: number;
  readonly maxPayloadChars?: number;
}

/** 从开头起放得下的那几条：条数和序列化后的长度都不超上界。 */
function previewOf(items: readonly CardItem[], maxItems: number, maxChars: number): readonly CardItem[] {
  const kept: CardItem[] = [];
  // `[` + `]`，之后每条一个逗号。
  let length = 2;
  for (const item of items) {
    if (kept.length >= maxItems) break;
    const next = length + JSON.stringify(item).length + (kept.length === 0 ? 0 : 1);
    if (next > maxChars) break;
    kept.push(item);
    length = next;
  }
  return kept;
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
  readonly limits?: CardLimits;
}): Card {
  const rawMaxItems = input.limits?.maxItems;
  const rawMaxChars = input.limits?.maxPayloadChars;
  const maxItems =
    rawMaxItems !== undefined && Number.isFinite(rawMaxItems)
      ? Math.max(0, Math.floor(rawMaxItems))
      : MAX_CARD_ITEMS;
  const maxChars =
    rawMaxChars !== undefined && Number.isFinite(rawMaxChars)
      ? Math.max(0, Math.floor(rawMaxChars))
      : MAX_CARD_PAYLOAD_CHARS;
  const ref = { kind: "card" as const, id: input.newId(), revision: 1 } as ExactRef<"card">;
  const items = input.card.items;
  const json = JSON.stringify(items);
  if (items.length > maxItems || json.length > maxChars) {
    /*
     * **超界：全量进引用，卡片上留一段预览。**
     *
     * 预览不是截断后冒充全部：`payloadRef` 在就说明手上这些只是开头，读引用拿全量。清成空列表的话，界面上那张
     * 卡片什么都画不出来，而开头那几条往往正是最要紧的。
     */
    return {
      ref,
      kind: input.card.kind,
      schemaVersion: CARD_SCHEMA_VERSION,
      title: input.card.title,
      items: Object.freeze([...previewOf(items, maxItems, maxChars)]),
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

/** 读一张卡片的结果。 */
export type CardRead =
  | { readonly usable: true; readonly card: Card }
  | { readonly usable: false; readonly why: string };

/**
 * 读一张卡片。
 *
 * **宽容读取**：不按版本戳拒，认不得的键和认不得的类型都照常读（怎么画归 App）；只有连类型都说不出（不是一个
 * 非空字符串）的，才当它读不出来。
 */
export function readCard(card: Card): CardRead {
  if (typeof card.kind !== "string" || card.kind.length === 0) {
    return { usable: false, why: "card has no kind" };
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
       * （全量进了引用的卡片例外：手上只有预览，预览外的条目核不了。）
       */
      throw createPrologueError(
        "CARD_NOT_FOUND",
        `Card ${card.ref.id} has no item "${input.action.itemId}"; the action was not accepted.`,
      );
    }
  }
  return { action: input.action, card };
}
