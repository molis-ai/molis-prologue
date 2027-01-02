import { createPrologueError } from "../../kernel/core/index.js";
import type {
  WebSearchAdapter,
  WebSearchHit,
  WebSearchOutcome,
  WebSearchRequest,
} from "../core/search.js";

/**
 * Tavily 那条线。
 *
 * 选它当随册发的第一家，是因为它**只用 POST + JSON + Bearer**，最朴素的那种形状。
 * 只认 GET 的那几家照 `WebSearchAdapter.method` 那一项接。
 */

const MAX_PER_CALL = 20;

/** Tavily 的时间窗写法。它收的是天数。 */
const DAYS: Readonly<Record<NonNullable<WebSearchRequest["freshness"]>, number>> = Object.freeze({
  day: 1,
  week: 7,
  month: 30,
  year: 365,
});

function readHits(raw: unknown): WebSearchHit[] {
  if (!Array.isArray(raw)) {
    /*
     * 没有结果数组和「一条也没搜到」**不是一回事**：前者说明对方回的
     * 东西我们根本没看懂，后者是一次正常的空结果。
     */
    throw createPrologueError(
      "SOURCE_SEARCH_FAILED",
      "Tavily's answer has no results array; nothing was searched.",
    );
  }
  const hits: WebSearchHit[] = [];
  for (const [index, one] of (raw as readonly unknown[]).entries()) {
    const url = typeof one === "object" && one !== null ? (one as Record<string, unknown>)["url"] : undefined;
    if (typeof url !== "string" || url.length === 0) {
      /*
       * 一条没有网址的结果指不到任何地方，**跳过这一条**，别的照常交回。为它让整次搜索
       * 失败的话，一条坏结果就把另外九条好的也带走了。
       */
      continue;
    }
    const fields = one as Record<string, unknown>;
    hits.push(
      Object.freeze({
        rank: index + 1,
        title: typeof fields["title"] === "string" ? fields["title"] : url,
        url,
        snippet: typeof fields["content"] === "string" ? fields["content"] : undefined,
        // 对方报了才有。**说不出就是说不出**，不拿「今天」顶上。
        publishedAt: typeof fields["published_date"] === "string" ? fields["published_date"] : undefined,
        score: typeof fields["score"] === "number" ? fields["score"] : undefined,
      }),
    );
  }
  return hits;
}

export const TAVILY: WebSearchAdapter = {
  protocol: "tavily",
  authScheme: "bearer",
  maxPerCall: MAX_PER_CALL,
  extraHeaders: () => Object.freeze({}),
  buildBody({ request }) {
    /*
     * 钥匙**不进请求体**。
     *
     * Tavily 两种都收（`api_key` 字段，或者 Bearer 头）。走头是因为
     * 明文钥匙从来不该经过 JavaScript——它由 Host 在派出那一刻贴上，
     * 这一层连它长什么样都看不见。
     */
    /*
     * 没说的那几样**一个字段都不发**。
     *
     * 标量那几个（条数、地区）其实靠 `JSON.stringify` 丢 `undefined` 就
     * 够了；**数组那两个不是**：发一个空数组在对方那边是「一个域名都
     * 不要」，和「不限域名」正好相反。
     */
    const body = {
      query: request.query,
      ...(request.limit === undefined ? {} : { max_results: request.limit }),
      ...(request.includeDomains === undefined || request.includeDomains.length === 0
        ? {}
        : { include_domains: [...request.includeDomains] }),
      ...(request.excludeDomains === undefined || request.excludeDomains.length === 0
        ? {}
        : { exclude_domains: [...request.excludeDomains] }),
      ...(request.freshness === undefined ? {} : { days: DAYS[request.freshness] }),
      ...(request.locale === undefined ? {} : { country: request.locale }),
    };
    return { bytes: new TextEncoder().encode(JSON.stringify(body)) };
  },
  readOutcome(raw): WebSearchOutcome {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw createPrologueError(
        "SOURCE_SEARCH_FAILED",
        "Tavily's answer was not JSON; nothing was searched.",
      );
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw createPrologueError(
        "SOURCE_SEARCH_FAILED",
        "Tavily's answer was not a JSON object; nothing was searched.",
      );
    }
    const body = parsed as Record<string, unknown>;
    const hits = readHits(body["results"]);
    return Object.freeze({
      skipped: (body["results"] as unknown[]).length - hits.length,
      hits: Object.freeze(hits),
      // 对方那句直接回答**单独放**：调用方有权知道自己看的是一句生成的
      // 话还是几条链接。
      answer: typeof body["answer"] === "string" ? body["answer"] : undefined,
      spend: Object.freeze({ amount: undefined, currency: undefined }),
    });
  },
};
