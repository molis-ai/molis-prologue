import { createPrologueError } from "../../kernel/core/index.js";
import type { ModelAuthScheme } from "../../host/core/index.js";

/**
 * 网页搜索。**把一句话发给一家搜索服务，拿回一批链接和摘要。**
 *
 * ## 为什么在这一册
 *
 * 这一册的职责是「可引用的资料源：摄入、索引、搜索与引用」。搜索本来
 * 就在里面——只不过上面那几样搜的是**已经摄入的块**，这一条搜的是
 * 还没进来的公开网页。两者的结果形状不一样（见下面 `WebSearchHit` 上
 * 那段），但「找得到、指得出出处」是同一件事。
 *
 * ## 为什么不在 `model/`
 *
 * 搜索服务不是模型：没有消息、没有 token、没有流。它和模型唯一像的地方
 * 是「拿钥匙往外发一次 HTTP」——而那件事的主人是 Host 那道门，不是
 * `model/`。
 *
 * ## 为什么不是 `fetch-page`
 *
 * 抓一页是「我知道要哪一页」；搜索是「我不知道要哪一页」。而且搜索
 * 拿回来的摘要是**对方写的**，不是我们抓回正文再截的——见
 * `WebSearchHit.snippet`。
 *
 * ## 通道
 *
 * 走 **`web`**，不走 `model`。这是 `NetworkChannel` 上那句「放行了模型
 * 不等于放行了网页」第一次有真的产出方：一台只开了 `model` 的 Runtime
 * 搜不了，**这是对的**——往搜索服务发的那句话，和往模型发的那句话，
 * 是两次不同的外泄。
 */

/** 一次搜索要什么。 */
export interface WebSearchRequest {
  /** 搜什么。**空的不算一次搜索**，见 `assertWebSearchRequest`。 */
  readonly query: string;
  /** 要几条。不给就用对方的默认。 */
  readonly limit?: number;
  /** 只要这几个域名底下的。对方支持才有意义。 */
  readonly includeDomains?: readonly string[];
  /** 这几个域名底下的不要。 */
  readonly excludeDomains?: readonly string[];
  /**
   * 多新的才算数。
   *
   * 是个闭集而不是让调用方递一个日期串：每家的写法都不一样
   * （`pd`/`day`/`qdr:d`），把翻译留在 adapter 里，调用方说的是意思。
   */
  readonly freshness?: "day" | "week" | "month" | "year";
  /** 地区或语言，`zh-CN` 这种写法。对方支持才有意义。 */
  readonly locale?: string;
}

/**
 * 一条结果。
 *
 * **不是 `SourceCitation`。** 引用钉死的是「源 + 版本 + 块」，指的是一份
 * 已经摄入、内容不会再动的东西；一条搜索结果指的是一个**随时会变**的
 * 网址。两者放进同一个类型，下游就没法再判「我手里这段字现在还成不成
 * 立」。
 */
export interface WebSearchHit {
  readonly title: string;
  readonly url: string;
  /**
   * 摘要。**对方给的那一段**，不是我们抓回正文再截的。
   *
   * 这个区别要紧：它没经过我们这边任何一道读取的门，也没有对应的字节
   * 在库里。当成正文用之前该先真的去抓那一页。
   */
  readonly snippet: string | undefined;
  /** 对方报的发布时间，原样带着。说不出就是 `undefined`，**不猜**。 */
  readonly publishedAt: string | undefined;
  /**
   * 对方给的排序分。
   *
   * **跨 provider 不可比**：0.83 在一家是「很相关」，在另一家可能是
   * 倒数第二。只拿来排同一次结果里的序。
   */
  readonly score: number | undefined;
}

/** 对方把这一次的账报成什么样。**不知道就是不知道，不补零。** */
export interface WebSearchSpend {
  readonly amount: number | undefined;
  readonly currency: string | undefined;
}

export interface WebSearchOutcome {
  readonly hits: readonly WebSearchHit[];
  /**
   * 对方顺带写的那句直接回答。有几家有。
   *
   * 带着它是因为**它是模型写的**，而调用方有权知道自己看的是一句
   * 生成的话还是几条链接。混进 `hits` 就分不出来了。
   */
  readonly answer: string | undefined;
  readonly spend: WebSearchSpend;
}

/** 拼好的请求体。和出图那边同样的道理：字节和它的类型是一个决定。 */
export interface WebSearchBody {
  readonly bytes: Uint8Array;
  /** 不给就是 `application/json`。 */
  readonly contentType?: string;
}

