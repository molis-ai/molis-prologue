import type { WebSearchAdapter } from "../core/search.js";
import { TAVILY } from "./tavily.js";

/**
 * 随 SDK 一起发的搜索服务。**装配根从这里取**——加一家就是往这个数组里
 * 加一份 adapter。
 *
 * 只有一家不是偷懒：这一册不打算替 App 决定它该用哪家搜索，带一家是为了
 * 证明这条缝是通的。Exa、Serper 形状一样（POST + JSON），照着 `tavily.ts`
 * 加就是。
 */
export const BUILT_IN_WEB_SEARCH_ADAPTERS: readonly WebSearchAdapter[] = Object.freeze([TAVILY]);