/**
 * 一家搜索服务的实现。**App 或 SDK 提供**，按名字登记。
 *
 * 只发 POST：Host 那道门现役只放 POST（和 MCP 的 DELETE）。**只认 GET 的
 * 那几家（Brave 就是）因此接不进来**——这是写下来的现状，不是漏掉的：
 * 要接它得先把 GET 加进 `ModelNetworkMethod`，而那要连 Rust 那侧一起
 * 改。Tavily / Exa / Serper 都是 POST JSON，够用了再说。
 */
export interface WebSearchAdapter {
  /** 服务名。`tavily` 这种。**和模型那几张表各自独立。** */
  readonly protocol: string;
  /**
   * 钥匙怎么上到线上。
   *
   * 复用 Host 那道门 `authScheme` 字段的类型不是偷懒：「钥匙放哪个头里」
   * 的选择就那么几种，另起一个同义的名字只会让同一件事有两个说法。
   *
   * **取的是 Host 那一份（含 `none`），不是 `model/` 那一份（只有两种）。**
   * `model/` 那份不留 `none` 是对的——一次没有钥匙的模型调用是 bug 不是
   * 功能。搜索不一样：自建的那几家（SearxNG 一类）真的没有钥匙，而声明
   * `bearer` 又不给钥匙，Host 会在派出前报「凭证不可用」。
   */
  readonly authScheme: ModelAuthScheme;
  /**
   * 一次最多几条。**要多了在出网之前失败。**
   *
   * 不让对方拒，是因为有几家是**截到上限就返回**——那时调用方拿到的是
   * 「要了五十条回来十条」，而它以为那就是全部。
   */
  readonly maxPerCall: number;
  extraHeaders(): Readonly<Record<string, string>>;
  buildBody(input: { readonly request: WebSearchRequest }): WebSearchBody;
  /** 从响应正文里解出结果。**解不出来要抛**，不回一个空数组。 */
  readOutcome(body: string): WebSearchOutcome;
}

export type SelectWebSearchAdapter = (protocol: string) => WebSearchAdapter;

export function createWebSearchAdapterRegistry(
  adapters: readonly WebSearchAdapter[],
): SelectWebSearchAdapter {
  const byProtocol = new Map<string, WebSearchAdapter>();
  for (const adapter of adapters) {
    if (byProtocol.has(adapter.protocol)) {
      // 两份实现抢同一个名字，取到哪份要看装配顺序——那是不确定的。
      throw createPrologueError(
        "SOURCE_SEARCH_UNSUPPORTED",
        `Two web search adapters both claim the name "${adapter.protocol}".`,
      );
    }
    byProtocol.set(adapter.protocol, adapter);
  }
  return (protocol) => {
    const held = byProtocol.get(protocol);
    if (held === undefined) {
      /*
       * **没登记就是没有**，不是「先用别家顶一下」。静默换一家会让
       * App 以为自己接上了，而实际发出去的是另一条线，账也记在另一家。
       */
      throw createPrologueError(
        "SOURCE_SEARCH_UNSUPPORTED",
        `No web search adapter is assembled under the name "${protocol}".`,
      );
    }
    return held;
  };
}

/**
 * 这一次搜的东西成不成立。**在出网之前判。**
 *
 * 空查询是重点：几家服务对空查询的反应各不一样（有的报错、有的回一批
 * 热门结果），而一批热门结果看起来和一次真的搜索一模一样。
 */
export function assertWebSearchRequest(request: WebSearchRequest): void {
  if (request.query.trim().length === 0) {
    throw createPrologueError(
      "SOURCE_SEARCH_INVALID",
      "A web search needs something to search for; this query is empty.",
    );
  }
}

/** 这一次要的条数说不说得过去。**在出网之前判。** */
export function assertWebSearchLimit(
  request: WebSearchRequest,
  adapter: WebSearchAdapter,
): number | undefined {
  if (request.limit === undefined) {
    // 不说就用对方的默认。**这一层不替它定一个**——那个数是 provider
    // 自己的事，我们定一个只会把它的默认盖掉。
    return undefined;
  }
  if (!Number.isInteger(request.limit) || request.limit < 1) {
    throw createPrologueError(
      "SOURCE_SEARCH_INVALID",
      `A web search needs a whole number of results; ${String(request.limit)} is not one.`,
    );
  }
  if (request.limit > adapter.maxPerCall) {
    throw createPrologueError(
      "SOURCE_SEARCH_INVALID",
      `This adapter returns at most ${String(adapter.maxPerCall)} result(s) per call; ${String(request.limit)} were asked for.`,
    );
  }
  return request.limit;
}
